import type { FileSystemTree, NotesContent } from '../types';

// About 40 lecture notes. Every question sends all of them, and Gemini's
// free tier only takes so much a minute.
export const MAX_COLLECTION_CHARS = 150_000;

export interface NoteCollection {
  text: string;
  // Notes by the number the AI knows them by: ids[0] is note 1.
  ids: string[];
  included: number;
  // Names of the notes that didn't fit.
  leftOut: string[];
}

const dayOf = (time?: number) => (time ? new Date(time).toLocaleDateString('sv-SE') : '');

// Every note in a folder and the folders in it, numbered so an answer can
// say where it comes from. `knownIds` keeps the numbers earlier answers in
// the conversation used. The newest notes go first if not all of them fit.
export const collectNotes = (
  tree: FileSystemTree, notes: NotesContent, folderId: string, knownIds: string[] = [], maxChars = MAX_COLLECTION_CHARS,
): NoteCollection => {
  const found: { id: string; path: string; text: string }[] = [];
  const walk = (id: string, path: string[]) => tree[id]?.childrenIds.forEach(childId => {
    const child = tree[childId];
    if (!child || child.deletedAt) return;
    if (child.type === 'folder') walk(childId, [...path, child.name]);
    else if (notes[childId]?.trim()) found.push({ id: childId, path: path.join(' / '), text: notes[childId].trim() });
  });
  walk(folderId, []);

  const ids = [...knownIds, ...found.map(note => note.id).filter(id => !knownIds.includes(id))];
  let left = maxChars;
  const fits = new Set<string>();
  for (const note of [...found].sort((a, b) => (tree[b.id].createdAt ?? 0) - (tree[a.id].createdAt ?? 0))) {
    if (note.text.length > left) continue;
    left -= note.text.length;
    fits.add(note.id);
  }
  const text = found.filter(note => fits.has(note.id)).map(note => {
    const about = [tree[note.id].name, dayOf(tree[note.id].createdAt), note.path].filter(Boolean).join(' | ');
    return `===== NOTE ${ids.indexOf(note.id) + 1} | ${about} =====\n\n${note.text}`;
  }).join('\n\n');
  return { text, ids, included: fits.size, leftOut: found.filter(note => !fits.has(note.id)).map(note => tree[note.id].name) };
};

// [[note:3]] or [[note:1, 3]], as the AI is asked to write its sources.
const CITATION = /\[\[note:\s*(\d+(?:\s*[,，、]\s*(?:note:\s*)?\d+)*)\s*\]\]/g;
const outsideCode = (text: string, change: (part: string) => string) =>
  text.split(/(```[\s\S]*?(?:```|$)|`[^`\n]*`)/).map((part, i) => (i % 2 ? part : change(part))).join('');
const replaceCitations = (text: string, write: (number: number) => string) => outsideCode(text, part => part
  .replace(CITATION, (_all, numbers: string) => [...new Set(numbers.match(/\d+/g))].map(number => write(Number(number))).join('')));

// Every character that could mean something to Markdown, math or HTML.
const literal = (text: string) => text.replace(/[^\p{L}\p{N}\s]/gu, char => `&#${char.codePointAt(0)};`);

// Sources as links to #note-3. One still arriving, or with a number no note
// has, isn't shown.
export const linkCitations = (text: string, nameOf: (number: number) => string | undefined): string =>
  replaceCitations(text.replace(/\[\[[note:\d\s,，、]*\]?$/, ''), number => {
    const name = nameOf(number);
    return name ? ` <a href="#note-${number}" class="note-source">${literal(name)}</a>` : '';
  });

// Sources as plain names, for text that leaves the conversation.
export const spellOutCitations = (text: string, nameOf: (number: number) => string | undefined): string =>
  replaceCitations(text, number => {
    const name = nameOf(number);
    return name ? `（${name}）` : '';
  });
