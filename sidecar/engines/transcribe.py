"""
transcribe engine — WS-2 (Engine Sidecar), Sprint 2.

Speech-to-text via faster-whisper (local, no cloud), with WORD-LEVEL timestamps.
This unblocks the transcript/caption dead-end on Premiere 26.2.2 (the host's own
transcript API is read-only/zombie — see docs/CAPABILITIES.md): we generate the
transcript from the clip's audio OURSELVES, return frame-mappable word timings +
an SRT, and the MCP tool writes the result back (import_captions / filler-word
ripple) via already-verified tools. The sidecar never touches the timeline.

Timestamps returned are SOURCE-FILE ABSOLUTE seconds (0 = start of the file).

Model files download from Hugging Face on first use (tiny ~75MB, base ~140MB) and
are cached by ctranslate2 under ~/.cache/huggingface. Loaded models are cached in
this process so repeat jobs don't reload.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Optional

# Lazy import so the sidecar still starts (and audio_cut works) even if
# faster-whisper isn't installed yet — only transcribe jobs need it.
_MODEL_CACHE: dict = {}


@dataclass
class TranscribeParams:
    path: str
    model: str = "base"                 # tiny|base|small|medium|large-v3 (+ .en)
    language: Optional[str] = None       # None = autodetect
    word_timestamps: bool = True
    vad_filter: bool = True              # drop non-speech (silero VAD, bundled)
    beam_size: int = 5
    # Optional source-range window: keep only segments/words overlapping it.
    range_start: Optional[float] = None
    range_end: Optional[float] = None


@dataclass
class TranscribeResult:
    ok: bool
    path: str
    language: Optional[str] = None
    language_probability: Optional[float] = None
    duration: Optional[float] = None
    model: Optional[str] = None
    segments: list = field(default_factory=list)   # [{start,end,text}]
    words: list = field(default_factory=list)       # [{start,end,word,probability}]
    srt: Optional[str] = None
    error: Optional[str] = None


def _get_model(model: str):
    key = model
    if key not in _MODEL_CACHE:
        from faster_whisper import WhisperModel  # lazy
        # CPU + int8 is the portable default (no GPU assumption on macOS).
        _MODEL_CACHE[key] = WhisperModel(model, device="cpu", compute_type="int8")
    return _MODEL_CACHE[key]


def _fmt_ts(seconds: float) -> str:
    if seconds < 0:
        seconds = 0.0
    ms = int(round(seconds * 1000))
    h, ms = divmod(ms, 3_600_000)
    m, ms = divmod(ms, 60_000)
    s, ms = divmod(ms, 1000)
    return f"{h:02d}:{m:02d}:{s:02d},{ms:03d}"


def _build_srt(segments: list) -> str:
    lines = []
    for i, seg in enumerate(segments, 1):
        lines.append(str(i))
        lines.append(f"{_fmt_ts(seg['start'])} --> {_fmt_ts(seg['end'])}")
        lines.append(seg["text"].strip())
        lines.append("")
    return "\n".join(lines)


def _in_range(start: float, end: float, lo: Optional[float], hi: Optional[float]) -> bool:
    if lo is not None and end <= lo:
        return False
    if hi is not None and start >= hi:
        return False
    return True


def run(params: TranscribeParams) -> TranscribeResult:
    import os

    if not os.path.isfile(params.path):
        return TranscribeResult(ok=False, path=params.path, error=f"media file not found: {params.path}")
    try:
        from faster_whisper import WhisperModel  # noqa: F401  (presence check)
    except Exception as exc:  # noqa: BLE001
        return TranscribeResult(
            ok=False, path=params.path,
            error=f"faster-whisper not installed in the sidecar venv: {exc}. Setup: cd sidecar && .venv/bin/pip install -r requirements.txt",
        )

    try:
        model = _get_model(params.model)
        seg_iter, info = model.transcribe(
            params.path,
            language=params.language,
            word_timestamps=params.word_timestamps,
            vad_filter=params.vad_filter,
            beam_size=params.beam_size,
        )
        segments: list = []
        words: list = []
        lo, hi = params.range_start, params.range_end
        for seg in seg_iter:  # generator — materialize
            if not _in_range(seg.start, seg.end, lo, hi):
                continue
            segments.append({"start": round(seg.start, 3), "end": round(seg.end, 3), "text": seg.text})
            if params.word_timestamps and seg.words:
                for w in seg.words:
                    if not _in_range(w.start, w.end, lo, hi):
                        continue
                    words.append({
                        "start": round(w.start, 3),
                        "end": round(w.end, 3),
                        "word": w.word,
                        "probability": round(getattr(w, "probability", 0.0) or 0.0, 3),
                    })
        return TranscribeResult(
            ok=True,
            path=params.path,
            language=info.language,
            language_probability=round(getattr(info, "language_probability", 0.0) or 0.0, 3),
            duration=round(getattr(info, "duration", 0.0) or 0.0, 3),
            model=params.model,
            segments=segments,
            words=words,
            srt=_build_srt(segments),
        )
    except Exception as exc:  # noqa: BLE001
        return TranscribeResult(ok=False, path=params.path, error=f"transcription failed: {exc}")
