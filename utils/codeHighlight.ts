import { common, createLowlight } from 'lowlight';

// Syntax highlighting for code blocks, shared by the formatted editor and
// the preview: lowlight (highlight.js grammars) with its ~35 common
// languages.
export const lowlight = createLowlight(common);

// Languages offered in a code block's language menu, in menu order. The
// value is what goes after the ``` fence in the markdown.
export const CODE_LANGUAGES: { value: string; label: string }[] = [
    { value: 'python', label: 'Python' },
    { value: 'javascript', label: 'JavaScript' },
    { value: 'typescript', label: 'TypeScript' },
    { value: 'java', label: 'Java' },
    { value: 'c', label: 'C' },
    { value: 'cpp', label: 'C++' },
    { value: 'csharp', label: 'C#' },
    { value: 'go', label: 'Go' },
    { value: 'rust', label: 'Rust' },
    { value: 'kotlin', label: 'Kotlin' },
    { value: 'swift', label: 'Swift' },
    { value: 'php', label: 'PHP' },
    { value: 'ruby', label: 'Ruby' },
    { value: 'r', label: 'R' },
    { value: 'sql', label: 'SQL' },
    { value: 'bash', label: 'Bash' },
    { value: 'shell', label: 'Shell' },
    { value: 'xml', label: 'HTML / XML' },
    { value: 'css', label: 'CSS' },
    { value: 'scss', label: 'SCSS' },
    { value: 'json', label: 'JSON' },
    { value: 'yaml', label: 'YAML' },
    { value: 'markdown', label: 'Markdown' },
    { value: 'diff', label: 'Diff' },
    { value: 'lua', label: 'Lua' },
    { value: 'perl', label: 'Perl' },
    { value: 'graphql', label: 'GraphQL' },
    { value: 'ini', label: 'INI / TOML' },
    { value: 'makefile', label: 'Makefile' },
    { value: 'objectivec', label: 'Objective-C' },
    { value: 'vbnet', label: 'VB.NET' },
];

// Common names people type after ``` that highlight.js knows by another.
export const ALIASES: Record<string, string> = {
    js: 'javascript', jsx: 'javascript', ts: 'typescript', tsx: 'typescript', py: 'python',
    sh: 'bash', zsh: 'bash', html: 'xml', htm: 'xml', svg: 'xml', yml: 'yaml', md: 'markdown',
    'c++': 'cpp', 'c#': 'csharp', cs: 'csharp', golang: 'go', rs: 'rust', kt: 'kotlin',
    rb: 'ruby', toml: 'ini', objc: 'objectivec',
};

export const normalizeLanguage = (language: string | null | undefined): string | null => {
    const name = (language ?? '').trim().toLowerCase();
    if (!name) return null;
    const resolved = ALIASES[name] ?? name;
    return lowlight.registered(resolved) ? resolved : null;
};

export const languageLabel = (language: string | null | undefined): string => {
    const name = (language ?? '').trim();
    const resolved = normalizeLanguage(name);
    return CODE_LANGUAGES.find(entry => entry.value === resolved)?.label ?? name;
};

const escapeHtml = (text: string): string =>
    text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

type HastNode = { type: string; value?: string; tagName?: string; properties?: { className?: string[] }; children?: HastNode[] };

const hastToHtml = (node: HastNode): string => {
    if (node.type === 'text') return escapeHtml(node.value ?? '');
    const inner = (node.children ?? []).map(hastToHtml).join('');
    if (node.type !== 'element') return inner;
    const className = node.properties?.className?.join(' ');
    return `<span${className ? ` class="${escapeHtml(className)}"` : ''}>${inner}</span>`;
};

// The code as HTML with highlight.js token classes, or just escaped when
// the language is unknown or not given.
export const highlightCodeToHtml = (code: string, language: string | null | undefined): string => {
    const resolved = normalizeLanguage(language);
    if (!resolved) return escapeHtml(code);
    try {
        return hastToHtml(lowlight.highlight(resolved, code) as unknown as HastNode);
    } catch {
        return escapeHtml(code);
    }
};

// Menu languages matching a search: by name, by id, or by a common short
// name (js, py, c#, html…); names starting with the search come first.
export const searchLanguages = (query: string): { value: string; label: string }[] => {
    const q = query.trim().toLowerCase();
    if (!q) return CODE_LANGUAGES;
    const aliasTargets = new Set(Object.entries(ALIASES).filter(([alias]) => alias.startsWith(q)).map(([, target]) => target));
    const scored = CODE_LANGUAGES
        .map(entry => {
            const label = entry.label.toLowerCase();
            const score = label.startsWith(q) || entry.value.startsWith(q) ? 0
                : aliasTargets.has(entry.value) ? 1
                : label.includes(q) || entry.value.includes(q) ? 2 : -1;
            return { entry, score };
        })
        .filter(item => item.score >= 0);
    return scored.sort((a, b) => a.score - b.score).map(item => item.entry);
};
