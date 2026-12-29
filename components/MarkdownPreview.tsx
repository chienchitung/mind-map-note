import React, { useEffect, useMemo, useRef } from 'react';
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import 'katex/dist/katex.min.css';
import { renderMathToHtml, useKatexReady } from '../utils/renderMathToHtml';
import { Images } from '../types';
import { countTasks, tasksForPreview, toggleTask } from '../utils/tasks';
import { highlightCodeToHtml, languageLabel } from '../utils/codeHighlight';
import { useTranslation } from '../contexts/LanguageContext';

// marked's CommonMark-compliant `**bold**` parsing mis-pairs multiple bold
// spans on the same line when they abut CJK text/punctuation with no
// surrounding whitespace — e.g. `**A（X）**或**B（Y）**` (extremely common
// in Chinese output, since CJK prose doesn't use spaces between words)
// resolves as `**A（X）` + `<strong>或</strong>` + `B（Y）**` instead of two
// separate bold spans. This bypasses marked's own delimiter-run resolution
// entirely: pairing `**` markers strictly left-to-right (1st opens, 2nd
// closes, 3rd opens, ...) and emitting literal `<strong>` tags, which
// marked passes through unchanged, matches what's virtually always
// intended and sidesteps the ambiguity altogether. Code fences/spans are
// left untouched, since a literal `**` inside one (e.g. Python's `2**3`)
// isn't emphasis.
const convertBoldMarkersToHtml = (text: string): string => {
    const segments = text.split(/(```[\s\S]*?```|`[^`\n]*`)/);
    return segments
        .map((segment, i) => (i % 2 === 1
            ? segment
            : segment.replace(/\*\*(?!\*)([^\n]+?)(?<!\*)\*\*(?!\*)/g, '<strong>$1</strong>')))
        .join('');
};

// Renders LaTeX math ($$...$$ block, $...$ inline) via KaTeX before marked
// ever sees it — CommonMark would otherwise mangle LaTeX's own use of `_`,
// `*` and `\` as its own emphasis/escape syntax. Matches are pulled out into
// placeholder tokens (plain private-use-area characters marked won't touch
// or reinterpret) and only substituted back into the HTML *after* marked has
// run, so the final DOMPurify.sanitize() pass still covers the KaTeX output
// too, same as everything else. Skips code fences/spans, so e.g. a shell
// snippet's `$HOME` isn't mistaken for math. The inline pattern requires a
// non-whitespace character on both sides of the `$`s (and no `$`/newline in
// between) so ordinary prose like "$5 and $10" isn't matched as math.
const extractMath = (text: string): { text: string; mathHtml: Record<string, string> } => {
    const mathHtml: Record<string, string> = {};
    let counter = 0;
    const renderMath = (expr: string, displayMode: boolean): string => {
        const token = `MATH${counter++}`;
        mathHtml[token] = renderMathToHtml(expr, displayMode);
        return token;
    };

    const segments = text.split(/(```[\s\S]*?```|`[^`\n]*`)/);
    const processedText = segments
        .map((segment, i) => (i % 2 === 1
            ? segment
            : segment
                .replace(/\$\$([\s\S]+?)\$\$/g, (_match, expr) => renderMath(expr, true))
                .replace(/\$(?!\s)((?:\\\$|[^$\n])+?)(?<!\s)\$/g, (_match, expr) => renderMath(expr, false))))
        .join('');

    return { text: processedText, mathHtml };
};

const openLinksInNewTab = (node: Element) => {
    if (node.tagName !== 'A') return;
    const href = node.getAttribute('href');
    if (!href || href.startsWith('#')) return;
    node.setAttribute('target', '_blank');
    node.setAttribute('rel', 'noopener noreferrer');
};

interface MarkdownPreviewProps {
    markdown: string;
    images: Images;
    // Set by the outline view to jump to a specific heading/list-item —
    // see findBlockOrdinal in utils/markdownParser.ts for what this index
    // means. Optional: callers that don't need outline-jump support (the
    // AI chat panel, the print-only render) can simply omit both.
    scrollToBlockOrdinal?: number | null;
    onScrollComplete?: () => void;
    // With this, to-dos can be ticked.
    onMarkdownChange?: (markdown: string) => void;
}

const MarkdownPreview: React.FC<MarkdownPreviewProps> = ({ markdown, images, scrollToBlockOrdinal, onScrollComplete, onMarkdownChange }) => {
    const containerRef = useRef<HTMLDivElement>(null);
    const { t } = useTranslation();
    const katexReady = useKatexReady(markdown.includes('$'));
    const copyLabel = t('code.copy');
    const plainTextLabel = t('code.plainText');
    const taskLabel = t('task.done');
    const canTick = !!onMarkdownChange;
    const html = useMemo(() => {
        // Resolve the custom "image://" protocol to its base64 data URL only inside
        // the renderer callback, never by substituting it into the markdown string
        // itself. A real photo's data URL can be tens of millions of characters on
        // a single line, and handing that to marked's lexer as literal text can
        // overflow its regex-based block tokenizer ("Maximum call stack size
        // exceeded") — which, with no error boundary to catch it, unmounts the
        // entire app to a blank screen.
        const renderer = new marked.Renderer();
        renderer.image = ({ href, title, text }) => {
            const resolvedHref = href.startsWith('image://') ? images?.[href.slice('image://'.length)] : href;
            if (!resolvedHref) {
                return `<!-- Image not found: ${href} -->`;
            }
            let out = `<img src="${resolvedHref}" alt="${text}"`;
            if (title) out += ` title="${title}"`;
            out += '>';
            return out;
        };

        // The words apart from what is listed under them, which isn't crossed
        // out along with them.
        renderer.listitem = function (item) {
            const [first, ...rest] = item.tokens;
            if (!item.task || !first) return marked.Renderer.prototype.listitem.call(this, item);
            return `<li>${this.checkbox({ checked: !!item.checked })}<div class="task-text">${this.parser.parse([first], !!item.loose)}</div>${this.parser.parse(rest, !!item.loose)}</li>\n`;
        };
        renderer.checkbox = ({ checked }) =>
            `<input type="checkbox" aria-label="${taskLabel}"${checked ? ' checked' : ''}${canTick ? ' data-task' : ' disabled'}>`;

        // Code blocks: highlighted by language, under a bar naming the
        // language with a copy button (wired up by the click handler below).
        renderer.code = ({ text, lang }) => {
            const language = (lang ?? '').split(/\s/)[0];
            const label = languageLabel(language) || plainTextLabel;
            return `<div class="code-block"><div class="code-block-header"><span>${label.replace(/[<>&"]/g, '')}</span>`
                + `<button type="button" class="code-block-copy" data-copy-code>${copyLabel}</button></div>`
                + `<pre><code class="hljs">${highlightCodeToHtml(text, language)}</code></pre></div>`;
        };

        const { text: mathExtractedMarkdown, mathHtml } = extractMath(tasksForPreview(markdown));
        const parsedHtml = marked.parse(convertBoldMarkersToHtml(mathExtractedMarkdown), { renderer });
        let rawHtml = typeof parsedHtml === 'string' ? parsedHtml : '';
        for (const [token, renderedMath] of Object.entries(mathHtml)) {
            rawHtml = rawHtml.split(token).join(renderedMath);
        }

        // Notes may contain content pasted from untrusted sources, so the rendered
        // HTML must be sanitized before it is injected into the DOM.
        // Links open in a new tab: following one in this tab would unload the
        // app, cutting off an AI reply or voice note still being generated.
        // In-page "#" links stay as they are.
        DOMPurify.addHook('afterSanitizeAttributes', openLinksInNewTab);
        try {
            return DOMPurify.sanitize(rawHtml, { ADD_ATTR: ['target'] });
        } finally {
            DOMPurify.removeHook('afterSanitizeAttributes', openLinksInNewTab);
        }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [markdown, images, copyLabel, plainTextLabel, taskLabel, canTick, katexReady]);

    // Jumps to the ordinal-th heading/list-item in the rendered HTML — see
    // findBlockOrdinal in utils/markdownParser.ts. Runs after `html` has
    // already committed to the DOM (dangerouslySetInnerHTML applies during
    // the same commit React runs this effect after), so the query below
    // always sees the up-to-date content.
    useEffect(() => {
        if (scrollToBlockOrdinal == null || !containerRef.current) return;
        const blocks = containerRef.current.querySelectorAll('h1, h2, h3, h4, h5, h6, li');
        const target = blocks[scrollToBlockOrdinal] as HTMLElement | undefined;
        target?.scrollIntoView({ block: 'start', behavior: 'smooth' });
        onScrollComplete?.();
    }, [scrollToBlockOrdinal, html, onScrollComplete]);

    const handleClick = (event: React.MouseEvent) => {
        if (event.target instanceof HTMLInputElement && event.target.hasAttribute('data-task')) {
            // Told apart by their order, so only while both counts agree.
            const boxes = [...containerRef.current!.querySelectorAll('[data-task]')];
            if (boxes.length === countTasks(markdown)) onMarkdownChange?.(toggleTask(markdown, boxes.indexOf(event.target)));
            else event.preventDefault();
            return;
        }
        const button = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-copy-code]');
        if (!button) return;
        const code = button.closest('.code-block')?.querySelector('code')?.textContent ?? '';
        void navigator.clipboard?.writeText(code).then(() => {
            button.textContent = t('code.copied');
            setTimeout(() => { button.textContent = copyLabel; }, 1500);
        }).catch(() => {});
    };

    return (
        <div
            ref={containerRef}
            onClick={handleClick}
            className="markdown-preview"
            dangerouslySetInnerHTML={{ __html: html }}
        />
    );
};

export default MarkdownPreview;