import { MISSING_GLOSS_FALLBACK, type WordMeaning } from '../game';
import { Sparkles } from 'lucide-react';

interface WordMeaningCardProps {
  word: string;
  meaning: WordMeaning | null;
  points: number;
  aksharaCount: number;
  isDuplicate?: boolean;
  foundBy?: string[];
  badgeLabel?: string;
  compact?: boolean;
  onSelect?: () => void;
  active?: boolean;
}

export function WordMeaningCard({
  word,
  meaning,
  points,
  aksharaCount,
  isDuplicate = false,
  foundBy,
  badgeLabel,
  compact = false,
  onSelect,
  active = false,
}: WordMeaningCardProps) {
  const Tag = onSelect ? 'button' : 'div';

  return (
    <Tag
      type={onSelect ? 'button' : undefined}
      onClick={onSelect}
      className={`group w-full rounded-2xl border text-left transition-all ${
        compact ? 'p-3' : 'p-4'
      } ${
        active
          ? 'border-marigold-400 bg-indigoInk-700/90 shadow-lg ring-2 ring-marigold-400/50'
          : isDuplicate
            ? 'border-white/10 bg-white/[0.04] opacity-75'
            : 'border-parchment-200/20 bg-parchment-50/[0.07] hover:border-marigold-400/50 hover:bg-parchment-50/[0.11]'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`font-hindi font-extrabold tracking-wide ${
                compact ? 'text-xl' : 'text-2xl'
              } ${isDuplicate ? 'text-parchment-200/70 line-through decoration-lotus-500 decoration-2' : 'text-parchment-50'}`}
            >
              {word}
            </span>
            {meaning?.transliteration && (
              <span className="rounded-md bg-white/10 px-1.5 py-0.5 text-xs font-medium text-marigold-400">
                {meaning.transliteration}
              </span>
            )}
            {badgeLabel && (
              <span className="inline-flex items-center gap-1 rounded-full bg-peacock-600/40 px-2 py-0.5 text-[11px] font-bold text-teal-200">
                <Sparkles className="h-3 w-3" />
                {badgeLabel}
              </span>
            )}
          </div>

          <p className={`mt-1 text-parchment-100/90 ${compact ? 'text-xs' : 'text-sm'}`}>
            {meaning ? (
              <>
                <span className="font-semibold text-white">{meaning.english_meaning}</span>
                {meaning.hindi_synonym && (
                  <span className="ml-2 font-hindi text-xs text-marigold-400/90">
                    ({meaning.hindi_synonym})
                  </span>
                )}
              </>
            ) : (
              <span className="italic text-parchment-200/65">{MISSING_GLOSS_FALLBACK}</span>
            )}
          </p>

          {foundBy && foundBy.length > 0 && (
            <p className="mt-1.5 text-[11px] font-medium text-parchment-200/60">
              {isDuplicate ? 'Cancelled (shared): ' : 'Found by: '}
              {foundBy.join(', ')}
            </p>
          )}
        </div>

        <div className="shrink-0 text-right">
          <span
            className={`inline-flex items-center justify-center rounded-xl px-2.5 py-1 text-xs font-extrabold ${
              isDuplicate
                ? 'bg-lotus-500/20 text-rose-300 line-through'
                : 'bg-marigold-400 text-indigoInk-900'
            }`}
          >
            {isDuplicate ? '0' : `+${points}`} pt{points === 1 ? '' : 's'}
          </span>
          <div className="mt-1 text-[10px] font-semibold uppercase tracking-wide text-parchment-200/55">
            {aksharaCount} tiles
          </div>
        </div>
      </div>
    </Tag>
  );
}
