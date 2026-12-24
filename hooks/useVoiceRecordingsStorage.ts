import { useCallback, useEffect, useState } from 'react';
import {
  saveVoiceRecording,
  deleteVoiceRecording,
  clearAllVoiceRecordings,
  getVoiceRecording,
  getVoiceRecordingSummaries,
  VoiceRecordingSummary,
} from '../services/voiceRecordingStorage';

export const useVoiceRecordingsStorage = () => {
  // Both null while the initial read is still in flight, distinguishing "not
  // loaded yet" from "nothing stored" for the UI. Read once at startup and
  // after every change, and kept here rather than in the recordings panel,
  // so switching to that sidebar tab shows the list at once instead of
  // reading every recording again each time.
  const [recordings, setRecordings] = useState<VoiceRecordingSummary[] | null>(null);
  const [totalBytes, setTotalBytes] = useState<number | null>(null);

  const refreshRecordings = useCallback(async () => {
    try {
      const summaries = await getVoiceRecordingSummaries();
      setRecordings(summaries);
      setTotalBytes(summaries.reduce((sum, recording) => sum + recording.totalBytes, 0));
    } catch (error) {
      console.error('Failed to read voice recordings:', error);
    }
  }, []);

  useEffect(() => { void refreshRecordings(); }, [refreshRecordings]);

  const saveRecording = useCallback(async (noteId: string, transcript: string, timestampedTranscript: string, segments: Blob[]) => {
    await saveVoiceRecording(noteId, transcript, timestampedTranscript, segments);
    void refreshRecordings();
  }, [refreshRecordings]);

  const deleteRecording = useCallback(async (noteId: string) => {
    await deleteVoiceRecording(noteId);
    void refreshRecordings();
  }, [refreshRecordings]);

  const clearAll = useCallback(async () => {
    await clearAllVoiceRecordings();
    void refreshRecordings();
  }, [refreshRecordings]);

  return { recordings, totalBytes, saveRecording, deleteRecording, clearAll, getRecording: getVoiceRecording, refreshRecordings };
};
