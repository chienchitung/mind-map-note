// Scrolls `scroller` just enough to show the given vertical range (in
// viewport coordinates), clear of the phone header lying over its top.
export const scrollRangeIntoView = (scroller: HTMLElement, top: number, bottom: number): void => {
  const bounds = scroller.getBoundingClientRect();
  if (bottom > bounds.bottom - 16) scroller.scrollTop += bottom - bounds.bottom + 16;
  else if (top < bounds.top + 64) scroller.scrollTop -= bounds.top + 64 - top;
};
