import { useEffect, useState } from 'react';
import type KatexModule from 'katex';

// KaTeX is several hundred KB and most notes have no formulas, so it's
// loaded the first time a formula is shown rather than with the app.
// Until then a formula shows as its source; components showing formulas
// call useKatexReady() so they render again once it has arrived.
let katex: typeof KatexModule | null = null;
let katexLoading: Promise<void> | null = null;
const listeners = new Set<() => void>();

const loadKatex = (): Promise<void> => {
    katexLoading ??= import('katex').then(module => {
        katex = module.default;
        listeners.forEach(listener => listener());
    }).catch(error => {
        katexLoading = null;
        console.error('Failed to load KaTeX:', error);
    });
    return katexLoading;
};

// true once KaTeX is loaded; starts loading it when `needed`.
export const useKatexReady = (needed = true): boolean => {
    const [ready, setReady] = useState(katex !== null);
    useEffect(() => {
        if (katex) { setReady(true); return; }
        if (!needed) return;
        const listener = () => setReady(true);
        listeners.add(listener);
        void loadKatex();
        return () => { listeners.delete(listener); };
    }, [needed]);
    return ready;
};

// AI-generated math occasionally comes back with a doubled backslash before
// a command name (`\\rightarrow` instead of `\rightarrow`) — plausibly the
// model over-escaping backslashes the way it would inside a JSON string.
// `\\` on its own is LaTeX's line-break command, so KaTeX parses that as an
// (invisible) line break immediately followed by the command name spelled
// out as separate italic letters, instead of the intended symbol. A literal
// `\\` immediately butted up against a letter with nothing between them
// isn't a pattern that shows up in genuine LaTeX (an intentional line break
// is followed by whitespace, another command, or a table cell separator,
// never directly by a word) — safe to treat as this mistake and collapse
// back to a single backslash.
const normalizeDoubledBackslashes = (expr: string): string => expr.replace(/\\\\(?=[a-zA-Z])/g, '\\');

// `%` starts a comment in LaTeX, so a percentage written as in prose
// (`\frac{100%}{n}`, common in AI-generated notes) comments out the rest of
// the formula and it fails to render. A comment has no use inside a single
// inline/display formula, so a bare `%` is read as a literal percent sign.
const escapeBarePercents = (expr: string): string => expr.replace(/(?<!\\)%/g, '\\%');

// Shared by MarkdownPreview.tsx (Preview mode / AI chat panel) and
// RichTextEditor's math node (Aa mode) — both need the exact same
// LaTeX-quirk handling so a note renders identically in either view.
export const renderMathToHtml = (rawExpr: string, displayMode: boolean): string => {
    const expr = escapeBarePercents(normalizeDoubledBackslashes(rawExpr));
    if (!katex) {
        void loadKatex();
        const source = expr.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        return `<span class="math-pending">${displayMode ? `$$${source}$$` : `$${source}$`}</span>`;
    }
    try {
        // 'html' only, not the default 'htmlAndMathml' — the MathML branch is
        // meant to be visually hidden (screen-reader-only) via KaTeX's own
        // CSS, but that hiding didn't survive the production build, and
        // DOMPurify separately strips its <semantics>/<annotation> wrapper
        // tags while keeping their raw-LaTeX text content, leaving that stray
        // text sitting visible in the DOM right next to the correctly-
        // rendered symbol. Not worth chasing either issue down when the
        // visible HTML rendering doesn't need MathML at all.
        return katex.renderToString(expr, { throwOnError: false, displayMode, output: 'html' });
    } catch {
        // Malformed LaTeX the renderer itself couldn't recover from — fall
        // back to the original source rather than losing the text.
        // Escaped: this string is used as HTML, and the source is note text.
        const source = expr.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        return displayMode ? `$$${source}$$` : `$${source}$`;
    }
};
