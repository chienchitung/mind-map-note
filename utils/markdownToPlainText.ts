// Markdown as the text it shows, for places that hold plain text (search
// previews, a note's file name): no images, link targets, heading marks,
// quote marks, list bullets, emphasis or code marks, and backslash escapes
// undone (\[10/1\] → [10/1]). Line breaks become spaces.
export const markdownToPlainText = (markdown: string): string => markdown
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+\.)\s+(?:\\?\[[ xX]\\?\]\s+)?/gm, '')
    .replace(/(\*\*|__|~~|`)/g, '')
    .replace(/(^|[^\\\w])[*_]([^*_\n]+)[*_](?=$|[^\w])/g, '$1$2')
    .replace(/\\([\\`*_{}[\]()#+\-.!|~<>$])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();

// Whether text looks like it came out of Markdown (worth cleaning on paste).
export const looksLikeMarkdown = (text: string): boolean =>
    /\\[\\`*_{}[\]()#+\-.!|~<>$]|^\s{0,3}#{1,6}\s|\*\*|__|~~|`|!\[|\]\(/m.test(text);
