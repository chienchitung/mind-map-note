import React, { useEffect, useRef, useState } from 'react';
import type { Images } from '../types';
import { useNoteMeta } from '../hooks/useNoteMeta';
import { useTranslation } from '../contexts/LanguageContext';
import MarkdownPreview from './MarkdownPreview';
import { XIcon } from './icons';

interface FocusReaderProps {
  title: string;
  markdown: string;
  images: Images;
  updatedAt?: number;
  onMarkdownChange: (markdown: string) => void;
  onClose: () => void;
}

// The note and nothing else, over the whole window. As in NoteReader, only a
// to-do's box can be changed.
const FocusReader: React.FC<FocusReaderProps> = ({ title, markdown, images, updatedAt, onMarkdownChange, onClose }) => {
  const { t } = useTranslation();
  const meta = useNoteMeta(markdown, updatedAt);
  const scrollerRef = useRef<HTMLDivElement>(null);
  // The way out goes too while reading down the note.
  const [isExitHidden, setIsExitHidden] = useState(false);
  const lastTopRef = useRef(0);
  // Not on being taken to where the reader was.
  const hasScrolledRef = useRef(false);
  const noteInput = () => { hasScrolledRef.current = true; };

  useEffect(() => {
    const previous = document.activeElement;
    // So the arrow keys and the space bar scroll the note.
    scrollerRef.current?.focus({ preventScroll: true });
    return () => { if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true }); };
  }, []);

  const handleScroll = () => {
    const { scrollTop: top, clientHeight, scrollHeight } = scrollerRef.current!;
    const moved = top - lastTopRef.current;
    if (top < 60) setIsExitHidden(false);
    else if (moved > 6) setIsExitHidden(hasScrolledRef.current);
    // Past the end, iOS bounces back up: not the reader scrolling up.
    else if (moved < -6 && top + clientHeight < scrollHeight - 4) setIsExitHidden(false);
    else return;
    lastTopRef.current = top;
  };

  return (
    <div className="focus-reader fixed inset-x-0 top-0 h-[100dvh] z-[60] bg-primary print:hidden" role="dialog" aria-modal="true" aria-label={title}>
      <div
        ref={scrollerRef}
        data-focus-reader
        tabIndex={-1}
        onScroll={handleScroll}
        onWheel={noteInput}
        onTouchMove={noteInput}
        onKeyDown={noteInput}
        onPointerDown={noteInput}
        onPointerMove={event => { if (event.pointerType === 'mouse' && (event.movementX || event.movementY)) setIsExitHidden(false); }}
        className="note-scroll h-full w-full overflow-y-auto outline-none"
      >
        <div className="note-column">
          {meta && <p className="mb-3 pr-28 text-xs text-text-secondary">{meta}</p>}
          <MarkdownPreview markdown={markdown} images={images} onMarkdownChange={onMarkdownChange} />
        </div>
      </div>
      <button
        type="button"
        onClick={onClose}
        title={t('focus.exitEsc')}
        className={`focus-exit absolute right-4 flex items-center gap-1.5 h-9 max-md:h-11 pl-3 pr-4 rounded-full glass-surface-solid border border-border-color/70 text-[13px] font-medium text-text-secondary hover:text-text-main transition-opacity duration-200 ease-apple focus-visible:opacity-100 ${isExitHidden ? 'opacity-0 pointer-events-none' : ''}`}
      >
        <XIcon className="w-4 h-4" />{t('focus.exit')}
      </button>
    </div>
  );
};

export default FocusReader;
