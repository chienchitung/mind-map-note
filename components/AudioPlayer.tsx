import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from '../contexts/LanguageContext';

const SKIP_SECONDS = 15;
const SPEEDS = [1, 1.25, 1.5, 2, 0.75];

const formatTime = (seconds: number, withHours: boolean): string => {
  const total = Math.floor(seconds);
  const two = (value: number) => String(value).padStart(2, '0');
  const minutes = Math.floor(total / 60);
  return withHours ? `${Math.floor(minutes / 60)}:${two(minutes % 60)}:${two(total % 60)}` : `${minutes}:${two(total % 60)}`;
};

// The browser's own controls squeeze the timeline to a dot in a narrow side
// bar; here it has a row to itself.
const AudioPlayer: React.FC<{
  src: string;
  // Jumps there and plays; a new object asks again.
  seekTo?: { seconds: number } | null;
}> = ({ src, seekTo }) => {
  const { t } = useTranslation();
  const audioRef = useRef<HTMLAudioElement>(null);
  const [duration, setDuration] = useState(0);
  const [time, setTime] = useState(0);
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
  const skipClass = 'h-9 px-2 rounded-full text-xs font-medium tabular-nums text-text-main hover:bg-border-color/60 disabled:opacity-40';
  return (
    <div className="mb-2" role="group" aria-label={t('player.label')}>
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
        <p className="text-xs text-amber-600 dark:text-amber-400" role="alert">{t('player.failed')}</p>
      ) : (
        <>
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
            className="block w-full h-8 m-0 cursor-pointer accent-accent"
          />
          <div className="flex justify-between text-xs tabular-nums">
            <span>{formatTime(time, withHours)}</span>
            <span>{formatTime(duration, withHours)}</span>
          </div>
          <div className="flex items-center justify-center gap-1.5">
            <button type="button" className={skipClass} disabled={!duration} onClick={() => seek(time - SKIP_SECONDS)} aria-label={t('player.back')} title={t('player.back')}>−15</button>
            <button type="button" className="w-9 h-9 rounded-full bg-accent text-white flex items-center justify-center hover:opacity-90" onClick={toggle} aria-label={isPlaying ? t('player.pause') : t('voiceRecordings.play')}>
              <svg viewBox="0 0 24 24" className="w-4 h-4" fill="currentColor" aria-hidden="true">
                {isPlaying ? <path d="M6 5h4v14H6zM14 5h4v14h-4z" /> : <path d="M8 5v14l11-7z" />}
              </svg>
            </button>
            <button type="button" className={skipClass} disabled={!duration} onClick={() => seek(time + SKIP_SECONDS)} aria-label={t('player.forward')} title={t('player.forward')}>+15</button>
            <button type="button" className={`${skipClass} min-w-[3.25rem]`} onClick={changeSpeed} aria-label={t('player.speed', { speed: String(speed) })} title={t('player.speed', { speed: String(speed) })}>{speed}×</button>
          </div>
        </>
      )}
    </div>
  );
};

export default AudioPlayer;
