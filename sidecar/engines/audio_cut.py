"""
audio_cut engine — WS-2 (Engine Sidecar), Sprint 1.

Detects silence in a media file's audio with ffmpeg `silencedetect`, then turns
the raw silence intervals into clean, editor-friendly CUT segments by:
  - shrinking each silence by `padding` on both edges (so we never clip the onset
    of speech / the breath before a word),
  - dropping silences shorter than `min_silence` AFTER padding,
  - merging silences separated by less than `merge_gap` (avoids confetti cuts).

The sidecar NEVER touches the Premiere timeline. It only computes segments and
hands them back as JSON; the MCP tool (`remove_silence_local`) maps these
source-file seconds onto the timeline and writes the edit via the already-verified
`ripple_delete_range` tool.

Important honesty notes (jumpcut / OpenCut lessons, carried into the docstring so
callers can't forget):
  - Timestamps returned are SOURCE-FILE ABSOLUTE seconds (0 = start of the file),
    NOT timeline seconds.
  - ffmpeg `noise` is a dBFS threshold on the decoded PCM. It is NOT the same as
    Premiere's audio meter dB — treat it as an empirical knob, not a real dB.
"""

from __future__ import annotations

import re
import shutil
import subprocess
from dataclasses import dataclass, field
from typing import Optional

# silencedetect prints lines like:
#   [silencedetect @ 0x..] silence_start: 12.345
#   [silencedetect @ 0x..] silence_end: 14.567 | silence_duration: 2.222
_SILENCE_START_RE = re.compile(r"silence_start:\s*(-?[0-9]+\.?[0-9]*)")
_SILENCE_END_RE = re.compile(r"silence_end:\s*(-?[0-9]+\.?[0-9]*)")

_FFMPEG_CANDIDATES = (
    "/opt/homebrew/bin/ffmpeg",
    "/usr/local/bin/ffmpeg",
    "/usr/bin/ffmpeg",
)


def _bundled_ffmpeg() -> Optional[str]:
    """A static ffmpeg shipped beside the (frozen) sidecar executable, if present.
    The packaged distribution puts a portable ffmpeg next to premiere-sidecar so
    the target machine needs no system ffmpeg. None in the dev/unfrozen layout."""
    import os
    import sys

    name = "ffmpeg.exe" if os.name == "nt" else "ffmpeg"
    base = (
        os.path.dirname(sys.executable)
        if getattr(sys, "frozen", False)
        else os.path.dirname(os.path.abspath(__file__))
    )
    cand = os.path.join(base, name)
    return cand if os.path.isfile(cand) else None


def find_ffmpeg() -> Optional[str]:
    """Locate ffmpeg: bundled (beside the binary) first so the packaged build is
    self-contained, then PATH, then the common Homebrew/Linux spots."""
    bundled = _bundled_ffmpeg()
    if bundled:
        return bundled
    on_path = shutil.which("ffmpeg")
    if on_path:
        return on_path
    for cand in _FFMPEG_CANDIDATES:
        if shutil.which(cand) or _is_file(cand):
            return cand
    return None


def _is_file(path: str) -> bool:
    import os

    return os.path.isfile(path)


@dataclass
class AudioCutParams:
    path: str
    noise_db: float = -30.0          # silencedetect threshold (dBFS, empirical)
    min_silence: float = 0.5         # min silence duration to even consider (s)
    padding: float = 0.05            # keep this much audio on each side of a cut (s)
    merge_gap: float = 0.10          # merge silences closer than this (s)
    min_cut: float = 0.20            # drop final cut segments shorter than this (s)
    # Optional source-range window. When provided, silences are CLAMPED to
    # [range_start, range_end] and anything fully outside is discarded. This lets
    # the tool analyze only the clip's used in→out range.
    range_start: Optional[float] = None
    range_end: Optional[float] = None


@dataclass
class AudioCutResult:
    ok: bool
    path: str
    silences: list = field(default_factory=list)        # processed cut segments
    raw_silences: list = field(default_factory=list)     # straight from ffmpeg
    file_duration: Optional[float] = None
    params_effective: dict = field(default_factory=dict)
    error: Optional[str] = None
    ffmpeg_cmd: Optional[str] = None


def _parse_silences(stderr: str) -> tuple[list, Optional[float]]:
    """Pair silence_start/silence_end lines into [start, end] intervals.

    Uses an open-start STATE MACHINE rather than positional zipping: a stray
    silence_end with no open start (some ffmpeg builds emit one when a file BEGINS
    in silence, or under log interleaving) is ignored instead of shifting every
    subsequent pair by one (which would mis-close a silence at EOF → massive
    over-detection). A trailing silence_start with no end (silence runs to EOF) is
    closed at the detected file duration if known.
    """
    duration = _parse_duration(stderr)
    intervals: list = []
    open_start: Optional[float] = None
    for line in stderr.splitlines():
        ms = _SILENCE_START_RE.search(line)
        if ms:
            open_start = float(ms.group(1))
            continue
        me = _SILENCE_END_RE.search(line)
        if me:
            end = float(me.group(1))
            if open_start is None:
                continue  # stray end, no open start — ignore
            if end > open_start:
                intervals.append([max(0.0, open_start), end])
            open_start = None
    # Trailing silence that ran to EOF (open start, no matching end line).
    if open_start is not None and duration is not None and duration > open_start:
        intervals.append([max(0.0, open_start), duration])
    return intervals, duration


_DURATION_RE = re.compile(r"Duration:\s*(\d+):(\d+):(\d+\.?\d*)")


def _parse_duration(stderr: str) -> Optional[float]:
    m = _DURATION_RE.search(stderr)
    if not m:
        return None
    h, mnt, sec = m.groups()
    return int(h) * 3600 + int(mnt) * 60 + float(sec)


def _process(intervals: list, p: AudioCutParams, duration: Optional[float]) -> list:
    """padding -> clamp to range -> min_silence filter -> merge -> min_cut filter."""
    lo = p.range_start if p.range_start is not None else 0.0
    hi = p.range_end if p.range_end is not None else (duration if duration is not None else None)

    padded: list = []
    for s, e in intervals:
        ns, ne = s + p.padding, e - p.padding
        if ne - ns < p.min_silence:
            continue
        # Clamp to the analyzed window.
        if hi is not None:
            ne = min(ne, hi)
        ns = max(ns, lo)
        if ne - ns <= 0:
            continue
        padded.append([ns, ne])

    if not padded:
        return []

    padded.sort(key=lambda iv: iv[0])
    merged = [padded[0]]
    for s, e in padded[1:]:
        if s - merged[-1][1] <= p.merge_gap:
            merged[-1][1] = max(merged[-1][1], e)
        else:
            merged.append([s, e])

    return [
        {"start": round(s, 4), "end": round(e, 4), "duration": round(e - s, 4)}
        for s, e in merged
        if (e - s) >= p.min_cut
    ]


def run(params: AudioCutParams, ffmpeg_bin: Optional[str] = None) -> AudioCutResult:
    ffmpeg = ffmpeg_bin or find_ffmpeg()
    if not ffmpeg:
        return AudioCutResult(
            ok=False, path=params.path,
            error="ffmpeg not found (looked on PATH and Homebrew/Linux paths). Install: brew install ffmpeg",
        )
    if not _is_file(params.path):
        return AudioCutResult(ok=False, path=params.path, error=f"media file not found: {params.path}")

    # Whole-file scan → SOURCE-ABSOLUTE timestamps (unambiguous). Range clamping
    # happens in _process. `-vn` skips video decode; `-f null -` discards output.
    cmd = [
        ffmpeg, "-nostats", "-hide_banner",
        "-i", params.path,
        "-vn",
        "-af", f"silencedetect=noise={params.noise_db}dB:d={params.min_silence}",
        "-f", "null", "-",
    ]
    try:
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=600)
    except subprocess.TimeoutExpired:
        return AudioCutResult(ok=False, path=params.path, error="ffmpeg silencedetect timed out (>600s)", ffmpeg_cmd=" ".join(cmd))
    except Exception as exc:  # noqa: BLE001
        return AudioCutResult(ok=False, path=params.path, error=f"ffmpeg failed to launch: {exc}", ffmpeg_cmd=" ".join(cmd))

    stderr = proc.stderr or ""
    raw_intervals, duration = _parse_silences(stderr)
    raw = [{"start": round(s, 4), "end": round(e, 4), "duration": round(e - s, 4)} for s, e in raw_intervals]
    processed = _process(raw_intervals, params, duration)

    return AudioCutResult(
        ok=True,
        path=params.path,
        silences=processed,
        raw_silences=raw,
        file_duration=duration,
        params_effective={
            "noise_db": params.noise_db,
            "min_silence": params.min_silence,
            "padding": params.padding,
            "merge_gap": params.merge_gap,
            "min_cut": params.min_cut,
            "range_start": params.range_start,
            "range_end": params.range_end,
        },
        ffmpeg_cmd=" ".join(cmd),
    )
