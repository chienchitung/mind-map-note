import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from '../contexts/LanguageContext';
import { XIcon } from './icons';

const SKIP_SECONDS = 15;
const SPEEDS = [1, 1.25, 1.5, 2, 0.75];

const formatTime = (seconds: number, withHours: boolean): string => {
  const total = Math.floor(seconds);
  const two = (value: number) => String(value).padStart(2, '0');
  const minutes = Math.floor(total / 60);
  return withHours ? `${Math.floor(minutes / 60)}:${two(minutes % 60)}:${two(total % 60)}` : `${minutes}:${two(total % 60)}`;
};

const SkipIcon: React.FC<{ forward?: boolean }> = ({ forward }) => (
  <svg viewBox="0 0 24 24" className="w-6 h-6" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 4.8a8 8 0 1 1-7.6 5.5M14.6 2.2 12 4.8l2.6 2.6" transform={forward ? 'matrix(-1 0 0 1 24 0)' : undefined} />
    <text x="12" y="15.4" textAnchor="middle" fontSize="7.2" fontWeight="600" fill="currentColor" stroke="none">{SKIP_SECONDS}</text>
  </svg>
);

// The browser's own controls squeeze the timeline to a dot in a narrow side
// bar. Laid out by .audio-player in index.css: the timeline above the buttons
// with play in the middle, or all in one row at the foot of a wide window.
const AudioPlayer: React.FC<{
  src: string;
  // Jumps there and plays; a new object asks again.
  seekTo?: { seconds: number } | null;
  // Must keep its identity between renders.
  onTimeChange?: (seconds: number) => void;
  onClose?: () => void;
}> = ({ src, seekTo, onTimeChange, onClose }) => {
  const { t } = useTranslation();
  const audioRef = useRef<HTMLAudioElement>(null);
  const [duration, setDuration] = useState(0);
  const [time, setTime] = useState(0);
  useEffect(() => { onTimeChange?.(time); }, [time, onTimeChange]);
  const [isPlaying, setIsPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [failed, setFailed] = useState(false);
  // A browser recording doesn't say how long it is until its end has been
  // read: jump there once, then back.
  const measuringRef = useRef(false);

  const readDuration = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (Number.isFinite(audio.duration)) {
      setDuration(audio.duration);
      if (measuringRef.current) {
        measuringRef.current = false;
        audio.currentTime = 0;
        // Reaching the end stopped it.
        audio.play().catch(() => { /* waits for the play button */ });
      }
    } else if (!measuringRef.current) {
      measuringRef.current = true;
      audio.currentTime = Number.MAX_SAFE_INTEGER;
    }
  };
  const seek = (to: number) => {
    const audio = audioRef.current;
    if (!audio || !duration) return;
    const next = Math.min(Math.max(to, 0), duration);
    audio.currentTime = next;
    setTime(next);
  };
  const handledSeekRef = useRef<typeof seekTo>(null);
  useEffect(() => {
    if (!seekTo || !duration || handledSeekRef.current === seekTo) return;
    handledSeekRef.current = seekTo;
    seek(seekTo.seconds);
    audioRef.current?.play().catch(() => { /* waits for the play button */ });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seekTo, duration]);
  const toggle = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) audio.play().catch(error => console.error('Playing failed:', error));
    else audio.pause();
  };
  const changeSpeed = () => {
    const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
    if (audioRef.current) audioRef.current.playbackRate = next;
    setSpeed(next);
  };

  const withHours = duration >= 3600;
  const buttonClass = 'w-11 h-11 md:w-9 md:h-9 rounded-full flex items-center justify-center text-text-main hover:bg-border-color/60 active:scale-95 transition-transform duration-150 ease-apple disabled:opacity-40';
  const closeButton = onClose && (
    <button type="button" className={`${buttonClass} !text-text-secondary [grid-area:close]`} onClick={onClose} aria-label={t('noteRecording.closePlayer')} title={t('noteRecording.closePlayer')}>
      <XIcon className="w-4 h-4" />
    </button>
  );
  return (
    <div role="group" aria-label={t('player.label')}>
      <audio
        ref={audioRef}
        src={src}
        autoPlay
        onLoadedMetadata={readDuration}
        onDurationChange={readDuration}
        onTimeUpdate={event => { if (!measuringRef.current) setTime(event.currentTarget.currentTime); }}
        onPlay={event => {
          setIsPlaying(true);
          document.querySelectorAll('audio').forEach(other => { if (other !== event.currentTarget) other.pause(); });
        }}
        onPause={() => setIsPlaying(false)}
        onError={() => setFailed(true)}
      />
      {failed ? (
        <div className="flex items-center justify-between gap-2 py-1">
          <p className="text-xs text-amber-600 dark:text-amber-400" role="alert">{t('player.failed')}</p>
          {closeButton}
        </div>
      ) : (
        <div className="audio-player">
          <button type="button" className={`${buttonClass} [grid-area:back]`} disabled={!duration} onClick={() => seek(time - SKIP_SECONDS)} aria-label={t('player.back')} title={t('player.back')}><SkipIcon /></button>
          <button type="button" className="w-12 h-12 md:w-9 md:h-9 rounded-full bg-accent text-white flex items-center justify-center hover:opacity-90 active:scale-95 transition-transform duration-150 ease-apple [grid-area:play]" onClick={toggle} aria-label={isPlaying ? t('player.pause') : t('voiceRecordings.play')}>
            <svg viewBox="0 0 24 24" className="w-5 h-5 md:w-4 md:h-4" fill="currentColor" aria-hidden="true">
              {isPlaying ? <path d="M6 5h4v14H6zM14 5h4v14h-4z" /> : <path d="M8 5v14l11-7z" />}
            </svg>
          </button>
          <button type="button" className={`${buttonClass} [grid-area:forward]`} disabled={!duration} onClick={() => seek(time + SKIP_SECONDS)} aria-label={t('player.forward')} title={t('player.forward')}><SkipIcon forward /></button>
          <span className="audio-player-time justify-self-start [grid-area:now]">{formatTime(time, withHours)}</span>
          <input
            type="range"
            min={0}
            max={Math.max(Math.floor(duration), 1)}
            step={1}
            value={Math.floor(time)}
            disabled={!duration}
            onChange={event => seek(Number(event.target.value))}
            aria-label={t('player.position')}
            aria-valuetext={formatTime(time, withHours)}
            className="block w-full h-7 m-0 cursor-pointer accent-accent [grid-area:slider]"
          />
          <span className="audio-player-time justify-self-end [grid-area:total]">{formatTime(duration, withHours)}</span>
          <button type="button" className={`${buttonClass} text-[13px] font-medium tabular-nums [grid-area:speed]`} onClick={changeSpeed} aria-label={t('player.speed', { speed: String(speed) })} title={t('player.speed', { speed: String(speed) })}>{speed}×</button>
          {closeButton}
        </div>
      )}
    </div>
  );
};

export default AudioPlayer;
