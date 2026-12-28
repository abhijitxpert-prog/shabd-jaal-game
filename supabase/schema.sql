-- ============================================================================
-- SHABD JAAL (शब्द जाल) — Supabase Schema, Realtime & Authoritative RPC
-- Paste into Supabase Dashboard → SQL Editor → Run.
-- Safe to re-run (idempotent where possible).
-- ============================================================================

create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. Core Tables
-- ----------------------------------------------------------------------------

create table if not exists public.rooms (
  code text primary key check (code ~ '^[A-Z0-9]{4}$'),
  status text not null default 'lobby' check (status in ('lobby', 'playing', 'reveal')),
  grid_size integer not null default 4 check (grid_size in (4, 6)),
  round_duration_sec integer not null default 120 check (round_duration_sec between 30 and 300),
  junior_mode boolean not null default false,
  round_number integer not null default 0,
  board jsonb not null default '[]'::jsonb,
  previous_board jsonb not null default '[]'::jsonb,
  seed text,
  ends_at timestamptz,
  used_seed_words text[] not null default '{}'::text[],
  host_player_id uuid,
  finalized_round integer not null default 0,
  round_summary jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.players (
  id uuid primary key default gen_random_uuid(),
  room_code text not null references public.rooms(code) on delete cascade,
  nickname text not null check (char_length(trim(nickname)) between 1 and 24),
  slot_number integer not null check (slot_number between 1 and 6),
  avatar_color text not null default '#F97316',
  is_host boolean not null default false,
  is_ready boolean not null default true,
  score integer not null default 0,
  last_round_score integer not null default 0,
  joined_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  unique (room_code, slot_number)
);

create index if not exists idx_players_room_code on public.players(room_code);

create table if not exists public.submissions (
  id uuid primary key default gen_random_uuid(),
  room_code text not null references public.rooms(code) on delete cascade,
  round_number integer not null check (round_number >= 1),
  player_id uuid not null references public.players(id) on delete cascade,
  word text not null check (char_length(word) >= 1),
  akshara_count integer not null check (akshara_count >= 2),
  path integer[] not null default '{}'::integer[],
  points integer not null default 0,
  is_duplicate boolean not null default false,
  is_valid boolean not null default true,
  created_at timestamptz not null default now(),
  unique (room_code, round_number, player_id, word)
);

create index if not exists idx_submissions_room_round
  on public.submissions(room_code, round_number);
create index if not exists idx_submissions_player
  on public.submissions(player_id);

-- Optional broad server-side lexicon (client also ships fast JSON assets)
create table if not exists public.hindi_dictionary (
  word text primary key,
  akshara_count integer not null check (akshara_count >= 2),
  is_seed boolean not null default false,
  frequency integer not null default 1,
  created_at timestamptz not null default now()
);

create index if not exists idx_hindi_dictionary_seed
  on public.hindi_dictionary(is_seed) where is_seed = true;

-- Kid-friendly meanings keyed by NFC-normalized Devanagari word
create table if not exists public.word_meanings (
  word text primary key,
  transliteration text not null,
  english_meaning text not null,
  hindi_synonym text,
  part_of_speech text,
  kid_example text,
  updated_at timestamptz not null default now()
);

-- Host Escape Hatch: "Family Word Check / Flag" notes on rejected words
create table if not exists public.flagged_words (
  id uuid primary key default gen_random_uuid(),
  room_code text not null references public.rooms(code) on delete cascade,
  round_number integer not null default 0,
  player_id uuid references public.players(id) on delete set null,
  nickname text,
  word text not null,
  note text,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now(),
  unique (room_code, round_number, word)
);

create index if not exists idx_flagged_words_room
  on public.flagged_words(room_code, created_at desc);

-- ----------------------------------------------------------------------------
-- 2. Scoring Curve Helper (matches spec: 2t:1, 3t:2, 4t:3, 5t:3, 6t:4, 7-8+t:5)
-- ----------------------------------------------------------------------------

create or replace function public.shabd_jaal_points(p_tile_count integer)
returns integer
language sql
immutable
as $$
  select case
    when p_tile_count <= 1 then 0
    when p_tile_count = 2 then 1
    when p_tile_count = 3 then 2
    when p_tile_count = 4 then 3
    when p_tile_count = 5 then 3
    when p_tile_count = 6 then 4
    else 5
  end;
$$;

-- ----------------------------------------------------------------------------
-- 3. Server Time Helper (for synced endsAt countdown across TV & phones)
-- ----------------------------------------------------------------------------

create or replace function public.get_server_time()
returns timestamptz
language sql
stable
as $$
  select now();
$$;

-- ----------------------------------------------------------------------------
-- 4. Normalization & Deadline Guard Triggers
-- ----------------------------------------------------------------------------

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_rooms_updated_at on public.rooms;
create trigger trg_rooms_updated_at
  before update on public.rooms
  for each row execute function public.touch_updated_at();

create or replace function public.guard_submission_insert()
returns trigger
language plpgsql
as $$
declare
  v_room public.rooms%rowtype;
  v_grace interval := interval '3 seconds';
begin
  -- Normalize Devanagari word to NFC (Postgres 13+)
  new.word := normalize(trim(new.word), NFC);

  select * into v_room
  from public.rooms
  where code = new.room_code;

  if not found then
    raise exception 'Room % does not exist', new.room_code;
  end if;

  if v_room.status <> 'playing' or v_room.round_number <> new.round_number then
    raise exception 'Round % is not active for room %', new.round_number, new.room_code;
  end if;

  if v_room.ends_at is not null and now() > v_room.ends_at + v_grace then
    raise exception 'Round has ended (submission past deadline)';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_submissions_guard on public.submissions;
create trigger trg_submissions_guard
  before insert on public.submissions
  for each row execute function public.guard_submission_insert();

-- ----------------------------------------------------------------------------
-- 5. Atomic Room Join RPC (6-player cap + reconnect + auto-host Player 1)
-- ----------------------------------------------------------------------------

create or replace function public.join_room(
  p_room_code text,
  p_nickname text,
  p_player_id uuid default null
)
returns public.players
language plpgsql
security definer
set search_path = public
as $$
declare
  v_room public.rooms%rowtype;
  v_player public.players%rowtype;
  v_slot integer;
  v_clean_code text := upper(trim(p_room_code));
  v_clean_name text := left(trim(p_nickname), 24);
  v_colors text[] := array[
    '#F97316', -- saffron
    '#0D9488', -- peacock
    '#E11D48', -- lotus
    '#F59E0B', -- marigold
    '#6366F1', -- indigo
    '#10B981'  -- emerald
  ];
  v_is_host boolean := false;
begin
  if char_length(v_clean_name) < 1 then
    raise exception 'Nickname cannot be empty';
  end if;

  select * into v_room
  from public.rooms
  where code = v_clean_code
  for update;

  if not found then
    raise exception 'Room % not found', v_clean_code;
  end if;

  -- Reconnect existing session if player ID belongs to this room
  if p_player_id is not null then
    select * into v_player
    from public.players
    where id = p_player_id and room_code = v_clean_code;

    if found then
      update public.players
      set nickname = v_clean_name,
          last_seen_at = now()
      where id = v_player.id
      returning * into v_player;
      return v_player;
    end if;
  end if;

  -- Find lowest available slot (1..6)
  select s into v_slot
  from generate_series(1, 6) as s
  where not exists (
    select 1 from public.players
    where room_code = v_clean_code and slot_number = s
  )
  order by s
  limit 1;

  if v_slot is null then
    raise exception 'ROOM_FULL';
  end if;

  v_is_host := (v_room.host_player_id is null or v_slot = 1);

  insert into public.players (
    id, room_code, nickname, slot_number, avatar_color, is_host, is_ready
  )
  values (
    coalesce(p_player_id, gen_random_uuid()),
    v_clean_code,
    v_clean_name,
    v_slot,
    v_colors[v_slot],
    v_is_host,
    true
  )
  returning * into v_player;

  if v_is_host and v_room.host_player_id is null then
    update public.rooms
    set host_player_id = v_player.id,
        updated_at = now()
    where code = v_clean_code;
  end if;

  return v_player;
end;
$$;

-- ----------------------------------------------------------------------------
-- 6. Authoritative Round Finalizer RPC (idempotent + duplicate cancellation)
-- ----------------------------------------------------------------------------

create or replace function public.finalize_round(
  p_room_code text,
  p_round_number integer
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_room public.rooms%rowtype;
  v_grace interval := interval '3 seconds';
  v_summary jsonb;
  v_player_results jsonb;
  v_word_counts jsonb;
begin
  -- Lock room row to prevent double-scoring when multiple clients trigger end
  select * into v_room
  from public.rooms
  where code = upper(trim(p_room_code))
  for update;

  if not found then
    raise exception 'Room % not found', p_room_code;
  end if;

  -- Ignore delayed finalization requests from a round that has already advanced.
  if v_room.round_number <> p_round_number then
    return null;
  end if;

  -- Idempotent return if this round was already finalized
  if v_room.finalized_round >= p_round_number and v_room.round_summary is not null then
    return v_room.round_summary;
  end if;

  -- Invalidate any late submissions outside grace window
  if v_room.ends_at is not null then
    update public.submissions
    set is_valid = false,
        is_duplicate = false,
        points = 0
    where room_code = v_room.code
      and round_number = p_round_number
      and created_at > v_room.ends_at + v_grace;
  end if;

  -- Normalize & cancel duplicate words across all players in the room
  with valid_subs as (
    select
      s.id,
      s.player_id,
      normalize(s.word, NFC) as norm_word,
      s.akshara_count
    from public.submissions s
    where s.room_code = v_room.code
      and s.round_number = p_round_number
      and s.is_valid = true
  ),
  word_spread as (
    select
      norm_word,
      count(distinct player_id) as player_count
    from valid_subs
    group by norm_word
  ),
  scored as (
    select
      vs.id,
      (ws.player_count > 1) as is_dup,
      case
        when ws.player_count > 1 then 0
        else public.shabd_jaal_points(vs.akshara_count)
      end as pts
    from valid_subs vs
    join word_spread ws on ws.norm_word = vs.norm_word
  )
  update public.submissions s
  set is_duplicate = scored.is_dup,
      points = scored.pts
  from scored
  where s.id = scored.id;

  -- Update cumulative player scores atomically
  with round_totals as (
    select
      p.id as player_id,
      coalesce(sum(s.points) filter (where s.is_valid = true), 0)::integer as round_pts
    from public.players p
    left join public.submissions s
      on s.player_id = p.id
     and s.room_code = v_room.code
     and s.round_number = p_round_number
    where p.room_code = v_room.code
    group by p.id
  )
  update public.players p
  set last_round_score = rt.round_pts,
      score = p.score + rt.round_pts
  from round_totals rt
  where p.id = rt.player_id;

  -- Build JSON summary for TV reveal & mobile post-round screens
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'playerId', p.id,
        'nickname', p.nickname,
        'slotNumber', p.slot_number,
        'avatarColor', p.avatar_color,
        'roundScore', p.last_round_score,
        'totalScore', p.score,
        'words', coalesce((
          select jsonb_agg(
            jsonb_build_object(
              'word', s.word,
              'aksharaCount', s.akshara_count,
              'points', s.points,
              'isDuplicate', s.is_duplicate,
              'isValid', s.is_valid,
              'path', s.path
            )
            order by s.is_duplicate asc, s.points desc, s.akshara_count desc, s.word asc
          )
          from public.submissions s
          where s.room_code = v_room.code
            and s.round_number = p_round_number
            and s.player_id = p.id
            and s.is_valid = true
        ), '[]'::jsonb)
      )
      order by p.score desc, p.last_round_score desc, p.slot_number asc
    ),
    '[]'::jsonb
  )
  into v_player_results
  from public.players p
  where p.room_code = v_room.code;

  select coalesce(
    jsonb_object_agg(norm_word, player_count),
    '{}'::jsonb
  )
  into v_word_counts
  from (
    select normalize(s.word, NFC) as norm_word, count(distinct s.player_id)::integer as player_count
    from public.submissions s
    where s.room_code = v_room.code
      and s.round_number = p_round_number
      and s.is_valid = true
    group by normalize(s.word, NFC)
  ) wc;

  v_summary := jsonb_build_object(
    'roomCode', v_room.code,
    'roundNumber', p_round_number,
    'finalizedAt', now(),
    'players', v_player_results,
    'wordCounts', v_word_counts
  );

  update public.rooms
  set status = 'reveal',
      finalized_round = p_round_number,
      round_summary = v_summary,
      updated_at = now()
  where code = v_room.code;

  return v_summary;
end;
$$;

-- ----------------------------------------------------------------------------
-- 7. Row Level Security (Family Living-Room Anon Play)
-- ----------------------------------------------------------------------------
-- Note: This game intentionally requires no login so families can scan a QR
-- code and play immediately. For public internet deployments, consider adding
-- anonymous Supabase Auth (signInAnonymously) and tightening policies to match
-- auth.uid() to players.id.

alter table public.rooms enable row level security;
alter table public.players enable row level security;
alter table public.submissions enable row level security;
alter table public.hindi_dictionary enable row level security;
alter table public.word_meanings enable row level security;
alter table public.flagged_words enable row level security;

drop policy if exists "rooms_public_all" on public.rooms;
create policy "rooms_public_all" on public.rooms for all using (true) with check (true);

drop policy if exists "players_public_all" on public.players;
create policy "players_public_all" on public.players for all using (true) with check (true);

drop policy if exists "submissions_public_select" on public.submissions;
create policy "submissions_public_select" on public.submissions for select using (true);
drop policy if exists "submissions_public_insert" on public.submissions;
create policy "submissions_public_insert" on public.submissions for insert with check (true);

drop policy if exists "hindi_dictionary_public_read" on public.hindi_dictionary;
create policy "hindi_dictionary_public_read" on public.hindi_dictionary for select using (true);

drop policy if exists "word_meanings_public_read" on public.word_meanings;
create policy "word_meanings_public_read" on public.word_meanings for select using (true);

drop policy if exists "flagged_words_public_all" on public.flagged_words;
create policy "flagged_words_public_all" on public.flagged_words for all using (true) with check (true);

-- Grant RPC execution to anon & authenticated roles
grant execute on function public.get_server_time() to anon, authenticated;
grant execute on function public.join_room(text, text, uuid) to anon, authenticated;
grant execute on function public.finalize_round(text, integer) to anon, authenticated;
grant execute on function public.shabd_jaal_points(integer) to anon, authenticated;

-- ----------------------------------------------------------------------------
-- 8. Realtime Publication
-- ----------------------------------------------------------------------------

do $$
declare
  v_table text;
begin
  foreach v_table in array array['rooms', 'players', 'submissions', 'flagged_words']
  loop
    if not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = v_table
    ) then
      execute format('alter publication supabase_realtime add table public.%I', v_table);
    end if;
  end loop;
end;
$$;
