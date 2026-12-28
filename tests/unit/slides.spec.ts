import { test, expect } from '@playwright/test';
import { SlideCollector, THUMB_HEIGHT, THUMB_WIDTH } from '../../utils/slideCollector';
import { placeSlides } from '../../utils/slidePlacement';

// A picture with dark cells where there is text, each 8 pixels wide.
const picture = (cells: [number, number][]) => {
  const pixels = new Uint8ClampedArray(THUMB_WIDTH * THUMB_HEIGHT).fill(255);
  for (const [column, row] of cells) {
    for (let y = 1; y < 7; y++) for (let x = 0; x < 8; x += 2) pixels[(row * 8 + y) * THUMB_WIDTH + column * 8 + x] = 0;
  }
  return pixels;
};
const line = (row: number, from: number, to: number): [number, number][] => Array.from({ length: to - from }, (_, i) => [from + i, row]);

const collect = (shown: [string, [number, number][], number][], extra: (second: number) => [number, number][] = () => []) => {
  let current = '';
  let second = 0;
  const collector = new SlideCollector<string>(() => current, false);
  for (const [name, cells, seconds] of shown) {
    for (let i = 0; i < seconds; i++) {
      collector.until(second);
      current = name;
      collector.add(second, picture([...cells, ...extra(second)]));
      second += 1;
    }
  }
  return collector.finish(second).map(({ image, shown: times }) => `${image}×${times.length}`);
};

const a = [...line(2, 2, 14), ...line(5, 2, 20)];
const b = [...line(2, 3, 20), ...line(8, 2, 25)];
const c = [...line(3, 2, 9), ...line(9, 10, 30)];

test('each page once, also when shown again, and none that was flicked past', () => {
  expect(collect([['a', a, 6], ['x', c, 1], ['b', b, 6], ['a', a, 5], ['c', c, 6]])).toEqual(['a×2', 'b×1', 'c×1']);
});

test('a page built up point by point is kept in its fullest form', () => {
  expect(collect([['1', line(2, 2, 14), 4], ['2', a, 4], ['3', [...a, ...line(8, 2, 16)], 4], ['b', b, 5]])).toEqual(['3×1', 'b×1']);
});

test('two pages that differ in one short line are two', () => {
  expect(collect([['1', [...a, ...line(8, 2, 10)], 6], ['2', [...a, ...line(8, 14, 20)], 6]])).toEqual(['1×1', '2×1']);
});

test('the speaker\'s camera and the pointer make no new pages', () => {
  const camera = (second: number): [number, number][] => [...line(14 + second % 3, 32, 38), ...line(17 - second % 2, 33, 37), [second % 30, 11]];
  expect(collect([['a', a, 30], ['b', b, 30]], camera)).toHaveLength(2);
});

test('slides go where they are marked, the rest to the end', () => {
  const slide = (dataUrl: string, ...from: number[]) => ({ dataUrl, shown: from.map(start => ({ from: start, to: start + 10 })) });
  const slides = [slide('a', 0, 100), slide('b', 20), slide('c', 40)];
  const note = '# 筆記\n<!--shot:105-->\n\n- 一\n  - 二 <!--shot:21-->\n<!--shot:22-->\n<!--shot:900-->\n\n```\ncode\n<!--shot:41-->\n```';
  expect(placeSlides(note, slides, url => url)).toBe(
    '# 筆記\n- ![畫面截圖](image://a) 00:00、01:40\n\n- 一\n  - 二\n    - ![畫面截圖](image://b) 00:20\n\n```\ncode\n```\n    - ![畫面截圖](image://c) 00:40');
  expect(placeSlides('- 一', slides.slice(1), url => url)).toBe(
    '- 一\n\n## 其他畫面\n\n- ![畫面截圖](image://b) 00:20\n- ![畫面截圖](image://c) 00:40');
  expect(placeSlides('- 一\n', [], url => url)).toBe('- 一\n');
});
