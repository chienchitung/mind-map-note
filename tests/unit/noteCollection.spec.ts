import { test, expect } from '@playwright/test';
import { collectNotes, linkCitations, spellOutCitations } from '../../utils/noteCollection';
import type { FileSystemTree } from '../../types';

const node = (id: string, type: 'file' | 'folder', parentId: string | null, childrenIds: string[] = [], extra = {}) =>
  ({ id, name: id, type, parentId, childrenIds, createdAt: Date.UTC(2026, 8, Number(id.match(/\d/)?.[0] ?? 1), 12), ...extra });
const tree = (extra: ReturnType<typeof node>[] = [], root = ['課']) => Object.fromEntries([
  node('root', 'folder', null, root), node('課', 'folder', 'root', ['第2堂', '作業', '第1堂', '空的', ...extra.map(item => item.id)]),
  node('作業', 'folder', '課', ['作業3']), node('作業3', 'file', '作業'),
  node('第1堂', 'file', '課'), node('第2堂', 'file', '課'), node('空的', 'file', '課'), ...extra,
].map(item => [item.id, item])) as FileSystemTree;
const notes = { 第1堂: '甲'.repeat(50), 第2堂: '乙'.repeat(50), 作業3: '丙'.repeat(50), 空的: ' ', 別的: '別的' };

test('all notes in a folder and its folders, numbered, with name, day and folder', () => {
  const { text, ids, included, leftOut } = collectNotes(tree(), notes, '課');
  expect(ids).toEqual(['第2堂', '作業3', '第1堂']);
  expect([included, leftOut]).toEqual([3, []]);
  expect(text).toContain('===== NOTE 1 | 第2堂 | 2026-09-02 =====\n\n乙');
  expect(text).toContain('===== NOTE 2 | 作業3 | 2026-09-03 | 作業 =====\n\n丙');
});

test('numbers stay the same when notes come and go', () => {
  const next = tree([node('第4堂', 'file', '課')]);
  next['課'].childrenIds = ['第4堂', '第1堂'];
  const { text, ids, included } = collectNotes(next, { ...notes, 第4堂: '丁' }, '課', ['第2堂', '作業3', '第1堂']);
  expect(ids).toEqual(['第2堂', '作業3', '第1堂', '第4堂']);
  expect(included).toBe(2);
  expect(text).toMatch(/^===== NOTE 4 \| 第4堂[\s\S]*===== NOTE 3 \| 第1堂/);
});

test('too much to read: the oldest are left out, and named', () => {
  const { included, leftOut, text } = collectNotes(tree(), notes, '課', [], 120);
  expect([included, leftOut]).toEqual([2, ['第1堂']]);
  expect(text).not.toContain('甲');
});

test('sources become links, whatever is in the name', () => {
  const names = ['', '第 1 堂', '<b>*A*</b> $x$ [1]'];
  const nameOf = (number: number) => names[number] || undefined;
  expect(linkCitations('重點。[[note:1]]', nameOf)).toBe('重點。 <a href="#note-1" class="note-source">第 1 堂</a>');
  const odd = linkCitations('兩篇[[note:2, 1]]沒有[[note:9]]', nameOf);
  expect(odd.match(/href="#note-\d"/g)).toEqual(['href="#note-2"', 'href="#note-1"']);
  expect(odd).not.toMatch(/<b>|\*A|\$x|note:|#note-9/);
  // Still arriving, or code.
  expect(linkCitations('重點[[note:', nameOf)).toBe('重點');
  expect(linkCitations('`a[[note:1]]`', nameOf)).toBe('`a[[note:1]]`');
  expect(linkCitations('陣列 [[1, 2], [3, 4]]', nameOf)).toBe('陣列 [[1, 2], [3, 4]]');
  expect(spellOutCitations('重點[[note:1]][[note:9]]。', nameOf)).toBe('重點（第 1 堂）。');
});
