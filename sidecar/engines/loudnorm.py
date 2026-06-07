"""
loudnorm engine — WS-5 / sidecar expansion. Powers `headless_normalize_loudness`.

Normalises a media file's loudness to a target (EBU R128) with ffmpeg's
`loudnorm` filter and writes a new file. Single-pass (fast, approximate to the
target — good enough for delivery prep); then a measure pass reports the OUTPUT's
actual integrated loudness so the result is honestly verifiable. Pure ffmpeg,
headless — never opens Premiere.

Defaults target -14 LUFS / -1 dBTP / 11 LU LRA (common web/YouTube spec). Video
is stream-copied (only audio is touched).
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
from dataclasses import dataclass
from typing import Optional


def _find(name: str) -> Optional[str]:
    on_path = shutil.which(name)
    if on_path:
        return on_path
    for base in ("/opt/homebrew/bin/", "/usr/local/bin/", "/usr/bin/"):
        if os.path.isfile(base + name):
            return base + name
    return None


def find_ffmpeg() -> Optional[str]:
    return _find("ffmpeg")


def _has_audio(path: str) -> Optional[bool]:
    """True/False if we could probe; None if ffprobe is unavailable."""
    ffprobe = _find("ffprobe")
    if not ffprobe:
        return None
    try:
        proc = subprocess.run(
            [ffprobe, "-v", "error", "-select_streams", "a", "-show_entries", "stream=index", "-of", "csv=p=0", path],
            capture_output=True, text=True, timeout=30,
        )
        return bool((proc.stdout or "").strip())
    except Exception:  # noqa: BLE001
        return None


def _measure_lufs(ffmpeg: str, path: str) -> Optional[float]:
    """Run loudnorm in analysis mode on `path`; return its measured integrated LUFS."""
    cmd = [ffmpeg, "-nostats", "-hide_banner", "-i", path,
           "-af", "loudnorm=print_format=json", "-f", "null", "-"]
    try:
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=600)
    except Exception:  # noqa: BLE001
        return None
    err = proc.stderr or ""
    # The JSON block is the last {...} in stderr.
    start = err.rfind("{")
    end = err.rfind("}")
    if start < 0 or end < 0 or end < start:
        return None
    try:
        data = json.loads(err[start:end + 1])
        return round(float(data.get("input_i")), 2)
    except Exception:  # noqa: BLE001
        return None


@dataclass
class LoudnormParams:
    input_path: str
    output_path: str
    target_lufs: float = -14.0   # integrated loudness (I)
    target_tp: float = -1.0      # true peak (dBTP)
    target_lra: float = 11.0     # loudness range (LU)
    measure: bool = True         # measure the output's loudness after (verification)


@dataclass
class LoudnormResult:
    ok: bool
    output_path: str
    target_lufs: float = -14.0
    measured_lufs: Optional[float] = None
    output_exists: bool = False
    output_bytes: Optional[int] = None
    ffmpeg_cmd: Optional[str] = None
    error: Optional[str] = None


def run(params: LoudnormParams, ffmpeg_bin: Optional[str] = None) -> LoudnormResult:
    ffmpeg = ffmpeg_bin or find_ffmpeg()
    if not ffmpeg:
        return LoudnormResult(ok=False, output_path=params.output_path,
                              error="ffmpeg not found (PATH + Homebrew/Linux). Install: brew install ffmpeg")
    if not os.path.isfile(params.input_path):
        return LoudnormResult(ok=False, output_path=params.output_path, error=f"input not found: {params.input_path}")
    # Guard: loudnorm on an audio-less file is a silent no-op (ffmpeg returns 0). Honest-fail.
    if _has_audio(os.path.abspath(params.input_path)) is False:
        return LoudnormResult(ok=False, output_path=params.output_path,
                              error=f"input has no audio stream to normalize: {params.input_path}")

    out_dir = os.path.dirname(os.path.abspath(params.output_path))
    if out_dir and not os.path.isdir(out_dir):
        try:
            os.makedirs(out_dir, exist_ok=True)
        except OSError as exc:
            return LoudnormResult(ok=False, output_path=params.output_path, error=f"cannot create output dir: {exc}")

    af = f"loudnorm=I={params.target_lufs}:TP={params.target_tp}:LRA={params.target_lra}"
    cmd = [
        ffmpeg, "-nostats", "-hide_banner", "-y",
        "-i", os.path.abspath(params.input_path),
        "-af", af,
        "-c:v", "copy", "-c:a", "aac", "-b:a", "192k",
        os.path.abspath(params.output_path),
    ]
    try:
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=1800)
    except subprocess.TimeoutExpired:
        return LoudnormResult(ok=False, output_path=params.output_path, error="ffmpeg loudnorm timed out (>1800s)", ffmpeg_cmd=" ".join(cmd))
    except Exception as exc:  # noqa: BLE001
        return LoudnormResult(ok=False, output_path=params.output_path, error=f"ffmpeg failed to launch: {exc}", ffmpeg_cmd=" ".join(cmd))

    if proc.returncode != 0:
        tail = (proc.stderr or "").strip().splitlines()[-6:]
        return LoudnormResult(ok=False, output_path=params.output_path,
                              error="ffmpeg loudnorm failed (does the input have an audio stream?): " + " | ".join(tail),
                              ffmpeg_cmd=" ".join(cmd))

    exists = os.path.isfile(params.output_path)
    size = os.path.getsize(params.output_path) if exists else None
    if not exists or not size:
        return LoudnormResult(ok=False, output_path=params.output_path, output_exists=exists,
                              error="ffmpeg returned 0 but the output file is missing/empty", ffmpeg_cmd=" ".join(cmd))

    measured = _measure_lufs(ffmpeg, os.path.abspath(params.output_path)) if params.measure else None
    return LoudnormResult(
        ok=True, output_path=params.output_path, target_lufs=params.target_lufs,
        measured_lufs=measured, output_exists=True, output_bytes=size, ffmpeg_cmd=" ".join(cmd),
    )
