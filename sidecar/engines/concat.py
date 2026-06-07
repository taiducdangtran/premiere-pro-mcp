"""
concat engine — WS-5 (Headless render). Powers `headless_concat_music`.

Stitches N video clips end-to-end into ONE file (normalising each to a common
resolution/fps so the concat filter accepts mixed sources) and, optionally, lays
a background-music track over the whole thing (looped to the video's length).
Pure ffmpeg, headless — never opens Premiere.

Design choices (documented so callers aren't surprised):
  - Each clip is scaled to fit WxH (letterboxed with pad, SAR reset) and resampled
    to FPS, so clips of different sizes/rates concat cleanly.
  - VIDEO-ONLY concat (a=0): clip audio is dropped. The audio track is the bg music
    (looped to video length via -stream_loop). This matches the "clips + music" use
    case (montage/ads). If no music is given, the output has no audio.
  - Output is re-encoded H.264 + AAC (concat of normalised streams can't be copied).
"""

from __future__ import annotations

import os
import shutil
import subprocess
from dataclasses import dataclass
from typing import Optional

_FFMPEG_CANDIDATES = ("/opt/homebrew/bin/ffmpeg", "/usr/local/bin/ffmpeg", "/usr/bin/ffmpeg")


def _find(name: str) -> Optional[str]:
    on_path = shutil.which(name)
    if on_path:
        return on_path
    for base in ("/opt/homebrew/bin/", "/usr/local/bin/", "/usr/bin/"):
        cand = base + name
        if os.path.isfile(cand):
            return cand
    return None


def find_ffmpeg() -> Optional[str]:
    return _find("ffmpeg")


def _probe_duration(path: str) -> Optional[float]:
    # ffprobe the OUTPUT file for its true duration. (Parsing ffmpeg stderr is
    # unreliable here — those "Duration:" lines are the INPUT clips, not the mux.)
    ffprobe = _find("ffprobe")
    if not ffprobe:
        return None
    try:
        proc = subprocess.run(
            [ffprobe, "-v", "error", "-show_entries", "format=duration", "-of", "default=nk=1:nw=1", path],
            capture_output=True, text=True, timeout=30,
        )
        val = (proc.stdout or "").strip()
        return round(float(val), 3) if val else None
    except Exception:  # noqa: BLE001
        return None


@dataclass
class ConcatParams:
    clip_paths: list
    output_path: str
    music_path: Optional[str] = None
    width: int = 1920
    height: int = 1080
    fps: int = 30
    music_volume: float = 1.0
    crf: int = 18
    # When there's no music, still attach a SILENT stereo track (anullsrc) so the
    # output always has an audio stream — some downstream concats/platforms reject
    # audio-less video. Ignored when music_path is given.
    silent_audio: bool = False


@dataclass
class ConcatResult:
    ok: bool
    output_path: str
    clip_count: int = 0
    duration: Optional[float] = None
    output_exists: bool = False
    output_bytes: Optional[int] = None
    has_music: bool = False
    audio_track: str = "none"   # "music" | "silent" | "none"
    ffmpeg_cmd: Optional[str] = None
    error: Optional[str] = None


def run(params: ConcatParams, ffmpeg_bin: Optional[str] = None) -> ConcatResult:
    ffmpeg = ffmpeg_bin or find_ffmpeg()
    if not ffmpeg:
        return ConcatResult(ok=False, output_path=params.output_path,
                            error="ffmpeg not found (PATH + Homebrew/Linux). Install: brew install ffmpeg")
    clips = [c for c in (params.clip_paths or []) if c]
    if not clips:
        return ConcatResult(ok=False, output_path=params.output_path, error="clip_paths is empty")
    missing = [c for c in clips if not os.path.isfile(c)]
    if missing:
        return ConcatResult(ok=False, output_path=params.output_path, error="clip(s) not found: " + ", ".join(missing[:5]))
    if params.music_path and not os.path.isfile(params.music_path):
        return ConcatResult(ok=False, output_path=params.output_path, error=f"music not found: {params.music_path}")

    out_dir = os.path.dirname(os.path.abspath(params.output_path))
    if out_dir and not os.path.isdir(out_dir):
        try:
            os.makedirs(out_dir, exist_ok=True)
        except OSError as exc:
            return ConcatResult(ok=False, output_path=params.output_path, error=f"cannot create output dir: {exc}")

    W, H, FPS = int(params.width), int(params.height), int(params.fps)
    cmd = [ffmpeg, "-nostats", "-hide_banner", "-y"]
    for c in clips:
        cmd += ["-i", os.path.abspath(c)]
    has_music = bool(params.music_path)
    add_silent = (not has_music) and bool(params.silent_audio)
    if has_music:
        # loop the music so it always covers the full video length; -shortest stops at video end.
        cmd += ["-stream_loop", "-1", "-i", os.path.abspath(params.music_path)]
    elif add_silent:
        # infinite silent stereo track; -shortest trims it to the video length.
        cmd += ["-f", "lavfi", "-i", "anullsrc=channel_layout=stereo:sample_rate=48000"]

    # Build the filtergraph: normalise each clip's video, then concat (video only).
    parts = []
    for i in range(len(clips)):
        parts.append(
            f"[{i}:v]scale={W}:{H}:force_original_aspect_ratio=decrease,"
            f"pad={W}:{H}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps={FPS}[v{i}]"
        )
    concat_inputs = "".join(f"[v{i}]" for i in range(len(clips)))
    parts.append(f"{concat_inputs}concat=n={len(clips)}:v=1:a=0[outv]")
    if has_music:
        music_idx = len(clips)  # music is the last input
        parts.append(f"[{music_idx}:a]volume={params.music_volume}[outa]")
    filtergraph = ";".join(parts)

    cmd += ["-filter_complex", filtergraph, "-map", "[outv]"]
    if has_music:
        cmd += ["-map", "[outa]", "-c:a", "aac", "-b:a", "192k", "-shortest"]
    elif add_silent:
        silent_idx = len(clips)  # the anullsrc input
        cmd += ["-map", f"{silent_idx}:a", "-c:a", "aac", "-b:a", "192k", "-shortest"]
    cmd += ["-c:v", "libx264", "-crf", str(params.crf), "-preset", "medium", os.path.abspath(params.output_path)]

    try:
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=3600)
    except subprocess.TimeoutExpired:
        return ConcatResult(ok=False, output_path=params.output_path, error="ffmpeg concat timed out (>3600s)", ffmpeg_cmd=" ".join(cmd))
    except Exception as exc:  # noqa: BLE001
        return ConcatResult(ok=False, output_path=params.output_path, error=f"ffmpeg failed to launch: {exc}", ffmpeg_cmd=" ".join(cmd))

    if proc.returncode != 0:
        tail = (proc.stderr or "").strip().splitlines()[-6:]
        return ConcatResult(ok=False, output_path=params.output_path, clip_count=len(clips),
                            error="ffmpeg concat failed: " + " | ".join(tail), ffmpeg_cmd=" ".join(cmd))

    exists = os.path.isfile(params.output_path)
    size = os.path.getsize(params.output_path) if exists else None
    if not exists or not size:
        return ConcatResult(ok=False, output_path=params.output_path, clip_count=len(clips), output_exists=exists,
                            error="ffmpeg returned 0 but the output file is missing/empty", ffmpeg_cmd=" ".join(cmd))

    return ConcatResult(
        ok=True, output_path=params.output_path, clip_count=len(clips),
        duration=_probe_duration(os.path.abspath(params.output_path)), output_exists=True, output_bytes=size,
        has_music=has_music, audio_track=("music" if has_music else ("silent" if add_silent else "none")),
        ffmpeg_cmd=" ".join(cmd),
    )
