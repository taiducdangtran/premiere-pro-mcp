#!/usr/bin/env python3
"""
Premiere MCP Engine Sidecar — WS-2, Sprint 1.

A tiny local FastAPI service that does compute Premiere's API cannot ("read the
waveform", "transcribe") OUTSIDE Premiere, and hands frame-accurate RESULTS back
to the MCP server, which writes them onto the timeline via already-verified tools
(ripple_delete_range, import_captions, …). The sidecar never touches Premiere.

Design (OpenCut-inspired, kept minimal for Sprint 1):
  - Binds 127.0.0.1 on the first free port in 5679..5689 (autodiscovery).
  - Writes {port,pid,version} to /tmp/premiere-mcp-sidecar/sidecar.json on startup
    and removes it on shutdown — the Node `sidecar-bridge.ts` reads this to find us.
  - POST /jobs  -> enqueue a job (SQLite-backed), returns {job_id, status:"queued"}.
  - GET  /jobs/{id} -> {status, result|null, error|null}  (poll this).
  - GET  /stream/{id} -> Server-Sent Events of status until terminal (optional).
  - GET  /health -> liveness + engine list + ffmpeg presence.

Engines (Sprint 1): audio_cut (ffmpeg silencedetect). Sprint 2 adds transcribe.

Run standalone:  python3 app.py            (autodiscovers a port)
                 SIDECAR_PORT=5680 python3 app.py   (force a starting port)
"""

import json
import os
import queue
import socket
import sqlite3
import threading
import uuid
from contextlib import asynccontextmanager, closing
from datetime import datetime, timezone

import uvicorn
from fastapi import FastAPI, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from engines import audio_cut, transcribe, concat, loudnorm, subtitle_burn

VERSION = "0.5.0"

# Fixed state dir, mirroring the CEP/UXP bridge convention (NOT os.tmpdir-derived —
# Claude Code overrides $TMPDIR, which would desync the Node side and the sidecar).
STATE_DIR = "/tmp/premiere-mcp-sidecar"
SIDECAR_JSON = os.path.join(STATE_DIR, "sidecar.json")
DB_PATH = os.path.join(STATE_DIR, "jobs.db")

PORT_RANGE = range(5679, 5690)  # 5679..5689 inclusive

ENGINES = {
    "audio_cut": "audio_cut",        # Sprint 1 — ffmpeg silencedetect
    "transcribe": "transcribe",      # Sprint 2 — faster-whisper word-level STT
    "concat": "concat",              # WS-5 — ffmpeg concat clips + bg music (headless render)
    "loudnorm": "loudnorm",          # WS-5 — ffmpeg EBU R128 loudness normalization
    "subtitle_burn": "subtitle_burn",  # WS-5 — Pillow PNG overlays → burn subtitles (no libass)
}

_job_queue: "queue.Queue[str]" = queue.Queue()
_worker_stop = threading.Event()


# ── SQLite job store ──────────────────────────────────────────────────────────

def _db() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH, timeout=10, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    return conn


def _init_db() -> None:
    os.makedirs(STATE_DIR, exist_ok=True)
    with closing(_db()) as conn:
        conn.execute("PRAGMA journal_mode=WAL")
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS jobs (
                id          TEXT PRIMARY KEY,
                engine      TEXT NOT NULL,
                params_json TEXT NOT NULL,
                status      TEXT NOT NULL,
                result_json TEXT,
                error       TEXT,
                created_at  TEXT NOT NULL,
                updated_at  TEXT NOT NULL
            )
            """
        )
        conn.commit()


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _insert_job(job_id: str, engine: str, params: dict) -> None:
    with closing(_db()) as conn:
        conn.execute(
            "INSERT INTO jobs (id, engine, params_json, status, created_at, updated_at) "
            "VALUES (?, ?, ?, 'queued', ?, ?)",
            (job_id, engine, json.dumps(params), _now(), _now()),
        )
        conn.commit()


def _set_status(job_id: str, status: str, result: dict | None = None, error: str | None = None) -> None:
    with closing(_db()) as conn:
        conn.execute(
            "UPDATE jobs SET status=?, result_json=?, error=?, updated_at=? WHERE id=?",
            (status, json.dumps(result) if result is not None else None, error, _now(), job_id),
        )
        conn.commit()


def _get_job(job_id: str) -> dict | None:
    with closing(_db()) as conn:
        row = conn.execute("SELECT * FROM jobs WHERE id=?", (job_id,)).fetchone()
    if not row:
        return None
    return {
        "job_id": row["id"],
        "engine": row["engine"],
        "status": row["status"],
        "result": json.loads(row["result_json"]) if row["result_json"] else None,
        "error": row["error"],
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
    }


# ── Engine dispatch ───────────────────────────────────────────────────────────

def _run_engine(engine: str, params: dict) -> dict:
    if engine == "audio_cut":
        p = audio_cut.AudioCutParams(
            path=params["path"],
            noise_db=float(params.get("noise_db", -30.0)),
            min_silence=float(params.get("min_silence", 0.5)),
            padding=float(params.get("padding", 0.05)),
            merge_gap=float(params.get("merge_gap", 0.10)),
            min_cut=float(params.get("min_cut", 0.20)),
            range_start=_opt_float(params.get("range_start")),
            range_end=_opt_float(params.get("range_end")),
        )
        res = audio_cut.run(p)
        if not res.ok:
            raise RuntimeError(res.error or "audio_cut failed")
        return {
            "engine": "audio_cut",
            "path": res.path,
            "fileDuration": res.file_duration,
            "silences": res.silences,
            "rawSilences": res.raw_silences,
            "paramsEffective": res.params_effective,
            "ffmpegCmd": res.ffmpeg_cmd,
        }
    if engine == "transcribe":
        tp = transcribe.TranscribeParams(
            path=params["path"],
            model=str(params.get("model", "base")),
            language=params.get("language") or None,
            word_timestamps=bool(params.get("word_timestamps", True)),
            vad_filter=bool(params.get("vad_filter", True)),
            beam_size=int(params.get("beam_size", 5)),
            range_start=_opt_float(params.get("range_start")),
            range_end=_opt_float(params.get("range_end")),
        )
        tr = transcribe.run(tp)
        if not tr.ok:
            raise RuntimeError(tr.error or "transcribe failed")
        return {
            "engine": "transcribe",
            "path": tr.path,
            "language": tr.language,
            "languageProbability": tr.language_probability,
            "duration": tr.duration,
            "model": tr.model,
            "segments": tr.segments,
            "words": tr.words,
            "srt": tr.srt,
        }
    if engine == "concat":
        cp = concat.ConcatParams(
            clip_paths=list(params.get("clip_paths") or []),
            output_path=params["output_path"],
            music_path=params.get("music_path") or None,
            width=int(params.get("width", 1920)),
            height=int(params.get("height", 1080)),
            fps=int(params.get("fps", 30)),
            music_volume=float(params.get("music_volume", 1.0)),
            crf=int(params.get("crf", 18)),
            silent_audio=bool(params.get("silent_audio", False)),
        )
        cr = concat.run(cp)
        if not cr.ok:
            raise RuntimeError(cr.error or "concat failed")
        return {
            "engine": "concat",
            "outputPath": cr.output_path,
            "clipCount": cr.clip_count,
            "duration": cr.duration,
            "outputExists": cr.output_exists,
            "outputBytes": cr.output_bytes,
            "hasMusic": cr.has_music,
            "audioTrack": cr.audio_track,
            "ffmpegCmd": cr.ffmpeg_cmd,
        }
    if engine == "loudnorm":
        lp = loudnorm.LoudnormParams(
            input_path=params["input_path"],
            output_path=params["output_path"],
            target_lufs=float(params.get("target_lufs", -14.0)),
            target_tp=float(params.get("target_tp", -1.0)),
            target_lra=float(params.get("target_lra", 11.0)),
            measure=bool(params.get("measure", True)),
        )
        lr = loudnorm.run(lp)
        if not lr.ok:
            raise RuntimeError(lr.error or "loudnorm failed")
        return {
            "engine": "loudnorm",
            "outputPath": lr.output_path,
            "targetLufs": lr.target_lufs,
            "measuredLufs": lr.measured_lufs,
            "outputExists": lr.output_exists,
            "outputBytes": lr.output_bytes,
            "ffmpegCmd": lr.ffmpeg_cmd,
        }
    if engine == "subtitle_burn":
        sp = subtitle_burn.SubtitleBurnParams(
            input_path=params["input_path"],
            output_path=params["output_path"],
            segments=params.get("segments") or None,
            srt_path=params.get("srt_path") or None,
            font_path=params.get("font_path") or None,
            font_size=_opt_int(params.get("font_size")),
            position=str(params.get("position", "bottom")),
            margin_v=_opt_int(params.get("margin_v")),
            box=bool(params.get("box", True)),
            box_opacity=float(params.get("box_opacity", 0.5)),
            text_color=str(params.get("text_color", "white")),
            outline=bool(params.get("outline", True)),
            max_width_ratio=float(params.get("max_width_ratio", 0.9)),
            crf=int(params.get("crf", 18)),
        )
        sr = subtitle_burn.run(sp)
        if not sr.ok:
            raise RuntimeError(sr.error or "subtitle_burn failed")
        return {
            "engine": "subtitle_burn",
            "outputPath": sr.output_path,
            "segmentCount": sr.segment_count,
            "burnedCount": sr.burned_count,
            "duration": sr.duration,
            "outputExists": sr.output_exists,
            "outputBytes": sr.output_bytes,
            "fontUsed": sr.font_used,
            "width": sr.width,
            "height": sr.height,
            "warnings": sr.warnings,
            "ffmpegCmd": sr.ffmpeg_cmd,
        }
    raise RuntimeError(f"unknown engine: {engine}")


def _opt_float(v):
    return None if v is None else float(v)


def _opt_int(v):
    return None if v is None else int(v)


def _worker() -> None:
    while not _worker_stop.is_set():
        try:
            job_id = _job_queue.get(timeout=0.5)
        except queue.Empty:
            continue
        job = _get_job(job_id)
        if not job:
            continue
        _set_status(job_id, "running")
        try:
            params = json.loads(_params_json(job_id))
            result = _run_engine(job["engine"], params)
            _set_status(job_id, "done", result=result)
        except Exception as exc:  # noqa: BLE001
            _set_status(job_id, "error", error=str(exc))
        finally:
            _job_queue.task_done()


def _params_json(job_id: str) -> str:
    with closing(_db()) as conn:
        row = conn.execute("SELECT params_json FROM jobs WHERE id=?", (job_id,)).fetchone()
    return row["params_json"] if row else "{}"


# ── Lifecycle ─────────────────────────────────────────────────────────────────

@asynccontextmanager
async def lifespan(app: FastAPI):
    _init_db()
    worker = threading.Thread(target=_worker, name="sidecar-worker", daemon=True)
    worker.start()
    # sidecar.json is written in __main__ once the real bound port is known; if we
    # were launched by uvicorn programmatically it's already been written there.
    try:
        yield
    finally:
        _worker_stop.set()
        # Only remove sidecar.json if it STILL points at us. With port
        # autodiscovery two sidecars can coexist; a newer one may have already
        # overwritten sidecar.json with its own pid/port. Deleting it then would
        # orphan the live newer instance (Node can't discover it → spawns a third).
        try:
            if os.path.isfile(SIDECAR_JSON):
                with open(SIDECAR_JSON) as f:
                    owner = json.load(f).get("pid")
                if owner == os.getpid():
                    os.remove(SIDECAR_JSON)
        except (OSError, ValueError):
            pass


app = FastAPI(title="Premiere MCP Sidecar", version=VERSION, lifespan=lifespan)


class JobRequest(BaseModel):
    engine: str
    params: dict = {}


@app.get("/health")
def health():
    return {
        "status": "ok",
        "version": VERSION,
        "engines": list(ENGINES.keys()),
        "ffmpeg": audio_cut.find_ffmpeg(),
        "pid": os.getpid(),
    }


@app.post("/jobs")
def create_job(req: JobRequest):
    if req.engine not in ENGINES:
        raise HTTPException(status_code=400, detail=f"unknown engine '{req.engine}'. Known: {list(ENGINES.keys())}")
    job_id = uuid.uuid4().hex
    _insert_job(job_id, req.engine, req.params)
    _job_queue.put(job_id)
    return {"job_id": job_id, "status": "queued"}


@app.get("/jobs/{job_id}")
def get_job(job_id: str):
    job = _get_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="job not found")
    return job


@app.get("/stream/{job_id}")
def stream_job(job_id: str):
    """SSE: emit the job's status whenever it changes until a terminal state.

    Optional for Sprint 1 — the Node bridge uses /jobs polling. Provided so long
    Sprint-2 jobs (transcription) can stream progress without changing the API.
    """
    if not _get_job(job_id):
        raise HTTPException(status_code=404, detail="job not found")

    def gen():
        last = None
        import time
        while True:
            job = _get_job(job_id)
            if not job:
                yield "event: error\ndata: job disappeared\n\n"
                return
            if job["status"] != last:
                last = job["status"]
                yield f"data: {json.dumps(job)}\n\n"
            if job["status"] in ("done", "error"):
                return
            time.sleep(0.25)

    return StreamingResponse(gen(), media_type="text/event-stream")


# ── Port autodiscovery + entrypoint ───────────────────────────────────────────

def _first_free_port(start_hint: int | None = None) -> int:
    candidates = list(PORT_RANGE)
    if start_hint and start_hint in PORT_RANGE:
        candidates = [start_hint] + [p for p in candidates if p != start_hint]
    for port in candidates:
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            try:
                s.bind(("127.0.0.1", port))
                return port
            except OSError:
                continue
    raise RuntimeError(f"no free port in {PORT_RANGE.start}..{PORT_RANGE.stop - 1}")


def _write_sidecar_json(port: int) -> None:
    os.makedirs(STATE_DIR, exist_ok=True)
    tmp = SIDECAR_JSON + ".tmp"
    with open(tmp, "w") as f:
        json.dump({"port": port, "pid": os.getpid(), "version": VERSION, "startedAt": _now()}, f)
    os.replace(tmp, SIDECAR_JSON)  # atomic


def main() -> None:
    hint = os.environ.get("SIDECAR_PORT")
    port = _first_free_port(int(hint) if hint and hint.isdigit() else None)
    _write_sidecar_json(port)
    # access_log off keeps Premiere's bridge-spawn log quiet; reload off (production).
    uvicorn.run(app, host="127.0.0.1", port=port, log_level="warning", access_log=False)


if __name__ == "__main__":
    # PyInstaller-frozen builds that use multiprocessing (faster-whisper /
    # ctranslate2 start a resource_tracker) MUST call freeze_support() before
    # anything else, or spawned children re-exec the frozen binary and misbehave
    # — orphaned helpers, grabbed ports, flaky/hung startup. No-op when running
    # as plain Python (dev venv). See docs/plans/distribution-packaging.md.
    import multiprocessing
    multiprocessing.freeze_support()
    main()
