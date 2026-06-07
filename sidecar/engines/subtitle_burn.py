"""
subtitle_burn engine — WS-5 (Headless render). Powers `batch_autosub_export`.

Burns subtitles INTO a video, headless (never opens Premiere), WITHOUT libass.

Why no libass: this machine's ffmpeg is built without --enable-libass /
--enable-libfreetype, so the `subtitles`, `ass`, and `drawtext` filters are all
absent (see docs/research / memory `ffmpeg-libass-absent`). Instead we render each
subtitle line to a transparent PNG with Pillow (which DOES handle Vietnamese
diacritics via a system TTF) and composite it onto the video with ffmpeg's
`overlay` filter, time-gated per segment via `enable='between(t,start,end)'`.
`overlay`/`scale`/`format` ARE present in this ffmpeg, so the whole path works.

Input segments come either as an explicit list ([{start,end,text}], seconds) or
as an SRT file (`srt_path`). The TS tool layer transcribes (faster-whisper) when
no SRT is supplied, writes the SRT, and calls us with `srt_path`.
"""

from __future__ import annotations

import os
import re
import shutil
import subprocess
import tempfile
from dataclasses import dataclass, field
from typing import Optional


# ── tool discovery ──────────────────────────────────────────────────────────────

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


# Fonts that ship with macOS and cover the Vietnamese (Latin Extended) range.
_FONT_CANDIDATES = (
    "/System/Library/Fonts/Supplemental/Arial.ttf",
    "/System/Library/Fonts/Supplemental/Arial Unicode.ttf",
    "/Library/Fonts/Arial.ttf",
    "/System/Library/Fonts/Helvetica.ttc",
    "/System/Library/Fonts/Supplemental/Verdana.ttf",
)


def _resolve_font(font_path: Optional[str]) -> Optional[str]:
    if font_path and os.path.isfile(font_path):
        return font_path
    for cand in _FONT_CANDIDATES:
        if os.path.isfile(cand):
            return cand
    return None


# ── ffprobe helpers ─────────────────────────────────────────────────────────────

def _probe_dims(path: str) -> tuple[Optional[int], Optional[int]]:
    ffprobe = _find("ffprobe")
    if not ffprobe:
        return None, None
    try:
        proc = subprocess.run(
            [ffprobe, "-v", "error", "-select_streams", "v:0",
             "-show_entries", "stream=width,height", "-of", "csv=p=0:s=x", path],
            capture_output=True, text=True, timeout=30,
        )
        txt = (proc.stdout or "").strip()
        if "x" in txt:
            w, h = txt.split("x")[:2]
            return int(w), int(h)
    except Exception:  # noqa: BLE001
        pass
    return None, None


def _probe_duration(path: str) -> Optional[float]:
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


def _has_audio(path: str) -> bool:
    ffprobe = _find("ffprobe")
    if not ffprobe:
        return False
    try:
        proc = subprocess.run(
            [ffprobe, "-v", "error", "-select_streams", "a", "-show_entries", "stream=index", "-of", "csv=p=0", path],
            capture_output=True, text=True, timeout=30,
        )
        return bool((proc.stdout or "").strip())
    except Exception:  # noqa: BLE001
        return False


# ── SRT parsing ─────────────────────────────────────────────────────────────────

_TS_RE = re.compile(r"(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})")


def _ts_to_seconds(ts: str) -> Optional[float]:
    m = _TS_RE.match(ts.strip())
    if not m:
        return None
    h, mm, ss, ms = m.groups()
    return int(h) * 3600 + int(mm) * 60 + int(ss) + int(ms.ljust(3, "0")) / 1000.0


def parse_srt(text: str) -> list:
    """Minimal SRT → [{start,end,text}] (seconds). Tolerant of CRLF + blank runs."""
    segs: list = []
    blocks = re.split(r"\n\s*\n", text.replace("\r\n", "\n").replace("\r", "\n").strip())
    for block in blocks:
        lines = [ln for ln in block.split("\n") if ln.strip() != ""]
        if not lines:
            continue
        # Drop a leading numeric index line if present.
        if lines[0].strip().isdigit():
            lines = lines[1:]
        if not lines or "-->" not in lines[0]:
            continue
        a, _, b = lines[0].partition("-->")
        start, end = _ts_to_seconds(a), _ts_to_seconds(b)
        if start is None or end is None:
            continue
        body = " ".join(ln.strip() for ln in lines[1:]).strip()
        if body:
            segs.append({"start": start, "end": end, "text": body})
    return segs


# ── params / result ─────────────────────────────────────────────────────────────

@dataclass
class SubtitleBurnParams:
    input_path: str
    output_path: str
    segments: Optional[list] = None          # [{start,end,text}] in seconds
    srt_path: Optional[str] = None           # alternative source for segments
    font_path: Optional[str] = None          # default: a VN-capable macOS TTF
    font_size: Optional[int] = None          # default: ~5% of video height
    position: str = "bottom"                 # "bottom" | "top"
    margin_v: Optional[int] = None           # px from the edge (default ~6% of height)
    box: bool = True                         # semi-transparent background box behind text
    box_opacity: float = 0.5
    text_color: str = "white"
    outline: bool = True                     # black stroke for readability over any footage
    max_width_ratio: float = 0.9             # wrap text to this fraction of the video width
    crf: int = 18


@dataclass
class SubtitleBurnResult:
    ok: bool
    output_path: str
    segment_count: int = 0
    burned_count: int = 0
    duration: Optional[float] = None
    output_exists: bool = False
    output_bytes: Optional[int] = None
    font_used: Optional[str] = None
    width: Optional[int] = None
    height: Optional[int] = None
    ffmpeg_cmd: Optional[str] = None
    warnings: list = field(default_factory=list)
    error: Optional[str] = None


# ── text wrapping + PNG rendering (Pillow) ──────────────────────────────────────

def _wrap_lines(text: str, font, max_px: float) -> list:
    """Greedy word-wrap so each rendered line fits within max_px. Falls back to
    hard-splitting any single word longer than the line."""
    words = text.split()
    if not words:
        return []
    lines: list = []
    cur = words[0]
    for w in words[1:]:
        trial = cur + " " + w
        if font.getlength(trial) <= max_px:
            cur = trial
        else:
            lines.append(cur)
            cur = w
    lines.append(cur)
    # Hard-break any line still wider than max_px (very long token / narrow video).
    out: list = []
    for ln in lines:
        if font.getlength(ln) <= max_px or len(ln) <= 1:
            out.append(ln)
            continue
        buf = ""
        for ch in ln:
            if font.getlength(buf + ch) <= max_px or not buf:
                buf += ch
            else:
                out.append(buf)
                buf = ch
        if buf:
            out.append(buf)
    return out


def _render_segment_png(text: str, font, font_size: int, max_px: float, *,
                        box: bool, box_opacity: float, text_color: str, outline: bool,
                        out_path: str) -> tuple[int, int]:
    """Render one subtitle's wrapped text to a tight transparent RGBA PNG.
    Returns (width, height) of the PNG."""
    from PIL import Image, ImageDraw

    lines = _wrap_lines(text, font, max_px) or [text]
    ascent, descent = font.getmetrics()
    line_h = int((ascent + descent) * 1.18)
    stroke = max(1, round(font_size / 14)) if outline else 0
    pad_x = max(8, round(font_size * 0.45))
    pad_y = max(5, round(font_size * 0.28))

    # Measure block size.
    line_widths = [font.getlength(ln) for ln in lines]
    text_w = int(max(line_widths)) if line_widths else 1
    block_w = text_w + 2 * stroke + 2 * pad_x
    block_h = line_h * len(lines) + 2 * stroke + 2 * pad_y

    img = Image.new("RGBA", (block_w, block_h), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    if box:
        alpha = max(0, min(255, int(round(box_opacity * 255))))
        radius = max(4, round(font_size * 0.3))
        try:
            draw.rounded_rectangle([0, 0, block_w - 1, block_h - 1], radius=radius, fill=(0, 0, 0, alpha))
        except (AttributeError, TypeError):
            draw.rectangle([0, 0, block_w - 1, block_h - 1], fill=(0, 0, 0, alpha))

    y = pad_y + stroke
    for ln, lw in zip(lines, line_widths):
        x = (block_w - int(lw)) / 2
        if outline:
            draw.text((x, y), ln, font=font, fill=text_color,
                      stroke_width=stroke, stroke_fill="black")
        else:
            draw.text((x, y), ln, font=font, fill=text_color)
        y += line_h

    img.save(out_path)
    return block_w, block_h


# ── main ────────────────────────────────────────────────────────────────────────

def run(params: SubtitleBurnParams, ffmpeg_bin: Optional[str] = None) -> SubtitleBurnResult:
    ffmpeg = ffmpeg_bin or find_ffmpeg()
    if not ffmpeg:
        return SubtitleBurnResult(ok=False, output_path=params.output_path,
                                  error="ffmpeg not found (PATH + Homebrew/Linux). Install: brew install ffmpeg")
    if not os.path.isfile(params.input_path):
        return SubtitleBurnResult(ok=False, output_path=params.output_path, error=f"input not found: {params.input_path}")

    # Resolve segments: explicit list wins, else parse the SRT.
    segments = params.segments
    if not segments and params.srt_path:
        if not os.path.isfile(params.srt_path):
            return SubtitleBurnResult(ok=False, output_path=params.output_path, error=f"srt_path not found: {params.srt_path}")
        try:
            with open(params.srt_path, "r", encoding="utf-8") as f:
                segments = parse_srt(f.read())
        except Exception as exc:  # noqa: BLE001
            return SubtitleBurnResult(ok=False, output_path=params.output_path, error=f"failed to read SRT: {exc}")
    segments = [s for s in (segments or []) if str(s.get("text", "")).strip() and float(s.get("end", 0)) > float(s.get("start", 0))]
    if not segments:
        return SubtitleBurnResult(ok=False, output_path=params.output_path,
                                  error="no subtitle segments to burn (empty/zero-length transcript or SRT)")

    font_file = _resolve_font(params.font_path)
    if not font_file:
        return SubtitleBurnResult(ok=False, output_path=params.output_path,
                                  error="no usable font found (looked for Arial/Helvetica). Pass font_path to an absolute .ttf/.ttc.")

    W, H = _probe_dims(os.path.abspath(params.input_path))
    if not W or not H:
        return SubtitleBurnResult(ok=False, output_path=params.output_path,
                                  error="could not probe video dimensions (is the input a video?)")

    font_size = int(params.font_size) if params.font_size else max(16, round(H * 0.05))
    margin_v = int(params.margin_v) if params.margin_v is not None else max(8, round(H * 0.06))
    max_px = max(40, W * float(params.max_width_ratio))

    try:
        from PIL import ImageFont
        font = ImageFont.truetype(font_file, font_size)
    except Exception as exc:  # noqa: BLE001
        return SubtitleBurnResult(ok=False, output_path=params.output_path,
                                  error=f"failed to load font '{font_file}' @ {font_size}px: {exc}")

    out_dir = os.path.dirname(os.path.abspath(params.output_path))
    if out_dir and not os.path.isdir(out_dir):
        try:
            os.makedirs(out_dir, exist_ok=True)
        except OSError as exc:
            return SubtitleBurnResult(ok=False, output_path=params.output_path, error=f"cannot create output dir: {exc}")

    warnings: list = []
    tmpdir = tempfile.mkdtemp(prefix="subburn_")
    try:
        # 1) Render a PNG per segment.
        pngs: list = []  # (png_path, start, end)
        for i, seg in enumerate(segments):
            png = os.path.join(tmpdir, f"seg_{i:04d}.png")
            try:
                _render_segment_png(
                    str(seg["text"]).strip(), font, font_size, max_px,
                    box=bool(params.box), box_opacity=float(params.box_opacity),
                    text_color=str(params.text_color), outline=bool(params.outline),
                    out_path=png,
                )
            except Exception as exc:  # noqa: BLE001
                warnings.append(f"segment {i} render failed ({exc}); skipped")
                continue
            pngs.append((png, float(seg["start"]), float(seg["end"])))

        if not pngs:
            return SubtitleBurnResult(ok=False, output_path=params.output_path,
                                      error="all subtitle segments failed to render", warnings=warnings)

        # 2) Build the ffmpeg overlay chain.
        cmd = [ffmpeg, "-nostats", "-hide_banner", "-y", "-i", os.path.abspath(params.input_path)]
        for png, _s, _e in pngs:
            cmd += ["-i", png]

        y_expr = f"H-h-{margin_v}" if params.position != "top" else f"{margin_v}"
        parts = []
        prev = "[0:v]"
        for idx, (_png, s, e) in enumerate(pngs):
            inp = f"[{idx + 1}:v]"
            label = f"[v{idx + 1}]"
            parts.append(
                f"{prev}{inp}overlay=x=(W-w)/2:y={y_expr}:enable='between(t,{s:.3f},{e:.3f})'{label}"
            )
            prev = label
        filtergraph = ";".join(parts)

        cmd += ["-filter_complex", filtergraph, "-map", prev]
        if _has_audio(os.path.abspath(params.input_path)):
            cmd += ["-map", "0:a?", "-c:a", "aac", "-b:a", "192k"]
        cmd += ["-c:v", "libx264", "-crf", str(params.crf), "-preset", "medium",
                "-pix_fmt", "yuv420p", "-movflags", "+faststart", os.path.abspath(params.output_path)]

        try:
            proc = subprocess.run(cmd, capture_output=True, text=True, timeout=3600)
        except subprocess.TimeoutExpired:
            return SubtitleBurnResult(ok=False, output_path=params.output_path,
                                      error="ffmpeg subtitle burn timed out (>3600s)", ffmpeg_cmd=" ".join(cmd), warnings=warnings)
        except Exception as exc:  # noqa: BLE001
            return SubtitleBurnResult(ok=False, output_path=params.output_path,
                                      error=f"ffmpeg failed to launch: {exc}", ffmpeg_cmd=" ".join(cmd), warnings=warnings)

        if proc.returncode != 0:
            tail = (proc.stderr or "").strip().splitlines()[-8:]
            return SubtitleBurnResult(ok=False, output_path=params.output_path, segment_count=len(segments),
                                      error="ffmpeg subtitle burn failed: " + " | ".join(tail),
                                      ffmpeg_cmd=" ".join(cmd), warnings=warnings)

        exists = os.path.isfile(params.output_path)
        size = os.path.getsize(params.output_path) if exists else None
        if not exists or not size:
            return SubtitleBurnResult(ok=False, output_path=params.output_path, output_exists=exists,
                                      error="ffmpeg returned 0 but the output file is missing/empty",
                                      ffmpeg_cmd=" ".join(cmd), warnings=warnings)

        return SubtitleBurnResult(
            ok=True, output_path=params.output_path, segment_count=len(segments), burned_count=len(pngs),
            duration=_probe_duration(os.path.abspath(params.output_path)),
            output_exists=True, output_bytes=size, font_used=font_file, width=W, height=H,
            ffmpeg_cmd=" ".join(cmd), warnings=warnings,
        )
    finally:
        shutil.rmtree(tmpdir, ignore_errors=True)
