import { useCallback, useEffect, useRef, useState } from 'react';
import { areAdjacent, buildWordFromPath, type GridSize } from '../game';

interface SwipeBoardProps {
  board: readonly string[];
  gridSize: GridSize;
  disabled?: boolean;
  hintIndices?: readonly number[];
  onPathChange?: (path: number[], currentWord: string) => void;
  onWordCommit: (path: number[], word: string) => void;
}

/**
 * iPhone Safari-grade swipe controller grid:
 * - `touch-action: none` & `overscroll-behavior: none`
 * - ~72% centered inner hit-boxes for diagonal forgiveness
 * - Drag-back undo onto the previous tile
 * - Full pointercancel / pointerup / blur cleanup
 * - Live SVG path overlay connecting selected tile centers
 */
export function SwipeBoard({
  board,
  gridSize,
  disabled = false,
  hintIndices = [],
  onPathChange,
  onWordCommit,
}: SwipeBoardProps) {
  const gridRef = useRef<HTMLDivElement | null>(null);
  const pathRef = useRef<number[]>([]);
  const activePointerIdRef = useRef<number | null>(null);
  const [selectedPath, setSelectedPath] = useState<number[]>([]);
  const [pointerPoint, setPointerPoint] = useState<{ x: number; y: number } | null>(null);

  const syncPath = useCallback(
    (next: number[]) => {
      pathRef.current = next;
      setSelectedPath(next);
      onPathChange?.(next, buildWordFromPath(board, next));
    },
    [board, onPathChange],
  );

  const resetSelection = useCallback(() => {
    activePointerIdRef.current = null;
    setPointerPoint(null);
    if (pathRef.current.length > 0) {
      syncPath([]);
    }
  }, [syncPath]);

  // Safety cleanup if tab loses focus, orientation changes, or round ends mid-swipe
  useEffect(() => {
    if (disabled) resetSelection();
  }, [disabled, resetSelection]);

  useEffect(() => {
    const onBlur = () => resetSelection();
    window.addEventListener('blur', onBlur);
    window.addEventListener('visibilitychange', onBlur);
    return () => {
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('visibilitychange', onBlur);
    };
  }, [resetSelection]);

  /**
   * Resolve pointer client coords to a tile index ONLY if inside that tile's
   * centered ~72% hit-box (gives clean diagonal swipes without clipping corners).
   */
  const hitTestTile = useCallback(
    (clientX: number, clientY: number, relaxed = false): number | null => {
      const container = gridRef.current;
      if (!container) return null;
      const rect = container.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return null;

      const relX = clientX - rect.left;
      const relY = clientY - rect.top;
      if (relX < 0 || relY < 0 || relX > rect.width || relY > rect.height) {
        return null;
      }

      const cellW = rect.width / gridSize;
      const cellH = rect.height / gridSize;
      const col = Math.floor(relX / cellW);
      const row = Math.floor(relY / cellH);
      if (row < 0 || row >= gridSize || col < 0 || col >= gridSize) return null;

      // Local coordinates normalized within cell [0..1]
      const localX = (relX - col * cellW) / cellW;
      const localY = (relY - row * cellH) / cellH;

      // Initial tap can be slightly more generous (88%), dragging uses ~72% centered hit-box
      const hitFraction = relaxed ? 0.9 : 0.72;
      const margin = (1 - hitFraction) / 2;
      if (
        localX < margin ||
        localX > 1 - margin ||
        localY < margin ||
        localY > 1 - margin
      ) {
        return null;
      }

      return row * gridSize + col;
    },
    [gridSize],
  );

  const getRelativePct = useCallback((clientX: number, clientY: number) => {
    const container = gridRef.current;
    if (!container) return null;
    const rect = container.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return null;
    return {
      x: ((clientX - rect.left) / rect.width) * 100,
      y: ((clientY - rect.top) / rect.height) * 100,
    };
  }, []);

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || activePointerIdRef.current !== null) return;
    const idx = hitTestTile(event.clientX, event.clientY, true);
    if (idx === null) return;

    event.preventDefault();
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Some older WebViews throw if pointer isn't active
    }

    activePointerIdRef.current = event.pointerId;
    setPointerPoint(getRelativePct(event.clientX, event.clientY));
    syncPath([idx]);
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || activePointerIdRef.current !== event.pointerId) return;
    event.preventDefault();

    setPointerPoint(getRelativePct(event.clientX, event.clientY));
    const idx = hitTestTile(event.clientX, event.clientY, false);
    if (idx === null) return;

    const current = pathRef.current;
    const last = current[current.length - 1];
    if (idx === last) return;

    // Drag-back undo: stepping onto the previous tile pops the tip
    if (current.length >= 2 && idx === current[current.length - 2]) {
      syncPath(current.slice(0, -1));
      return;
    }

    // Ignore already-used cells (strict no-cell-reuse)
    if (current.includes(idx)) return;

    // Enforce 8-way adjacency
    if (areAdjacent(last, idx, gridSize)) {
      syncPath([...current, idx]);
    }
  };

  const commitAndRelease = (event: React.PointerEvent<HTMLDivElement>) => {
    if (activePointerIdRef.current !== event.pointerId) return;
    event.preventDefault();
    const finalPath = [...pathRef.current];
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // Ignore if already released
    }
    resetSelection();

    if (!disabled && finalPath.length > 0) {
      onWordCommit(finalPath, buildWordFromPath(board, finalPath));
    }
  };

  const handlePointerCancel = (event: React.PointerEvent<HTMLDivElement>) => {
    if (activePointerIdRef.current !== event.pointerId) return;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // Ignore
    }
    resetSelection();
  };

  const selectedSet = new Set(selectedPath);
  const hintSet = new Set(hintIndices);
  const gapClass = gridSize === 4 ? 'gap-2.5' : 'gap-1.5';
  const tileFontClass =
    gridSize === 4
      ? 'text-[clamp(1.65rem,7.8vw,2.75rem)]'
      : 'text-[clamp(1.05rem,4.7vw,1.65rem)]';

  const centerPoints = selectedPath.map((idx) => {
    const row = Math.floor(idx / gridSize);
    const col = idx % gridSize;
    return {
      x: ((col + 0.5) / gridSize) * 100,
      y: ((row + 0.5) / gridSize) * 100,
    };
  });

  const polylineStr = centerPoints.map((p) => `${p.x},${p.y}`).join(' ');
  const tailPoint = centerPoints[centerPoints.length - 1];

  return (
    <div
      ref={gridRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={commitAndRelease}
      onPointerCancel={handlePointerCancel}
      onContextMenu={(e) => e.preventDefault()}
      className="swipe-lock relative mx-auto aspect-square w-full max-w-[440px] rounded-[1.75rem] border border-marigold-400/25 bg-indigoInk-800/85 p-2.5 shadow-tv-card"
    >
      <div
        className={`relative grid h-full w-full ${gapClass}`}
        style={{
          gridTemplateColumns: `repeat(${gridSize}, minmax(0, 1fr))`,
          gridTemplateRows: `repeat(${gridSize}, minmax(0, 1fr))`,
        }}
      >
        {board.map((tile, idx) => {
          const isSelected = selectedSet.has(idx);
          const isHint = !isSelected && hintSet.has(idx);
          const order = selectedPath.indexOf(idx);

          return (
            <div
              key={`${idx}-${tile}`}
              className={`pointer-events-none relative flex items-center justify-center rounded-2xl font-hindi font-extrabold transition-transform duration-100 ${
                isSelected
                  ? 'akshara-tile-selected z-20 scale-[0.96]'
                  : isHint
                    ? 'akshara-tile-hint z-10'
                    : 'akshara-tile'
              }`}
            >
              <span className={`leading-none ${tileFontClass}`}>{tile}</span>
              {order >= 0 && (
                <span className="absolute right-1 top-1 flex h-4 w-4 items-center justify-center rounded-full bg-indigoInk-900/90 text-[10px] font-bold text-marigold-400">
                  {order + 1}
                </span>
              )}
            </div>
          );
        })}

        {/* SVG swipe path overlay */}
        {(centerPoints.length >= 2 || (tailPoint && pointerPoint)) && (
          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            className="pointer-events-none absolute inset-0 z-30 h-full w-full"
          >
            {centerPoints.length >= 2 && (
              <polyline
                points={polylineStr}
                fill="none"
                stroke="rgba(255, 253, 247, 0.9)"
                strokeWidth={gridSize === 4 ? 2.6 : 1.9}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}
            {tailPoint && pointerPoint && (
              <line
                x1={tailPoint.x}
                y1={tailPoint.y}
                x2={pointerPoint.x}
                y2={pointerPoint.y}
                stroke="rgba(254, 215, 170, 0.72)"
                strokeWidth={gridSize === 4 ? 1.8 : 1.3}
                strokeLinecap="round"
                strokeDasharray="2 2"
              />
            )}
            {centerPoints[0] && (
              <circle
                cx={centerPoints[0].x}
                cy={centerPoints[0].y}
                r={gridSize === 4 ? 2.6 : 1.9}
                fill="#141229"
                stroke="#FFFDF7"
                strokeWidth="0.9"
              />
            )}
          </svg>
        )}
      </div>
    </div>
  );
}
