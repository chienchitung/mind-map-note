// To-dos: list items that start with [ ] or [x]. The brackets may have a
// backslash in front, as notes edited before to-dos worked were saved.
export const TASK_BOX = /^\\?\[([ xX])\\?\](?:\s+|$)/;
const TASK_LINE = /^(\s*(?:>\s?)*(?:[-*+]|\d+[.)])\s+)\\?\[([ xX])\\?\](?=\s|$)/;
const FENCE = /^\s*(`{3,}|~{3,})/;

// Runs over every line with a to-do on it, outside code blocks.
const mapTasks = (markdown: string, change: (line: string, index: number) => string): string => {
    let fence = '';
    let index = 0;
    return markdown.split('\n').map(line => {
        const marker = line.match(FENCE)?.[1][0];
        if (marker) {
            if (!fence) fence = marker;
            else if (fence === marker) fence = '';
            return line;
        }
        return !fence && TASK_LINE.test(line) ? change(line, index++) : line;
    }).join('\n');
};

export const toggleTaskLine = (line: string): string =>
    line.replace(TASK_LINE, (_match, start: string, mark: string) => `${start}[${mark === ' ' ? 'x' : ' '}]`);

// Ticks or unticks the index-th to-do of a note.
export const toggleTask = (markdown: string, index: number): string =>
    mapTasks(markdown, (line, i) => (i === index ? toggleTaskLine(line) : line));

export const countTasks = (markdown: string): number => {
    let count = 0;
    mapTasks(markdown, line => { count += 1; return line; });
    return count;
};

// As marked reads to-dos: no backslashes, and something after the box.
export const tasksForPreview = (markdown: string): string =>
    mapTasks(markdown, line => line.replace(TASK_LINE, (match, start: string, mark: string, offset: number) =>
        `${start}[${mark}]${line.slice(offset + match.length).trim() ? '' : ' &nbsp;'}`));
