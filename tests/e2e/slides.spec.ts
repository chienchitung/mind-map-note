import { readFile } from 'node:fs/promises';
import { test, expect, openApp, savedNotes } from './helpers';
import { FakeVoice } from './fakeVoice';

test.use({ launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] } });

// A shared tab with a course: 甲, 乙 flicked past, 丙, 甲 again, 丁.
const shareCourse = () => {
  navigator.mediaDevices.getDisplayMedia = async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 1280;
    canvas.height = 720;
    const context = canvas.getContext('2d')!;
    const show = (lines: string[]) => {
      context.fillStyle = '#fff';
      context.fillRect(0, 0, 1280, 720);
      context.fillStyle = '#223';
      context.font = '48px sans-serif';
      lines.forEach((line, i) => context.fillText(line, 80, 120 + i * 90));
    };
    const first = ['Supervised learning', 'Training data with answers'];
    const pages: [number, string[]][] = [
      [0, first], [4000, ['Appendix', 'Something else entirely', 'Nobody reads this']],
      [4600, ['Loss functions', 'Mean squared error', 'Cross entropy']], [8600, first], [12_000, ['Homework', 'Chapter five']],
    ];
    show(first);
    pages.forEach(([at, lines]) => window.setTimeout(() => show(lines), at));
    window.setTimeout(() => { document.title = 'course over'; }, 15_500);
    const sound = new AudioContext();
    return new MediaStream([...canvas.captureStream(10).getVideoTracks(), ...sound.createMediaStreamDestination().stream.getAudioTracks()]);
  };
};

test('every slide of a shared course gets into the note, once', async ({ page }) => {
  test.setTimeout(60_000);
  const fake = new FakeVoice();
  await fake.connect(page.context());
  const prompts: string[] = [];
  fake.writes = prompt => {
    prompts.push(prompt);
    // Gemini places the second slide and forgets the others.
    const marker = [...prompt.matchAll(/<!--shot:\d+-->(?= \d\d:\d\d–)/g)][1]?.[0] ?? '';
    return `# 課程\n\n## 損失函數\n\n- 均方誤差\n${marker}\n- 交叉熵`;
  };
  await openApp(page);
  await page.evaluate(shareCourse);
  await page.locator('header button[aria-label="語音筆記"]').click();
  const window = page.locator('[role=dialog][aria-label="語音筆記"], [role=dialog]').last();
  await window.getByText('同時擷取分享分頁的聲音').click();
  await window.getByText('每一頁投影片都會放進筆記').click();
  await window.locator('button[aria-label="開始錄音"]').click();
  await expect(page).toHaveTitle('course over', { timeout: 30_000 });
  await window.locator('button[aria-label="停止並生成筆記"]').click({ timeout: 10_000 });
  const downloading = page.waitForEvent('download');
  await window.locator('button:has-text("下載影片檔")').click();
  const video = await readFile(await (await downloading).path());
  await window.locator('button:has-text("繼續產生筆記")').click();

  const check = async (name: string) => {
    await expect.poll(async () => Object.keys(await savedNotes(page)), { timeout: 20_000 }).toContain(name);
    const note = (await savedNotes(page))[name];
    expect(note).not.toContain('<!--');
    expect(note).toMatch(/- 均方誤差\n {2}- !\[畫面截圖\]\(image:\/\/[\w-]+\) 00:0[3-6]\n- 交叉熵\n\n## 其他畫面\n\n- !\[畫面截圖\]\(image:\/\/[\w-]+\) 00:0[01]、00:(0[7-9]|10)\n- !\[畫面截圖\]\(image:\/\/[\w-]+\) 00:1[1-4]\s*$/);
  };
  await check('課程');
  expect(prompts[0]).toContain('[01:05]');

  await page.locator('[aria-labelledby="drive-title"] button:has-text("只存在這個瀏覽器")').click();

  // The downloaded video, imported: the slides are found in the file.
  fake.writes = prompt => {
    const marker = [...prompt.matchAll(/<!--shot:\d+-->(?= \d\d:\d\d–)/g)][1]?.[0] ?? '';
    return `# 匯入\n\n## 損失函數\n\n- 均方誤差\n${marker}\n- 交叉熵`;
  };
  await page.locator('header button[aria-label="語音筆記"]').click();
  await window.locator('[role=tab]:has-text("匯入檔案")').click();
  await window.locator('input[type=file]').setInputFiles({ name: 'course.webm', mimeType: 'video/webm', buffer: video });
  await check('匯入');

  // On the mind map the slides stay folded away until asked for.
  await page.locator('button[aria-label="心智圖模式"]').click();
  const map = page.locator('svg.cursor-move');
  await expect(map).toContainText('均方誤差');
  await expect(map.locator('img')).toHaveCount(0);
  await expect(map).not.toContainText('00:');
  await map.locator('button[aria-label="看投影片（2 張）"]').click();
  const viewer = page.locator('[role=dialog][aria-label="「其他畫面」的投影片"]');
  await expect(viewer).toContainText('1 / 2');
  await expect.poll(() => viewer.locator('img').evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(1280);
  await page.keyboard.press('ArrowRight');
  await expect(viewer).toContainText('2 / 2');
  await page.keyboard.press('Escape');
  await expect(viewer).toHaveCount(0);
});
