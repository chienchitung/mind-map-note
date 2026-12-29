import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { test, expect, openApp } from '../e2e/helpers';
import { addRecording, wav } from '../e2e/fakeVoice';
import { translations, type TranslationKey } from '../../i18n/translations';
import { samples, type Sample } from './samples';

const OUT = path.resolve(import.meta.dirname, '../../public/landing');

// A backup with the sample's folders; only the sample note has an id used later.
const backup = (sample: Sample) => {
  const at = new Date('2026-12-21T09:00:00').getTime();
  const node = (id: string, name: string, type: string, parentId: string | null, childrenIds: string[] = []) => ({ id, name, type, parentId, childrenIds, createdAt: at, updatedAt: at });
  const tree: Record<string, object> = {};
  const notes: Record<string, string> = {};
  const folders = Object.entries(sample.folders).map(([folder, names], f) => {
    const files = names.map((name, n) => {
      const id = name === sample.name ? 'note1' : `other-${f}-${n}`;
      tree[id] = node(id, name, 'file', `folder-${f}`);
      notes[id] = name === sample.name ? sample.note : `# ${name}\n`;
      return id;
    });
    tree[`folder-${f}`] = node(`folder-${f}`, folder, 'folder', 'root', files);
    return `folder-${f}`;
  });
  tree.root = node('root', 'root', 'folder', null, folders);
  return { app: 'mind-map-note', version: 1, exportedAt: at, tree, notes, images: {} };
};

// Saved as WebP, which only the browser here can write.
const save = async (page: Page, name: string) => {
  await page.mouse.move(700, 5);
  await page.waitForTimeout(700);
  const png = (await page.screenshot({ animations: 'disabled' })).toString('base64');
  const webp = await page.evaluate(async data => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    canvas.getContext('2d')!.drawImage(image, 0, 0);
    return canvas.toDataURL('image/webp', 0.86).split(',')[1];
  }, png);
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, `${name}.webp`), Buffer.from(webp, 'base64'));
};

for (const language of ['zh', 'en'] as const) {
  const sample = samples[language];
  const t = (key: TranslationKey) => translations[language][key] ?? translations.zh[key];

  for (const theme of ['light', 'dark'] as const) {
    test.describe(`${language} ${theme}`, () => {
      test.use({ colorScheme: theme, deviceScaleFactor: 2, viewport: { width: 1120, height: 700 } });

      // Signs up in Chinese, which is what the test helpers read, then
      // loads the sample and changes the language.
      let answered: Promise<void> = Promise.resolve();
      const prepare = async (page: Page) => {
        await page.context().route('https://generativelanguage.googleapis.com/**', async route => {
          await answered;
          const reply = { candidates: [{ content: { role: 'model', parts: [{ text: sample.answer }] }, finishReason: 'STOP', index: 0 }] };
          return route.fulfill({ headers: { 'access-control-allow-origin': '*', 'content-type': 'text/event-stream' }, body: `data: ${JSON.stringify(reply)}\n\n` });
        });
        await openApp(page);
        await page.evaluate(([data, lang]) => {
          const { tree, notes } = JSON.parse(data);
          localStorage.setItem('mind-map-file-tree', JSON.stringify(tree));
          localStorage.setItem('mind-map-notes-content', JSON.stringify(notes));
          localStorage.setItem('mind-map-last-active-note-id', JSON.stringify('note1'));
          localStorage.setItem('mind-map-expanded-folders', JSON.stringify(['folder-0', 'folder-1']));
          localStorage.setItem('mind-map-language', JSON.stringify(lang));
          localStorage.setItem('gemini-api-key', '"sample"');
          localStorage.setItem('groq-api-key', '"sample"');
          sessionStorage.setItem('mind-map-tab-note-id', JSON.stringify('note1'));
        }, [JSON.stringify(backup(sample)), language]);
        await page.reload();
        await expect(page.locator('.rich-editor-content h1, [data-note-reader] h1')).toHaveText(sample.name, { timeout: 20_000 });
      };

      const ask = async (page: Page, name: string) => {
        await save(page, `${name}-1-${language}-${theme}`);
        let answer = () => {};
        answered = new Promise(resolve => { answer = resolve; });
        const box = page.locator(`textarea[aria-label="${t('aiPanel.inputLabel')}"]`);
        await box.fill(sample.question);
        await box.press('Enter');
        await save(page, `${name}-2-${language}-${theme}`);
        answer();
        await expect(page.locator('.chat-bubble').last()).toContainText(sample.answer.split('\n')[0], { timeout: 15_000 });
        await save(page, `${name}-${language}-${theme}`);
      };
      const record = async (page: Page, name: string) => {
        await expect(page.locator(`button[aria-label="${t('voiceNote.stopAndGenerate')}"]`)).toBeVisible();
        // The home page draws a moving wave here (.home-wave in index.css).
        const wave = page.locator('[data-sound-wave]');
        await wave.evaluate(element => { element.style.visibility = 'hidden'; });
        const box = (await wave.boundingBox())!;
        const { width, height } = page.viewportSize()!;
        console.log(name, language, [box.x / width, box.y / height, box.width / width].map(part => `${(part * 100).toFixed(2)}%`).join(' '));
        await page.waitForTimeout(3000);
        await save(page, `${name}-${language}-${theme}`);
        await page.reload();
      };
      const playRecording = async (page: Page, name: string) => {
        await addRecording(page, 'note1', sample.transcript, wav(108));
        await page.locator('[aria-labelledby="drive-title"] button', { hasText: t('drive.browserOnly') }).click();
        await page.locator(`.recording-bar button:text-is("${t('noteRecording.transcript')}")`).click();
        for (const [time, picture] of [['00:19', `${name}-1`], ['00:31', `${name}-2`], ['00:38', name]]) {
          await page.locator(`[data-transcript] button:text-is("${time}")`).click();
          await expect(page.locator('[data-transcript] [aria-current]')).toContainText(time);
          await save(page, `${picture}-${language}-${theme}`);
        }
      };

      test('on a computer', async ({ page }) => {
        await prepare(page);
        const view = (key: TranslationKey) => page.locator(`header button[aria-label="${t(key)}"], header button[title="${t(key)}"]`).first().click();
        await page.locator(`header button[aria-label="${t('header.toggleSidebar')}"]`).click();
        await page.locator(`header button[aria-label="${t('header.voiceNote')}"]`).click();
        await page.locator(`button[aria-label="${t('voiceNote.startRecording')}"]`).click();
        await record(page, 'record');
        await expect(page.locator('.rich-editor-content h1')).toBeVisible();
        await save(page, `write-${language}-${theme}`);
        await view('header.mindMapMode');
        await save(page, `map-${language}-${theme}`);
        await view('header.editorMode');
        await page.locator(`header button[aria-label="${t('header.aiPartner')}"]`).click();
        await ask(page, 'ai');
        await page.locator(`header button[aria-label="${t('header.aiPartner')}"]`).click();
        await page.locator(`header button[aria-label="${t('header.toggleSidebar')}"]`).click();
        // Room for every tab of the side bar in English.
        await page.setViewportSize({ width: 1280, height: 800 });
        await playRecording(page, 'voice');
      });

      test.describe('on a phone', () => {
        test.use({ viewport: { width: 430, height: 932 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 });
        test('note and recording', async ({ page }) => {
          await prepare(page);
          await save(page, `phone-${language}-${theme}`);
          await page.locator(`header button[aria-label="${t('voiceNote.quickRecord')}"]`).tap();
          await record(page, 'phone-record');
          await expect(page.locator('[data-note-reader] h1')).toBeVisible();
          const more = async (key: TranslationKey) => {
            await page.locator(`header button[aria-label="${t('header.moreOptions')}"]`).tap();
            await page.locator('header [role=menu] button', { hasText: t(key) }).first().tap();
          };
          const tab = (key: TranslationKey) => page.locator(`[role=tab]:text-is("${t(key)}")`).tap();
          await tab('header.viewMindMap');
          await save(page, `phone-map-${language}-${theme}`);
          await tab('noteRecording.note');
          await more('header.aiPartner');
          await ask(page, 'phone-ai');
          await playRecording(page, 'phone-voice');
        });
      });
    });
  }
}
