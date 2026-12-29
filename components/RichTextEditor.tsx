import React, { forwardRef, useContext, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { useEditor, EditorContent, ReactNodeViewRenderer, NodeViewWrapper, NodeViewContent } from '@tiptap/react';
import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight';
import { lowlight } from '../utils/codeHighlight';
import CodeLanguagePicker from './CodeLanguagePicker';
import { Extension, Node, type NodeViewProps } from '@tiptap/core';
import { EditorState, Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { findInText, type TextMatch } from '../utils/findMatches';
import { Fragment, Slice, type Node as ProseMirrorNode } from '@tiptap/pm/model';
import StarterKit from '@tiptap/starter-kit';
import Paragraph from '@tiptap/extension-paragraph';
import TiptapImage from '@tiptap/extension-image';
import Placeholder from '@tiptap/extension-placeholder';
import DOMPurify from 'dompurify';
import 'katex/dist/katex.min.css';
import { Markdown } from 'tiptap-markdown';
import { JoinAdjacentLists } from '../extensions/joinAdjacentLists';
import { Task, Tasks } from '../extensions/tasks';
import { ArrowInputRules } from '../extensions/arrowInputRules';
import { Images } from '../types';
import { BoldIcon, ItalicIcon, InlineCodeIcon, CodeBlockIcon, QuoteIcon, BulletListIcon, OrderedListIcon, TaskListIcon, ImageIcon } from './icons';
import { scrollRangeIntoView } from '../utils/scrollRangeIntoView';
import { compressImageFile } from '../utils/imageCompression';
import { renderMathToHtml, useKatexReady } from '../utils/renderMathToHtml';
import { useTranslation } from '../contexts/LanguageContext';

// Find & replace (driven by Editor.tsx's find bar). Matches are document
// positions; each textblock's text is searched as one string, so a match
// can span formatting changes (e.g. half-bold), but not a formula or image.
export interface RichTextEditorHandle {
  // Scrolls to the caret, e.g. once the on-screen keyboard has come up.
  revealCaret: () => void;
  findMatches: (query: string, matchCase: boolean) => TextMatch[];
  // Highlights every match, marks `current`, and when `reveal` is set also
  // selects it and scrolls it into view.
  showMatches: (matches: TextMatch[], current: number, reveal: boolean) => void;
  replaceMatch: (match: TextMatch, replacement: string) => void;
  replaceAll: (matches: TextMatch[], replacement: string) => void;
}

const findHighlightKey = new PluginKey<DecorationSet>('findHighlight');
const FindHighlight = Extension.create({
  name: 'findHighlight',
  addProseMirrorPlugins() {
    return [
      new Plugin<DecorationSet>({
        key: findHighlightKey,
        state: {
          init: () => DecorationSet.empty,
          apply: (tr, decorations) => {
            const meta = tr.getMeta(findHighlightKey) as { matches: TextMatch[]; current: number } | undefined;
            if (meta) {
              return DecorationSet.create(tr.doc, meta.matches.map((match, index) => Decoration.inline(
                match.from, match.to, { class: index === meta.current ? 'find-match find-match-current' : 'find-match' },
              )));
            }
            return decorations.map(tr.mapping, tr.doc);
          },
        },
        props: { decorations: state => findHighlightKey.getState(state) },
      }),
    ];
  },
});

interface RichTextEditorProps {
  value: string;
  // Which note is open. The editor's undo history starts afresh whenever it
  // changes, so undo never reaches into the note open before.
  noteId?: string | null;
  onChange: (value: string) => void;
  onImagePasted: (dataUrl: string) => string;
  images: Images;
  // Editor.tsx's mode toggle / copy button — rendered inline at the end of
  // this component's own toolbar row instead of floating in the corner
  // (unlike plain-text mode, this toolbar already occupies that corner,
  // and the two would otherwise overlap on narrow/mobile widths).
  toolbarExtras?: React.ReactNode;
  // Phones: no toolbar on top; one row above the keyboard while typing.
  compact?: boolean;
  isEditing?: boolean;
  selectsTitle?: boolean;
  // Set by the outline view to jump to a specific heading/list-item — see
  // findBlockOrdinal in utils/markdownParser.ts for what this index means.
  scrollToBlockOrdinal?: number | null;
  onScrollComplete?: () => void;
}

// A code block while editing: highlighted as it's typed, under a bar with
// a menu for its language (written after the ``` fence in the markdown)
// and a copy button.
const CodeBlockView: React.FC<NodeViewProps> = ({ node, updateAttributes, editor }) => {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const rawLanguage: string = node.attrs.language || '';
  const copy = () => {
    void navigator.clipboard?.writeText(node.textContent).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    }).catch(() => {});
  };
  return (
    <NodeViewWrapper className="code-block">
      <div className="code-block-header" contentEditable={false}>
        <CodeLanguagePicker
          language={rawLanguage}
          disabled={!editor.isEditable}
          onChange={value => updateAttributes({ language: value })}
        />
        <button type="button" className="code-block-copy" onClick={copy}>{copied ? t('code.copied') : t('code.copy')}</button>
      </div>
      <pre><NodeViewContent<'code'> as="code" className="hljs" /></pre>
    </NodeViewWrapper>
  );
};

// ReactNodeViewRenderer mounts node views via a portal into the same React
// tree, so — unlike `extension.options`, which is only read once at editor
// construction — a context value here stays live: the node view re-renders
// whenever `images` changes, even though the underlying ProseMirror node
// (and its `image://<id>` attrs.src) never does.
const ImagesContext = React.createContext<Images>({});

// The doc model only ever stores `image://<id>` as the node's `src` (kept
// byte-for-byte identical to how plain-text mode already writes it, via the
// stock markdown serializer — nothing custom needed there). This node view
// is purely a *display* concern: it resolves that reference to the actual
// base64 data URL from `images` so the picture actually shows up while
// editing, without ever writing the (huge) data URL back into the document.
const ImageNodeView: React.FC<NodeViewProps> = ({ node }) => {
  const images = useContext(ImagesContext);
  const { t } = useTranslation();
  const rawSrc: string = node.attrs.src || '';
  const resolvedSrc = rawSrc.startsWith('image://')
    ? images[rawSrc.slice('image://'.length)]
    : rawSrc;

  return (
    <NodeViewWrapper as="span" className="inline-block max-w-full">
      {resolvedSrc ? (
        // draggable={false}: <img> is natively draggable in every browser,
        // which otherwise steals the drag gesture as a "drag this image out
        // of the page" (populating dataTransfer with Files/uri-list) before
        // ProseMirror's own dragstart handler gets a chance to treat it as
        // "move this node within the document" — the outer wrapper div is
        // already made draggable by ProseMirror itself (via the node's
        // `draggable: true` spec), so dragging still works, just correctly
        // scoped to the editor. Same fix Tiptap's own Image extension applies
        // in its (unused here) built-in resizable node view.
        <img src={resolvedSrc} alt={node.attrs.alt || ''} draggable={false} className="max-w-full rounded-lg my-1" />
      ) : (
        <span className="inline-block px-2 py-1 rounded bg-secondary text-text-secondary text-xs">{t('richEditor.imageLoading')}</span>
      )}
    </NodeViewWrapper>
  );
};

// @tiptap/extension-list-item's schema requires every list item to start
// with a paragraph, even when the item's real content is a block-level
// image right after it (ResolvingImage below is block, not inline) — so
// inserting an image as a list item's only content always leaves an empty
// paragraph in front of it; there's no way to avoid that paragraph existing
// at the schema level. Left to prosemirror-markdown's default paragraph
// serializer, that empty paragraph still closes its own block, which pushes
// the list item's "- " marker onto its own orphaned line and indents the
// image below it — technically valid Markdown, but not something this
// app's own line-based markdown parser (markdownParser.ts) round-trips, so
// the image silently stops being a mind-map node at all. Skipping a
// genuinely empty paragraph's serialization entirely (no text is lost
// either way) keeps the marker and the image on the same line instead.
const MarkdownAwareParagraph = Paragraph.extend({
  addStorage() {
    return {
      markdown: {
        serialize(
          state: { renderInline: (node: unknown) => void; closeBlock: (node: unknown) => void },
          node: { content: { size: number } }
        ) {
          if (node.content.size === 0) return;
          state.renderInline(node);
          state.closeBlock(node);
        },
        parse: {},
      },
    };
  },
});

const ResolvingImage = TiptapImage.extend({
  addNodeView() {
    return ReactNodeViewRenderer(ImageNodeView);
  },

  // prosemirror-markdown's own default image serializer (what this node
  // falls back to otherwise) assumes images are always inline content
  // inside a paragraph — matching its own basic schema, where image is
  // `group: "inline"` — and never calls state.closeBlock(). Our image is
  // `group: "block"` (TiptapImage's default, since it's `inline: false`
  // here) so it can sit directly inside a list item alongside — not nested
  // inside — a paragraph, e.g. one with no other text at all. Without
  // closeBlock() here, whatever line follows the image gets written onto
  // the exact same output line with no separator, and the list item's own
  // leading "- " marker can end up orphaned or dropped entirely once the
  // block boundary tracking that depends on it gets out of sync.
  addStorage() {
    return {
      markdown: {
        serialize(
          state: { write: (text: string) => void; esc: (text: string) => string; closeBlock: (node: unknown) => void },
          node: { attrs: { alt?: string | null; src: string; title?: string | null } }
        ) {
          state.write(
            '![' + state.esc(node.attrs.alt || '') + '](' + node.attrs.src.replace(/[()]/g, '\\$&') +
            (node.attrs.title ? ' "' + node.attrs.title.replace(/"/g, '\\"') + '"' : '') + ')'
          );
          state.closeBlock(node);
        },
        parse: {},
      },
    };
  },
});

const mathStorage = (editor: NodeViewProps['editor']) =>
  (editor.storage as unknown as { math: { openAt: number | null } }).math;

// Renders the node's stored LaTeX via the same shared renderer
// MarkdownPreview.tsx uses (same backslash-quirk handling, same
// html-only-output choice), so a note's math renders identically whether
// viewed in Preview or edited here in Aa mode. Unlike MarkdownPreview,
// nothing downstream sanitizes this node's output afterward, so it's
// sanitized right here before injection.
//
// Clicking a formula opens an in-place editor for its LaTeX source with a
// live preview: Enter (or clicking away) applies, Esc cancels, and clearing
// the source removes the formula.
const MathNodeView: React.FC<NodeViewProps> = ({ node, editor, getPos, updateAttributes, deleteNode }) => {
  const { t } = useTranslation();
  const latex: string = node.attrs.latex || '';
  const displayMode: boolean = !!node.attrs.displayMode;
  const [draft, setDraft] = useState<string | null>(null);
  const [draftDisplayMode, setDraftDisplayMode] = useState(displayMode);
  const editingRef = useRef(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const katexReady = useKatexReady();
  const html = useMemo(
    () => DOMPurify.sanitize(renderMathToHtml(latex, displayMode)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [latex, displayMode, katexReady]
  );
  const previewHtml = useMemo(
    () => (draft?.trim() ? DOMPurify.sanitize(renderMathToHtml(draft, draftDisplayMode)) : ''),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [draft, draftDisplayMode, katexReady]
  );
  const isEditing = draft !== null;

  useEffect(() => {
    if (!isEditing) return;
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [isEditing]);

  const startEditing = () => {
    if (!editor.isEditable) return;
    editingRef.current = true;
    setDraftDisplayMode(displayMode);
    setDraft(latex);
  };

  // A formula just inserted from the toolbar opens its editor right away.
  useEffect(() => {
    const storage = mathStorage(editor);
    if (storage.openAt === null || typeof getPos !== 'function' || getPos() !== storage.openAt) return;
    storage.openAt = null;
    setTimeout(startEditing, 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const finishEditing = (apply: boolean) => {
    if (!editingRef.current) return;
    editingRef.current = false;
    const value = (draft ?? '').trim();
    setDraft(null);
    const pos = typeof getPos === 'function' ? getPos() : undefined;
    // Cancelling a formula that never had any source (just inserted from
    // the toolbar) removes it rather than leaving an invisible empty node.
    const removed = (apply && value === '') || (!apply && latex === '');
    if (removed) deleteNode();
    else if (apply && (value !== latex || draftDisplayMode !== displayMode)) {
      updateAttributes({ latex: value, displayMode: draftDisplayMode });
    }
    // Hand the caret back to the text right after the formula.
    if (pos !== undefined) {
      editor.chain().focus().setTextSelection(removed ? pos : pos + node.nodeSize).run();
    }
  };

  if (isEditing) {
    return (
      <NodeViewWrapper as="span" className={`math-editor ${draftDisplayMode ? 'flex my-1' : 'inline-flex align-middle'}`}>
        <textarea
          ref={inputRef}
          value={draft}
          rows={Math.max(1, draft.split('\n').length)}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault();
              finishEditing(true);
            } else if (event.key === 'Escape') {
              event.preventDefault();
              finishEditing(false);
            }
          }}
          onBlur={() => finishEditing(true)}
          placeholder={t('richEditor.formulaPlaceholder')}
          aria-label={t('richEditor.editFormula')}
          spellCheck={false}
          className="math-editor-input"
        />
        <span className="math-editor-preview">
          {previewHtml
            ? <span dangerouslySetInnerHTML={{ __html: previewHtml }} />
            : <span className="math-editor-hint">{t('richEditor.formulaEmptyHint')}</span>}
          <span className="math-editor-footer">
            {/* onMouseDown preventDefault keeps focus in the textarea, which
                would otherwise blur and apply the edit on the first click. */}
            <span className="math-editor-mode" role="radiogroup" aria-label={t('richEditor.formulaMode')}>
              {([false, true] as const).map(block => (
                <button
                  key={String(block)}
                  type="button"
                  role="radio"
                  aria-checked={draftDisplayMode === block}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => setDraftDisplayMode(block)}
                  className={draftDisplayMode === block ? 'is-active' : ''}
                >
                  {t(block ? 'richEditor.formulaDisplay' : 'richEditor.formulaInline')}
                </button>
              ))}
            </span>
            <span className="math-editor-hint">{t('richEditor.formulaKeysHint')}</span>
          </span>
        </span>
      </NodeViewWrapper>
    );
  }

  return (
    <NodeViewWrapper
      as="span"
      className={displayMode ? 'block my-1' : 'inline'}
      title={t('richEditor.editFormula')}
      // Not onClick: selecting the node on mousedown re-renders its DOM, so
      // the browser never delivers a click to it. The editor opens once the
      // button is released, after ProseMirror has finished handling the
      // click and moving focus — opening any earlier, that focus move would
      // immediately blur (and close) the new input.
      onMouseDown={(event: React.MouseEvent) => {
        if (event.button !== 0) return;
        const { clientX, clientY } = event;
        window.addEventListener('mouseup', (up) => {
          // A drag that merely starts on a formula is a text selection.
          if (Math.hypot(up.clientX - clientX, up.clientY - clientY) < 5) setTimeout(startEditing, 0);
        }, { once: true });
      }}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
};

// An atomic (not directly text-editable) inline node: its source is edited
// through MathNodeView's own in-place editor rather than as document text.
const MathNode = Node.create({
  name: 'math',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      latex: { default: '' },
      displayMode: { default: false },
    };
  },

  parseHTML() {
    return [{
      tag: 'span[data-math-latex]',
      getAttrs: (element) => ({
        latex: (element as HTMLElement).getAttribute('data-math-latex') || '',
        displayMode: (element as HTMLElement).getAttribute('data-math-display') === 'true',
      }),
    }];
  },

  renderHTML({ node }) {
    return ['span', { 'data-math-latex': node.attrs.latex, 'data-math-display': String(node.attrs.displayMode) }];
  },

  addNodeView() {
    return ReactNodeViewRenderer(MathNodeView);
  },

  addStorage() {
    return {
      // Position of a formula the toolbar just inserted, whose editor
      // should open as soon as it mounts (see MathNodeView).
      openAt: null as number | null,
      markdown: {
        serialize(state: { write: (text: string) => void }, node: { attrs: { latex: string; displayMode: boolean } }) {
          const latex = node.attrs.latex || '';
          state.write(node.attrs.displayMode ? `$$${latex}$$` : `$${latex}$`);
        },
      },
    };
  },
});

// tiptap-markdown's underlying parser has no notion of $...$/$$...$$ math
// (it isn't CommonMark), so raw LaTeX just comes through as plain text —
// this converts it into MathNode after the fact instead, the same
// heal-after-the-edit approach JoinAdjacentLists uses, rather than hooking
// into the markdown-it tokenizer directly. Runs on every transaction, so it
// also fires while live-typing: the moment a closing `$` completes a match,
// that span converts immediately, the same as the arrow input rules do.
// Skips text inside inline code or a code block, so e.g. a shell snippet's
// `$HOME` isn't mistaken for math. Mirrors extractMath's heuristics in
// MarkdownPreview.tsx: the inline pattern requires a non-whitespace
// character on both sides of the `$`s (and no `$`/newline in between) so
// ordinary prose like "$5 and $10" isn't matched as math.
const BLOCK_MATH_PATTERN = /\$\$([\s\S]+?)\$\$/;
const INLINE_MATH_PATTERN = /\$(?!\s)((?:\\\$|[^$\n])+?)(?<!\s)\$/;

const MathConversion = Extension.create({
  name: 'mathConversion',

  addProseMirrorPlugins() {
    const extension = this;

    // Converts every remaining $...$/$$...$$ run in a single transaction.
    // Doing it one formula per transaction made a math-heavy note freeze the
    // page: each transaction re-serializes the note and re-renders the whole
    // app (re-typesetting every formula), so the cost grew with the square of
    // the formula count. Kept out of undo history: undoing a conversion would
    // just be re-converted, and on load it isn't an edit the user made.
    const convertAll = (): void => {
      const { view } = extension.editor;
      const mathType = view.state.schema.nodes.math;
      if (!mathType) return;

      const matches: { from: number; to: number; latex: string; displayMode: boolean }[] = [];
      view.state.doc.descendants((node, pos, parent) => {
        if (!node.isText || !node.text) return true;
        if (node.marks.some((mark) => mark.type.name === 'code')) return true;
        if (parent?.type.name === 'codeBlock') return true;

        // Block math takes precedence, so `$$x$$` isn't read as `$x$`
        // wrapped in stray dollars; inline math is matched only in the gaps.
        const text = node.text;
        const blockRanges: [number, number][] = [];
        for (const found of text.matchAll(new RegExp(BLOCK_MATH_PATTERN, 'g'))) {
          const start = found.index ?? 0;
          blockRanges.push([start, start + found[0].length]);
          matches.push({ from: pos + start, to: pos + start + found[0].length, latex: found[1], displayMode: true });
        }
        let gapStart = 0;
        for (const [blockStart, blockEnd] of [...blockRanges, [text.length, text.length] as [number, number]]) {
          const gap = text.slice(gapStart, blockStart);
          for (const found of gap.matchAll(new RegExp(INLINE_MATH_PATTERN, 'g'))) {
            const start = gapStart + (found.index ?? 0);
            matches.push({ from: pos + start, to: pos + start + found[0].length, latex: found[1], displayMode: false });
          }
          gapStart = blockEnd;
        }
        return true;
      });

      if (matches.length === 0) return;
      const tr = view.state.tr;
      matches
        .sort((x, y) => y.from - x.from)
        .forEach(({ from, to, latex, displayMode }) => {
          tr.replaceWith(from, to, mathType.create({ latex, displayMode }));
        });
      tr.setMeta('addToHistory', false);
      view.dispatch(tr);
    };

    return [
      new Plugin({
        key: new PluginKey('mathConversion'),
        appendTransaction(transactions) {
          if (!transactions.some((transaction) => transaction.docChanged)) return null;
          // Creating a NodeView-backed node synchronously inside
          // appendTransaction can fire while React is still mid-render for
          // the keystroke that triggered it ("flushSync was called from
          // inside a lifecycle method"). Deferring to a microtask lets that
          // render finish first, so the conversion becomes its own
          // independent update cycle instead of nesting inside the original one.
          queueMicrotask(() => {
            if (extension.editor.isDestroyed) return;
            convertAll();
          });
          return null;
        },
      }),
    ];
  },
});

interface ToolbarButtonProps {
  onClick: () => void;
  active: boolean;
  title: string;
  large?: boolean;
  children: React.ReactNode;
}

const ToolbarButton: React.FC<ToolbarButtonProps> = ({ onClick, active, title, large, children }) => (
  <button
    type="button"
    onMouseDown={(e) => e.preventDefault()} // keep the editor selection from collapsing before the command runs
    onClick={onClick}
    title={title}
    aria-label={title}
    aria-pressed={active}
    className={`${large ? 'min-w-[38px] h-10 flex items-center justify-center' : 'px-2.5 py-1.5'} flex-shrink-0 rounded-lg text-sm font-medium transition-colors duration-150 ease-apple ${
      active ? 'bg-accent text-white' : 'text-text-secondary hover:bg-secondary hover:text-text-main'
    }`}
  >
    {children}
  </button>
);

// React StrictMode's dev-only double-mount can hand back a not-yet-fully-
// initialized (or already-torn-down) editor instance for one render pass;
// guard every access instead of assuming `.storage.markdown` is there.
const getMarkdownStorage = (editor: ReturnType<typeof useEditor>): { getMarkdown: () => string } | null =>
  (editor?.storage as any)?.markdown ?? null;

// Recursively rewrites any `image://<id>` node src in a copied slice to the
// image's real data URL — used by transformCopied below so a native OS
// copy (Cmd/Ctrl+C) puts a real, portable image in the clipboard instead of
// a reference that only means anything inside this app. Reconstructing the
// slice's Fragment this way (rather than mutating in place) matches how
// ProseMirror nodes are meant to be transformed: they're immutable.
const resolveImageSrcsInNode = (node: ProseMirrorNode, images: Images): ProseMirrorNode => {
  if (node.type.name === 'image' && typeof node.attrs.src === 'string' && node.attrs.src.startsWith('image://')) {
    const resolved = images[node.attrs.src.slice('image://'.length)];
    return resolved ? node.type.create({ ...node.attrs, src: resolved }, node.content, node.marks) : node;
  }
  if (node.content.childCount === 0) return node;
  const mappedChildren: ProseMirrorNode[] = [];
  node.content.forEach(child => mappedChildren.push(resolveImageSrcsInNode(child, images)));
  return node.copy(Fragment.from(mappedChildren));
};

// The inverse of resolveImageSrcsInNode above — used by transformPasted so
// that cutting/copying an image node and pasting it back (the normal way to
// move or duplicate one within the editor) re-registers it as an
// `image://<id>` reference instead of leaving the raw data URL inline: the
// clipboard slice from transformCopied always carries a resolved data URL
// (never an `image://` reference, since that scheme means nothing outside
// this app), so this is what a paste of that same slice sees coming back in.
const rewriteBase64ImagesInNode = (node: ProseMirrorNode, onImagePasted: (dataUrl: string) => string): ProseMirrorNode => {
  if (node.type.name === 'image' && typeof node.attrs.src === 'string' && node.attrs.src.startsWith('data:')) {
    const imageId = onImagePasted(node.attrs.src);
    return node.type.create({ ...node.attrs, src: `image://${imageId}` }, node.content, node.marks);
  }
  if (node.content.childCount === 0) return node;
  const mappedChildren: ProseMirrorNode[] = [];
  node.content.forEach(child => mappedChildren.push(rewriteBase64ImagesInNode(child, onImagePasted)));
  return node.copy(Fragment.from(mappedChildren));
};

const RichTextEditor = forwardRef<RichTextEditorHandle, RichTextEditorProps>(({ value, noteId, onChange, onImagePasted, images, toolbarExtras, compact = false, isEditing = false, selectsTitle = false, scrollToBlockOrdinal, onScrollComplete }, ref) => {
  const { t } = useTranslation();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isStylesOpen, setIsStylesOpen] = useState(false);
  // editorProps below is fixed at construction (useEditor's deps are `[]`,
  // to avoid tearing down/rebuilding the whole editor whenever `images`
  // changes) — this ref is what lets transformCopied still see the latest
  // images on every copy, the same problem ImagesContext solves for the
  // image node view above.
  const imagesRef = useRef(images);
  useEffect(() => { imagesRef.current = images; }, [images]);
  // Same live-value problem as imagesRef above, for transformPasted below.
  const onImagePastedRef = useRef(onImagePasted);
  useEffect(() => { onImagePastedRef.current = onImagePasted; }, [onImagePasted]);

  const editor = useEditor({
    // The toolbar shows what the caret is in, so moving it counts too.
    shouldRerenderOnTransaction: true,
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
        codeBlock: false,
      }),
      CodeBlockLowlight.extend({
        addNodeView() { return ReactNodeViewRenderer(CodeBlockView); },
      }).configure({ lowlight }),
      // Overrides StarterKit's own Paragraph purely for markdown
      // serialization — see MarkdownAwareParagraph's own comment above.
      MarkdownAwareParagraph,
      // allowBase64: true — without it, TiptapImage's parseHTML rejects any
      // `<img src="data:...">`, so pasting back a slice this editor itself
      // just copied/cut (transformCopied always resolves `image://` to a
      // real data URL) silently drops the image instead of restoring it.
      // transformPasted below immediately re-registers it as `image://<id>`,
      // so raw base64 never actually lands in the document.
      ResolvingImage.configure({ allowBase64: true }),
      Placeholder.configure({ placeholder: t('richEditor.placeholder') }),
      Markdown.configure({ html: false, transformPastedText: true, transformCopiedText: true }),
      Tasks,
      Task.configure({ a11y: { checkboxLabel: () => t('task.done') } }),
      JoinAdjacentLists,
      ArrowInputRules,
      MathNode,
      MathConversion,
      FindHighlight,
    ],
    content: value,
    onUpdate: ({ editor }) => {
      const markdownStorage = getMarkdownStorage(editor);
      if (markdownStorage) onChange(markdownStorage.getMarkdown());
    },
    editorProps: {
      attributes: {
        class: 'rich-editor-content',
      },
      handlePaste: (view, event) => {
        const items = event.clipboardData?.items;
        if (!items) return false;
        for (let i = 0; i < items.length; i++) {
          const item = items[i];
          if (item.kind === 'file' && item.type.startsWith('image/')) {
            const file = item.getAsFile();
            if (file) {
              event.preventDefault();
              insertImageFile(file);
            }
            return true;
          }
        }
        return false;
      },
      handleDrop: (view, event) => {
        const files = event.dataTransfer?.files;
        if (files && files.length > 0 && files[0].type.startsWith('image/')) {
          event.preventDefault();
          insertImageFile(files[0]);
          return true;
        }
        return false;
      },
      // Copying normally puts Markdown on the clipboard as plain text (see
      // Markdown's transformCopiedText), so a copied section keeps its
      // headings and lists when pasted into the MD view or another editor.
      // But text copied from within a single line, like a note's title
      // pasted into its file name, should be that text as shown: not
      // "# \[2026-12-14\] Title" with the heading mark and escapes. Only a
      // selection of plain text within one block is copied that way;
      // anything spanning blocks, or holding an image or formula, falls
      // through (null) to the Markdown serializer.
      // Room for the phone header, which lies over the top of the note.
      scrollMargin: { top: 64, bottom: 16, left: 0, right: 0 },
      scrollThreshold: { top: 64, bottom: 16, left: 0, right: 0 },
      clipboardTextSerializer: (slice) => {
        let textblocks = 0;
        let plainInline = true;
        slice.content.descendants(node => {
          if (node.isTextblock) textblocks += 1;
          else if (node.isInline && !node.isText && node.type.name !== 'hardBreak') plainInline = false;
          else if (node.isLeaf && !node.isText && !node.isInline) plainInline = false;
          return true;
        });
        if (textblocks !== 1 || !plainInline) return null as unknown as string;
        return slice.content.textBetween(0, slice.content.size, '\n', '\n');
      },
      // A native OS copy (Cmd/Ctrl+C) serializes straight from the doc
      // model, where an image's src is still `image://<id>` (see
      // ResolvingImage's own comment) — left alone, whatever gets pasted
      // elsewhere would show a broken image. This resolves it to the real
      // data URL first, in the copied slice only; the document itself is
      // untouched.
      transformCopied: (slice) => {
        const mappedChildren: ProseMirrorNode[] = [];
        slice.content.forEach(child => mappedChildren.push(resolveImageSrcsInNode(child, imagesRef.current)));
        return new Slice(Fragment.from(mappedChildren), slice.openStart, slice.openEnd);
      },
      // The other half of transformCopied above: a paste of that same
      // resolved-data-URL slice (e.g. cutting an image and pasting it
      // elsewhere to move it) re-registers the image instead of leaving a
      // raw data URL sitting in the document.
      transformPasted: (slice) => {
        const mappedChildren: ProseMirrorNode[] = [];
        slice.content.forEach(child => mappedChildren.push(rewriteBase64ImagesInNode(child, onImagePastedRef.current)));
        return new Slice(Fragment.from(mappedChildren), slice.openStart, slice.openEnd);
      },
    },
  }, []);

  const insertImageFile = async (file: File) => {
    const dataUrl = await compressImageFile(file);
    if (editor) {
      const imageId = onImagePasted(dataUrl);
      editor.chain().focus().setImage({ src: `image://${imageId}`, alt: file.name }).run();
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) insertImageFile(file);
    e.target.value = ''; // allow uploading the same file again
  };

  // Keep the editor in sync with external changes (undo/redo, switching
  // notes) without fighting the user's own typing: only push `value` in
  // when it actually differs from what the editor would itself produce,
  // and skip re-emitting `onUpdate` for that programmatic write.
  //
  // Opening another note also starts the editor's undo history afresh.
  // Left in it, the switch to this note was itself an undoable step, so
  // Ctrl+Z brought back the previously open note's content, which was then
  // saved over this note. Other outside changes to the same note (restoring
  // a version, inserting an AI reply) stay undoable.
  const historyNoteIdRef = useRef(noteId);
  useEffect(() => {
    const markdownStorage = getMarkdownStorage(editor);
    if (!editor || !markdownStorage) return;
    const currentMarkdown = markdownStorage.getMarkdown();
    if (value !== currentMarkdown) {
      editor.commands.setContent(value, { emitUpdate: false });
    }
    if (noteId !== historyNoteIdRef.current) {
      historyNoteIdRef.current = noteId;
      const { state } = editor;
      editor.view.updateState(EditorState.create({ schema: state.schema, doc: state.doc, plugins: state.plugins }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, noteId, editor]);

  useEffect(() => {
    const title = editor?.state.doc.firstChild;
    if (!selectsTitle || !editor || title?.type.name !== 'heading') return;
    editor.chain().setTextSelection({ from: 1, to: 1 + title.content.size }).focus().run();
  }, [selectsTitle, editor]);

  // Jumps to the ordinal-th heading/list-item node in the document — see
  // findBlockOrdinal in utils/markdownParser.ts. ProseMirror's own
  // doc.descendants() walk visits nodes in document order (parent before
  // its own children), the same order that ordinal was computed in, so the
  // count-as-you-go below lands on the same block regardless of the two
  // completely different parsers involved.
  useEffect(() => {
    if (scrollToBlockOrdinal == null || !editor) return;
    let count = 0;
    let targetPos: number | null = null;
    editor.state.doc.descendants((node, pos) => {
      if (targetPos !== null) return false;
      if (['heading', 'listItem', 'taskItem'].includes(node.type.name)) {
        if (count === scrollToBlockOrdinal) {
          targetPos = pos;
          return false;
        }
        count++;
      }
      return true;
    });
    if (targetPos !== null) {
      const dom = editor.view.nodeDOM(targetPos);
      if (dom instanceof HTMLElement) {
        dom.scrollIntoView({ block: 'start', behavior: 'smooth' });
      }
    }
    onScrollComplete?.();
  }, [scrollToBlockOrdinal, editor, onScrollComplete]);

  useImperativeHandle(ref, () => ({
    findMatches: (query, matchCase) => {
      if (!editor || !query) return [];
      const matches: TextMatch[] = [];
      editor.state.doc.descendants((node, pos) => {
        if (!node.isTextblock) return true;
        // Text of the block with each non-text inline node (formula, image,
        // line break) as one placeholder char, mapped back to positions.
        let text = '';
        const positions: number[] = [];
        node.forEach((child, offset) => {
          const piece = child.isText ? child.text ?? '' : '\uFFFC';
          for (let i = 0; i < piece.length; i++) positions.push(pos + 1 + offset + i);
          text += piece;
        });
        findInText(text, query, matchCase).forEach(({ from, to }) => {
          matches.push({ from: positions[from], to: positions[to - 1] + 1 });
        });
        return false;
      });
      return matches;
    },
    showMatches: (matches, current, reveal) => {
      if (!editor) return;
      const tr = editor.state.tr.setMeta(findHighlightKey, { matches, current }).setMeta('addToHistory', false);
      const target = reveal ? matches[current] : undefined;
      if (target) tr.setSelection(TextSelection.create(tr.doc, target.from, target.to));
      editor.view.dispatch(tr);
      // Scrolled here rather than with tr.scrollIntoView(): ProseMirror only
      // scrolls to the selection while the editor has focus, and focus is in
      // the find bar's input while stepping through matches.
      if (target) editor.view.dom.querySelector('.find-match-current')?.scrollIntoView({ block: 'center' });
    },
    revealCaret: () => {
      if (!editor) return;
      const { top, bottom } = editor.view.coordsAtPos(editor.state.selection.head);
      scrollRangeIntoView(editor.view.dom, top, bottom);
    },
    replaceMatch: (match, replacement) => {
      if (!editor) return;
      const tr = editor.state.tr;
      if (replacement) tr.insertText(replacement, match.from, match.to);
      else tr.delete(match.from, match.to);
      editor.view.dispatch(tr);
    },
    replaceAll: (matches, replacement) => {
      if (!editor || matches.length === 0) return;
      const tr = editor.state.tr;
      [...matches].sort((a, b) => b.from - a.from).forEach(match => {
        if (replacement) tr.insertText(replacement, match.from, match.to);
        else tr.delete(match.from, match.to);
      });
      editor.view.dispatch(tr);
    },
  }), [editor]);

  if (!editor) return null;

  // Inserts a formula at the cursor (turning any selected text into its
  // source) and opens its editor.
  const insertFormula = () => {
    const { from, to, empty } = editor.state.selection;
    const selected = empty ? '' : editor.state.doc.textBetween(from, to, ' ').trim().replace(/^\$+|\$+$/g, '');
    mathStorage(editor).openAt = from;
    editor.chain().focus().insertContentAt({ from, to }, { type: 'math', attrs: { latex: selected, displayMode: false } }).run();
  };

  const heading = (level: 1 | 2 | 3) => (
    <ToolbarButton large={compact} title={t(`richEditor.heading${level}`)} active={editor.isActive('heading', { level })} onClick={() => editor.chain().focus().toggleHeading({ level }).run()}>
      H{level}
    </ToolbarButton>
  );
  const headings = <>{heading(1)}{heading(2)}{heading(3)}</>;
  const quote = (
    <ToolbarButton large={compact} title={t('richEditor.blockquote')} active={editor.isActive('blockquote')} onClick={() => editor.chain().focus().toggleBlockquote().run()}>
      <QuoteIcon className="w-4 h-4" />
    </ToolbarButton>
  );
  const marks = (
    <>
      <ToolbarButton large={compact} title={t('richEditor.bold')} active={editor.isActive('bold')} onClick={() => editor.chain().focus().toggleBold().run()}>
        <BoldIcon className="w-4 h-4" />
      </ToolbarButton>
      <ToolbarButton large={compact} title={t('richEditor.italic')} active={editor.isActive('italic')} onClick={() => editor.chain().focus().toggleItalic().run()}>
        <ItalicIcon className="w-4 h-4" />
      </ToolbarButton>
    </>
  );
  const inlineCode = (
    <ToolbarButton large={compact} title={t('richEditor.inlineCode')} active={editor.isActive('code')} onClick={() => editor.chain().focus().toggleCode().run()}>
      <InlineCodeIcon className="w-4 h-4" />
    </ToolbarButton>
  );
  const blocks = (
    <>
      <ToolbarButton large={compact} title={t('richEditor.codeBlock')} active={editor.isActive('codeBlock')} onClick={() => editor.chain().focus().toggleCodeBlock().run()}>
        <CodeBlockIcon className="w-4 h-4" />
      </ToolbarButton>
      <ToolbarButton large={compact} title={t('richEditor.insertFormula')} active={editor.isActive('math')} onClick={insertFormula}>
        <span className="font-serif text-[15px] leading-none">Σ</span>
      </ToolbarButton>
    </>
  );
  const lists = (
    <>
      <ToolbarButton large={compact} title={t('richEditor.bulletList')} active={editor.isActive('bulletList')} onClick={() => editor.chain().focus().toggleBulletList().run()}>
        <BulletListIcon className="w-4 h-4" />
      </ToolbarButton>
      <ToolbarButton large={compact} title={t('richEditor.orderedList')} active={editor.isActive('orderedList')} onClick={() => editor.chain().focus().toggleOrderedList().run()}>
        <OrderedListIcon className="w-4 h-4" />
      </ToolbarButton>
      <ToolbarButton large={compact} title={t('richEditor.taskList')} active={editor.isActive('taskList')} onClick={() => editor.chain().focus().toggleTaskList().run()}>
        <TaskListIcon className="w-4 h-4" />
      </ToolbarButton>
    </>
  );
  const image = (
    <ToolbarButton large={compact} title={t('richEditor.insertImage')} active={false} onClick={() => fileInputRef.current?.click()}>
      <ImageIcon className="w-4 h-4" />
    </ToolbarButton>
  );
  const divider = <div className="w-px h-5 bg-border-color mx-1 flex-shrink-0"></div>;

  return (
    <div className="h-full w-full flex flex-col">
      {!compact && (
        <div className="flex items-center gap-2 px-3 py-2 border-b border-border-color/70 flex-shrink-0">
          <div className="scroll-row flex items-center gap-1 min-w-0 overflow-x-auto">
            {headings}{divider}{marks}{inlineCode}{divider}{quote}{blocks}{lists}{divider}{image}
          </div>
          {toolbarExtras && <div className="ml-auto flex-shrink-0 flex items-center gap-1.5">{toolbarExtras}</div>}
        </div>
      )}
      <input
        type="file"
        ref={fileInputRef}
        onChange={handleFileChange}
        accept="image/*"
        className="hidden"
      />
      <div className="flex-1 min-h-0">
        <ImagesContext.Provider value={images}>
          <EditorContent editor={editor} className="h-full" />
        </ImagesContext.Provider>
      </div>
      {compact && isEditing && (
        <div role="toolbar" aria-label={t('editor.formatBar')} className="flex-shrink-0 bg-secondary border-t border-border-color/70">
          {isStylesOpen && (
            <div className="flex items-center gap-1 px-2 pt-1">{headings}{divider}{quote}</div>
          )}
          <div className="scroll-row flex items-center justify-between px-1 py-1 overflow-x-auto">
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setIsStylesOpen(open => !open)}
              className={`min-w-[38px] h-10 flex-shrink-0 rounded-lg text-[15px] font-medium ${isStylesOpen ? 'bg-accent/15 text-accent' : 'text-text-secondary'}`}
              aria-label={t('editor.textStyles')}
              aria-expanded={isStylesOpen}
            >
              Aa
            </button>
            {marks}{lists}{image}{inlineCode}{blocks}
          </div>
        </div>
      )}
    </div>
  );
});

RichTextEditor.displayName = 'RichTextEditor';

export default RichTextEditor;
