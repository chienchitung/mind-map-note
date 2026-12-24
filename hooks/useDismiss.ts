import { useEffect, type RefObject } from 'react';

// Closes a popover on a press outside `ref` or Esc.
export const useDismiss = (isOpen: boolean, ref: RefObject<HTMLElement | null>, close: () => void): void => {
  useEffect(() => {
    if (!isOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) close();
    };
    const handleKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') close(); };
    // Capture phase: the mind map canvas stops its own pointer events.
    document.addEventListener('pointerdown', handlePointerDown, true);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true);
      document.removeEventListener('keydown', handleKeyDown);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);
};
