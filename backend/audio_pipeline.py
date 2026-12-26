"""
Audio ingestion pipeline: normalize (extract audio track, downmix/resample),
split into Groq-sized chunks, and transcribe via Groq's Whisper API.

normalize_audio() and _split_audio_ffmpeg() both shell out to the ffmpeg/
ffprobe binaries directly rather than decoding audio in-process. Decoding a
long recording's full PCM into Python memory (e.g. via pydub) is exactly the
memory-risk pattern this backend exists to replace (the browser did the same
thing via AudioContext.decodeAudioData before this backend existed) — an
hour-plus recording can be several hundred MB of raw PCM, which reliably
exceeds Render's free-tier 512MB RAM. Invoking ffmpeg as a subprocess instead
keeps decoding inside ffmpeg's own bounded streaming buffers, so peak added
memory in this process stays small regardless of recording length.
"""
import asyncio
import json
import os
import re
import shutil
import subprocess
import tempfile
from pathlib import Path
from typing import Awaitable, Callable, Optional

import httpx

try:
    from opencc import OpenCC
    # Whisper transcribes Mandarin speech as Simplified characters regardless
    # of the speaker's accent/region. s2twp converts Simplified -> Traditional
    # with Taiwan phrasing conventions (matches the client's previous
    # opencc-js 'cn'->'twp' conversion, now moved server-side).
    _S2TWP_CONVERTER = OpenCC("s2twp")
    OPENCC_AVAILABLE = True
except ImportError:
    _S2TWP_CONVERTER = None
    OPENCC_AVAILABLE = False

NORMALIZED_AUDIO_FORMAT = "mp3"
GROQ_TRANSCRIPTION_MODEL = os.getenv("GROQ_WHISPER_MODEL", "whisper-large-v3-turbo")
GROQ_TRANSCRIPTIONS_URL = "https://api.groq.com/openai/v1/audio/transcriptions"

# Groq caps direct (multipart) file uploads at 25MB on the free tier. Chunk
# size is picked as a safety margin under that limit.
GROQ_MAX_UPLOAD_BYTES = 20 * 1024 * 1024

# Groq also limits how much audio it takes per hour (30 minutes on the free
# tier). A piece longer than that could never go through, and a short one
# wastes less when it has to wait.
CHUNK_SECONDS = 600
# Browser recordings don't say how long they are. Above this size (about
# five minutes at their bitrate) they are split without knowing.
UNKNOWN_DURATION_SPLIT_BYTES = 1_200_000
# A split can leave a sliver at the end, which Groq rejects as too short.
MIN_CHUNK_SECONDS = 0.5

# Whisper always emits some caption-like text, even for silence/background
# noise — no "nothing was said" output, so it hallucinates instead. Groq's
# verbose_json response carries a per-segment `no_speech_prob`; segments
# above this threshold are dropped. 0.6 matches OpenAI's reference Whisper
# implementation's default no_speech_threshold.
NO_SPEECH_PROB_THRESHOLD = 0.6

# Auto language mode: Whisper picks a language from the opening seconds of
# each window it processes and then writes the whole window in it. A window
# that opens on silence (e.g. a class's practice time) can come back as
# Portuguese or Russian, with the speaker's Chinese "translated" into it.
# So the language is detected once, from a short clip that has real speech,
# and then pinned for the whole recording.
LANGUAGE_PROBE_SECONDS = 60
LANGUAGE_PROBE_OFFSETS_SECONDS = (0, 120, 300, 600)
LANGUAGE_PROBE_MIN_SPEECH_CHARS = 20

# Whisper reports the detected language by name; requests take the code.
WHISPER_LANGUAGE_CODES = {
    "chinese": "zh", "mandarin": "zh", "cantonese": "yue", "english": "en", "japanese": "ja",
    "korean": "ko", "vietnamese": "vi", "thai": "th", "indonesian": "id", "malay": "ms",
    "tagalog": "tl", "hindi": "hi", "spanish": "es", "portuguese": "pt", "french": "fr",
    "german": "de", "italian": "it", "dutch": "nl", "russian": "ru", "ukrainian": "uk",
    "polish": "pl", "turkish": "tr", "arabic": "ar", "hebrew": "he", "swedish": "sv",
}

GROQ_RATE_LIMIT_MAX_RETRIES = 5
GROQ_RATE_LIMIT_DEFAULT_WAIT_SECONDS = 15.0
# A longer wait is left to the browser, which gets what is finished so far
# and comes back for the rest: this server may be put to sleep meanwhile.
GROQ_RATE_LIMIT_MAX_INLINE_WAIT_SECONDS = 60.0

FFMPEG_BIN = shutil.which("ffmpeg")
FFPROBE_BIN = shutil.which("ffprobe")


class AudioProcessingError(Exception):
    """ffmpeg/ffprobe failed, or neither binary is available."""


class GroqRateLimitError(Exception):
    """Groq's Whisper API is still rate-limiting a chunk after all retries."""

    def __init__(self, message: str, retry_after_seconds: float):
        super().__init__(message)
        self.retry_after_seconds = retry_after_seconds
        # What was transcribed before the limit, if anything (see
        # transcribe_audio).
        self.partial: Optional[dict] = None


class InvalidGroqApiKeyError(Exception):
    """Groq rejected the API key (401/403)."""


def _to_traditional(text: str) -> str:
    text = str(text or "")
    if not text or not OPENCC_AVAILABLE:
        return text
    return _S2TWP_CONVERTER.convert(text)


def _probe_duration_seconds(path: str) -> float:
    if not FFPROBE_BIN:
        return 0.0
    try:
        result = subprocess.run(
            [FFPROBE_BIN, "-v", "error", "-show_entries", "format=duration",
             "-of", "csv=p=0", path],
            check=True, capture_output=True, text=True,
        )
        return float(result.stdout.strip())
    except Exception:
        return 0.0


def can_transcribe_webm_directly(path: str) -> bool:
    """Skip an expensive transcode for small, audio-only WebM/Opus files.

    Groq accepts WebM/Opus directly. A WebM with video, an unsupported codec,
    or a file needing chunking still takes the normal extract/normalize path.
    If probing fails, preserve that proven path rather than guessing.
    """
    if not FFPROBE_BIN or Path(path).suffix.lower() != ".webm":
        return False
    if os.path.getsize(path) > GROQ_MAX_UPLOAD_BYTES:
        return False
    try:
        probe = subprocess.run(
            [FFPROBE_BIN, "-v", "error", "-show_entries", "stream=codec_type,codec_name",
             "-of", "json", path],
            check=True, capture_output=True, text=True, timeout=10,
        )
        streams = json.loads(probe.stdout).get("streams", [])
        return len(streams) == 1 and streams[0].get("codec_type") == "audio" and streams[0].get("codec_name") == "opus"
    except (OSError, subprocess.SubprocessError, ValueError, KeyError, TypeError):
        return False


def _run_ffmpeg_with_progress(cmd: list, total_seconds: float, on_progress: Optional[Callable[[int], None]] = None) -> None:
    """
    Runs an ffmpeg command (which must include "-progress pipe:1 -nostats")
    and parses its out_time_us=... progress stream to report integer
    percent-complete as the transcode/split actually runs.

    stderr is captured to a temp file rather than a pipe: ffmpeg can write
    enough to fill an undrained PIPE and deadlock while we only read stdout.
    """
    with tempfile.TemporaryFile() as stderr_capture:
        process = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=stderr_capture, text=True, bufsize=1)
        last_percent = -1
        try:
            for line in process.stdout:
                line = line.strip()
                if on_progress and total_seconds > 0 and line.startswith("out_time_us="):
                    raw_value = line.split("=", 1)[1]
                    if raw_value == "N/A":
                        continue
                    elapsed_seconds = max(0, int(raw_value)) / 1_000_000
                    percent = min(99, int(elapsed_seconds / total_seconds * 100))
                    if percent != last_percent:
                        last_percent = percent
                        on_progress(percent)
                elif on_progress and line == "progress=end" and last_percent != 100:
                    last_percent = 100
                    on_progress(100)
        finally:
            process.stdout.close()
            process.wait()

        if process.returncode != 0:
            stderr_capture.seek(0)
            stderr_text = stderr_capture.read().decode("utf-8", errors="replace")
            raise AudioProcessingError(f"ffmpeg failed (exit {process.returncode}): {stderr_text[-2000:]}")


def normalize_audio(src_path: str, on_progress: Optional[Callable[[int], None]] = None) -> str:
    """
    Extracts the audio track (handles video files too) and converts it to
    mono 16kHz mp3 — small, uniform, and exactly what Groq/Whisper expects.
    """
    if not FFMPEG_BIN:
        raise AudioProcessingError("ffmpeg is not available on this server.")

    dst_path = f"{os.path.splitext(src_path)[0]}_normalized.{NORMALIZED_AUDIO_FORMAT}"
    total_seconds = _probe_duration_seconds(src_path)
    _run_ffmpeg_with_progress(
        [
            FFMPEG_BIN, "-y", "-i", src_path, "-vn", "-ac", "1", "-ar", "16000",
            "-acodec", "libmp3lame", "-b:a", "64k",
            "-progress", "pipe:1", "-nostats",
            dst_path,
        ],
        total_seconds, on_progress,
    )
    return dst_path


def _needs_split(path: str) -> bool:
    size = os.path.getsize(path)
    if size > GROQ_MAX_UPLOAD_BYTES:
        return True
    duration = _probe_duration_seconds(path)
    return duration > CHUNK_SECONDS if duration else size > UNKNOWN_DURATION_SPLIT_BYTES


def _split_audio_ffmpeg(path: str, chunk_seconds: int, out_dir: str, total_seconds: float, on_progress: Optional[Callable[[int], None]] = None) -> list:
    """
    Splits `path` into sequential chunk files under `out_dir` via ffmpeg's
    segment muxer with stream copy (-c copy) — repackages existing encoded
    frames rather than decoding+re-encoding, so it runs in roughly constant
    memory regardless of file length. `path` must be the mp3 that
    normalize_audio() produces or an audio-only WebM/Opus file, which both
    segment cleanly with copy.
    """
    if not FFMPEG_BIN:
        raise AudioProcessingError("ffmpeg is not available on this server.")

    pattern = os.path.join(out_dir, f"chunk_%03d{Path(path).suffix}")
    _run_ffmpeg_with_progress(
        [
            FFMPEG_BIN, "-y", "-i", path,
            "-f", "segment", "-segment_time", str(chunk_seconds),
            "-c", "copy", "-reset_timestamps", "1",
            "-progress", "pipe:1", "-nostats",
            pattern,
        ],
        total_seconds, on_progress,
    )
    chunks = sorted(
        os.path.join(out_dir, name)
        for name in os.listdir(out_dir)
        if name.startswith("chunk_")
    )
    if len(chunks) > 1 and 0 < _probe_duration_seconds(chunks[-1]) < MIN_CHUNK_SECONDS:
        chunks.pop()
    return chunks


def _drop_silent_segments(segments: list) -> list:
    return [seg for seg in segments if float(seg.get("no_speech_prob") or 0.0) <= NO_SPEECH_PROB_THRESHOLD]


def _parse_retry_after_seconds(response: httpx.Response) -> float:
    retry_after = response.headers.get("retry-after")
    if retry_after:
        try:
            return max(float(retry_after), 0.0)
        except ValueError:
            pass
    match = re.search(r"try again in (?:(\d+)h)?(?:(\d+)m)?(?:([\d.]+)s)?", response.text or "", re.IGNORECASE)
    if match and any(match.groups()):
        hours, minutes, seconds = (float(value or 0) for value in match.groups())
        return hours * 3600 + minutes * 60 + seconds
    return GROQ_RATE_LIMIT_DEFAULT_WAIT_SECONDS


async def _transcribe_bytes(
    audio_bytes: bytes,
    filename: str,
    groq_api_key: str,
    language: Optional[str],
    on_rate_limited: Optional[Callable[[float, int], Awaitable[None]]] = None,
) -> dict:
    """
    POSTs one chunk to Groq's Whisper endpoint. On 429, waits out the
    interval Groq reports and retries the same chunk, up to
    GROQ_RATE_LIMIT_MAX_RETRIES times before giving up, or gives up at once
    when the wait is long. Raises InvalidGroqApiKeyError on 401/403.
    """
    data = {"model": GROQ_TRANSCRIPTION_MODEL, "response_format": "verbose_json"}
    if language and language != "auto":
        data["language"] = language

    for attempt in range(GROQ_RATE_LIMIT_MAX_RETRIES + 1):
        async with httpx.AsyncClient(timeout=120) as client:
            response = await client.post(
                GROQ_TRANSCRIPTIONS_URL,
                headers={"Authorization": f"Bearer {groq_api_key}"},
                files={"file": (filename, audio_bytes)},
                data=data,
            )

        if response.status_code in (401, 403):
            message = "Groq rejected this API key."
            try:
                message = response.json().get("error", {}).get("message") or message
            except Exception:
                pass
            raise InvalidGroqApiKeyError(message)

        if response.status_code != 429:
            response.raise_for_status()
            return response.json()

        wait_seconds = _parse_retry_after_seconds(response)
        if attempt == GROQ_RATE_LIMIT_MAX_RETRIES or wait_seconds > GROQ_RATE_LIMIT_MAX_INLINE_WAIT_SECONDS:
            raise GroqRateLimitError("Groq transcription is rate-limited.", wait_seconds)
        if on_rate_limited:
            await on_rate_limited(wait_seconds, attempt + 1)
        await asyncio.sleep(wait_seconds)


def _language_code(value) -> Optional[str]:
    name = str(value or "").strip().lower()
    if name in WHISPER_LANGUAGE_CODES.values():
        return name
    return WHISPER_LANGUAGE_CODES.get(name)


def _extract_probe_clip(source_path: str, start_seconds: float, out_path: str) -> bool:
    if not FFMPEG_BIN:
        return False
    try:
        subprocess.run(
            [FFMPEG_BIN, "-v", "error", "-y", "-ss", str(start_seconds), "-t", str(LANGUAGE_PROBE_SECONDS),
             "-i", source_path, "-vn", "-ac", "1", "-ar", "16000", "-b:a", "32k", out_path],
            check=True, capture_output=True, timeout=60,
        )
        return os.path.getsize(out_path) > 0
    except (OSError, subprocess.SubprocessError):
        return False


async def detect_spoken_language(
    source_path: str,
    groq_api_key: str,
    on_rate_limited: Optional[Callable[[float, int], Awaitable[None]]] = None,
) -> Optional[str]:
    """
    Transcribes short clips from the start of the recording until one has
    enough real speech, and returns the language Whisper detected there as a
    code (e.g. "zh"). Returns None when no clip has speech or the language
    isn't recognised — the caller then falls back to Whisper's own per-window
    detection, i.e. the previous behavior. A rejected key or an exhausted
    rate limit still raises, as the transcription itself would.
    """
    duration_seconds = _probe_duration_seconds(source_path)
    with tempfile.TemporaryDirectory(prefix="voice_note_probe_") as tmp_dir:
        for offset in LANGUAGE_PROBE_OFFSETS_SECONDS:
            if offset and duration_seconds and offset >= duration_seconds:
                break
            clip_path = os.path.join(tmp_dir, f"probe_{offset}.mp3")
            if not await asyncio.to_thread(_extract_probe_clip, source_path, offset, clip_path):
                return None
            with open(clip_path, "rb") as f:
                clip_bytes = f.read()
            try:
                raw = await _transcribe_bytes(clip_bytes, "probe.mp3", groq_api_key, None, on_rate_limited)
            except (InvalidGroqApiKeyError, GroqRateLimitError):
                raise
            except Exception:
                return None
            speech = "".join(str(seg.get("text") or "").strip() for seg in _drop_silent_segments(raw.get("segments") or []))
            if len(speech) >= LANGUAGE_PROBE_MIN_SPEECH_CHARS:
                return _language_code(raw.get("language"))
    return None


ChunkDoneCallback = Callable[[int, int], Awaitable[None]]
RateLimitCallback = Callable[[float, int, int, int], Awaitable[None]]


async def transcribe_audio(
    normalized_path: str,
    groq_api_key: str,
    language: Optional[str] = None,
    on_split_progress: Optional[Callable[[int], None]] = None,
    on_chunk_done: Optional[ChunkDoneCallback] = None,
    on_rate_limited: Optional[RateLimitCallback] = None,
    skip_chunks: int = 0,
) -> dict:
    """
    Transcribes a supported small audio file (or an already-normalized mono
    16kHz mp3), splitting a long one first. Returns
    {"text": str, "segments": [{"start", "end", "text"}], "duration": float}
    — the same shape the frontend's TranscriptionResult already has, with
    each chunk's segment timestamps offset onto one continuous timeline.

    When Groq's limit stops it partway, the GroqRateLimitError carries the
    finished part in the same shape, plus "chunks": how many are done. Asking
    again for the same file with that as `skip_chunks` returns the rest, with
    timestamps that start from 0 again.
    """
    chunk_results: list[dict] = []
    with tempfile.TemporaryDirectory(prefix="voice_note_chunks_") as tmp_dir:
        if await asyncio.to_thread(_needs_split, normalized_path):
            duration_seconds = _probe_duration_seconds(normalized_path)
            bytes_per_second = os.path.getsize(normalized_path) / duration_seconds if duration_seconds else 0
            chunk_seconds = CHUNK_SECONDS
            if bytes_per_second:
                chunk_seconds = max(60, min(CHUNK_SECONDS, int(GROQ_MAX_UPLOAD_BYTES / bytes_per_second)))
            chunk_paths = await asyncio.to_thread(
                _split_audio_ffmpeg, normalized_path, chunk_seconds, tmp_dir, duration_seconds, on_split_progress,
            )
        else:
            chunk_paths = [normalized_path]

        total_chunks = len(chunk_paths)
        for i, chunk_path in enumerate(chunk_paths, start=1):
            if i <= skip_chunks:
                continue
            with open(chunk_path, "rb") as f:
                chunk_bytes = f.read()

            async def _report_rate_limit(wait_seconds: float, attempt: int, _i=i) -> None:
                if on_rate_limited:
                    await on_rate_limited(wait_seconds, attempt, _i, total_chunks)

            try:
                raw = await _transcribe_bytes(
                    chunk_bytes, os.path.basename(chunk_path), groq_api_key, language,
                    on_rate_limited=_report_rate_limit,
                )
            except GroqRateLimitError as error:
                error.partial = {**_combine_chunks(chunk_results), "chunks": i - 1, "total": total_chunks}
                raise
            chunk_results.append(raw)
            if on_chunk_done:
                await on_chunk_done(i, total_chunks)

    return _combine_chunks(chunk_results)


def _combine_chunks(chunk_results: list) -> dict:
    # Combine chunks into one continuous timeline. Each chunk's own
    # `duration` (falling back to its last segment's `end`) advances the
    # offset for the next chunk's timestamps — same math the frontend used
    # to do client-side across live-recording segments.
    combined_text_parts: list[str] = []
    combined_segments: list[dict] = []
    cumulative_seconds = 0.0

    for raw in chunk_results:
        raw_segments = _drop_silent_segments(raw.get("segments") or [])
        for seg in raw_segments:
            text = _to_traditional(str(seg.get("text") or "").strip())
            if not text:
                continue
            combined_segments.append({
                "start": cumulative_seconds + (float(seg.get("start") or 0)),
                "end": cumulative_seconds + (float(seg.get("end") or 0)),
                "text": text,
            })

        # Groq's top-level text still includes segments Whisper marked as
        # silence. Build the note text from the same accepted segments used
        # for timestamps, otherwise a silent upload can generate a bogus note.
        # Older responses without segments can still supply plain text.
        chunk_text = _to_traditional(
            (" ".join(str(seg.get("text") or "").strip() for seg in raw_segments)
             if raw.get("segments") is not None else str(raw.get("text") or "")).strip()
        )
        if chunk_text:
            combined_text_parts.append(chunk_text)

        chunk_duration = float(raw.get("duration") or 0) or (raw_segments[-1].get("end") if raw_segments else 0) or 0
        cumulative_seconds += float(chunk_duration)

    return {
        "text": " ".join(combined_text_parts).strip(),
        "segments": combined_segments,
        "duration": cumulative_seconds,
    }
