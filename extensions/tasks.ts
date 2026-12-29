import { TaskItem, TaskList } from '@tiptap/extension-list';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { TASK_BOX } from '../utils/tasks';

interface SerializerState {
  write: (text: string) => void;
  renderContent: (node: ProseMirrorNode) => void;
  renderList: (node: ProseMirrorNode, indent: string, firstDelimiter: () => string) => void;
}

// The text a list item starts with, whether or not it is in a paragraph.
const leadingText = (item: Element): Text | null => {
  const isBlank = (node: ChildNode) => node.nodeType === Node.TEXT_NODE && !node.textContent?.trim();
  let first = [...item.childNodes].find(node => !isBlank(node));
  if (first instanceof HTMLParagraphElement) first = first.firstChild ?? undefined;
  return first instanceof Text ? first : null;
};

// Turns the items of parsed Markdown that start with a box into to-dos. The
// editor keeps to-dos and other items in lists of their own, so a list with
// both is split where they meet.
const markTasks = (root: HTMLElement) => {
  for (const list of root.querySelectorAll('ul, ol')) {
    const items = [...list.children];
    const boxes = items.map(item => leadingText(item)?.textContent?.trimStart().match(TASK_BOX));
    if (!boxes.some(Boolean)) continue;
    const isMixed = !boxes.every(Boolean);
    const isLoose = !isMixed && items.some(item => item.querySelector(':scope > p'));
    let part: Element | null = null;
    let isTaskPart = false;
    items.forEach((item, index) => {
      const box = boxes[index];
      if (!part || isTaskPart !== !!box) {
        isTaskPart = !!box;
        part = document.createElement(box ? 'ul' : list.tagName);
        if (box) part.setAttribute('data-type', 'taskList');
        else if (list.tagName === 'OL') part.setAttribute('start', String(Number(list.getAttribute('start') ?? 1) + index));
        part.setAttribute('data-tight', String(!isLoose));
        list.before(part);
      }
      if (box) {
        const text = leadingText(item)!;
        text.textContent = text.textContent!.trimStart().slice(box[0].length);
        item.setAttribute('data-type', 'taskItem');
        item.setAttribute('data-checked', String(box[1] !== ' '));
      }
      part.append(item);
    });
    list.remove();
  }
};

export const Tasks = TaskList.extend({
  addAttributes() {
    return {
      tight: {
        default: true,
        parseHTML: element => element.getAttribute('data-tight') !== 'false',
        renderHTML: ({ tight }) => ({ 'data-tight': String(tight) }),
      },
    };
  },
  addStorage() {
    return {
      markdown: {
        serialize: (state: SerializerState, node: ProseMirrorNode) => state.renderList(node, '  ', () => '- '),
        parse: { updateDOM: markTasks },
      },
    };
  },
});

export const Task = TaskItem.extend({
  addStorage() {
    return {
      markdown: {
        serialize(state: SerializerState, node: ProseMirrorNode) {
          state.write(node.attrs.checked ? '[x] ' : '[ ] ');
          state.renderContent(node);
        },
        parse: {},
      },
    };
  },
}).configure({ nested: true });
