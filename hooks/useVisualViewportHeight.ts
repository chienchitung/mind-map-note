import { useEffect } from 'react';

// Phones: keeps the app exactly as tall as the part of the screen that can
// be seen. `100vh` includes the area behind Safari's address bar, and the
// on-screen keyboard covers the page rather than resizing it, so without
// this the bottom of the app (the formatting bar while typing) is hidden.
// Read by .app-shell in index.css.
export const useVisualViewportHeight = (enabled: boolean): void => {
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!enabled || !viewport) return;
    const root = document.documentElement;
    const update = () => {
      // Pinch-zoomed: the visible part is a magnified piece of the page.
      if (Math.abs(viewport.scale - 1) > 0.01) return;
      root.style.setProperty('--app-height', `${viewport.height}px`);
      root.style.setProperty('--app-top', `${viewport.offsetTop}px`);
    };
    update();
    viewport.addEventListener('resize', update);
    viewport.addEventListener('scroll', update);
    return () => {
      viewport.removeEventListener('resize', update);
      viewport.removeEventListener('scroll', update);
      root.style.removeProperty('--app-height');
      root.style.removeProperty('--app-top');
    };
  }, [enabled]);
};
