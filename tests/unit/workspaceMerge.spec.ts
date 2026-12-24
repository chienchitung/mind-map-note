import { test, expect } from '@playwright/test';
import { mergeWorkspaces, makeSyncBase } from '../../utils/workspaceMerge';

// Two devices change the same workspace (notes A and B, and C in folder F)
// since they last synced.

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
const node = (id: string, name: string, parentId: string | null, type = 'file', childrenIds: string[] = []) =>
  ({ id, name, type, parentId, childrenIds, createdAt: 1, updatedAt: 1 });
const start = (): Loose => ({
  tree: {
    root: node('root', 'Root', null, 'folder', ['a', 'b', 'f']),
    a: node('a', 'A', 'root'), b: node('b', 'B', 'root'),
    f: node('f', 'F', 'root', 'folder', ['c']), c: node('c', 'C', 'f'),
  },
  notes: { a: 'a0', b: 'b0', c: 'c0' },
});
const merge = (change: (here: Loose, cloud: Loose) => void): Loose => {
  const here = start(), cloud = start();
  change(here, cloud);
  return mergeWorkspaces(here, cloud, makeSyncBase(start()), name => `${name} (copy)`);
};
const removeB = (workspace: Loose) => {
  delete workspace.tree.b;
  delete workspace.notes.b;
  workspace.tree.root.childrenIds = ['a', 'f'];
};

test('different notes edited: both edits kept', () => {
  const m = merge((here, cloud) => { here.notes.a = 'here'; cloud.notes.b = 'cloud'; });
  expect(m.notes).toMatchObject({ a: 'here', b: 'cloud' });
  expect(m.conflictCount).toBe(0);
});

test('same note edited: this device keeps its text, the other becomes a copy next to it', () => {
  const m = merge((here, cloud) => { here.notes.a = 'here'; cloud.notes.a = 'cloud'; });
  const copy = Object.values(m.tree as Record<string, Loose>).find(n => n.name === 'A (copy)');
  expect(m.notes.a).toBe('here');
  expect(m.notes[copy.id]).toBe('cloud');
  expect(m.conflictCount).toBe(1);
  expect(m.tree.root.childrenIds.slice(0, 2)).toEqual(['a', copy.id]);
});

test('same edit on both: no copy', () => {
  const m = merge((here, cloud) => { here.notes.a = 'same'; cloud.notes.a = 'same'; });
  expect(m.conflictCount).toBe(0);
  expect(m.notes.a).toBe('same');
});

test('new notes from both are kept', () => {
  const m = merge((here, cloud) => {
    here.tree.n1 = node('n1', 'N1', 'root'); here.tree.root.childrenIds.push('n1'); here.notes.n1 = 'x';
    cloud.tree.n2 = node('n2', 'N2', 'f'); cloud.tree.f.childrenIds.push('n2'); cloud.notes.n2 = 'y';
  });
  expect(m.tree.root.childrenIds).toContain('n1');
  expect(m.tree.f.childrenIds).toContain('n2');
  expect(m.notes).toMatchObject({ n1: 'x', n2: 'y' });
});

test('deleted for good elsewhere, untouched here: removed', () => {
  const m = merge((here, cloud) => { removeB(cloud); here.notes.a = 'edit'; });
  expect(m.tree.b).toBeUndefined();
  expect(m.tree.root.childrenIds).not.toContain('b');
});

test('deleted for good elsewhere, edited here: kept', () => {
  const m = merge((here, cloud) => { removeB(cloud); here.notes.b = 'edited'; });
  expect(m.notes.b).toBe('edited');
  expect(m.tree.root.childrenIds).toContain('b');
});

test('renamed here and moved elsewhere: both applied', () => {
  const m = merge((here, cloud) => {
    here.tree.a.name = 'A2';
    cloud.tree.a.parentId = 'f'; cloud.tree.root.childrenIds = ['b', 'f']; cloud.tree.f.childrenIds = ['c', 'a'];
  });
  expect(m.tree.a).toMatchObject({ name: 'A2', parentId: 'f' });
  expect(m.tree.f.childrenIds).toContain('a');
  expect(m.tree.root.childrenIds).not.toContain('a');
});

test('moved to the trash elsewhere: in the trash here', () => {
  const m = merge((here, cloud) => { cloud.tree.b.deletedAt = 5; cloud.tree.root.childrenIds = ['a', 'f']; here.notes.a = 'z'; });
  expect(m.tree.b.deletedAt).toBeTruthy();
  expect(m.tree.root.childrenIds).not.toContain('b');
});

test('only the other device changed something: taken as is', () => {
  const m = merge((_here, cloud) => { cloud.notes.c = 'new'; });
  expect(m.notes.c).toBe('new');
  expect(m.changedLocally).toBe(true);
});

test('only this device changed something: nothing to bring in', () => {
  const m = merge(here => { here.notes.c = 'mine'; });
  expect(m.notes.c).toBe('mine');
  expect(m.changedLocally).toBe(false);
});

test('folder deleted elsewhere, note added to it here: the note moves to the top level', () => {
  const m = merge((here, cloud) => {
    here.tree.n = node('n', 'N', 'f'); here.tree.f.childrenIds.push('n'); here.notes.n = 'q';
    delete cloud.tree.f; delete cloud.tree.c; delete cloud.notes.c; cloud.tree.root.childrenIds = ['a', 'b'];
  });
  expect(m.tree.f).toBeUndefined();
  expect(m.tree.n.parentId).toBe('root');
  expect(m.tree.root.childrenIds).toContain('n');
});
