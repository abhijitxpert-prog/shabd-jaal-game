import { useState } from 'react';
import { Monitor, Smartphone, Sparkles, Database, Laptop } from 'lucide-react';
import { sanitizeRoomCode } from '../game';
import { backendMode } from '../lib/gameStore';

interface HomePageProps {
  navigate: (path: string) => void;
}

export function HomePage({ navigate }: HomePageProps) {
  const [joinCode, setJoinCode] = useState('');

  const handleJoin = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = sanitizeRoomCode(joinCode);
    if (clean.length === 4) {
      navigate(`/play?room=${clean}`);
    } else {
      navigate('/play');
    }
  };

  return (
    <div className="bg-jaal-backdrop bg-jaal-pattern min-h-[100dvh] w-full px-5 py-8 text-parchment-50 sm:px-8 sm:py-12">
      <div className="mx-auto flex max-w-5xl flex-col items-center">
        {/* Status pill */}
        <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-parchment-200/20 bg-white/5 px-4 py-1.5 text-xs font-semibold tracking-wide text-parchment-200/90 backdrop-blur-sm">
          {backendMode === 'supabase' ? (
            <>
              <Database className="h-3.5 w-3.5 text-emerald-400" />
              Supabase Realtime Connected
            </>
          ) : (
            <>
              <Laptop className="h-3.5 w-3.5 text-marigold-400" />
              Local Demo Mode (multi-tab sync active)
            </>
          )}
        </div>

        {/* Title lockup */}
        <div className="text-center">
          <div className="mb-2 inline-flex items-center gap-2 rounded-full bg-saffron-500/20 px-4 py-1 text-xs font-bold uppercase tracking-widest text-marigold-400">
            <Sparkles className="h-3.5 w-3.5" />
            6-Player Hindi Akshara Boggle
          </div>
          <h1 className="font-hindi text-5xl font-extrabold tracking-tight text-parchment-50 drop-shadow sm:text-7xl">
            शब्द जाल
          </h1>
          <p className="mt-1 font-display text-2xl font-bold tracking-wider text-marigold-400 sm:text-3xl">
            SHABD JAAL
          </p>
          <p className="mx-auto mt-3 max-w-xl text-sm text-parchment-200/80 sm:text-base">
            Put the living room TV on <code className="rounded bg-white/10 px-1.5 py-0.5 text-marigold-400">/tv</code>,
            scan the QR code from up to 6 phones, and race to swipe Hindi <em>akshara</em> words together.
          </p>
        </div>

        {/* Primary Surface Cards */}
        <div className="mt-10 grid w-full max-w-3xl gap-6 md:grid-cols-2">
          <div className="flex flex-col justify-between rounded-3xl border border-marigold-400/30 bg-indigoInk-800/75 p-7 shadow-tv-card backdrop-blur-sm">
            <div>
              <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-saffron-500/20 text-saffron-400">
                <Monitor className="h-7 w-7" />
              </div>
              <h2 className="font-display text-2xl font-bold text-white">TV Host Screen</h2>
              <p className="mt-2 text-sm text-parchment-200/75">
                Designed for Fire TV Stick (Amazon Silk) in 1080p safe-area with QR lobby, synced countdown,
                duplicate cancellations, word meanings, and Missed Gems reveal.
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate('/tv?new=1')}
              className="mt-6 w-full rounded-2xl bg-gradient-to-r from-saffron-500 to-marigold-500 px-6 py-4 font-display text-lg font-extrabold text-indigoInk-900 shadow-lg transition hover:brightness-110 active:scale-[0.98]"
            >
              Launch TV Lobby
            </button>
          </div>

          <div className="flex flex-col justify-between rounded-3xl border border-peacock-500/35 bg-indigoInk-800/75 p-7 shadow-tv-card backdrop-blur-sm">
            <div>
              <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-peacock-500/20 text-teal-300">
                <Smartphone className="h-7 w-7" />
              </div>
              <h2 className="font-display text-2xl font-bold text-white">Join as Player</h2>
              <p className="mt-2 text-sm text-parchment-200/75">
                Mobile swipe controller tuned for iPhone Safari with drag-back undo, 72% inner hit-boxes,
                reconnect support, and Player 1 host controls.
              </p>
            </div>

            <form onSubmit={handleJoin} className="mt-6 space-y-3">
              <input
                type="text"
                inputMode="text"
                autoCapitalize="characters"
                maxLength={4}
                placeholder="ROOM CODE (e.g. K7MP)"
                value={joinCode}
                onChange={(e) => setJoinCode(sanitizeRoomCode(e.target.value))}
                className="w-full rounded-2xl border border-white/15 bg-indigoInk-900/80 px-4 py-3 text-center font-display text-lg font-bold tracking-[0.25em] text-white placeholder:text-sm placeholder:tracking-normal placeholder:text-parchment-200/40 focus:border-teal-400 focus:outline-none"
              />
              <button
                type="submit"
                className="w-full rounded-2xl bg-gradient-to-r from-peacock-500 to-teal-400 px-6 py-4 font-display text-lg font-extrabold text-indigoInk-900 shadow-lg transition hover:brightness-110 active:scale-[0.98]"
              >
                Open Controller
              </button>
            </form>
          </div>
        </div>

        {/* Tile scoring legend */}
        <div className="mt-10 flex flex-wrap items-center justify-center gap-2 rounded-2xl border border-white/10 bg-white/5 px-5 py-3 text-xs font-semibold text-parchment-200/80">
          <span className="mr-1 uppercase tracking-wider text-marigold-400">Scoring Curve:</span>
          {[
            ['2 tiles', '1 pt'],
            ['3 tiles', '2 pts'],
            ['4 tiles', '3 pts'],
            ['5 tiles', '3 pts'],
            ['6 tiles', '4 pts'],
            ['7–8+ tiles', '5 pts'],
          ].map(([label, pts]) => (
            <span
              key={label}
              className="rounded-lg bg-indigoInk-800/80 px-2.5 py-1 text-parchment-100"
            >
              {label}: <strong className="text-marigold-400">{pts}</strong>
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
