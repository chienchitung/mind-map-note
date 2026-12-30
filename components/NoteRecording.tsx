import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DriveAudioControls } from '../hooks/useDriveAudio';
import type { StoredVoiceRecording, VoiceRecordingSummary } from '../services/voiceRecordingStorage';
import { loadRecordingAudio } from '../utils/recordingAudio';
import { formatTimestamp, transcriptLines, type TranscriptLine } from '../utils/transcriptFile';
import { useTranslation } from '../contexts/LanguageContext';
import Icon from './WorkspaceIcon';
import AudioPlayer from './AudioPlayer';
import { CheckIcon, CopyIcon } from './icons';

interface NoteRecordingProps {
  meta?: React.ReactNode;
  jump?: { key: string; seconds: number } | null;
  // Undefined for a note that wasn't made from a recording.
  recording: VoiceRecordingSummary | undefined;
  driveAudio: DriveAudioControls;
  onGetVoiceRecording: (noteId: string) => Promise<StoredVoiceRecording | undefined>;
  isTranscriptOpen: boolean;
  onTranscriptOpenChange: (isOpen: boolean) => void;
  isMindMap: boolean;
  isPhone: boolean;
  // Phones: the switch also leads to the mind map, and "Edit" is next to it.
  // Null on a computer, and while editing.
  phoneBar: { onMindMapChange: (isMindMap: boolean) => void; onEdit: () => void } | null;
  // Phones: slides away along with the header.
  isBarHidden: boolean;
  children: React.ReactNode;
}

// Around a note made from a recording: a switch to its transcript, and the
// recording itself.
const NoteRecording: React.FC<NoteRecordingProps> = ({
  meta, jump, recording, driveAudio, onGetVoiceRecording, isTranscriptOpen, onTranscriptOpenChange, isMindMap, isPhone, phoneBar, isBarHidden, children,
}) => {
  const { t } = useTranslation();
  const hasAudio = Boolean(recording && (recording.hasAudio || driveAudio.isSaved(recording)));
  const key = recording ? `${recording.noteId}:${recording.createdAt}` : '';
  const isBarShown = isPhone ? Boolean(phoneBar) : Boolean(recording) && !isMindMap;
  const isTranscriptShown = isBarShown && !isMindMap && Boolean(recording) && isTranscriptOpen;
  // Next to "Edit" there's only room for the triangle.
  const isPlayShort = isPhone && !isTranscriptShown;
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  const [audioState, setAudioState] = useState<'idle' | 'loading' | 'failed'>('idle');
  const [seekTo, setSeekTo] = useState<{ seconds: number } | null>(null);
  const [playTime, setPlayTime] = useState(0);
  // Another note: its own recording, not started.
  const keyRef = useRef(key);
  useEffect(() => {
    keyRef.current = key;
    setUrl(null);
    setAudioState('idle');
    setSeekTo(null);
    return () => { keyRef.current = ''; };
  }, [key]);

  const play = async (seconds?: number) => {
    setSeekTo(seconds === undefined ? null : { seconds });
    if (!recording || url || audioState === 'loading') return;
    setAudioState('loading');
    const blob = await loadRecordingAudio(recording, onGetVoiceRecording, driveAudio).catch(error => {
      console.error('Failed to read voice recording:', error);
      return null;
    });
    if (keyRef.current !== key) return;
    setAudioState(blob ? 'idle' : 'failed');
    if (blob) setUrl(URL.createObjectURL(blob));
  };

  useEffect(() => {
    if (jump && jump.key === key && hasAudio) void play(jump.seconds);
  }, [jump]);

  // The buttons reach a little beyond what's drawn, for a thumb.
  const tab = (isActive: boolean) => `px-3.5 h-7 max-md:h-9 max-md:px-3 max-md:relative max-md:before:absolute max-md:before:-inset-y-1.5 max-md:before:inset-x-0 text-[13px] max-md:text-sm font-medium whitespace-nowrap rounded-full transition-colors duration-150 ease-apple ${
    isActive ? `bg-elevated shadow-apple-xs ${isPhone ? 'text-accent' : 'text-text-main'}` : 'text-text-secondary hover:text-text-main'
  }`;

  return (
    <div className={`h-full w-full flex flex-col ${isBarShown ? 'has-recording-bar' : ''}`}>
      {meta}
      {isBarShown && (
        <div className={`recording-bar flex-shrink-0 flex items-center justify-between gap-1 md:gap-3 px-2.5 md:px-3 h-12 md:h-11 bg-primary border-b border-border-color/70 ${isBarHidden ? 'is-hidden' : ''}`} inert={isBarHidden}>
          <div className="flex p-0.5 rounded-full bg-secondary" role="tablist" aria-label={t(isPhone ? 'header.views' : 'noteRecording.tabs')}>
            <button type="button" role="tab" aria-selected={!isMindMap && !isTranscriptShown} className={tab(!isMindMap && !isTranscriptShown)} onClick={() => { onTranscriptOpenChange(false); phoneBar?.onMindMapChange(false); }}>{t('noteRecording.note')}</button>
            {recording && <button type="button" role="tab" aria-selected={isTranscriptShown} className={tab(isTranscriptShown)} onClick={() => { onTranscriptOpenChange(true); phoneBar?.onMindMapChange(false); }}>{t('noteRecording.transcript')}</button>}
            {phoneBar && <button type="button" role="tab" aria-selected={isMindMap} className={tab(isMindMap)} onClick={() => phoneBar.onMindMapChange(true)}>{t('header.viewMindMap')}</button>}
          </div>
          {audioState === 'failed' && <span className="text-xs text-amber-600 dark:text-amber-400 truncate" role="alert">{t('noteRecording.audioFailed')}</span>}
          <div className="flex-shrink-0 flex items-center">
          {hasAudio && !url && !isMindMap && (
            <button
              type="button"
              disabled={audioState === 'loading'}
              onClick={() => { void play(); }}
              aria-label={isPhone ? t('noteRecording.play') : undefined}
              className="flex-shrink-0 inline-flex items-center justify-center gap-1.5 px-3 h-8 max-md:h-11 max-md:min-w-[40px] rounded-full text-[13px] font-medium text-accent hover:bg-secondary disabled:opacity-50"
            >
              <Icon name="circle-play" size={16} />
              {!isPlayShort && <span className="max-[359px]:hidden">{audioState === 'loading' ? t('common.loading') : t('noteRecording.play')}</span>}
            </button>
          )}
          {phoneBar && !isTranscriptShown && (
            <button type="button" onClick={phoneBar.onEdit} className="h-11 px-2.5 text-[15px] font-semibold text-accent">{t('header.startEditing')}</button>
          )}
          </div>
        </div>
      )}
      <div className="flex-1 min-h-0 relative">
        {/* Stays in place underneath, so the note keeps its scroll position. */}
        <div className="h-full w-full" inert={isTranscriptShown}>{children}</div>
        {recording && isTranscriptShown && (
          <Transcript
            key={key}
            recording={recording}
            onGetVoiceRecording={onGetVoiceRecording}
            playTime={url ? playTime : null}
            onPlayFrom={hasAudio ? seconds => { void play(seconds); } : undefined}
          />
        )}
      </div>
      {url && (
        <div className="recording-dock flex-shrink-0 border-t border-border-color/70 bg-secondary">
          <div className="max-w-3xl mx-auto px-4 pt-1 pb-2 md:py-1.5">
            <AudioPlayer src={url} seekTo={seekTo} onTimeChange={setPlayTime} onClose={() => setUrl(null)} />
          </div>
        </div>
      )}
    </div>
  );
};

const TranscriptRow = React.memo<{
  line: TranscriptLine;
  isCurrent: boolean;
  onPlayFrom?: (seconds: number) => void;
}>(({ line, isCurrent, onPlayFrom }) => {
  const { t } = useTranslation();
  return (
    <div
      aria-current={isCurrent || undefined}
      className={`flex gap-3 py-1 px-2.5 -mx-2.5 rounded-lg transition-colors duration-200 ease-apple [content-visibility:auto] [contain-intrinsic-size:auto_2rem] ${isCurrent ? 'bg-accent/10' : ''}`}
    >
      {line.seconds !== null && (onPlayFrom ? (
        <button type="button" onClick={() => onPlayFrom(line.seconds!)} title={t('noteRecording.playFrom')} className="w-14 flex-shrink-0 self-start text-left text-xs leading-[1.6rem] tabular-nums text-accent hover:underline">
          {formatTimestamp(line.seconds)}
        </button>
      ) : (
        <span className="w-14 flex-shrink-0 text-xs leading-[1.6rem] tabular-nums text-text-secondary">{formatTimestamp(line.seconds)}</span>
      ))}
      <p className="min-w-0 [overflow-wrap:anywhere]">{line.text}</p>
    </div>
  );
});

// A jump in the recording rather than playing on (up to 2×, ~4 updates a second).
const JUMP_SECONDS = 5;

const Transcript: React.FC<{
  recording: VoiceRecordingSummary;
  onGetVoiceRecording: NoteRecordingProps['onGetVoiceRecording'];
  // Where the recording is; null when it isn't open.
  playTime: number | null;
  onPlayFrom?: (seconds: number) => void;
}> = ({ recording, onGetVoiceRecording, playTime, onPlayFrom }) => {
  const { t } = useTranslation();
  const [text, setText] = useState<string | null>(null);
  const [lines, setLines] = useState<TranscriptLine[]>([]);
  const [isCopied, setIsCopied] = useState(false);
  const { noteId } = recording;

  useEffect(() => {
    let isCurrent = true;
    onGetVoiceRecording(noteId).catch(() => undefined).then(stored => {
      if (!isCurrent) return;
      const transcript = stored?.timestampedTranscript || stored?.transcript || '';
      setText(transcript);
      setLines(transcriptLines(transcript));
    });
    return () => { isCurrent = false; };
  }, [noteId, onGetVoiceRecording]);

  // The line being spoken stays in view, until the reader scrolls elsewhere.
  const scrollRef = useRef<HTMLDivElement>(null);
  const rowsRef = useRef<HTMLDivElement>(null);
  const [isFollowing, setIsFollowing] = useState(true);
  const current = useMemo(
    () => (playTime === null ? -1 : lines.findLastIndex(line => line.seconds !== null && line.seconds <= playTime)),
    [lines, playTime],
  );
  const lastTimeRef = useRef(playTime);
  useEffect(() => {
    const last = lastTimeRef.current;
    lastTimeRef.current = playTime;
    if (last === null || playTime === null || Math.abs(playTime - last) > JUMP_SECONDS) setIsFollowing(true);
  }, [playTime]);
  useEffect(() => {
    if (!isFollowing || current < 0) return;
    const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    rowsRef.current?.children[current]?.scrollIntoView({ block: 'center', behavior: smooth ? 'smooth' : 'auto' });
  }, [current, isFollowing]);
  const stopFollowing = () => { if (current >= 0) setIsFollowing(false); };

  const onPlayFromRef = useRef(onPlayFrom);
  useEffect(() => { onPlayFromRef.current = onPlayFrom; });
  const playFrom = useCallback((seconds: number) => {
    setIsFollowing(true);
    onPlayFromRef.current?.(seconds);
  }, []);

  const copy = useCallback(() => {
    navigator.clipboard.writeText(text ?? '').then(() => {
      setIsCopied(true);
      setTimeout(() => setIsCopied(false), 2000);
    }).catch(error => console.error('Failed to copy text: ', error));
  }, [text]);

  return (
    <>
      <div
        ref={scrollRef}
        className="note-scroll absolute inset-0 z-10 overflow-y-auto bg-primary"
        onWheel={stopFollowing}
        onTouchMove={stopFollowing}
        // The scroll bar itself.
        onPointerDown={event => { if (event.target === scrollRef.current) stopFollowing(); }}
        onKeyDown={event => { if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End'].includes(event.key)) stopFollowing(); }}
      >
        <div className="note-column">
          {text === null && <p className="text-sm text-text-secondary">{t('common.loading')}</p>}
          {text === '' && <p className="text-sm text-text-secondary">{t('noteRecording.noTranscript')}</p>}
          {text && (
            <>
              <button type="button" onClick={copy} className="mb-3 inline-flex items-center gap-1.5 text-xs text-text-secondary hover:text-text-main">
                {isCopied ? <CheckIcon className="w-3.5 h-3.5" /> : <CopyIcon className="w-3.5 h-3.5" />}
                {isCopied ? t('noteRecording.copied') : t('noteRecording.copy')}
              </button>
              <div ref={rowsRef} className="text-[15px] leading-relaxed text-text-main" data-transcript>
                {lines.map((line, index) => (
                  <TranscriptRow key={index} line={line} isCurrent={index === current} onPlayFrom={onPlayFrom && playFrom} />
                ))}
              </div>
            </>
          )}
        </div>
      </div>
      {!isFollowing && current >= 0 && (
        <button
          type="button"
          onClick={() => setIsFollowing(true)}
          className="glass-surface-solid absolute bottom-4 left-1/2 -translate-x-1/2 z-20 px-4 h-9 rounded-full border border-border-color/70 shadow-apple-md text-[13px] font-medium text-accent whitespace-nowrap"
        >
          {t('noteRecording.backToPlaying')}
        </button>
      )}
    </>
  );
};

export default NoteRecording;
