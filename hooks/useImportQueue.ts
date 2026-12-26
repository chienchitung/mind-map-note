import { useCallback, useEffect, useRef, useState } from 'react';
import type { VoiceNoteStage, useVoiceNotePipeline } from './useVoiceNotePipeline';
import { isSupportedMediaFile } from '../services/groqTranscriptionService';
import { ImportedTranscript, isTranscriptFile, readTranscriptFile } from '../utils/transcriptFile';
import { translate } from '../i18n/translations';

export interface ImportItem {
  id: number;
  file: File;
  status: 'waiting' | 'active' | 'done' | 'failed' | 'stopped';
  error?: string;
  noteId?: string;
  // Kept when only writing the note failed, so trying again doesn't
  // transcribe the recording a second time.
  transcript?: ImportedTranscript;
}

type PipelineActions = Pick<ReturnType<typeof useVoiceNotePipeline>['actions'],
  'selectFile' | 'regenerateFromTranscript' | 'takeTranscript' | 'cancel'>;

// Turns several files into notes, one after the other, through the same
// pipeline as a single one.
export const useImportQueue = (stage: VoiceNoteStage, actions: PipelineActions) => {
  const [items, setItems] = useState<ImportItem[]>([]);
  // The item the pipeline is working on, for its callbacks.
  const activeIdRef = useRef<number | null>(null);
  const nextIdRef = useRef(1);
  const actionsRef = useRef(actions);
  useEffect(() => { actionsRef.current = actions; });

  const update = useCallback((id: number, change: Partial<ImportItem>) => {
    setItems(current => current.map(item => (item.id === id ? { ...item, ...change } : item)));
  }, []);

  const add = useCallback((files: File[]) => {
    const added = files.map((file): ImportItem => ({
      id: nextIdRef.current++,
      file,
      ...(isTranscriptFile(file) || isSupportedMediaFile(file)
        ? { status: 'waiting' }
        : { status: 'failed', error: translate('pipeline.unsupportedFileFormat') }),
    }));
    setItems(current => [...current, ...added]);
  }, []);

  // The pipeline made the active item's note. False: it wasn't the queue's.
  const finish = useCallback((noteId: string): boolean => {
    const id = activeIdRef.current;
    if (id === null) return false;
    activeIdRef.current = null;
    update(id, { status: 'done', noteId, transcript: undefined });
    return true;
  }, [update]);

  const fail = useCallback((error: string): boolean => {
    const id = activeIdRef.current;
    if (id === null) return false;
    activeIdRef.current = null;
    update(id, { status: 'failed', error, transcript: actionsRef.current.takeTranscript() });
    actionsRef.current.cancel();
    return true;
  }, [update]);

  const stop = useCallback(() => {
    const id = activeIdRef.current;
    if (id !== null) {
      activeIdRef.current = null;
      update(id, { transcript: actionsRef.current.takeTranscript() });
      actionsRef.current.cancel();
    }
    setItems(current => current.map(item => (item.status === 'waiting' || item.status === 'active' ? { ...item, status: 'stopped' } : item)));
  }, [update]);

  const retry = useCallback(() => {
    setItems(current => current.map(item => (item.status === 'failed' || item.status === 'stopped' ? { ...item, status: 'waiting', error: undefined } : item)));
  }, []);

  const clear = useCallback(() => setItems([]), []);

  useEffect(() => {
    if (stage !== 'idle' || activeIdRef.current !== null) return;
    const next = items.find(item => item.status === 'waiting');
    if (!next) return;
    activeIdRef.current = next.id;
    update(next.id, { status: 'active' });
    const { file, id } = next;
    const isText = isTranscriptFile(file);
    if (!isText && !next.transcript) {
      void actionsRef.current.selectFile(file);
      return;
    }
    (next.transcript ? Promise.resolve(next.transcript) : readTranscriptFile(file)).then(({ transcript, timestampedTranscript }) => {
      // Stopped while the file was being read.
      if (activeIdRef.current !== id) return;
      actionsRef.current.regenerateFromTranscript(transcript, timestampedTranscript, isText ? undefined : file);
    }).catch((error: unknown) => {
      if (activeIdRef.current !== id) return;
      activeIdRef.current = null;
      update(id, { status: 'failed', error: error instanceof Error ? error.message : String(error) });
    });
  }, [stage, items, update]);

  const count = (...statuses: ImportItem['status'][]) => items.filter(item => statuses.includes(item.status)).length;
  return {
    items,
    isRunning: count('waiting', 'active') > 0,
    isActive: count('active') > 0,
    doneCount: count('done'),
    unfinishedCount: count('failed', 'stopped'),
    // Read by the pipeline when it decides how long to put up with a limit.
    activeIdRef,
    add, finish, fail, stop, retry, clear,
  };
};

export type ImportQueue = ReturnType<typeof useImportQueue>;
