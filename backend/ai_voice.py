"""Bilingual (Thai + English) voice utilities for the KMUTNB AI Assistant.

Provides TTS (text-to-speech) and STT (speech-to-text) with graceful fallback:
  - TTS priority:
      1. ElevenLabs REST API (`eleven_v3`, supports Thai + English natively)
         when `ELEVENLABS_API_KEY` is configured.
      2. Microsoft Edge Neural TTS via `edge-tts` (free, zero API key):
         - Thai / mixed Thai-English: `th-TH-PremwadeeNeural`
         - Purely English: `en-US-AriaNeural`
      3. `None` (caller returns HTTP 503 with `{"fallback": "browser_tts"}`).
  - STT priority:
      1. ElevenLabs Scribe STT (`scribe_v1`) when `ELEVENLABS_API_KEY` is set.
      2. `None` (caller returns HTTP 503 with `{"fallback": "browser_speech"}`).

Secrets (such as `ELEVENLABS_API_KEY`) are never returned or logged.
"""

from __future__ import annotations

import asyncio
import concurrent.futures
import logging
import os
import re
import time
from typing import Any, Coroutine

import requests

logger = logging.getLogger(__name__)

# ElevenLabs defaults — note: eleven_multilingual_v2 does NOT support Thai.
DEFAULT_ELEVENLABS_VOICE_ID = "EXAVITQu4vr4xnSDxMaL"  # Sarah (multilingual)
DEFAULT_ELEVENLABS_TTS_MODEL = "eleven_v3"
DEFAULT_ELEVENLABS_STT_MODEL = "scribe_v1"

ELEVENLABS_TTS_URL = "https://api.elevenlabs.io/v1/text-to-speech/{voice_id}"
ELEVENLABS_STT_URL = "https://api.elevenlabs.io/v1/speech-to-text"

# Edge TTS neural voice defaults (free fallback)
DEFAULT_EDGE_TTS_VOICE_TH = "th-TH-PremwadeeNeural"
FALLBACK_EDGE_TTS_VOICE_TH = "th-TH-NiwatNeural"
DEFAULT_EDGE_TTS_VOICE_EN = "en-US-AriaNeural"
FALLBACK_EDGE_TTS_VOICE_EN = "en-US-JennyNeural"
EDGE_TTS_MODEL_NAME = "edge-tts"

HTTP_TIMEOUT_SECONDS = 30
EDGE_TTS_TIMEOUT_SECONDS = 15
EDGE_TTS_COOLDOWN_SECONDS = 300
MAX_AUDIO_BYTES = 10 * 1024 * 1024

# Tracks voices that recently failed on the upstream Edge service so repeat calls skip them temporarily.
_EDGE_VOICE_COOLDOWN_UNTIL: dict[str, float] = {}

_THAI_CHAR_RE = re.compile(r"[\u0E00-\u0E7F]")
_LATIN_CHAR_RE = re.compile(r"[A-Za-z]")
_MD_LINK_RE = re.compile(r"\[([^\]]+)\]\([^)]+\)")
_URL_RE = re.compile(r"https?://\S+")
_BULLET_LINE_RE = re.compile(r"^\s*(?:[-*+•▪◦]|\d+[.)])\s+", re.MULTILINE)
_MD_SYMBOL_RE = re.compile(r"[*_`#>•▪◦~|]+")
_THB_ABBR_RE = re.compile(r"(?<![\u0E00-\u0E7F])ลบ\.")
_WHITESPACE_RE = re.compile(r"\s+")


# ============================================================================
# CONFIG HELPERS (Never leak secrets)
# ============================================================================

def _elevenlabs_key() -> str:
    return (os.getenv("ELEVENLABS_API_KEY") or "").strip()


def _elevenlabs_voice_id() -> str:
    return (os.getenv("ELEVENLABS_VOICE_ID") or DEFAULT_ELEVENLABS_VOICE_ID).strip() or DEFAULT_ELEVENLABS_VOICE_ID


def _elevenlabs_tts_model() -> str:
    return (os.getenv("ELEVENLABS_TTS_MODEL") or DEFAULT_ELEVENLABS_TTS_MODEL).strip() or DEFAULT_ELEVENLABS_TTS_MODEL


def _edge_voice_th() -> str:
    return (os.getenv("EDGE_TTS_VOICE_TH") or DEFAULT_EDGE_TTS_VOICE_TH).strip() or DEFAULT_EDGE_TTS_VOICE_TH


def _edge_voice_en() -> str:
    return (os.getenv("EDGE_TTS_VOICE_EN") or DEFAULT_EDGE_TTS_VOICE_EN).strip() or DEFAULT_EDGE_TTS_VOICE_EN


def _is_edge_tts_available() -> bool:
    try:
        import edge_tts  # noqa: F401
        return True
    except Exception:
        return False


def _select_edge_voices(text: str, language: str = "th") -> list[str]:
    """Return ordered Edge Neural candidate voices (primary + fallback), honoring failure cooldowns."""
    if _THAI_CHAR_RE.search(text):
        candidates = [_edge_voice_th(), FALLBACK_EDGE_TTS_VOICE_TH]
    elif _LATIN_CHAR_RE.search(text):
        candidates = [_edge_voice_en(), FALLBACK_EDGE_TTS_VOICE_EN]
    elif (language or "th").strip().lower().startswith("en"):
        candidates = [_edge_voice_en(), FALLBACK_EDGE_TTS_VOICE_EN]
    else:
        candidates = [_edge_voice_th(), FALLBACK_EDGE_TTS_VOICE_TH]

    unique: list[str] = []
    for voice in candidates:
        if voice and voice not in unique:
            unique.append(voice)

    now = time.monotonic()
    healthy = [v for v in unique if _EDGE_VOICE_COOLDOWN_UNTIL.get(v, 0.0) <= now]
    cooling = [v for v in unique if _EDGE_VOICE_COOLDOWN_UNTIL.get(v, 0.0) > now]
    return healthy + cooling


def _select_edge_voice(text: str, language: str = "th") -> str:
    """Choose the preferred Thai or English Edge Neural voice based on text script and language hint."""
    return _select_edge_voices(text, language)[0]


def _map_stt_language_code(language: str | None) -> str | None:
    """Map UI/API language hint to ElevenLabs Scribe ISO-639-3 code, or None for auto-detect."""
    lang = (language or "auto").strip().lower()
    if lang in {"th", "tha", "th-th"}:
        return "tha"
    if lang in {"en", "eng", "en-us", "en-gb"}:
        return "eng"
    return None


def _run_coro_sync(coro: Coroutine[Any, Any, bytes], timeout: float = EDGE_TTS_TIMEOUT_SECONDS) -> bytes:
    """Run an async coroutine synchronously without clashing with an active event loop."""
    try:
        asyncio.get_running_loop()
    except RuntimeError:
        return asyncio.run(coro)

    # Active event loop on this thread: isolate asyncio.run in a worker thread.
    with concurrent.futures.ThreadPoolExecutor(max_workers=1) as pool:
        return pool.submit(asyncio.run, coro).result(timeout=timeout)


# ============================================================================
# PUBLIC API
# ============================================================================

def clean_speech_text(text: str, max_len: int = 550) -> str:
    """Strip markdown, links, URLs, and bullet markers, and expand Thai abbreviations for TTS.

    Args:
        text: Raw assistant response text (may contain Markdown).
        max_len: Maximum character length of the returned speech string.

    Returns:
        Normalized plain-text string suitable for speech synthesis.
    """
    s = str(text or "")
    s = _MD_LINK_RE.sub(r"\1", s)
    s = _URL_RE.sub(" ", s)
    s = _BULLET_LINE_RE.sub(" ", s)
    s = _MD_SYMBOL_RE.sub(" ", s)
    s = _THB_ABBR_RE.sub("ล้านบาท", s)
    s = _WHITESPACE_RE.sub(" ", s).strip()

    if max_len > 0 and len(s) > max_len:
        cut = s[: max(max_len - 3, 1)]
        if " " in cut:
            word_cut = cut.rsplit(" ", 1)[0]
            if len(word_cut) >= max_len // 2:
                cut = word_cut
        s = cut.rstrip() + "..."
    return s


def get_voice_status() -> dict[str, Any]:
    """Return non-sensitive status information describing active STT/TTS providers."""
    has_elevenlabs = bool(_elevenlabs_key())
    edge_available = _is_edge_tts_available()

    if has_elevenlabs:
        voice_tts_mode = "elevenlabs"
        tts_model = _elevenlabs_tts_model()
        voice_id = _elevenlabs_voice_id()
        tts_voices = {"th": voice_id, "en": voice_id}
    elif edge_available:
        voice_tts_mode = "edge_tts"
        tts_model = EDGE_TTS_MODEL_NAME
        tts_voices = {"th": _edge_voice_th(), "en": _edge_voice_en()}
    else:
        voice_tts_mode = "browser_speech"
        tts_model = "browser_speech"
        tts_voices = {"th": "browser_speech", "en": "browser_speech"}

    return {
        "elevenlabs_configured": has_elevenlabs,
        "edge_tts_available": edge_available,
        "voice_stt_mode": "elevenlabs" if has_elevenlabs else "browser_speech",
        "voice_tts_mode": voice_tts_mode,
        "tts_model": tts_model,
        "tts_voices": tts_voices,
    }


def _synthesize_elevenlabs(text: str) -> bytes | None:
    """Synthesize MP3 audio via ElevenLabs REST TTS. Returns None on failure."""
    api_key = _elevenlabs_key()
    if not api_key:
        return None

    url = ELEVENLABS_TTS_URL.format(voice_id=_elevenlabs_voice_id())
    try:
        resp = requests.post(
            url,
            headers={
                "xi-api-key": api_key,
                "Content-Type": "application/json",
                "Accept": "audio/mpeg",
            },
            json={
                "text": text,
                "model_id": _elevenlabs_tts_model(),
                "voice_settings": {"stability": 0.5, "similarity_boost": 0.75},
            },
            timeout=HTTP_TIMEOUT_SECONDS,
        )
        if resp.status_code != 200:
            logger.warning("ElevenLabs TTS returned status %s: %s", resp.status_code, resp.text[:250])
            return None
        if not resp.content:
            logger.warning("ElevenLabs TTS returned empty audio payload.")
            return None
        return resp.content
    except Exception as exc:
        logger.warning("ElevenLabs TTS request failed: %s", exc)
        return None


async def _stream_edge_tts(text: str, voice: str) -> bytes:
    import edge_tts

    communicate = edge_tts.Communicate(text=text, voice=voice)
    chunks: list[bytes] = []
    async for chunk in communicate.stream():
        if chunk.get("type") == "audio" and chunk.get("data"):
            chunks.append(chunk["data"])
    return b"".join(chunks)


def _synthesize_edge_tts(text: str, language: str = "th") -> bytes | None:
    """Synthesize MP3 audio via Edge Neural TTS with backup voice fallback. Returns None on failure."""
    if not _is_edge_tts_available():
        return None

    for voice in _select_edge_voices(text, language):
        async def _run(selected_voice: str = voice) -> bytes:
            return await asyncio.wait_for(
                _stream_edge_tts(text, selected_voice),
                timeout=EDGE_TTS_TIMEOUT_SECONDS,
            )

        try:
            audio_bytes = _run_coro_sync(_run(), timeout=EDGE_TTS_TIMEOUT_SECONDS + 2)
            if audio_bytes:
                _EDGE_VOICE_COOLDOWN_UNTIL.pop(voice, None)
                return audio_bytes
            logger.warning("Edge TTS returned empty audio for voice=%s", voice)
        except Exception as exc:
            logger.warning("Edge TTS synthesis failed (voice=%s): %s", voice, exc)
            _EDGE_VOICE_COOLDOWN_UNTIL[voice] = time.monotonic() + EDGE_TTS_COOLDOWN_SECONDS

    return None


def synthesize_speech(text: str, language: str = "th") -> tuple[bytes, str] | None:
    """Synthesize MP3 speech bytes using ElevenLabs first, then Edge TTS.

    Args:
        text: Input text (markdown is cleaned automatically via `clean_speech_text`).
        language: Language hint (`"th"` or `"en"`). Thai characters always select
            the Thai voice regardless of hint.

    Returns:
        Tuple of `(mp3_bytes, provider)` where `provider` is `"elevenlabs"` or
        `"edge_tts"`, or `None` if no server-side provider succeeded.
    """
    cleaned = clean_speech_text(text)
    if not cleaned:
        return None

    if _elevenlabs_key():
        eleven_audio = _synthesize_elevenlabs(cleaned)
        if eleven_audio:
            return eleven_audio, "elevenlabs"

    if _is_edge_tts_available():
        edge_audio = _synthesize_edge_tts(cleaned, language=language)
        if edge_audio:
            return edge_audio, "edge_tts"

    return None


def transcribe_audio(
    audio_bytes: bytes,
    filename: str,
    mimetype: str,
    language: str = "auto",
) -> dict[str, str] | None:
    """Transcribe audio bytes via ElevenLabs Scribe STT when `ELEVENLABS_API_KEY` is set.

    Args:
        audio_bytes: Raw uploaded audio bytes (must be non-empty and <= 10 MB).
        filename: Original filename hint for multipart upload.
        mimetype: MIME type of the audio payload (e.g., `"audio/webm"`).
        language: `"th"`, `"en"`, or `"auto"` (omitted to let Scribe auto-detect).

    Returns:
        `{"text": str, "provider": "elevenlabs"}` on success, or `None` when
        unconfigured, invalid, or on upstream error.
    """
    api_key = _elevenlabs_key()
    if not api_key:
        return None
    if not audio_bytes or len(audio_bytes) > MAX_AUDIO_BYTES:
        return None

    stt_data: dict[str, str] = {"model_id": DEFAULT_ELEVENLABS_STT_MODEL}
    lang_code = _map_stt_language_code(language)
    if lang_code:
        stt_data["language_code"] = lang_code

    safe_name = (filename or "recording.webm").strip() or "recording.webm"
    safe_mime = (mimetype or "audio/webm").strip() or "audio/webm"

    try:
        resp = requests.post(
            ELEVENLABS_STT_URL,
            headers={"xi-api-key": api_key},
            files={"file": (safe_name, audio_bytes, safe_mime)},
            data=stt_data,
            timeout=HTTP_TIMEOUT_SECONDS,
        )
        if resp.status_code != 200:
            logger.warning("ElevenLabs STT returned status %s: %s", resp.status_code, resp.text[:250])
            return None
        payload = resp.json()
        return {
            "text": str(payload.get("text") or "").strip(),
            "provider": "elevenlabs",
        }
    except Exception as exc:
        logger.warning("ElevenLabs STT request failed: %s", exc)
        return None
