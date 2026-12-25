import React, { useEffect, useState } from 'react';
import type { DriveAudioControls } from '../hooks/useDriveAudio';
import AudioPlayer from './AudioPlayer';
import { ExportIcon, TrashIcon, ChatbotIcon } from './icons';
import type { StoredVoiceRecording, VoiceRecordingSummary } from '../services/voiceRecordingStorage';
import { extensionForMimeType } from '../services/groqTranscriptionService';
import { downloadBlob, sanitizeFilename } from '../utils/downloadBlob';
import { useTranslation } from '../contexts/LanguageContext';

interface VoiceRecordingsPanelProps {
  // null while the initial storage read is still in flight.
  voiceRecordingsBytes: number | null;
  // null while the initial storage read is still in flight.
  voiceRecordings: VoiceRecordingSummary[] | null;
  driveAudio: DriveAudioControls;
  // The full record (audio and whole transcript), read only for a download.
  onGetVoiceRecording: (noteId: string) => Promise<StoredVoiceRecording | undefined>;
  onDeleteVoiceRecording: (noteId: string) => Promise<void>;
  // Writes a new note from this recording's saved transcript.
  onRegenerateVoiceNote: (noteId: string) => void;
  onClearVoiceRecordings: () => void;
  // A stored recording's note may since have been deleted or renamed —
  // undefined means "no longer exists".
  getNoteTitle: (noteId: string) => string | undefined;
  onSelectNote: (noteId: string) => void;
}

const formatMB = (bytes: number): string => `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

// A stored recording's segments are read as a single file — same
// "concatenate only when there's more than one" approach used elsewhere,
// since these are always plain audio (video is never persisted here).
// Uses the note's own display name (as shown in the sidebar) as the
// filename when it's still known; falls back to the old noteId-based name
// for a recording whose note has since been deleted/is otherwise unnamed.
const audioBlob = (recording: StoredVoiceRecording): Blob => (
  recording.segments.length === 1
    ? recording.segments[0]
    : new Blob(recording.segments, { type: recording.segments[0]?.type || 'audio/webm' })
);
const downloadAudio = (blob: Blob, noteId: string, noteTitle: string | undefined) => {
  const baseName = sanitizeFilename(noteTitle || `voice-note-${noteId}`);
  downloadBlob(blob, `${baseName}.${extensionForMimeType(blob.type)}`);
};

// Prefers the `[MM:SS] text` timestamped format; recordings saved before
// that field existed fall back to the plain transcript.
const downloadTranscript = (recording: StoredVoiceRecording, noteTitle: string | undefined) => {
  const content = recording.timestampedTranscript || recording.transcript;
  const baseName = sanitizeFilename(noteTitle || `voice-note-${recording.noteId}`);
  downloadBlob(new Blob([content], { type: 'text/plain;charset=utf-8' }), `${baseName}-transcript.txt`);
};

// Browsable list of everything saved by useVoiceRecordingsStorage — lives in
// the Sidebar (not Settings) because it's content to browse through, not
// configuration, and can grow long enough that it needs its own scrollable
// tab rather than being squeezed into a small centered dialog.
const VoiceRecordingsPanel: React.FC<VoiceRecordingsPanelProps> = ({
  voiceRecordingsBytes,
  voiceRecordings: recordings,
  driveAudio,
  onGetVoiceRecording,
  onDeleteVoiceRecording,
  onRegenerateVoiceNote,
  onClearVoiceRecordings,
  getNoteTitle,
  onSelectNote,
}) => {
  const { t } = useTranslation();

  const handleDelete = async (noteId: string) => {
    if (!confirm(isLinked ? t('drive.deleteConfirm') : t('voiceRecordings.deleteConfirm'))) return;
    await onDeleteVoiceRecording(noteId);
  };

  const handleClearAll = () => {
    if (!confirm(isLinked ? t('drive.clearAllConfirm') : t('voiceRecordings.clearAllConfirm'))) return;
    onClearVoiceRecordings();
  };

  // Loads Google's script ahead of the click that needs it.
  const needsGoogle = driveAudio.status !== 'ready' && driveAudio.status !== 'working';
  const { prepare } = driveAudio;
  useEffect(() => { if (needsGoogle) prepare().catch(() => { /* tried again on the click */ }); }, [needsGoogle, prepare]);

  const [player, setPlayer] = useState<{ noteId: string; url: string } | null>(null);
  useEffect(() => () => { if (player) URL.revokeObjectURL(player.url); }, [player]);
  const [loadingAudio, setLoadingAudio] = useState<string | null>(null);

  // From this browser if it's here, otherwise from Google Drive.
  const withAudio = async (recording: VoiceRecordingSummary, use: (blob: Blob) => void) => {
    setLoadingAudio(recording.noteId);
    try {
      const stored = recording.hasAudio ? await onGetVoiceRecording(recording.noteId) : undefined;
      const blob = stored?.segments.length ? audioBlob(stored) : await driveAudio.getAudio(recording);
      if (blob) use(blob);
    } catch (error) {
      console.error('Failed to read voice recording:', error);
    } finally {
      setLoadingAudio(null);
    }
  };

  const driveText = {
    undecided: t('drive.stateBrowser'),
    browser: t('drive.stateBrowser'),
    reconnect: t('drive.stateReconnect', { email: driveAudio.email }),
    ready: t('drive.stateReady', { email: driveAudio.email }),
    working: t('drive.stateWorking', { email: driveAudio.email }),
    error: t('drive.stateError', { email: driveAudio.email }),
  }[driveAudio.status];
  const isLinked = driveAudio.status !== 'undecided' && driveAudio.status !== 'browser';

  const handleDownload = async (
    noteId: string,
    title: string | undefined,
    download: (recording: StoredVoiceRecording, noteTitle: string | undefined) => void,
  ) => {
    try {
      const recording = await onGetVoiceRecording(noteId);
      if (recording) download(recording, title);
    } catch (error) {
      console.error('Failed to read voice recording:', error);
    }
  };

  return (
    <div className="h-full bg-primary text-text-secondary text-sm flex flex-col">
      <div className="flex-grow overflow-y-auto px-2.5 pt-2 pb-2">
        <div className="flex items-center justify-between gap-3 px-1 py-2 mb-2">
          <span className="text-xs">{t('voiceRecordings.storageUsed')}</span>
          <span className="text-xs font-medium text-text-main tabular-nums">
            {voiceRecordingsBytes === null ? t('common.loading') : formatMB(voiceRecordingsBytes)}
          </span>
        </div>

        <div className="px-3 py-2.5 mb-3 rounded-xl border border-border-color text-xs leading-relaxed" data-drive-status={driveAudio.status}>
          <p>{driveText}</p>
          {driveAudio.error && <p className="mt-1 text-amber-600 dark:text-amber-400" role="alert">{t(`drive.error.${driveAudio.error}`)}</p>}
          <div className="flex flex-wrap gap-x-3 gap-y-1 mt-1.5">
            {needsGoogle && (
              <button type="button" className="text-accent font-medium hover:underline" onClick={() => { void (driveAudio.status === 'error' ? driveAudio.sync() : driveAudio.connect()); }}>
                {driveAudio.status === 'error' ? t('drive.retry') : isLinked ? t('drive.reconnect') : t('drive.connect')}
              </button>
            )}
            {isLinked && (
              <button type="button" className="hover:underline" onClick={() => { if (confirm(t('drive.disconnectConfirm'))) void driveAudio.keepInBrowser(); }}>
                {t('drive.disconnect')}
              </button>
            )}
          </div>
        </div>

        {recordings === null ? (
          <p className="text-xs text-text-secondary px-1">{t('common.loading')}</p>
        ) : recordings.length === 0 ? (
          <p className="text-xs text-text-secondary px-1 leading-relaxed">
            {t('voiceRecordings.empty')}
          </p>
        ) : (
          <div className="space-y-2">
            {recordings.map(rec => {
              const title = getNoteTitle(rec.noteId);
              const inDrive = driveAudio.isSaved(rec);
              return (
                // content-visibility skips laying out cards scrolled out of
                // view, so a long list opens as fast as a short one.
                <div key={rec.noteId} className="p-3 bg-secondary rounded-xl [content-visibility:auto] [contain-intrinsic-size:auto_120px]">
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <button
                      type="button"
                      onClick={() => title && onSelectNote(rec.noteId)}
                      disabled={!title}
                      className="text-sm font-medium text-text-main truncate text-left hover:underline disabled:no-underline disabled:cursor-default"
                      title={title ? t('voiceRecordings.goToNote') : undefined}
                    >
                      {title ?? t('voiceRecordings.noteDeleted')}
                    </button>
                    <span className="text-xs text-text-secondary flex-shrink-0 tabular-nums">{formatMB(rec.totalBytes)}</span>
                  </div>
                  {rec.transcriptPreview && (
                    <p className="text-xs text-text-secondary line-clamp-3 mb-2 leading-relaxed">{rec.transcriptPreview}</p>
                  )}
                  {(rec.hasAudio || inDrive) && (
                    <p className="text-xs text-text-secondary mb-2">
                      {inDrive ? t('drive.inDrive') : t('drive.inBrowser')}
                    </p>
                  )}
                  {player?.noteId === rec.noteId && (
                    <AudioPlayer key={player.url} src={player.url} />
                  )}
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                    {(rec.hasAudio || inDrive) && player?.noteId !== rec.noteId && (
                      <button
                        type="button"
                        disabled={loadingAudio !== null}
                        onClick={() => withAudio(rec, blob => setPlayer({ noteId: rec.noteId, url: URL.createObjectURL(blob) }))}
                        className="inline-flex items-center gap-1 text-xs text-accent hover:underline disabled:opacity-50"
                      >
                        <span aria-hidden="true">▶</span>
                        {loadingAudio === rec.noteId ? t('common.loading') : t('voiceRecordings.play')}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onRegenerateVoiceNote(rec.noteId)}
                      title={t('voiceRecordings.regenerateTitle')}
                      className="inline-flex items-center gap-1 text-xs text-accent hover:underline"
                    >
                      <ChatbotIcon className="w-3.5 h-3.5" />
                      {t('voiceRecordings.regenerate')}
                    </button>
                    {(rec.hasAudio || inDrive) && (
                      <button
                        type="button"
                        disabled={loadingAudio !== null}
                        onClick={() => withAudio(rec, blob => downloadAudio(blob, rec.noteId, title))}
                        className="inline-flex items-center gap-1 text-xs text-accent hover:underline"
                      >
                        <ExportIcon className="w-3.5 h-3.5" />
                        {t('voiceRecordings.downloadAudio')}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleDownload(rec.noteId, title, downloadTranscript)}
                      className="inline-flex items-center gap-1 text-xs text-accent hover:underline"
                    >
                      <ExportIcon className="w-3.5 h-3.5" />
                      {t('voiceRecordings.downloadTranscript')}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(rec.noteId)}
                      className="inline-flex items-center gap-1 text-xs text-red-500 hover:text-red-400"
                    >
                      <TrashIcon className="w-3.5 h-3.5" />
                      {t('voiceRecordings.delete')}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {recordings !== null && recordings.length > 0 && (
        <div className="flex-shrink-0 px-2.5 py-2 border-t border-border-color">
          <button
            type="button"
            onClick={handleClearAll}
            className="flex items-center gap-2 text-xs text-red-500 hover:text-red-400 transition-colors duration-150 ease-apple"
          >
            <TrashIcon className="w-3.5 h-3.5" />
            {t('voiceRecordings.clearAll')}
          </button>
        </div>
      )}
    </div>
  );
};

export default VoiceRecordingsPanel;
