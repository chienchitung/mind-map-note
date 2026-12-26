import type { DriveAudioControls } from '../hooks/useDriveAudio';
import type { StoredVoiceRecording, VoiceRecordingSummary } from '../services/voiceRecordingStorage';

// A stored recording's segments are read as a single file; concatenated
// only when there's more than one, since these are always plain audio.
export const audioBlob = (recording: StoredVoiceRecording): Blob => (
  recording.segments.length === 1
    ? recording.segments[0]
    : new Blob(recording.segments, { type: recording.segments[0]?.type || 'audio/webm' })
);

// From this browser if it's here, otherwise from Google Drive.
export const loadRecordingAudio = async (
  recording: VoiceRecordingSummary,
  getRecording: (noteId: string) => Promise<StoredVoiceRecording | undefined>,
  driveAudio: DriveAudioControls,
): Promise<Blob | null | undefined> => {
  const stored = recording.hasAudio ? await getRecording(recording.noteId) : undefined;
  return stored?.segments.length ? audioBlob(stored) : driveAudio.getAudio(recording);
};
