import React from 'react';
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

// A stored recording's segments are downloaded as a single file — same
// "concatenate only when there's more than one" approach used elsewhere,
// since these are always plain audio (video is never persisted here).
// Uses the note's own display name (as shown in the sidebar) as the
// filename when it's still known; falls back to the old noteId-based name
// for a recording whose note has since been deleted/is otherwise unnamed.
const downloadStoredAudio = (recording: StoredVoiceRecording, noteTitle: string | undefined) => {
  const mimeType = recording.segments[0]?.type || 'audio/webm';
  const blob = recording.segments.length === 1
    ? recording.segments[0]
    : new Blob(recording.segments, { type: mimeType });
  const baseName = sanitizeFilename(noteTitle || `voice-note-${recording.noteId}`);
  downloadBlob(blob, `${baseName}.${extensionForMimeType(mimeType)}`);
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
  onGetVoiceRecording,
  onDeleteVoiceRecording,
  onRegenerateVoiceNote,
  onClearVoiceRecordings,
  getNoteTitle,
  onSelectNote,
}) => {
  const { t } = useTranslation();

  const handleDelete = async (noteId: string) => {
    if (!confirm(t('voiceRecordings.deleteConfirm'))) return;
    await onDeleteVoiceRecording(noteId);
  };

  const handleClearAll = () => {
    if (!confirm(t('voiceRecordings.clearAllConfirm'))) return;
    onClearVoiceRecordings();
  };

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
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                    <button
                      type="button"
                      onClick={() => onRegenerateVoiceNote(rec.noteId)}
                      title={t('voiceRecordings.regenerateTitle')}
                      className="inline-flex items-center gap-1 text-xs text-accent hover:underline"
                    >
                      <ChatbotIcon className="w-3.5 h-3.5" />
                      {t('voiceRecordings.regenerate')}
                    </button>
                    {rec.hasAudio && (
                      <button
                        type="button"
                        onClick={() => handleDownload(rec.noteId, title, downloadStoredAudio)}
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
