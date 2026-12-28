// Puts the slides collected from a video into the note written from it. The
// model marks where each belongs with a hidden `<!--shot:SECONDS-->`, a time
// at which it was shown (see generateNoteFromTranscript). Slides it left out
// go to a section of their own at the end, so that none is missing.
import { translate } from '../i18n/translations';
import { formatTimestamp } from './transcriptFile';
import type { VideoSlide } from './videoSlides';

const MARKER = /<!--shot:(\d+)-->/g;
const HEADING = /^#{1,6}\s/;
const LIST_ITEM = /^(\s*)(?:[-*+]|\d+\.)\s/;
const FENCE = /^\s*(```|~~~)/;
// A marker this far from every slide's time means none of them.
const NEAR_SECONDS = 15;
// Each picture is stored with the note; the ones shown longest are kept.
const MAX_SLIDES = 80;

const length = (slide: VideoSlide) => slide.shown.reduce((sum, { from, to }) => sum + to - from, 0);

const distance = (slide: VideoSlide, seconds: number) =>
  Math.min(...slide.shown.map(({ from, to }) => Math.max(0, from - seconds, seconds - to)));

export const placeSlides = (markdown: string, allSlides: VideoSlide[], addImage: (dataUrl: string) => string): string => {
  const chosen = new Set([...allSlides].sort((a, b) => length(b) - length(a)).slice(0, MAX_SLIDES));
  const slides = allSlides.filter(slide => chosen.has(slide));
  const waiting = new Set(slides);
  const picture = (slide: VideoSlide): string => {
    waiting.delete(slide);
    const times = slide.shown.map(({ from }) => formatTimestamp(from)).join(translate('voiceNote.timeSeparator'));
    return `- ![${translate('voiceNote.screenshotAlt')}](image://${addImage(slide.dataUrl)}) ${times}`;
  };

  const lines: string[] = [];
  let indent = '';
  let isInCode = false;
  // Pictures marked inside a block of code wait until it ends.
  let held: string[] = [];
  for (const line of markdown.split('\n')) {
    const marked = [...line.matchAll(MARKER)].map(match => Number(match[1]));
    const text = marked.length > 0 ? line.replace(MARKER, '').trimEnd() : line;
    if (marked.length === 0 || text.trim()) lines.push(text);
    if (FENCE.test(text)) isInCode = !isInCode;
    else if (!isInCode && text.trim()) {
      const item = text.match(LIST_ITEM);
      if (HEADING.test(text)) indent = '';
      else if (item) indent = `${item[1]}  `;
      else if (!/^\s/.test(text)) indent = '';
    }
    for (const seconds of marked) {
      const [nearest] = [...slides].sort((a, b) => distance(a, seconds) - distance(b, seconds));
      if (nearest && waiting.has(nearest) && distance(nearest, seconds) <= NEAR_SECONDS) held.push(indent + picture(nearest));
    }
    if (!isInCode) {
      lines.push(...held);
      held = [];
    }
  }
  lines.push(...held);
  if (waiting.size > 0) {
    while (lines.length > 0 && !lines[lines.length - 1].trim()) lines.pop();
    lines.push('', `## ${translate('voiceNote.otherSlides')}`, '', ...[...waiting].map(picture));
  }
  return lines.join('\n');
};
