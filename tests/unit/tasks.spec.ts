import { test, expect } from '@playwright/test';
import { countTasks, tasksForPreview, toggleTask } from '../../utils/tasks';
import { parseMarkdownToMindMap } from '../../utils/markdownParser';
import { markdownToPlainText } from '../../utils/markdownToPlainText';

const NOTE = '# Plan\n\n- [ ] one\n  - [x] two\n\n```md\n- [ ] an example\n```\n\n1. [ ] three\n- \\[ \\] four\n- [link](x)\n- [ ]';

test('ticks the to-do asked for, and nothing in code', () => {
  expect(countTasks(NOTE)).toBe(5);
  expect(toggleTask(NOTE, 0)).toBe(NOTE.replace('- [ ] one', '- [x] one'));
  expect(toggleTask(NOTE, 1)).toBe(NOTE.replace('[x] two', '[ ] two'));
  expect(toggleTask(NOTE, 2)).toBe(NOTE.replace('1. [ ]', '1. [x]'));
  expect(toggleTask(NOTE, 3)).toBe(NOTE.replace('\\[ \\] four', '[x] four'));
  expect(tasksForPreview('- \\[x\\] a\n- [ ]\n- [ ] b')).toBe('- [x] a\n- [ ] &nbsp;\n- [ ] b');
});

test('the mind map has the words without the box', () => {
  const plan = parseMarkdownToMindMap(NOTE, 'Plan')!;
  expect(plan.children!.map(({ name, checked, prefix }) => [name, checked, prefix])).toEqual([
    ['one', false, '- [ ] '], ['four', false, '- \\[ \\] '], ['[link](x)', undefined, '- '],
  ]);
  expect(plan.children![0].children![0]).toMatchObject({ name: 'two', checked: true });
  expect(markdownToPlainText('- [ ] one\n- [x] two')).toBe('one two');
});
