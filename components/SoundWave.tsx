import React, { useEffect, useRef, useState } from 'react';

const TICK_MS = 90;
const SILENT_TICKS = 110; // about 10 seconds
const MIN_HEIGHT = 2;
export const WAVE_HEIGHT = 32;
export const WAVE_STEP = 5;

// One bar of a sound wave, `level` from 0 to 1.
export const WaveBar: React.FC<{ index: number; level?: number }> = ({ index, level = 0 }) => {
  const height = MIN_HEIGHT + level * (WAVE_HEIGHT - MIN_HEIGHT);
  return <rect x={index * WAVE_STEP + 1} y={(WAVE_HEIGHT - height) / 2} width={3} height={height} rx={1.5} />;
};

// The sound being recorded, newest on the right. `readLevel` gives its
// loudness from 0 to 1, or null where the browser can't tell.
const SoundWave: React.FC<{ readLevel: () => number | null; bars: number; className?: string; silenceHint?: string }> = ({ readLevel, bars, className, silenceHint }) => {
  const ref = useRef<SVGSVGElement>(null);
  const [isSilent, setIsSilent] = useState(false);
  const [isAvailable] = useState(() => readLevel() !== null);

  useEffect(() => {
    if (!isAvailable) return;
    const levels: number[] = new Array(bars).fill(0);
    let silentTicks = 0;
    // Drawn directly: this runs all through a recording that can take hours.
    const timer = window.setInterval(() => {
      const level = readLevel() ?? 0;
      levels.push(level);
      levels.shift();
      ref.current?.querySelectorAll('rect').forEach((bar, index) => {
        const height = MIN_HEIGHT + levels[index] * (WAVE_HEIGHT - MIN_HEIGHT);
        bar.setAttribute('y', String((WAVE_HEIGHT - height) / 2));
        bar.setAttribute('height', String(height));
      });
      silentTicks = level > 0 ? 0 : silentTicks + 1;
      setIsSilent(silentTicks > SILENT_TICKS);
    }, TICK_MS);
    return () => window.clearInterval(timer);
  }, [bars, isAvailable, readLevel]);

  if (!isAvailable) return null;
  return (
    <>
      <svg ref={ref} data-sound-wave viewBox={`0 0 ${bars * WAVE_STEP} ${WAVE_HEIGHT}`} fill="currentColor" className={className} aria-hidden>
        {Array.from({ length: bars }, (_, index) => <WaveBar key={index} index={index} />)}
      </svg>
      {silenceHint && <span role="status" className="block text-xs font-medium text-amber-600 dark:text-amber-400">{isSilent ? silenceHint : ''}</span>}
    </>
  );
};

export default SoundWave;
