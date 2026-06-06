# Engine Sidecar (WS-2)

A tiny local **FastAPI** service that does the compute Premiere's API *can't* —
reading the audio waveform, (Sprint 2) transcribing — **outside** Premiere, then
hands frame-accurate results back to the MCP server. The MCP server writes those
results onto the timeline with already-verified tools (`ripple_delete_range`,
`import_captions`). **The sidecar never touches Premiere.**

This is Layer 2 of the Hybrid Plugin architecture — see
[`../docs/plans/ROADMAP.md`](../docs/plans/ROADMAP.md) §WS-2.

```
MCP tool (remove_silence_local)
   │  resolve clip → source media path + timeline mapping (CEP)
   ▼
sidecar 127.0.0.1:5679  POST /jobs {engine:"audio_cut", params:{path,...}}
   │  ffmpeg silencedetect → padding/merge → SOURCE-absolute silence segments
   ▼  GET /jobs/<id> → segments
MCP tool  maps source→timeline, reverse-sorts, calls ripple_delete_range
```

## One-time setup (the tester does this once)

Python **3.11–3.13** recommended (3.14 works for Sprint 1's pure deps; some
Sprint-2 ASR wheels may lag on the newest Python).

```bash
cd sidecar
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
# ffmpeg must be installed system-wide:  brew install ffmpeg
```

You do **not** normally start the sidecar by hand — the MCP server's
`sidecar-bridge.ts` spawns it on demand (preferring `sidecar/.venv/bin/python3`)
and shuts it down on exit. To run it standalone for debugging:

```bash
source .venv/bin/activate
python3 app.py                 # autodiscovers a free port in 5679..5689
curl -s http://127.0.0.1:5679/health | python3 -m json.tool
```

## API

| Method | Path | Body / result |
|---|---|---|
| GET  | `/health` | `{status, version, engines, ffmpeg, pid}` |
| POST | `/jobs` | `{engine, params}` → `{job_id, status:"queued"}` |
| GET  | `/jobs/{id}` | `{status: queued\|running\|done\|error, result, error}` |
| GET  | `/stream/{id}` | SSE status stream (optional; Node uses polling) |

### Engine: `audio_cut`  (Sprint 1)
`params`: `path` (required, absolute), `noise_db` (-30), `min_silence` (0.5),
`padding` (0.05), `merge_gap` (0.10), `min_cut` (0.20), `range_start`/`range_end`
(optional source-window clamp). `result.silences` = processed CUT segments in
**source-file-absolute seconds**.

> **Honesty notes:** `noise_db` is a dBFS threshold on decoded PCM — **not**
> Premiere's meter dB; treat it as an empirical knob. Timestamps are
> source-absolute (0 = file start), not timeline time — the MCP tool maps them.

### Engine: `transcribe`  (Sprint 2)
faster-whisper word-level STT. `params`: `path` (required), `model` (`base`;
tiny|base|small|medium|large-v3 ±`.en`), `language` (null = autodetect),
`word_timestamps` (true), `vad_filter` (true), `beam_size` (5),
`range_start`/`range_end` (optional). `result`: `segments[]`, `words[]`
(`{start,end,word,probability}`, **source-absolute seconds**), `srt`, `language`,
`duration`. Powers `transcribe_local` (→ SRT) and `cut_filler_words_local`.

> First run downloads the model from Hugging Face (cached under
> `~/.cache/huggingface`). CPU + int8 by default. Verified on Python 3.14.

## Runtime state

`/tmp/premiere-mcp-sidecar/` (fixed path, like the bridge dirs):
- `sidecar.json` — `{port, pid, version}` written on startup, removed on shutdown.
  The Node bridge reads this to find a running sidecar before spawning a new one.
- `jobs.db` — SQLite job queue (WAL).
