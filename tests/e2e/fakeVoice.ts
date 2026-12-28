import type { BrowserContext, Page } from '@playwright/test';

type Answer = { text: string } | { limited: { seconds: number; done?: string } } | { error: string };

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
const sse = (event: string, data: object) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
const part = (text: string) => ({ text, segments: [{ start: 65, end: 70, text }], duration: 600 });

// Stands in for the transcription backend and Gemini.
export class FakeVoice {
  // Files sent for transcription, with "+n" when n pieces were to be skipped.
  uploads: string[] = [];
  // How many notes Gemini wrote.
  written = 0;
  // Answers still to give; after that, every file is transcribed as its name.
  answers: Answer[] = [];
  // Gemini refuses transcripts containing this.
  refuses = '';
  // What Gemini writes, instead of a heading and one point.
  writes: ((prompt: string) => string) | null = null;
  // Gemini answers only once this is settled.
  hold: Promise<void> = Promise.resolve();

  async connect(context: BrowserContext) {
    await context.addInitScript(() => {
      // A tab that has just opened, before it goes to the site.
      if (location.protocol === 'about:') return;
      localStorage.setItem('gemini-api-key', '"gemini-test"');
      localStorage.setItem('groq-api-key', '"groq-test"');
    });
    await context.route('**/health', route => route.fulfill({ headers: CORS, json: {} }));
    await context.route('**/audio/transcribe/stream', route => {
      const body = route.request().postDataBuffer()!.toString('utf8');
      const name = body.match(/filename="([^"]*)"/)![1];
      const skipped = body.match(/name="skip_chunks"\r\n\r\n(\d+)/)?.[1];
      this.uploads.push(skipped ? `${name}+${skipped}` : name);
      const answer = this.answers.shift() ?? { text: `逐字稿 ${name}` };
      return route.fulfill({
        headers: { ...CORS, 'content-type': 'text/event-stream' },
        body: 'text' in answer ? sse('final', part(answer.text))
          : 'error' in answer ? sse('error', { error_type: 'processing_error', message: answer.error })
          : sse('error', {
            error_type: 'rate_limited', message: 'limited', retry_after_seconds: answer.limited.seconds,
            partial: answer.limited.done ? { ...part(answer.limited.done), chunks: 1, total: 2, language: 'zh' } : null,
          }),
      });
    });
    await context.route('https://generativelanguage.googleapis.com/**', async route => {
      const prompt = route.request().postData() ?? '';
      if (this.refuses && prompt.includes(this.refuses)) {
        return route.fulfill({ status: 400, headers: CORS, json: { error: { code: 400, message: '不行', status: 'INVALID_ARGUMENT' } } });
      }
      const transcript = prompt.match(/(?:逐字稿開始|BEGIN TRANSCRIPT)(?:】)?\\n([^\\"]*)/)?.[1];
      const isProofreading = prompt.includes('alreadyFixed');
      if (!isProofreading) this.written += 1;
      await this.hold;
      const text = isProofreading ? '{"corrections":[],"flags":[],"alreadyFixed":[]}' : this.writes?.(prompt) ?? `# 筆記 ${transcript ?? this.written}\n\n- 重點`;
      const reply = { candidates: [{ content: { role: 'model', parts: [{ text }] }, finishReason: 'STOP', index: 0 }] };
      return route.fulfill({ headers: { ...CORS, 'content-type': 'text/event-stream' }, body: `data: ${JSON.stringify(reply)}\n\n` });
    });
  }
}

export const audioFile = (name: string) => ({ name, mimeType: 'audio/mpeg', buffer: Buffer.from('audio') });
export const textFile = (name: string, text: string | Buffer) => ({ name, mimeType: 'text/plain', buffer: Buffer.from(text as string) });

// As if a voice note had been made for the note, which then opens.
export const addRecording = async (page: Page, noteId: string, timestampedTranscript: string, audio?: Buffer) => {
  await page.evaluate(([id, transcript, base64]) => new Promise<void>((resolve, reject) => {
    const segments = base64 ? [new Blob([Uint8Array.from(atob(base64), c => c.charCodeAt(0))], { type: 'audio/wav' })] : [];
    const open = indexedDB.open('mind-map-voice-recordings', 1);
    open.onsuccess = () => {
      const tx = open.result.transaction('recordings', 'readwrite');
      tx.objectStore('recordings').put({ noteId: id, createdAt: 1_700_000_000_000, transcript, timestampedTranscript: transcript, segments, totalBytes: 5 });
      tx.oncomplete = () => { open.result.close(); resolve(); };
      tx.onerror = () => reject(tx.error);
    };
  }), [noteId, timestampedTranscript, audio?.toString('base64') ?? '']);
  await page.reload();
};

// A quiet recording of the given length.
export const wav = (seconds: number): Buffer => {
  const rate = 8000;
  const data = Buffer.alloc(rate * seconds, 128);
  const header = Buffer.alloc(44);
  header.write('RIFF', 0); header.writeUInt32LE(36 + data.length, 4); header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(1, 22);
  header.writeUInt32LE(rate, 24); header.writeUInt32LE(rate, 28); header.writeUInt16LE(1, 32); header.writeUInt16LE(8, 34);
  header.write('data', 36); header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
};
