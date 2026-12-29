// Where a reader is in a note, so switching between reading and editing it
// on a phone stays on the same lines.
export interface NotePlace {
  // The last heading or list item above the top of the view, and where.
  block: number;
  blockTop: number;
  // For the Markdown source, which has no such blocks.
  ratio: number;
}

export const READING_SCROLLER = '[data-note-reader]';
export const FOCUS_SCROLLER = '[data-focus-reader]';
export const EDITING_SCROLLER = '.rich-editor-content, .editor-textarea';
const BLOCKS = 'h1, h2, h3, h4, h5, h6, li';
const HEADER_HEIGHT = 60;

export const notePlace = (selector: string): NotePlace | null => {
  const scroller = document.querySelector<HTMLElement>(selector);
  if (!scroller || scroller.scrollTop < 1) return null;
  const tops = [...scroller.querySelectorAll(BLOCKS)].map(block => block.getBoundingClientRect().top - scroller.getBoundingClientRect().top);
  const block = tops.findLastIndex(top => top <= HEADER_HEIGHT);
  return { block, blockTop: tops[block] ?? 0, ratio: scroller.scrollTop / Math.max(1, scroller.scrollHeight - scroller.clientHeight) };
};

// Waits for the other view, which may still have to load.
export const goToNotePlace = (selector: string, place: NotePlace): void => {
  const until = performance.now() + 3000;
  const attempt = () => {
    const scroller = document.querySelector<HTMLElement>(selector);
    if (!scroller || scroller.scrollHeight <= scroller.clientHeight) {
      if (performance.now() < until) requestAnimationFrame(attempt);
      return;
    }
    const block = scroller.querySelectorAll(BLOCKS)[place.block];
    scroller.scrollTop = block
      ? scroller.scrollTop + block.getBoundingClientRect().top - scroller.getBoundingClientRect().top - place.blockTop
      : place.ratio * (scroller.scrollHeight - scroller.clientHeight);
  };
  requestAnimationFrame(attempt);
};
