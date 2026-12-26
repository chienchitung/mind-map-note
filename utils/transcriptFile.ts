import { translate } from '../i18n/translations';

export interface ImportedTranscript {
  transcript: string;
  // `[MM:SS] text` lines, or empty when the file has no times.
  timestampedTranscript: string;
}

export const TRANSCRIPT_ACCEPT = '.txt,.md,.markdown,.srt,.vtt';
const TIMED_LINE = /^\[((?:\d+:)?\d{1,2}:\d{2})\]\s*(.*)$/;
const CUE_TIMES = /^\s*(?:(\d+):)?(\d{1,2}):(\d{2})(?:[.,]\d+)?\s*-->/;

export const isTranscriptFile = (file: File): boolean => /\.(txt|md|markdown|srt|vtt)$/i.test(file.name);

// Formats a running offset (seconds) as `MM:SS`, or `H:MM:SS` once the
// recording passes an hour.
export const formatTimestamp = (totalSeconds: number): string => {
  const wholeSeconds = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(wholeSeconds / 3600);
  const mm = String(Math.floor((wholeSeconds % 3600) / 60)).padStart(2, '0');
  const ss = String(wholeSeconds % 60).padStart(2, '0');
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
};

export interface TranscriptLine { seconds: number | null; text: string }

export const transcriptLines = (transcript: string): TranscriptLine[] =>
  transcript.split('\n').filter(line => line.trim()).map(line => {
    const match = line.match(TIMED_LINE);
    if (!match) return { seconds: null, text: line };
    return { seconds: match[1].split(':').reduce((total, part) => total * 60 + Number(part), 0), text: match[2] };
  });

const parseCues = (text: string): TranscriptLine[] => {
  const cues: TranscriptLine[] = [];
  for (const block of text.split(/\n\s*\n/)) {
    const lines = block.split('\n');
    const at = lines.findIndex(line => CUE_TIMES.test(line));
    if (at < 0) continue;
    const [, hours, minutes, seconds] = lines[at].match(CUE_TIMES)!;
    const words = lines.slice(at + 1).join(' ')
      .replace(/<v(?:\.[^\s>]*)?\s+([^>]+)>/g, '$1：')
      .replace(/<[^>]*>/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!words || cues.at(-1)?.text === words) continue;
    cues.push({ seconds: Number(hours ?? 0) * 3600 + Number(minutes) * 60 + Number(seconds), text: words });
  }
  return cues;
};

export const parseTranscript = (raw: string, isSubtitle: boolean): ImportedTranscript => {
  const text = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
  let lines = isSubtitle ? parseCues(text) : [];
  // The app's own transcript download has a time on every line.
  if (lines.length === 0 && TIMED_LINE.test(text.split('\n')[0])) lines = transcriptLines(text);
  if (lines.length === 0) return { transcript: text, timestampedTranscript: '' };
  return {
    transcript: lines.map(line => line.text).join('\n'),
    timestampedTranscript: lines.map(line => (line.seconds === null ? line.text : `[${formatTimestamp(line.seconds)}] ${line.text}`)).join('\n'),
  };
};

// Text files saved by older Windows programs aren't UTF-8.
const decode = (bytes: ArrayBuffer): string => {
  const [first, second] = new Uint8Array(bytes);
  if (first === 0xff && second === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (first === 0xfe && second === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  for (const encoding of ['utf-8', 'big5', 'gb18030']) {
    try { return new TextDecoder(encoding, { fatal: true }).decode(bytes); } catch { /* the next one */ }
  }
  return new TextDecoder().decode(bytes);
};

export const readTranscriptFile = async (file: File): Promise<ImportedTranscript> => {
  const parsed = parseTranscript(decode(await file.arrayBuffer()), /\.(srt|vtt)$/i.test(file.name));
  if (!parsed.transcript) throw new Error(translate('import.emptyTranscript'));
  return parsed;
};
