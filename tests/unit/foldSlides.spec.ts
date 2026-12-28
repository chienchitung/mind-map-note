import { test, expect } from '@playwright/test';
import { foldSlides } from '../../utils/foldSlides';
import { parseMarkdownToMindMap, flattenMindMapNodes } from '../../utils/markdownParser';

test('the mind map folds slides away, and keeps the pictures somebody added', () => {
  const { tree, slidesOf } = foldSlides(parseMarkdownToMindMap([
    '# 課程',
    '## 學習率',
    '- ![畫面截圖](image://a) 00:12、01:20',
    '- ![Screen capture](image://b)',
    '- 太大會震盪',
    '- ![畫面截圖](image://c) 我補充的說明',
    '- ![photo.png](image://d)',
  ].join('\n'), '課程'));
  const nodes = flattenMindMapNodes(tree);
  expect(nodes.map(node => node.imageUrl ?? node.name)).toEqual(['課程', '學習率', '太大會震盪', 'image://c', 'image://d']);
  expect(slidesOf.get(nodes[1].id)).toEqual([
    { imageUrl: 'image://a', times: '00:12、01:20' },
    { imageUrl: 'image://b', times: '' },
  ]);
  // Ids still point at the same lines of the note, so editing hits the right one.
  expect(nodes[2].lineNumber).toBe(4);
});
