import { test, expect } from '@playwright/test';
import { stripInlineMarkdown } from '../../utils/markdownParser';

// Labels in the outline and on the mind map.
const cases: [string, string][] = [
  ['\\[9/19\\] 說書的發展歷程', '[9/19] 說書的發展歷程'],
  ['**粗體**、*斜體*、~~刪除~~、`code`', '粗體、斜體、刪除、code'],
  ['**\\[重要\\]** 看[這裡](https://example.com/a_b_c)', '[重要] 看這裡'],
  ['3 \\* 4 \\* 5', '3 * 4 * 5'],
  ['snake\\_case 和 other_snake_case', 'snake_case 和 other_snake_case'],
  ['`a\\*b` 和 `**x**`', 'a\\*b 和 **x**'],
  ['x &lt; y &amp;&amp; z', 'x < y && z'],
  ['C:\\Users', 'C:\\Users'],
];
for (const [markdown, label] of cases) {
  test(`label: ${markdown}`, () => { expect(stripInlineMarkdown(markdown)).toBe(label); });
}
