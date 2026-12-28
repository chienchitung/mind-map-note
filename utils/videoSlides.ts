// Collects the pages shown in a shared screen while it is being recorded, or
// in a video file afterwards (see utils/slideCollector.ts).
import { SlideCollector, THUMB_HEIGHT, THUMB_WIDTH, type Slide } from './slideCollector';

export interface VideoSlide { dataUrl: string; shown: Slide<string>['shown'] }

const MAX_WIDTH = 1280;
const QUALITY = 0.75;
// How many moments of a video file are looked at: one a second in the first
// half hour's worth, further apart in a longer one.
const MAX_SAMPLES = 1800;
const LIVE_INTERVAL_MS = 1000;
const LOAD_TIMEOUT_MS = 20_000;

const createEye = (holds: boolean) => {
  const picture = document.createElement('canvas');
  const thumb = document.createElement('canvas');
  thumb.width = THUMB_WIDTH;
  thumb.height = THUMB_HEIGHT;
  const thumbContext = thumb.getContext('2d', { willReadFrequently: true })!;
  thumbContext.imageSmoothingQuality = 'high';
  const collector = new SlideCollector<string>(() => {
    // Safari can't write WebP and answers with a PNG, which is far larger.
    const webp = picture.toDataURL('image/webp', QUALITY);
    return webp.startsWith('data:image/webp') ? webp : picture.toDataURL('image/jpeg', QUALITY);
  }, holds);
  return {
    look: (time: number, source: CanvasImageSource, width: number, height: number) => {
      if (!width || !height) return;
      collector.until(time);
      const scale = Math.min(1, MAX_WIDTH / width);
      const [w, h] = [Math.round(width * scale), Math.round(height * scale)];
      if (picture.width !== w || picture.height !== h) Object.assign(picture, { width: w, height: h });
      picture.getContext('2d')!.drawImage(source, 0, 0, w, h);
      thumbContext.drawImage(picture, 0, 0, THUMB_WIDTH, THUMB_HEIGHT);
      const { data } = thumbContext.getImageData(0, 0, THUMB_WIDTH, THUMB_HEIGHT);
      const gray = new Uint8ClampedArray(THUMB_WIDTH * THUMB_HEIGHT);
      for (let i = 0; i < gray.length; i++) gray[i] = (data[i * 4] * 299 + data[i * 4 + 1] * 587 + data[i * 4 + 2] * 114) / 1000;
      collector.add(time, gray);
    },
    finish: (time: number): VideoSlide[] => collector.finish(time).map(({ image, shown }) => ({ dataUrl: image, shown })),
  };
};

interface FrameProcessor { readable: ReadableStream<VideoFrame> }
type FrameProcessorClass = new (init: { track: MediaStreamTrack }) => FrameProcessor;

// Null where the browser can't look at a shared screen directly; the
// recorded video is gone through afterwards instead. Frames are handed over
// also while this tab is in the background, where timers and videos rest.
export const watchScreen = (screen: MediaStreamTrack, startedAt: number): { stop: () => VideoSlide[] | null } | null => {
  const Processor = (window as unknown as { MediaStreamTrackProcessor?: FrameProcessorClass }).MediaStreamTrackProcessor;
  if (!Processor) return null;
  const track = screen.clone();
  const reader = new Processor({ track }).readable.getReader();
  const eye = createEye(true);
  let hasFailed = false;
  let lookedAt = -Infinity;
  // A screen where nothing happens sends nothing: the latest frame is held
  // back, so that the last one of a change is never the one left out.
  let held: { frame: VideoFrame; at: number } | null = null;
  const lookAtHeld = () => {
    if (!held) return;
    eye.look((held.at - startedAt) / 1000, held.frame, held.frame.displayWidth, held.frame.displayHeight);
    lookedAt = held.at;
  };
  void (async () => {
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) return;
        const at = Date.now();
        if (held && (held.at - lookedAt >= LIVE_INTERVAL_MS || at - held.at >= LIVE_INTERVAL_MS)) lookAtHeld();
        held?.frame.close();
        held = { frame: value, at };
      }
    } catch (error) {
      hasFailed = true;
      console.warn('Could not follow the shared screen:', error);
    }
  })();
  return {
    stop: () => {
      let slides: VideoSlide[] | null = null;
      try {
        lookAtHeld();
        slides = eye.finish((Date.now() - startedAt) / 1000);
      } catch (error) {
        console.warn('Could not finish the slides:', error);
      }
      held?.frame.close();
      held = null;
      void reader.cancel().catch(() => {});
      track.stop();
      return hasFailed && !slides?.length ? null : slides;
    },
  };
};

const once = (target: HTMLMediaElement, event: string): Promise<void> => new Promise((resolve, reject) => {
  const finish = (settle: () => void) => () => {
    window.clearTimeout(timer);
    target.removeEventListener(event, succeed);
    target.removeEventListener('error', fail);
    settle();
  };
  const succeed = finish(resolve);
  const fail = finish(() => reject(new Error(`video ${event} failed`)));
  const timer = window.setTimeout(fail, LOAD_TIMEOUT_MS);
  target.addEventListener(event, succeed);
  target.addEventListener('error', fail);
});

export const readSlides = async (video: Blob, { signal, onProgress }: {
  signal: AbortSignal;
  onProgress?: (done: number, total: number) => void;
}): Promise<VideoSlide[]> => {
  const url = URL.createObjectURL(video);
  const element = document.createElement('video');
  element.muted = true;
  element.playsInline = true;
  element.preload = 'auto';
  try {
    const loaded = once(element, 'loadeddata');
    element.src = url;
    await loaded;
    // A recording made in a browser doesn't say how long it is: go to its end.
    if (!Number.isFinite(element.duration)) {
      const seeked = once(element, 'seeked');
      element.currentTime = Number.MAX_SAFE_INTEGER;
      await seeked;
    }
    const length = Number.isFinite(element.duration) ? element.duration : element.currentTime;
    if (!length) throw new Error('unknown video length');
    const step = Math.max(1, length / MAX_SAMPLES);
    const total = Math.ceil(length / step);
    const eye = createEye(false);
    for (let i = 0; i < total; i++) {
      signal.throwIfAborted();
      const seeked = once(element, 'seeked');
      element.currentTime = i * step + 0.01;
      await seeked;
      eye.look(i * step, element, element.videoWidth, element.videoHeight);
      onProgress?.(i + 1, total);
    }
    return eye.finish(length);
  } finally {
    element.removeAttribute('src');
    element.load();
    URL.revokeObjectURL(url);
  }
};
