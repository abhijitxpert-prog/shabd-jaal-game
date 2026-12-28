import { useState } from 'react';
import { Monitor, Smartphone, Sparkles } from 'lucide-react';
import { sanitizeRoomCode } from '../game';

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
    <div className="bg-jaal-backdrop bg-jaal-pattern h-[100dvh] w-full overflow-hidden px-4 py-3 text-parchment-50 sm:px-6">
      <div className="mx-auto flex h-full max-w-5xl flex-col items-center justify-center gap-4">
        <div className="text-center">
          <div className="mb-1 inline-flex items-center gap-2 rounded-full bg-saffron-500/20 px-3 py-1 text-[10px] font-bold uppercase tracking-widest text-marigold-400 sm:text-xs">
            <Sparkles className="h-3.5 w-3.5" />
            6-Player Hindi Akshara Boggle
          </div>
          <h1 className="font-hindi text-4xl font-extrabold tracking-tight text-parchment-50 drop-shadow sm:text-6xl">
            शब्द जाल
          </h1>
          <p className="font-display text-xl font-bold tracking-wider text-marigold-400 sm:text-2xl">
            SHABD JAAL
          </p>
        </div>

        <div className="grid w-full max-w-3xl gap-3 sm:grid-cols-2 sm:gap-4">
          <div className="rounded-2xl border border-marigold-400/30 bg-indigoInk-800/75 p-4 shadow-tv-card backdrop-blur-sm sm:p-5">
            <div className="mb-3 flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-saffron-500/20 text-saffron-400">
                <Monitor className="h-5 w-5" />
              </div>
              <h2 className="font-display text-lg font-bold text-white sm:text-xl">TV Lobby</h2>
            </div>
            <button
              type="button"
              onClick={() => navigate('/tv?new=1')}
              className="w-full rounded-xl bg-gradient-to-r from-saffron-500 to-marigold-500 px-4 py-3 font-display text-base font-extrabold text-indigoInk-900 shadow-lg transition hover:brightness-110 active:scale-[0.98]"
            >
              Launch TV Lobby
            </button>
          </div>

          <div className="rounded-2xl border border-peacock-500/35 bg-indigoInk-800/75 p-4 shadow-tv-card backdrop-blur-sm sm:p-5">
            <div className="mb-3 flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-peacock-500/20 text-teal-300">
                <Smartphone className="h-5 w-5" />
              </div>
              <h2 className="font-display text-lg font-bold text-white sm:text-xl">Join as Player</h2>
            </div>
            <form onSubmit={handleJoin} className="space-y-2">
              <input
                type="text"
                inputMode="text"
                autoCapitalize="characters"
                maxLength={4}
                placeholder="ROOM CODE (e.g. K7MP)"
                value={joinCode}
                onChange={(e) => setJoinCode(sanitizeRoomCode(e.target.value))}
                className="w-full rounded-xl border border-white/15 bg-indigoInk-900/80 px-4 py-2.5 text-center font-display text-base font-bold tracking-[0.25em] text-white placeholder:text-xs placeholder:tracking-normal placeholder:text-parchment-200/40 focus:border-teal-400 focus:outline-none"
              />
              <button
                type="submit"
                className="w-full rounded-xl bg-gradient-to-r from-peacock-500 to-teal-400 px-4 py-3 font-display text-base font-extrabold text-indigoInk-900 shadow-lg transition hover:brightness-110 active:scale-[0.98]"
              >
                Open Controller
              </button>
            </form>
          </div>
        </div>
        <div className="flex max-w-3xl flex-wrap items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-[10px] font-semibold text-parchment-200/80 sm:gap-2 sm:px-4 sm:text-xs">
          <span className="uppercase tracking-wider text-marigold-400">Scoring Curve:</span>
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
              className="rounded-lg bg-indigoInk-800/80 px-2 py-1 text-parchment-100"
            >
              {label}: <strong className="text-marigold-400">{pts}</strong>
            </span>
          ))}
        </div>
        <div className="max-w-3xl rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-center text-[10px] font-semibold leading-relaxed text-parchment-200/80 sm:px-4 sm:text-xs">
          <span className="mr-1 uppercase tracking-wider text-marigold-400">Rules:</span>
          Swipe adjacent tiles to form Hindi words; use each tile once per word (minimum 2 tiles).
        </div>
      </div>
    </div>
  );
}
