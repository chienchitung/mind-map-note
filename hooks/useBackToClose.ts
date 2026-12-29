import { useEffect, useRef } from 'react';

export interface BackLayer {
  isOpen: boolean;
  close: () => void;
}

const MARK = 'mind-map-layer';
const isMarked = (state: unknown): boolean => Boolean((state as Record<string, unknown> | null)?.[MARK]);

// Phones: the back button (or gesture) closes what lies on top, listed
// first in `layers`, instead of leaving the site. One extra history entry
// stands in for all of them, for as long as any is open.
export const useBackToClose = (isEnabled: boolean, layers: BackLayer[]): void => {
  const open = isEnabled ? layers.filter(layer => layer.isOpen) : [];
  const openRef = useRef(open);
  useEffect(() => { openRef.current = open; });
  const hasEntryRef = useRef(isMarked(window.history.state));
  // Taking the entry away ourselves, as nothing is open any more.
  const isRemovingRef = useRef(false);

  const isAnyOpen = open.length > 0;
  useEffect(() => {
    if (isAnyOpen) {
      if (hasEntryRef.current || isRemovingRef.current) return;
      window.history.pushState({ [MARK]: true }, '');
      hasEntryRef.current = true;
      return;
    }
    if (!hasEntryRef.current) return;
    // One closing as another opens keeps the entry.
    const timer = setTimeout(() => {
      isRemovingRef.current = true;
      hasEntryRef.current = false;
      window.history.back();
    }, 50);
    return () => clearTimeout(timer);
  }, [isAnyOpen]);

  useEffect(() => {
    const addEntry = () => {
      window.history.pushState({ [MARK]: true }, '');
      hasEntryRef.current = true;
    };
    const handlePopState = (event: PopStateEvent) => {
      if (isRemovingRef.current) {
        isRemovingRef.current = false;
        if (openRef.current.length > 0) addEntry();
        return;
      }
      // "Forward" onto an entry left behind: nothing is open there now.
      if (isMarked(event.state)) {
        hasEntryRef.current = true;
        if (openRef.current.length === 0) {
          isRemovingRef.current = true;
          hasEntryRef.current = false;
          window.history.back();
        }
        return;
      }
      hasEntryRef.current = false;
      const [top, ...below] = openRef.current;
      if (!top) return;
      if (below.length > 0) addEntry();
      top.close();
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);
};
