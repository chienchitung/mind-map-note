import { translate } from '../i18n/translations';
import { readSseStream } from '../utils/sse';
import { MissingGroqApiKeyError, RateLimitError, InvalidGroqApiKeyError, type PartialTranscription, type TranscriptionResult } from './groqTranscriptionService';
import { getTranscriptionLanguage } from '../utils/transcriptionLanguage';

// The backend's own /audio/transcribe/stream endpoint does everything the
// browser used to do itself (normalize/split via ffmpeg, transcribe via
// Groq, Simplified->Traditional conversion) — see backend/main.py and
// backend/audio_pipeline.py. Falls back to the local dev server so a
// missing env var fails obviously instead of silently trying to hit a
// same-origin path that doesn't exist.
const BACKEND_URL = (import.meta.env.VITE_BACKEND_URL as string | undefined) || 'http://localhost:8000';

// Meeting uploads land on the backend's disk — an unbounded upload could
// exhaust it on its own. 500MB comfortably covers a long recording at
// normal compression; anything bigger is rejected client-side before it's
// ever sent. Mirrors ikea-data-agent's MeetingRecorderModal.jsx MAX_UPLOAD_BYTES.
export const MAX_BACKEND_UPLOAD_BYTES = 500 * 1024 * 1024;

export class FileTooLargeError extends Error {
    constructor() {
        super(translate('groq.fileTooLarge', { maxMb: Math.round(MAX_BACKEND_UPLOAD_BYTES / (1024 * 1024)) }));
        this.name = 'FileTooLargeError';
    }
}

// Render's free tier spins the backend down after inactivity; the first
// request after that can take 30-60s+ just to get a response header back.
// Bounds how long a bodyless /health check waits before assuming this is a
// cold start and retrying once with a clear message, instead of the UI
// hanging on "Uploading..." with no explanation. The real upload/transcribe
// request is never raced against this timeout — only the fast, bodyless
// health check is, so a large file's genuine (possibly minutes-long)
// transfer time is never misread as a cold start.
const COLD_START_TIMEOUT_MS = 25000;

class ColdStartTimeoutError extends Error {}

const withTimeout = <T,>(promise: Promise<T>, ms: number): Promise<T> => {
    let timer: number;
    const timeout = new Promise<T>((_, reject) => {
        timer = window.setTimeout(() => reject(new ColdStartTimeoutError('cold_start_timeout')), ms);
    });
    return Promise.race([promise, timeout]).finally(() => window.clearTimeout(timer));
};

const pingBackendAwake = async (signal: AbortSignal | undefined, onRetrying?: () => void): Promise<void> => {
    try {
        await withTimeout(fetch(`${BACKEND_URL}/health`, { signal }), COLD_START_TIMEOUT_MS);
    } catch (error) {
        if (error instanceof ColdStartTimeoutError) {
            onRetrying?.();
            await fetch(`${BACKEND_URL}/health`, { signal });
            return;
        }
        throw error;
    }
};

export interface BackendTranscribeProgress {
    phase: 'normalizing' | 'splitting' | 'transcribing' | 'rate_limited';
    percent?: number;
    completed?: number;
    total?: number;
    waitSeconds?: number;
}

interface TranscribeViaBackendOptions {
    signal?: AbortSignal;
    onProgress?: (progress: BackendTranscribeProgress) => void;
    onWakeupRetry?: () => void;
}

// How often in a row a wait may bring nothing new before giving up.
const MAX_FRUITLESS_WAITS = 8;
const MIN_WAIT_SECONDS = 30;

const wait = (seconds: number, signal?: AbortSignal): Promise<void> => new Promise((resolve, reject) => {
    // By the clock: a page in the background runs its timers late.
    const endAt = Date.now() + seconds * 1000;
    const end = () => { window.clearInterval(timer); signal?.removeEventListener('abort', abort); };
    const abort = () => { end(); reject(new DOMException('Aborted', 'AbortError')); };
    const timer = window.setInterval(() => { if (Date.now() >= endAt) { end(); resolve(); } }, 500);
    signal?.addEventListener('abort', abort);
    if (signal?.aborted) abort();
});

const append = (done: TranscriptionResult, rest: TranscriptionResult): TranscriptionResult => ({
    text: [done.text, rest.text].filter(Boolean).join(' '),
    segments: [...done.segments, ...rest.segments.map(segment => ({ ...segment, start: segment.start + done.duration, end: segment.end + done.duration }))],
    duration: done.duration + rest.duration,
});

/**
 * Uploads a recorded/selected audio (or video) blob to the backend and
 * returns the combined transcription result. When Groq's hourly or daily
 * limit stops it partway, waits as long as Groq asks and goes on with the
 * rest; what was finished isn't transcribed again.
 */
export const transcribeViaBackend = async (
    audioBlob: Blob,
    filename: string,
    groqApiKey: string,
    options: TranscribeViaBackendOptions = {},
): Promise<TranscriptionResult> => {
    let done: TranscriptionResult = { text: '', segments: [], duration: 0 };
    let resume: PartialTranscription | undefined;
    let fruitlessWaits = 0;
    for (;;) {
        try {
            const result = append(done, await transcribeOnce(audioBlob, filename, groqApiKey, options, resume));
            if (!result.text.trim()) throw new Error(translate('groq.noSpeechDetected'));
            return result;
        } catch (error) {
            if (!(error instanceof RateLimitError)) throw error;
            const { partial } = error;
            const isFurther = partial && partial.chunks > (resume?.chunks ?? 0);
            if (partial) resume = partial;
            if (isFurther) {
                done = append(done, partial);
                fruitlessWaits = 0;
            } else if (++fruitlessWaits > MAX_FRUITLESS_WAITS) {
                throw error;
            }
            const waitSeconds = Math.max(MIN_WAIT_SECONDS, Math.ceil(error.retryAfterSeconds));
            options.onProgress?.({ phase: 'rate_limited', waitSeconds, completed: resume?.chunks, total: resume?.total });
            await wait(waitSeconds, options.signal);
        }
    }
};

const transcribeOnce = async (
    audioBlob: Blob,
    filename: string,
    groqApiKey: string,
    options: TranscribeViaBackendOptions,
    resume: PartialTranscription | undefined,
): Promise<TranscriptionResult> => {
    const { signal, onProgress, onWakeupRetry } = options;

    if (!groqApiKey) {
        throw new MissingGroqApiKeyError();
    }
    if (audioBlob.size > MAX_BACKEND_UPLOAD_BYTES) {
        throw new FileTooLargeError();
    }

    await pingBackendAwake(signal, onWakeupRetry);

    const formData = new FormData();
    formData.append('audio', audioBlob, filename);
    formData.append('groq_api_key', groqApiKey);
    formData.append('language', resume?.language || getTranscriptionLanguage());
    if (resume) formData.append('skip_chunks', String(resume.chunks));

    const response = await fetch(`${BACKEND_URL}/audio/transcribe/stream`, {
        method: 'POST',
        body: formData,
        signal,
    });

    if (!response.ok) {
        const data = await response.json().catch(() => null);
        throw new Error(data?.message || translate('groq.transcriptionFailedHttp', { status: response.status }));
    }

    let finalResult: TranscriptionResult | null = null;
    let rejection: Error | null = null;

    await readSseStream(response, (event, data) => {
        if (event === 'progress') {
            onProgress?.(data as BackendTranscribeProgress);
            return;
        }
        if (event === 'final') {
            finalResult = data as TranscriptionResult;
            return;
        }
        if (event === 'error') {
            rejection = mapBackendError(data);
        }
    });

    if (rejection) throw rejection;
    if (!finalResult) throw new Error(translate('pipeline.noSpeechDetected'));
    return finalResult;
};

const mapBackendError = (data: any): Error => {
    const message: string = data?.message || translate('pipeline.unknownError');
    switch (data?.error_type) {
        case 'missing_groq_key':
            return new MissingGroqApiKeyError();
        case 'invalid_groq_key':
            return new InvalidGroqApiKeyError(message);
        case 'rate_limited':
            return Object.assign(new RateLimitError(message, Number(data?.retry_after_seconds) || 15), { partial: data?.partial ?? undefined });
        case 'no_speech':
            return new Error(translate('groq.noSpeechDetected'));
        case 'too_large':
            return new FileTooLargeError();
        default:
            return new Error(message);
    }
};
