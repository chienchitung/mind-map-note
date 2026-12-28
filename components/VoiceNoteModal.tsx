import React, { useEffect, useRef, useState } from 'react';
import { XIcon, MicIcon, StopCircleIcon, WarningIcon, UploadIcon, ExportIcon } from './icons';
import SoundWave from './SoundWave';
import Spinner from './Spinner';
import ImportQueueView from './ImportQueueView';
import type { ImportQueue } from '../hooks/useImportQueue';
import { TRANSCRIPT_ACCEPT } from '../utils/transcriptFile';
import { isTouchDevice, type VoiceNoteState, type useVoiceNotePipeline } from '../hooks/useVoiceNotePipeline';
import { formatLength } from '../utils/formatLength';
import { useTranslation } from '../contexts/LanguageContext';

type VoiceNoteActions = ReturnType<typeof useVoiceNotePipeline>['actions'];

interface VoiceNoteModalProps {
  isOpen: boolean;
  // Always just hides the modal — it never cancels an active recording or
  // in-flight transcription/generation, which keeps running in the
  // background via the hook that owns this state (see useVoiceNotePipeline
  // in App.tsx). Use the in-modal "cancel" action to actually abort.
  onClose: () => void;
  state: VoiceNoteState;
  actions: VoiceNoteActions;
  // The persisted microphone pin (a deviceId, or '' for "system default") —
  // see actions.setMicrophoneDeviceId and startRecording in
  // useVoiceNotePipeline.ts.
  microphoneDeviceId: string;
  queue: ImportQueue;
  // Recordings, videos and transcripts: one opens its note when done,
  // several go through the queue.
  onImportFiles: (files: File[]) => void;
  onImportText: (text: string) => void;
  // Without a Groq key only transcripts can be used.
  canTranscribe: boolean;
  onOpenSettings: () => void;
  onOpenNote: (noteId: string) => void;
}

const formatDuration = (totalSeconds: number): string => {
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60).toString().padStart(2, '0');
  const s = Math.floor(totalSeconds % 60).toString().padStart(2, '0');
  return h > 0 ? `${h}:${m}:${s}` : `${m}:${s}`;
};

// getDisplayMedia (tab/window/screen sharing) has inconsistent support
// outside Chromium browsers — detected once here so the checkbox that
// depends on it can be disabled with an explanation instead of silently
// doing nothing when clicked.
const isDisplayCaptureSupported = typeof navigator !== 'undefined' && typeof navigator.mediaDevices?.getDisplayMedia === 'function';

const ProgressBar: React.FC<{ fraction: number }> = ({ fraction }) => (
  <div className="w-full h-1.5 bg-secondary rounded-full overflow-hidden">
    <div
      className="h-full bg-accent transition-[width] duration-200 ease-apple"
      style={{ width: `${Math.round(Math.min(1, Math.max(0, fraction)) * 100)}%` }}
    />
  </div>
);

const hasSegmentProgress = ({ processingPhase, totalSegments }: VoiceNoteState): boolean =>
  (processingPhase === 'transcribing' || processingPhase === 'capturing') && totalSegments > 1;

const progressLabel = (state: VoiceNoteState, t: ReturnType<typeof useTranslation>['t']): string => {
  const { processingPhase, totalSegments: total, completedSegments: completed, rateLimitRetrySeconds, generationRetrySeconds, hasVideo } = state;
  if (state.backendWakingUp) return t('voiceNote.backendWakingUp');
  if (generationRetrySeconds !== null) return t('voiceNote.generationRetry', { time: formatDuration(generationRetrySeconds) });
  if (rateLimitRetrySeconds !== null) {
    const time = formatDuration(rateLimitRetrySeconds);
    return total > 1 ? t('voiceNote.rateLimitMultiSegment', { time, completed, total }) : t('voiceNote.rateLimitSingle', { time });
  }
  switch (processingPhase) {
    case 'proofreading': return t('voiceNote.proofreadingLabel');
    case 'capturing': return total > 0 ? t('voiceNote.capturingScreenshotsProgress', { completed, total }) : t('voiceNote.capturingScreenshots');
    case 'normalizing': return hasVideo ? t('voiceNote.extractingAudio') : t('voiceNote.normalizingAudio');
    case 'uploading': return t('voiceNote.uploadingAudio');
    case 'transcribing': return hasSegmentProgress(state) ? t('voiceNote.transcribingSegments', { completed, total }) : t('voiceNote.transcribing');
    default: return t('voiceNote.generatingLabel');
  }
};

const VoiceNoteModal: React.FC<VoiceNoteModalProps> = ({ isOpen, onClose, state, actions, microphoneDeviceId, queue, onImportFiles, onImportText, canTranscribe, onOpenSettings, onOpenNote }) => {
  const { t } = useTranslation();
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [captureTabAudio, setCaptureTabAudio] = useState(false);
  const [captureVideo, setCaptureVideo] = useState(false);
  const [showDiscardConfirm, setShowDiscardConfirm] = useState(false);
  const [microphoneOptions, setMicrophoneOptions] = useState<MediaDeviceInfo[]>([]);
  const [pastedText, setPastedText] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const { stage } = state;
  useEffect(() => { setShowDiscardConfirm(false); }, [stage]);

  // Lists available microphones for the dropdown below. Labels are only
  // populated once mic permission has been granted at least once (a browser
  // privacy restriction) — before that, options fall back to a generic
  // "Microphone N" label rather than blocking the picker entirely. Refreshes
  // on devicechange so plugging/unplugging a mic while this panel is open is
  // reflected without having to reopen the modal.
  useEffect(() => {
    if (!isOpen || typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) return;
    let cancelled = false;
    const refreshDevices = () => {
      navigator.mediaDevices.enumerateDevices()
        .then(devices => { if (!cancelled) setMicrophoneOptions(devices.filter(device => device.kind === 'audioinput')); })
        .catch(error => console.warn('Could not list audio input devices:', error));
    };
    refreshDevices();
    navigator.mediaDevices.addEventListener('devicechange', refreshDevices);
    return () => {
      cancelled = true;
      navigator.mediaDevices.removeEventListener('devicechange', refreshDevices);
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const {
    inputMode, elapsedSeconds, processingElapsedSeconds, totalSegments, completedSegments,
    errorMessage,
    microphoneStatus, missedSeconds, hasVideo, canDownload, previewUrl, awaitingVideoReview,
  } = state;
  const isBusy = stage === 'recording' || stage === 'processing';
  const kind = hasVideo ? t('voiceNote.kindVideo') : t('voiceNote.kindAudio');
  const downloadKindLabel = hasVideo ? t('voiceNote.downloadVideoKind') : t('voiceNote.downloadAudioKind');

  const DownloadButton: React.FC<{ onClick: () => void }> = ({ onClick }) => (
    <button
      onClick={onClick}
      className="mt-4 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-full text-text-secondary hover:bg-secondary hover:text-text-main transition-all duration-150 ease-apple active:scale-95"
    >
      <ExportIcon className="w-3.5 h-3.5" />
      {t('voiceNote.downloadKind', { kind: downloadKindLabel })}
    </button>
  );

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = ''; // allow re-selecting the same file next time
    if (files.length > 0) onImportFiles(files);
  };

  const handleFileDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDraggingFile(false);
    const files = Array.from(e.dataTransfer.files);
    if (files.length > 0) onImportFiles(files);
  };

  const renderDiscardConfirm = (label: string) => (
    <div className="flex flex-col items-center gap-2 mt-5">
      <p className="text-xs text-text-secondary">{label}</p>
      <div className="flex items-center gap-2">
        <button
          onClick={() => setShowDiscardConfirm(false)}
          className="px-3 py-1.5 text-xs font-medium rounded-full text-text-secondary hover:bg-secondary transition-all duration-150 ease-apple active:scale-95"
        >
          {t('voiceNote.keep')}
        </button>
        <button
          onClick={() => { setShowDiscardConfirm(false); actions.cancel(); }}
          className="px-3 py-1.5 text-xs font-medium rounded-full bg-red-500 text-white hover:opacity-90 transition-all duration-150 ease-apple active:scale-95"
        >
          {t('voiceNote.confirmDiscard')}
        </button>
      </div>
    </div>
  );

  const renderBody = () => {
    switch (stage) {
      case 'idle':
        return (
          <div className="flex flex-col items-center text-center py-4">
            <div className="flex rounded-full bg-secondary p-1 mb-6" role="tablist" aria-label={t('voiceNote.sourceTabs')}>
              <button
                role="tab"
                aria-selected={inputMode === 'record'}
                onClick={() => actions.setInputMode('record')}
                className={`px-4 py-1.5 text-sm font-medium rounded-full transition-all duration-150 ease-apple ${
                  inputMode === 'record' ? 'bg-accent text-white shadow-apple-xs' : 'text-text-secondary hover:text-text-main'
                }`}
              >
                {t('voiceNote.tabRecord')}
              </button>
              <button
                role="tab"
                aria-selected={inputMode === 'upload'}
                onClick={() => actions.setInputMode('upload')}
                className={`px-4 py-1.5 text-sm font-medium rounded-full transition-all duration-150 ease-apple ${
                  inputMode === 'upload' ? 'bg-accent text-white shadow-apple-xs' : 'text-text-secondary hover:text-text-main'
                }`}
              >
                {t('voiceNote.tabUpload')}
              </button>
            </div>

            {inputMode === 'record' && !canTranscribe ? (
              <>
                <p className="text-sm text-text-secondary mb-4 leading-relaxed">{t('voiceNote.needsGroqKey')}</p>
                <button onClick={onOpenSettings} className="px-4 py-2 text-sm font-medium rounded-full bg-accent text-white hover:opacity-90">{t('voiceNote.openSettings')}</button>
              </>
            ) : inputMode === 'record' ? (
              <>
                <p className="text-sm text-text-secondary mb-4 leading-relaxed">
                  {t('voiceNote.recordDescription')}
                </p>
                <div className="w-full mb-4 text-left">
                  <label className="block text-xs font-medium text-text-main mb-1">{t('voiceNote.microphoneSource')}</label>
                  <select
                    value={microphoneDeviceId}
                    onChange={(e) => actions.setMicrophoneDeviceId(e.target.value)}
                    className="w-full text-xs rounded-lg border border-border-color bg-secondary px-2.5 py-1.5 text-text-main focus:outline-none focus:ring-1 focus:ring-accent"
                  >
                    <option value="">{t('voiceNote.microphoneSystemDefault')}</option>
                    {microphoneOptions.map((device, index) => (
                      <option key={device.deviceId || index} value={device.deviceId}>
                        {device.label || t('voiceNote.microphoneUnnamed', { index: index + 1 })}
                      </option>
                    ))}
                  </select>
                  <p className="text-[11px] text-text-secondary/70 mt-1 leading-relaxed">{t('voiceNote.microphoneSourceHint')}</p>
                </div>
                <div className="w-full mb-4 text-left">
                  <label className="flex items-start gap-2 text-xs text-text-secondary leading-relaxed">
                    <input
                      type="checkbox"
                      className="mt-0.5 flex-shrink-0"
                      checked={captureTabAudio}
                      disabled={!isDisplayCaptureSupported}
                      onChange={(e) => {
                        setCaptureTabAudio(e.target.checked);
                        if (!e.target.checked) setCaptureVideo(false);
                      }}
                    />
                    <span>{t('voiceNote.captureTabAudio')}</span>
                  </label>
                  {!isDisplayCaptureSupported && (
                    <p className="text-[11px] text-text-secondary/70 mt-0.5 pl-5">{t('voiceNote.captureTabAudioUnsupported')}</p>
                  )}
                  {captureTabAudio && isDisplayCaptureSupported && (
                    <label className="flex items-start gap-2 text-xs text-text-secondary leading-relaxed mt-2">
                      <input type="checkbox" className="mt-0.5 flex-shrink-0" checked={captureVideo} onChange={(e) => setCaptureVideo(e.target.checked)} />
                      <span>{t('voiceNote.captureVideo')}</span>
                    </label>
                  )}
                </div>
                <button
                  onClick={() => actions.startRecording({ captureTabAudio, captureVideo })}
                  className="w-16 h-16 rounded-full bg-accent text-white flex items-center justify-center shadow-apple-md hover:opacity-90 active:scale-95 transition-all duration-150 ease-apple"
                  title={t('voiceNote.startRecording')}
                  aria-label={t('voiceNote.startRecording')}
                >
                  <MicIcon className="w-7 h-7" />
                </button>
              </>
            ) : (
              <>
                <p className="text-sm text-text-secondary mb-4 leading-relaxed">
                  {t('voiceNote.uploadDescription')}
                </p>
                <div
                  onClick={() => fileInputRef.current?.click()}
                  onDragOver={(e) => { e.preventDefault(); setIsDraggingFile(true); }}
                  onDragLeave={() => setIsDraggingFile(false)}
                  onDrop={handleFileDrop}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInputRef.current?.click(); } }}
                  className={`w-full border-2 border-dashed rounded-2xl py-8 px-4 cursor-pointer transition-colors duration-150 ease-apple ${
                    isDraggingFile
                      ? 'border-accent bg-[color-mix(in_srgb,var(--color-accent)_8%,transparent)]'
                      : 'border-border-color hover:border-[color-mix(in_srgb,var(--color-accent)_50%,transparent)] hover:bg-[color-mix(in_srgb,var(--color-accent)_8%,transparent)]'
                  }`}
                >
                  <UploadIcon className="w-6 h-6 mx-auto mb-2 text-text-secondary" />
                  <p className="text-sm text-text-main font-medium">{t('voiceNote.dropzoneTitle')}</p>
                  <p className="text-xs text-text-secondary mt-1">{t('voiceNote.dropzoneHint')}</p>
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept={`audio/*,video/*,${TRANSCRIPT_ACCEPT}`}
                  multiple
                  className="hidden"
                  onChange={handleFileInputChange}
                  aria-label={t('voiceNote.selectFile')}
                />
                {pastedText === null ? (
                  <button onClick={() => setPastedText('')} className="mt-4 text-sm text-accent hover:underline">{t('import.paste')}</button>
                ) : (
                  <div className="w-full mt-4">
                    <textarea
                      autoFocus
                      value={pastedText}
                      onChange={(e) => setPastedText(e.target.value)}
                      placeholder={t('import.pastePlaceholder')}
                      aria-label={t('import.paste')}
                      rows={5}
                      className="w-full text-sm rounded-xl border border-border-color bg-secondary px-3 py-2 text-text-main resize-none focus:outline-none focus:ring-1 focus:ring-accent"
                    />
                    <button
                      disabled={!pastedText.trim()}
                      onClick={() => onImportText(pastedText)}
                      className="mt-2 px-4 py-2 text-sm font-medium rounded-full bg-accent text-white hover:opacity-90 disabled:opacity-40"
                    >
                      {t('import.pasteSubmit')}
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        );
      case 'recording':
        return (
          <div className="flex flex-col items-center text-center py-4">
            <div className="flex items-center gap-2 mb-2">
              <span className="w-2.5 h-2.5 rounded-full bg-red-500 animate-pulse" />
              <span className="text-2xl font-semibold tabular-nums text-text-main">{formatDuration(elapsedSeconds)}</span>
            </div>
            <SoundWave readLevel={actions.readLevel} bars={40} className="w-[200px] h-8 mt-1 mb-2 text-red-500" silenceHint={t('voiceNote.noSound')} />
            {microphoneStatus === 'reconnecting' && (
              <p className="text-xs font-medium text-amber-600 dark:text-amber-400 mb-1">
                {t('voiceNote.microphoneReconnecting')}
              </p>
            )}
            {microphoneStatus === 'recovered' && (
              <p className="text-xs font-medium text-green-600 dark:text-green-400 mb-1">
                {t('voiceNote.microphoneRecovered')}
              </p>
            )}
            {missedSeconds > 0 && (
              <p className="text-xs font-medium text-amber-600 dark:text-amber-400 mb-1">
                {t('voiceNote.missed', { length: formatLength(t, missedSeconds) })}
              </p>
            )}
            {hasVideo && <p className="text-xs text-text-secondary mb-1">{t('voiceNote.recordingVideoHint')}</p>}
            {isTouchDevice() && <p className="text-xs text-text-secondary mb-1">{t('voiceNote.keepScreenOn')}</p>}
            <button
              onClick={() => actions.stopRecording()}
              className="w-16 h-16 rounded-full bg-red-500 text-white flex items-center justify-center shadow-apple-md hover:opacity-90 active:scale-95 transition-all duration-150 ease-apple mt-2"
              title={t('voiceNote.stopAndGenerate')}
              aria-label={t('voiceNote.stopAndGenerate')}
            >
              <StopCircleIcon className="w-7 h-7" />
            </button>
            {showDiscardConfirm ? (
              renderDiscardConfirm(t('voiceNote.discardRecordingConfirm', { kind }))
            ) : (
              <button
                onClick={() => setShowDiscardConfirm(true)}
                className="mt-5 text-xs text-text-secondary hover:text-text-main transition-colors duration-150 ease-apple"
              >
                {t('voiceNote.discardAndCancel')}
              </button>
            )}
          </div>
        );
      case 'processing': {
        if (awaitingVideoReview) {
          return (
            <div className="flex flex-col items-center text-center py-6">
              {previewUrl ? (
                <video src={previewUrl} controls className="w-full max-h-48 rounded-lg mb-4 bg-black" />
              ) : (
                <Spinner className="w-8 h-8 text-accent mb-4" />
              )}
              <p className="text-sm font-medium text-text-main mb-1">{t('voiceNote.recordingComplete')}</p>
              <p className="text-xs text-text-secondary leading-relaxed">
                {t('voiceNote.reviewVideoHint')}
              </p>
              <div className="flex items-center gap-2 mt-4">
                {canDownload && (
                  <button
                    onClick={() => actions.downloadRecording()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium rounded-full text-text-secondary hover:bg-secondary transition-all duration-150 ease-apple active:scale-95"
                  >
                    <ExportIcon className="w-4 h-4" />
                    {t('voiceNote.downloadVideo')}
                  </button>
                )}
                <button
                  onClick={() => actions.confirmVideoReviewed()}
                  className="px-4 py-2 text-sm font-medium rounded-full bg-accent text-white hover:opacity-90 transition-all duration-150 ease-apple active:scale-95"
                >
                  {t('voiceNote.continueGenerating')}
                </button>
              </div>
              {showDiscardConfirm ? (
                renderDiscardConfirm(t('voiceNote.discardRecordingConfirm', { kind: t('voiceNote.kindVideo') }))
              ) : (
                <button
                  onClick={() => setShowDiscardConfirm(true)}
                  className="mt-5 text-xs text-text-secondary hover:text-text-main transition-colors duration-150 ease-apple"
                >
                  {t('voiceNote.discardOnly')}
                </button>
              )}
            </div>
          );
        }

        const showSegmentProgress = hasSegmentProgress(state);
        const segmentFraction = totalSegments > 0 ? completedSegments / totalSegments : 0;
        const label = progressLabel(state, t);

        return (
          <div className="flex flex-col items-center text-center py-6">
            {hasVideo && previewUrl && (
              <video src={previewUrl} controls className="w-full max-h-40 rounded-lg mb-4 bg-black" />
            )}
            {showSegmentProgress ? (
              <div className="w-full mb-4">
                <ProgressBar fraction={segmentFraction} />
              </div>
            ) : (
              <Spinner className="w-8 h-8 text-accent mb-4" />
            )}
            <p className="text-sm font-medium text-text-main mb-1">{label}</p>
            {microphoneStatus === 'failed' && (
              <p className="text-xs font-medium text-red-600 dark:text-red-400 mb-2">
                {t('voiceNote.microphoneDisconnected')}
              </p>
            )}
            <p className="text-xs text-text-secondary">
              {elapsedSeconds > 0 ? t('voiceNote.recordingLengthPrefix', { duration: formatDuration(elapsedSeconds) }) : ''}{t('voiceNote.pleaseWait')}
            </p>
            <p className="text-xs text-text-secondary tabular-nums mt-1">
              {t('voiceNote.processingElapsed', { duration: formatDuration(processingElapsedSeconds) })}
            </p>
            {canDownload && <DownloadButton onClick={() => actions.downloadRecording()} />}
            {showDiscardConfirm ? (
              renderDiscardConfirm(t('voiceNote.discardCancelRecordingConfirm', { kind }))
            ) : (
              <button
                onClick={() => setShowDiscardConfirm(true)}
                className="mt-5 text-xs text-text-secondary hover:text-text-main transition-colors duration-150 ease-apple"
              >
                {t('voiceNote.cancel')}
              </button>
            )}
          </div>
        );
      }
      case 'error':
        return (
          <div className="flex flex-col items-center text-center py-4">
            <div className="w-10 h-10 rounded-full bg-red-500/10 text-red-500 flex items-center justify-center mb-3">
              <WarningIcon className="w-5 h-5" />
            </div>
            <p className="text-sm text-text-main mb-2 leading-relaxed">{errorMessage}</p>
            {canDownload && <DownloadButton onClick={() => actions.downloadRecording()} />}
            <div className="flex items-center gap-2 mt-4">
              <button
                onClick={onClose}
                className="px-4 py-2 text-sm font-medium rounded-full text-text-secondary hover:bg-secondary transition-all duration-150 ease-apple active:scale-95"
              >
                {t('common.close')}
              </button>
              <button
                onClick={() => actions.retry()}
                className="px-4 py-2 text-sm font-medium rounded-full bg-accent text-white hover:opacity-90 transition-all duration-150 ease-apple active:scale-95"
              >
                {t('common.retry')}
              </button>
            </div>
          </div>
        );
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal-content"
        role="dialog"
        aria-modal="true"
        aria-labelledby="voice-note-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          onClick={onClose}
          className="absolute top-4 right-4 p-1.5 rounded-full text-text-secondary hover:bg-secondary hover:text-text-main transition-colors duration-150 ease-apple z-10"
          title={isBusy || queue.isRunning ? t('voiceNote.minimizeBackground') : t('common.close')}
          aria-label={isBusy || queue.isRunning ? t('voiceNote.minimize') : t('common.close')}
        >
          <XIcon className="w-5 h-5" />
        </button>

        <div className="modal-content-scroll">
        <div className="flex items-center gap-3 mb-2">
          <div className="w-10 h-10 rounded-full bg-accent/10 text-accent flex items-center justify-center flex-shrink-0">
            <MicIcon className="w-5 h-5" />
          </div>
          <h2 id="voice-note-modal-title" className="text-xl font-semibold text-text-main">{t('voiceNote.title')}</h2>
        </div>

        {(isBusy || queue.isRunning) && (
          <p className="text-xs text-text-secondary text-center -mt-1 mb-1">{t('voiceNote.canMinimizeHint')}</p>
        )}

        {/* A recording started while a finished list was still open comes first. */}
        {queue.items.length > 0 && (queue.isActive || stage === 'idle')
          ? <ImportQueueView queue={queue} progressLabel={progressLabel(state, t)} onOpenNote={onOpenNote} onDone={() => { queue.clear(); onClose(); }} />
          : renderBody()}
        </div>
      </div>
    </div>
  );
};

export default VoiceNoteModal;
