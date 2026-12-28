import { useCallback, useEffect, useRef } from 'react';
import { FileSystemTree } from '../types';
import {
    CloudUser, deleteCloudTranscripts, DeletedRecording, downloadTranscript, listCloudTranscripts, listDeletedRecordings,
    reportDeletedRecordings, uploadTranscript,
} from '../services/cloudSync';
import { isSavingStopped } from '../services/localData';
import { deleteVoiceRecording, getVoiceRecording, onVoiceRecordingsDeleted, putVoiceRecording, VoiceRecordingSummary } from '../services/voiceRecordingStorage';

// Recordings deleted on this device that the cloud hasn't been told about
// yet, so a sync never brings them back.
const DELETED_KEY = 'mind-map-deleted-transcripts';
const SYNC_DELAY_MS = 1500;

const readDeleted = (): DeletedRecording[] => {
    try {
        // Earlier versions kept only the note ids.
        return (JSON.parse(localStorage.getItem(DELETED_KEY) ?? '[]') as (DeletedRecording | string)[])
            .map(entry => (typeof entry === 'string' ? { noteId: entry, withNote: true } : entry));
    } catch {
        return [];
    }
};
const writeDeleted = (deleted: DeletedRecording[]) => {
    if (isSavingStopped()) return;
    try {
        if (deleted.length) localStorage.setItem(DELETED_KEY, JSON.stringify(deleted));
        else localStorage.removeItem(DELETED_KEY);
    } catch {
        // Storage full: at worst a deleted transcript comes back once.
    }
};

const reportDeleted = async (deleted: DeletedRecording[]) => {
    if (deleted.length === 0) return;
    await reportDeletedRecordings(deleted);
    // Any deleted meanwhile stay, for the next time.
    writeDeleted(readDeleted().filter(entry => !deleted.some(sent => sent.noteId === entry.noteId && sent.withNote === entry.withNote)));
};

interface UseTranscriptSyncOptions {
    user: CloudUser | null;
    // null while the device's recordings are still being read.
    recordings: VoiceRecordingSummary[] | null;
    tree: FileSystemTree;
    refreshRecordings: () => Promise<void>;
}

// Keeps voice-note transcripts in step with the account's cloud copy, per
// note: a transcript only this device has is uploaded, one only the cloud
// has is downloaded (as a recording without audio, which the recordings
// panel can still turn into a note again), and when both have one the
// newer recording wins. Audio never goes this way (see useDriveAudio), but
// a recording deleted on one device is deleted, audio too, on the others.
export const useTranscriptSync = ({ user, recordings, tree, refreshRecordings }: UseTranscriptSyncOptions) => {
    const userRef = useRef(user);
    userRef.current = user;
    const runningRef = useRef(false);
    const againRef = useRef(false);
    // When the recording was made whose transcript the cloud has, by note.
    const savedRef = useRef(new Map<string, number>());
    const treeRef = useRef(tree);
    treeRef.current = tree;

    // Deletions on this device (from the recordings panel, or a note
    // deleted for good) are passed on to the cloud.
    useEffect(() => {
        return onVoiceRecordingsDeleted((noteIds, reason) => {
            if (reason === 'other-device') return;
            const deleted = noteIds.map(noteId => ({ noteId, withNote: reason === 'note' }));
            writeDeleted([...readDeleted().filter(entry => !(noteIds.includes(entry.noteId) && entry.withNote)), ...deleted]);
            if (!userRef.current) return;
            reportDeleted(deleted).catch(error => console.warn('Failed to delete cloud transcripts:', error));
        });
    }, []);

    // The notes this device has, so a transcript is only downloaded once
    // its note exists here (e.g. after the workspace is restored).
    const noteIdsKey = Object.keys(tree).filter(id => tree[id].type === 'file').sort().join(',');

    useEffect(() => {
        if (!user || recordings === null) return;

        const sync = async () => {
            if (runningRef.current) {
                againRef.current = true;
                return;
            }
            runningRef.current = true;
            try {
                await reportDeleted(readDeleted());
                const deleted = new Map((await listDeletedRecordings()).map(entry => [entry.noteId, entry.withNote]));
                const isDeleted = (noteId: string) => deleted.get(noteId) === false
                    || (deleted.get(noteId) === true && !treeRef.current[noteId]);
                const gone = recordings.filter(recording => isDeleted(recording.noteId));
                for (const { noteId } of gone) {
                    if (isSavingStopped()) return;
                    await deleteVoiceRecording(noteId, 'other-device');
                }
                if (gone.length) await refreshRecordings();
                const cloud = new Map((await listCloudTranscripts()).map(entry => [entry.noteId, entry.recordedAt]));
                savedRef.current = new Map(cloud);
                const local = new Map(recordings.map(recording => [recording.noteId, recording]));
                let downloaded = false;
                // Put back by a device that hadn't heard yet.
                await deleteCloudTranscripts([...cloud.keys()].filter(isDeleted));

                for (const recording of recordings) {
                    if (isDeleted(recording.noteId)) continue;
                    const cloudRecordedAt = cloud.get(recording.noteId);
                    if (cloudRecordedAt !== undefined && cloudRecordedAt >= recording.createdAt) continue;
                    const full = await getVoiceRecording(recording.noteId);
                    if (!full || !full.transcript) continue;
                    await uploadTranscript({
                        noteId: full.noteId,
                        recordedAt: full.createdAt,
                        transcript: full.transcript,
                        timestampedTranscript: full.timestampedTranscript ?? '',
                    }, (full.segments ?? []).reduce((sum, segment) => sum + segment.size, 0));
                    savedRef.current.set(full.noteId, full.createdAt);
                }

                for (const [noteId, recordedAt] of cloud) {
                    if (isDeleted(noteId)) continue;
                    const mine = local.get(noteId);
                    if (mine && mine.createdAt >= recordedAt) continue;
                    if (treeRef.current[noteId]?.type !== 'file') continue;
                    const transcript = await downloadTranscript(noteId);
                    if (!transcript) continue;
                    await putVoiceRecording({
                        noteId,
                        createdAt: transcript.recordedAt,
                        transcript: transcript.transcript,
                        timestampedTranscript: transcript.timestampedTranscript,
                        segments: [],
                        totalBytes: new Blob([transcript.transcript]).size + new Blob([transcript.timestampedTranscript]).size,
                    });
                    downloaded = true;
                }
                if (downloaded) await refreshRecordings();
            } catch (error) {
                console.warn('Transcript sync failed:', error);
            } finally {
                runningRef.current = false;
                if (againRef.current) {
                    againRef.current = false;
                    void sync();
                }
            }
        };

        const timer = setTimeout(() => { void sync(); }, SYNC_DELAY_MS);
        // Coming back to the app: something may have been deleted elsewhere.
        const handleVisible = () => { if (document.visibilityState === 'visible') void sync(); };
        document.addEventListener('visibilitychange', handleVisible);
        return () => {
            clearTimeout(timer);
            document.removeEventListener('visibilitychange', handleVisible);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [user?.id, recordings, noteIdsKey]);

    // Whether the cloud has the transcripts of all these recordings. Only
    // asks it about ones not known to be there.
    const areTranscriptsSaved = useCallback(async (all: VoiceRecordingSummary[]): Promise<boolean> => {
        const areIn = (saved: Map<string, number>) => all.every(({ noteId, createdAt, transcriptPreview }) => (
            !transcriptPreview || (saved.get(noteId) ?? -1) >= createdAt
        ));
        if (areIn(savedRef.current)) return true;
        try {
            return areIn(new Map((await listCloudTranscripts()).map(entry => [entry.noteId, entry.recordedAt])));
        } catch {
            return false;
        }
    }, []);

    return { areTranscriptsSaved };
};
