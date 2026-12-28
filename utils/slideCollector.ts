// Finds the pages (slides) shown in a video from small grayscale pictures of
// it, taken about once a second. A page counts once it has stood still for a
// moment, so transitions and pages only flicked past are left out. A page
// shown again is recognised, and one built up point by point is kept in its
// fullest form. When in doubt it keeps one page too many: that is easier to
// put right than one that is missing.

export const THUMB_WIDTH = 320;
export const THUMB_HEIGHT = 180;
const BLOCK = 8;
const COLUMNS = THUMB_WIDTH / BLOCK;
const ROWS = Math.floor(THUMB_HEIGHT / BLOCK);
const BLOCKS = COLUMNS * ROWS;

// Average difference that makes a block a changed one; compression noise and
// a mouse pointer's edge stay below it.
const BLOCK_DELTA = 12;
// Fewer changed blocks than this are the pointer or a blinking cursor.
const MIN_CHANGED = 5;
// The same towards a page from earlier on, which likely had the pointer, and
// the camera, somewhere else.
const MIN_CHANGED_SINCE = 9;
// Blocks a page may lose and still count as built upon.
const MAX_LOST_SHARE = 0.05;
// Blocks that keep changing are the speaker's camera or captions, and don't
// count: lately, or over the whole video. Only in a small part of the
// picture, though: a clip filling it says nothing about the pages after it.
const RECENT_STEPS = 12;
const RECENT_CHANGES = 4;
const OVERALL_CHANGES = 6;
const OVERALL_SHARE = 0.2;
// Captions stay for seconds, so they change less often than a camera does.
const CAPTION_SHARE = 0.06;
const CAPTIONS_FROM = COLUMNS * Math.floor(ROWS * 0.77);
const RESTLESS_SHARE = 0.2;
// The same within one layout of the picture (slide with camera, side by side,
// ...), where the camera may take up more room.
const LAYOUT_MOVING_SHARE = 0.35;
// A slide's background is one exact shade; a filmed room has no such thing.
const ONE_SHADE_SHARE = 0.28;
// How much of the picture somebody filmed moves in, beyond a small camera's.
const FILMED_MOVING_SHARE = 0.1;
// Or, when the camera follows them, in how many pictures this much changes.
const FILMED_CHANGE = 0.07;
const FILMED_CHANGING_SHARE = 0.5;
// Light and dark in one block: there is text or a picture in it.
const CONTENT_RANGE = 40;
const MIN_CONTENT = 3;
export const STILL_SECONDS = 2;
// A picture that never stands still (a clip) is kept once in a while.
const MOVING_SECONDS = 20;
const MOVING_AGAIN_SECONDS = 300;
const JOIN_SECONDS = 30;

export interface Slide<T> {
  image: T;
  // The stretches of the video, in seconds, during which it was shown.
  shown: { from: number; to: number }[];
}

// What changed since the last change of the whole picture.
interface Layout { steps: number; changes: Uint32Array }
interface Look { isOneShade: boolean; pixels: Uint8ClampedArray; hasContent: Uint8Array }
interface Page<T> extends Slide<T> { look: Look; isMoving: boolean; layout: Layout }

const lookAt = (pixels: Uint8ClampedArray): Look => {
  const hasContent = new Uint8Array(BLOCKS);
  for (let block = 0; block < BLOCKS; block++) {
    const left = (block % COLUMNS) * BLOCK;
    const top = Math.floor(block / COLUMNS) * BLOCK;
    let min = 255, max = 0;
    for (let y = top; y < top + BLOCK; y++) {
      for (let x = left; x < left + BLOCK; x++) {
        const value = pixels[y * THUMB_WIDTH + x];
        if (value < min) min = value;
        if (value > max) max = value;
      }
    }
    hasContent[block] = max - min >= CONTENT_RANGE ? 1 : 0;
  }
  const shades = new Uint32Array(256);
  for (const value of pixels) shades[value] += 1;
  let most = 0;
  for (let shade = 1; shade < 255; shade++) most = Math.max(most, shades[shade - 1] + shades[shade] + shades[shade + 1]);
  return { isOneShade: most >= pixels.length * ONE_SHADE_SHARE, pixels, hasContent };
};

const changedBlocks = (a: Look, b: Look): number[] => {
  const changed: number[] = [];
  for (let block = 0; block < BLOCKS; block++) {
    const left = (block % COLUMNS) * BLOCK;
    const top = Math.floor(block / COLUMNS) * BLOCK;
    let difference = 0;
    for (let y = top; y < top + BLOCK; y++) {
      for (let x = left; x < left + BLOCK; x++) {
        const i = y * THUMB_WIDTH + x;
        difference += Math.abs(a.pixels[i] - b.pixels[i]);
      }
    }
    if (difference / (BLOCK * BLOCK) > BLOCK_DELTA) changed.push(block);
  }
  return changed;
};

const newLayout = (): Layout => ({ steps: 0, changes: new Uint32Array(BLOCKS) });

// The blocks a layout's camera is in, with those next to them, which an arm
// reaches now and then.
const movingIn = (layout: Layout): Set<number> => {
  const moving = new Set<number>();
  for (let block = 0; block < BLOCKS; block++) {
    if (layout.changes[block] < OVERALL_CHANGES || layout.changes[block] < layout.steps * OVERALL_SHARE) continue;
    const column = block % COLUMNS;
    for (const row of [-COLUMNS, 0, COLUMNS]) {
      for (let x = Math.max(0, column - 1); x <= Math.min(COLUMNS - 1, column + 1); x++) {
        const next = block - column + row + x;
        if (next >= 0 && next < BLOCKS) moving.add(next);
      }
    }
  }
  return moving.size <= BLOCKS * LAYOUT_MOVING_SHARE ? moving : new Set();
};

export class SlideCollector<T> {
  private pages: Page<T>[] = [];
  private recent: number[][] = [];
  private restless = new Set<number>();
  private overall = new Uint32Array(BLOCKS);
  private steps = 0;
  private layout = newLayout();
  // Steps from one picture without a slide's background to the next.
  private shaded = { steps: 0, lively: 0 };
  private last: { time: number; look: Look } | null = null;
  // The picture the current stretch of standing still began with.
  private still: { since: number; look: Look; isKept: boolean } | null = null;
  private current: Page<T> | null = null;
  private movingSince: number | null = null;
  private lastMovingKept = -Infinity;

  // `takeImage` returns the picture last passed to add(), full size.
  // `holds`: no picture for a while means that nothing changed (a shared
  // screen), not that nobody looked (samples of a video file).
  constructor(private takeImage: () => T, private holds: boolean) {}

  private findRestless(): void {
    const lately = new Uint8Array(BLOCKS);
    for (const step of this.recent) for (const block of step) lately[block] += 1;
    const lasting: number[] = [];
    const recent: number[] = [];
    for (let block = 0; block < BLOCKS; block++) {
      const share = block >= CAPTIONS_FROM ? CAPTION_SHARE : OVERALL_SHARE;
      if (this.overall[block] >= OVERALL_CHANGES && this.overall[block] >= this.steps * share) lasting.push(block);
      else if (lately[block] >= RECENT_CHANGES) recent.push(block);
    }
    const isSmall = lasting.length + recent.length <= BLOCKS * RESTLESS_SHARE;
    this.restless = new Set([...lasting, ...(isSmall ? recent : []), ...movingIn(this.layout)]);
  }

  private isRestless = (block: number): boolean => this.restless.has(block);

  private differs = (a: Look, b: Look): number[] => changedBlocks(a, b).filter(block => !this.isRestless(block));

  // Whether everything on `part` is also on `whole`, which may have more.
  private isPartOf = (part: Look, whole: Look, changed: number[]): boolean => {
    let content = 0;
    for (let block = 0; block < BLOCKS; block++) if (part.hasContent[block] && !this.isRestless(block)) content += 1;
    const lost = changed.filter(block => part.hasContent[block]).length;
    return content >= MIN_CONTENT && lost <= Math.max(1, Math.min(MIN_CHANGED - 1, content * MAX_LOST_SHARE))
      && changed.filter(block => whole.hasContent[block]).length >= changed.length * 0.5;
  };

  // A room with somebody in it, rather than a page.
  private isFilmed = ({ look, layout }: Page<T>): boolean => {
    if (look.isOneShade) return false;
    if (this.shaded.steps > 0 && this.shaded.lively >= this.shaded.steps * FILMED_CHANGING_SHARE) return true;
    return layout.changes.reduce((sum, changes) => sum + (changes > 1 ? 1 : 0), 0) >= BLOCKS * FILMED_MOVING_SHARE;
  };

  private isBlank = (look: Look): boolean => look.hasContent.reduce((sum, has) => sum + has, 0) < MIN_CONTENT;

  // Tells that the last picture stayed until `time`. To be called before the
  // next one replaces it.
  until(time: number): void {
    if (!this.last || !this.still) return;
    const end = this.holds ? time : this.last.time;
    if (this.still.isKept) {
      const shown = this.current?.shown.at(-1);
      if (shown) shown.to = Math.max(shown.to, end);
    } else if (end - this.still.since >= STILL_SECONDS) {
      this.keep(this.still.since, end, false);
    } else if (this.movingSince !== null && end - this.movingSince >= MOVING_SECONDS && end - this.lastMovingKept >= MOVING_AGAIN_SECONDS) {
      this.lastMovingKept = end;
      this.keep(this.movingSince, end, true);
    }
  }

  private keep(from: number, to: number, isMoving: boolean): void {
    const look = this.last!.look;
    if (!isMoving) {
      this.still!.isKept = true;
      this.movingSince = null;
    }
    if (this.isBlank(look)) {
      this.current = null;
      return;
    }
    // The page before first: it is the one that can have been built upon.
    const others = this.pages.filter(page => page !== this.current).reverse();
    for (const page of this.current ? [this.current, ...others] : others) {
      const changed = this.differs(page.look, look);
      const isSame = changed.length < (page === this.current ? MIN_CHANGED : MIN_CHANGED_SINCE);
      if (isSame || this.isPartOf(look, page.look, changed)) {
        this.show(page, from, to);
        return;
      }
      if (page === this.current && this.isPartOf(page.look, look, changed)) {
        page.look = look;
        page.image = this.takeImage();
        this.show(page, from, to);
        return;
      }
    }
    this.current = { image: this.takeImage(), shown: [{ from, to }], look, isMoving, layout: this.layout };
    this.pages.push(this.current);
  }

  private show(page: Page<T>, from: number, to: number): void {
    const last = page.shown.at(-1)!;
    if (page === this.current) last.to = to;
    else page.shown.push({ from, to });
    this.current = page;
  }

  add(time: number, pixels: Uint8ClampedArray): void {
    const look = lookAt(pixels);
    if (!this.last || !this.still) {
      this.last = { time, look };
      this.still = { since: time, look, isKept: false };
      this.movingSince = time;
      return;
    }
    const step = changedBlocks(this.last.look, look);
    this.steps += 1;
    if (!look.isOneShade && !this.last.look.isOneShade) {
      this.shaded.steps += 1;
      if (step.length >= BLOCKS * FILMED_CHANGE) this.shaded.lively += 1;
    }
    const isLocal = step.length <= BLOCKS * RESTLESS_SHARE;
    this.recent.push(isLocal ? step : []);
    if (this.recent.length > RECENT_STEPS) this.recent.shift();
    if (isLocal) {
      this.layout.steps += 1;
      step.forEach(block => { this.overall[block] += 1; this.layout.changes[block] += 1; });
    } else this.layout = newLayout();
    this.findRestless();
    this.last = { time, look };
    if (this.differs(this.still.look, look).length >= MIN_CHANGED) {
      this.still = { since: time, look, isKept: false };
      this.movingSince ??= time;
    }
  }

  // Once the video is over: what moves is known best now, so pages that
  // differ only there turn out to be the same after all.
  finish(time: number): Slide<T>[] {
    this.until(time);
    this.recent = [];
    this.layout = newLayout();
    this.findRestless();
    const moving = new Map(this.pages.map(({ layout }) => [layout, movingIn(layout)]));
    const differs = (a: Page<T>, b: Page<T>) => this.differs(a.look, b.look)
      .filter(block => !moving.get(a.layout)!.has(block) && !moving.get(b.layout)!.has(block));
    // Only the speaker to be seen: of no use next to slides, but all there is
    // when a blackboard is filmed.
    const slides = this.pages.filter(page => !this.isFilmed(page));
    let kept: Page<T>[] = [];
    for (const page of slides.length > 0 ? slides : this.pages) {
      const same = kept.find((other, i) => differs(other, page).length < (i === kept.length - 1 ? MIN_CHANGED : MIN_CHANGED_SINCE));
      if (same) same.shown.push(...page.shown);
      else kept.push(page);
    }
    // The steps of a page built up point by point, now one right after the other.
    kept = kept.filter((page, i) => {
      const next = kept[i + 1];
      if (!next || page.isMoving || next.isMoving) return true;
      if (!this.isPartOf(page.look, next.look, differs(page, next))) return true;
      next.shown.push(...page.shown);
      return false;
    });
    return kept.map(page => ({
      image: page.image,
      shown: joinStretches(page.shown, kept.flatMap(other => (other === page ? [] : other.shown))),
    }));
  }
}

type Stretch = { from: number; to: number };

// Stretches a caption or the like cut in two are one again, unless another
// page came in between.
const joinStretches = (shown: Stretch[], others: Stretch[]): Stretch[] => {
  const joined: Stretch[] = [];
  for (const stretch of [...shown].sort((a, b) => a.from - b.from)) {
    const last = joined.at(-1);
    if (last && stretch.from - last.to <= JOIN_SECONDS && !others.some(({ from }) => from >= last.from && from <= stretch.from)) {
      last.to = Math.max(last.to, stretch.to);
    } else joined.push({ ...stretch });
  }
  return joined;
};
