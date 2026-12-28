import { useCallback, useEffect, useState } from 'react';
import { getUnfinishedDrafts, onDraftsChanged, type RecordingDraft } from '../services/recordingDraftStorage';

// Recordings that were cut off, or never became a note, one at a time.
// A dismissed one is offered again the next time the app opens.
export const useUnfinishedRecordings = () => {
  const [drafts, setDrafts] = useState<RecordingDraft[]>([]);
  const [dismissed, setDismissed] = useState<string[]>([]);

  useEffect(() => {
    let isGone = false;
    const refresh = () => {
      getUnfinishedDrafts().then(
        found => { if (!isGone) setDrafts(found); },
        error => console.warn('Could not look for unfinished recordings:', error),
      );
    };
    refresh();
    const stop = onDraftsChanged(refresh);
    return () => { isGone = true; stop(); };
  }, []);

  const dismiss = useCallback((id: string) => setDismissed(ids => [...ids, id]), []);
  return { next: drafts.find(draft => !dismissed.includes(draft.id)), dismiss };
};
