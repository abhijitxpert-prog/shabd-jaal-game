import type { GridSize } from '../game';

interface BoardViewProps {
  board: readonly string[];
  gridSize: GridSize;
  highlightPath?: readonly number[];
  hintIndices?: readonly number[];
  className?: string;
  compact?: boolean;
}

export function BoardView({
  board,
  gridSize,
  highlightPath = [],
  hintIndices = [],
  className = '',
  compact = false,
}: BoardViewProps) {
  const highlightSet = new Set(highlightPath);
  const hintSet = new Set(hintIndices);

  const gapClass = compact
    ? gridSize === 4
      ? 'gap-1'
      : 'gap-0.5'
    : gridSize === 4
      ? 'gap-3 lg:gap-4'
      : 'gap-2 lg:gap-2.5';
  const fontClass = compact
    ? gridSize === 4
      ? 'text-[clamp(0.9rem,1.2vw,1.4rem)]'
      : 'text-[clamp(0.75rem,1vw,1.1rem)]'
    : gridSize === 4
      ? 'text-[clamp(2rem,4.6vw,4.3rem)]'
      : 'text-[clamp(1.35rem,2.7vw,2.6rem)]';

  // Compute SVG line coordinates in percentage space (0–100) for path highlights
  const pathPoints = highlightPath.map((idx) => {
    const row = Math.floor(idx / gridSize);
    const col = idx % gridSize;
    return {
      x: ((col + 0.5) / gridSize) * 100,
      y: ((row + 0.5) / gridSize) * 100,
    };
  });

  const polylineStr = pathPoints.map((p) => `${p.x},${p.y}`).join(' ');

  return (
    <div
      className={`relative mx-auto aspect-square w-full select-none rounded-[2rem] border border-marigold-400/30 bg-indigoInk-800/80 p-3 shadow-tv-card backdrop-blur-sm lg:p-5 ${className}`}
    >
      <div
        className={`relative grid h-full w-full ${gapClass}`}
        style={{
          gridTemplateColumns: `repeat(${gridSize}, minmax(0, 1fr))`,
          gridTemplateRows: `repeat(${gridSize}, minmax(0, 1fr))`,
        }}
      >
        {board.map((tile, idx) => {
          const isHighlighted = highlightSet.has(idx);
          const isHint = !isHighlighted && hintSet.has(idx);
          const orderNum = highlightPath.indexOf(idx);

          return (
            <div
              key={`${idx}-${tile}`}
              className={`relative flex min-w-0 items-center justify-center ${
                compact ? 'overflow-hidden' : ''
              } rounded-2xl font-hindi font-extrabold transition-transform duration-200 lg:rounded-3xl ${
                isHighlighted
                  ? 'akshara-tile-selected z-20 scale-[1.03]'
                  : isHint
                    ? 'akshara-tile-hint z-10'
                    : 'akshara-tile'
              }`}
            >
              <span className={`max-w-full leading-none ${fontClass}`}>{tile}</span>
              {orderNum >= 0 && (
                <span className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-indigoInk-900/85 text-[11px] font-bold text-marigold-400 lg:h-6 lg:w-6 lg:text-xs">
                  {orderNum + 1}
                </span>
              )}
            </div>
          );
        })}

        {pathPoints.length >= 2 && (
          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            className="pointer-events-none absolute inset-0 z-30 h-full w-full"
          >
            <polyline
              points={polylineStr}
              fill="none"
              stroke="rgba(255, 253, 247, 0.88)"
              strokeWidth={gridSize === 4 ? 2.4 : 1.7}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <circle
              cx={pathPoints[0].x}
              cy={pathPoints[0].y}
              r={gridSize === 4 ? 2.5 : 1.8}
              fill="#141229"
              stroke="#FFFDF7"
              strokeWidth="0.9"
            />
          </svg>
        )}
      </div>
    </div>
  );
}
