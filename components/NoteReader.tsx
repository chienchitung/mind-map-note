import React from 'react';
import type { Images } from '../types';
import { useNoteMeta } from '../hooks/useNoteMeta';
import MarkdownPreview from './MarkdownPreview';

interface NoteReaderProps {
  markdown: string;
  images: Images;
  updatedAt?: number;
  scrollToBlockOrdinal: number | null;
  onScrollComplete: () => void;
}

// A note on a phone, until "Edit" is pressed: tapping it can't change it.
const NoteReader: React.FC<NoteReaderProps> = ({ markdown, images, updatedAt, scrollToBlockOrdinal, onScrollComplete }) => {
  const meta = useNoteMeta(markdown, updatedAt);
  return (
    <div data-note-reader className="note-scroll h-full w-full overflow-y-auto">
      <div className="note-column">
        {meta && <p className="mb-3 text-xs text-text-secondary">{meta}</p>}
        <MarkdownPreview markdown={markdown} images={images} scrollToBlockOrdinal={scrollToBlockOrdinal} onScrollComplete={onScrollComplete} />
      </div>
    </div>
  );
};

export default NoteReader;
