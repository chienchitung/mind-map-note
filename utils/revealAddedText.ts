// Shows where text was added at the end of the open note: scrolls to it and
// lights it up for a moment.

// A list counts item by item, as added items can join the list before them.
const blocksOf = (root: Element): Element[] => Array.from(root.children)
  .flatMap(child => (child.matches('ul, ol') ? Array.from(child.children) : [child]))
  .filter(block => block.textContent?.trim() || block.querySelector('img, svg, hr') || block.matches('img, hr'));

const scrollerOf = (element: Element): HTMLElement | null => {
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(parent).overflowY) && parent.scrollHeight > parent.clientHeight) return parent;
  }
  return null;
};

// Call before adding the text, and what it returns once it has been added.
export const watchAddedText = (): (() => void) => {
  const views = Array.from(document.querySelectorAll('.ProseMirror, .markdown-preview'))
    .filter(view => view.getClientRects().length > 0)
    .map(view => ({ view, count: blocksOf(view).length }));
  const textarea = document.querySelector<HTMLTextAreaElement>('.editor-textarea');
  const textareaHeight = textarea?.scrollHeight ?? 0;

  return () => {
    const accent = getComputedStyle(document.documentElement).getPropertyValue('--color-accent').trim();
    const color = `${accent}38`;
    const behavior: ScrollBehavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
    for (const { view, count } of views) {
      const added = blocksOf(view).slice(count);
      if (!added.length) continue;
      const scroller = scrollerOf(added[0]);
      if (scroller) {
        const offset = added[0].getBoundingClientRect().top - scroller.getBoundingClientRect().top;
        // A little of what comes before stays in view.
        scroller.scrollTo({ top: scroller.scrollTop + offset - scroller.clientHeight / 4, behavior });
      }
      // An animation leaves the elements themselves alone: the editor would
      // take a changed class or style for an edit.
      for (const block of added) {
        block.animate([{ backgroundColor: color }, { backgroundColor: color, offset: 0.6 }, { backgroundColor: 'transparent' }], { duration: 3500, easing: 'ease-out' });
      }
    }
    if (textarea?.isConnected) textarea.scrollTo({ top: textareaHeight - textarea.clientHeight / 4, behavior });
  };
};
