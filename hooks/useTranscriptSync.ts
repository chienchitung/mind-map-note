import { useEffect, useRef } from 'react';
import { FileSystemTree } from '../types';
import { CloudUser, deleteCloudTranscripts, downloadTranscript, listCloudTranscripts, uploadTranscript } from '../services/cloudSync';
import { getVoiceRecording, putVoiceRecording, setVoiceRecordingDeleteListener, VoiceRecordingSummary } from '../services/voiceRecordingStorage';

// Transcripts deleted on this device that the cloud may still have: kept
// until they're deleted there too, so a sync never brings them back.
const DELETED_KEY = 'mind-map-deleted-transcripts';
const SYNC_DELAY_MS = 1500;

const readDeleted = (): string[] => {
    try {
        return JSON.parse(localStorage.getItem(DELETED_KEY) ?? '[]') as string[];
    } catch {
        return [];
    }
};
const writeDeleted = (ids: string[]) => {
    try {
        if (ids.length) localStorage.setItem(DELETED_KEY, JSON.stringify(ids));
        else localStorage.removeItem(DELETED_KEY);
    } catch {
        // Storage full: at worst a deleted transcript comes back once.
    }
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
// newer recording wins. Audio never leaves the device.
export const useTranscriptSync = ({ user, recordings, tree, refreshRecordings }: UseTranscriptSyncOptions) => {
    const userRef = useRef(user);
    userRef.current = user;
    const runningRef = useRef(false);
    const againRef = useRef(false);
    const treeRef = useRef(tree);
    treeRef.current = tree;

    // Deletions on this device (from the recordings panel, or a note
    // deleted for good) are passed on to the cloud.
    useEffect(() => {
        setVoiceRecordingDeleteListener(noteIds => {
            writeDeleted([...new Set([...readDeleted(), ...noteIds])]);
            if (!userRef.current) return;
            deleteCloudTranscripts(noteIds)
                .then(() => writeDeleted(readDeleted().filter(id => !noteIds.includes(id))))
                .catch(error => console.warn('Failed to delete cloud transcripts:', error));
        });
        return () => setVoiceRecordingDeleteListener(null);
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
                const pendingDeletes = readDeleted();
                if (pendingDeletes.length) {
                    await deleteCloudTranscripts(pendingDeletes);
                    writeDeleted([]);
                }
                const cloud = new Map((await listCloudTranscripts()).map(entry => [entry.noteId, entry.recordedAt]));
                const local = new Map(recordings.map(recording => [recording.noteId, recording]));
                let downloaded = false;

                for (const recording of recordings) {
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
                }

                for (const [noteId, recordedAt] of cloud) {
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
        return () => clearTimeout(timer);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [user?.id, recordings, noteIdsKey]);
};
