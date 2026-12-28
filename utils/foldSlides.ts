import type { MindMapNode } from '../types';

export interface NoteSlide { imageUrl: string; times: string }

// A picture placeSlides put in, in either language, with nothing but its
// times; earlier ones have no times. One the user wrote next to stays a node.
const SLIDE = /!\[(?:畫面截圖|Screen capture)\]\([^)]*\)\s*([\d:、,\s]*)$/;

// The note without its slides, and the slides each node had. On the mind map
// they would bury the note's structure.
export const foldSlides = (root: MindMapNode): { tree: MindMapNode; slidesOf: Map<string, NoteSlide[]> } => {
  const slidesOf = new Map<string, NoteSlide[]>();
  const fold = (node: MindMapNode): MindMapNode => {
    if (!node.children?.length) return node;
    const slides: NoteSlide[] = [];
    const children = node.children.filter(child => {
      const match = child.imageUrl && !child.children?.length && child.originalLine.match(SLIDE);
      if (match) slides.push({ imageUrl: child.imageUrl!, times: match[1].trim() });
      return !match;
    });
    if (slides.length > 0) slidesOf.set(node.id, slides);
    return { ...node, children: children.map(fold) };
  };
  return { tree: fold(root), slidesOf };
};
