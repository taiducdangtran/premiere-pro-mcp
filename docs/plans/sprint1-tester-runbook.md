# Sprint 1 — Tester Runbook (v1.2.83, Hybrid Plugin)

> Live verify-gate for WS-0 hygiene + WS-2 engine sidecar. Run every step on a
> **SANDBOX** (throwaway sequence/clip) — never apply→undo on the real client edit.
> Host: Premiere Pro **26.2.2**. Definition of "done" = all 5 gates PASS.

## 0. Build is already done — where it lives

Everything is in the repo: **`/Users/tai.ddtran/premiere-pro-mcp/`**

- TypeScript built to `dist/` (479 tools, build clean, 338 tests pass).
- New Python sidecar at **`sidecar/`** (verified standalone already: `/health` +
  `audio_cut` on a generated clip).

## 1. One-time setup

> **On THIS host it's already done** — `sidecar/.venv` exists with fastapi+uvicorn
> installed, and ffmpeg is at `/opt/homebrew/bin/ffmpeg`. The sidecar's `audio_cut`
> engine was already live-verified here. Skip to §2. (Steps below are for a fresh host.)

```bash
cd /Users/tai.ddtran/premiere-pro-mcp/sidecar
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt          # fastapi + uvicorn (~20s)
deactivate
# ffmpeg must exist system-wide (it does: /opt/homebrew/bin/ffmpeg)
```

The MCP server spawns/kills the sidecar automatically — you do **not** start it by
hand. (To debug it alone: `cd sidecar && .venv/bin/python app.py` → `curl 127.0.0.1:5679/health`.)

## 2. Reconnect MCP (MANDATORY — Node does not hot-reload)

After the `dist/` rebuild, the host's MCP process is still running the OLD build.
**Reconnect MCP**, then confirm the new build is loaded:

- Call **`ping`** → expect `mcpServerVersion: "1.2.83"`.
  If it still says `1.2.82`, the reconnect didn't take — reconnect again before testing.

## 3. The 5 verify-gates (all on a SANDBOX)

### Gate 1 — `bridge_status` (CEP + UXP liveness)
- Call **`bridge_status`** with both panels running → `summary: "CEP LIVE · UXP LIVE"`,
  `cep.premiereVersion` present, `uxp.alive:true`.
- Stop the **UXP Executor** panel → call again → should return in **~4s** (not 30s)
  with `uxp.alive:false` + an error hint, `cep.alive:true`. Restart the panel.

### Gate 2 — `trim_clip` extend-guard  *(bug `[SOF-2026-00678]`)*
- On a SANDBOX audio clip, **shorten** the out-point (smaller `new_out_seconds`) →
  still works (`trimmed:true`, `outPointChanged:true`).
- Now **extend** past the clip's current length (larger `new_out_seconds` than the
  current out, with no room/source) → expect an **honest error** (`extendApplied:false`,
  message about 26.2.2 not growing the clip + hint to `three_point_edit`/`overwrite_clip`),
  **NOT** a fake `trimmed:true`.

### Gate 3 — `overwrite_clip` audio-only V1-guard
- `overwrite_clip` with `track_index:-1` (audio-only), `audio_track_index:0`,
  `cleanup_auto_linked_video:true` on a clip that has linked video → after the call,
  V1 has **no** stray auto-linked video clip at the insert point; response shows
  `autoLinkedVideoCleanup.removed >= 1` if Premiere created one (0 if it didn't —
  both are correct, just confirm no orphan V1 clip remains).

### Gate 4 — `remove_silence_local` (sidecar end-to-end)
- Find a SANDBOX clip node_id with speech + gaps (`get_full_sequence_info`).
- **Dry run first:** `remove_silence_local { clip_id, dry_run:true }` → returns
  `cutRanges[]` (timeline seconds, sorted latest-first), `speedRatio`, `totalCutSeconds`,
  and `sidecar.port`. Sanity-check the ranges line up with the silent gaps.
- **Apply:** same call with `dry_run:false` → silences ripple-deleted; `syncIntegrity:true`,
  `anyAborted:false`. Scrub the timeline: **V and A stay in sync**, no content lost.
  (If `anyAborted` or `syncIntegrity:false` → Ctrl+Z and report the `results[]`.)

### Gate 5 — version confirm (already done in §2)
- `ping.mcpServerVersion === "1.2.83"`. If not, the rest is testing the old build.

## 4. If something fails — what to capture

- The full tool JSON response (it carries honest diagnostics: `_probe`, `extendApplied`,
  `autoLinkedVideoCleanup`, `sidecar.ffmpegCmd`, `cutRanges`, `results[]`).
- For sidecar issues: `cat /tmp/premiere-mcp-sidecar/sidecar.json` (port/pid) and try
  `curl 127.0.0.1:<port>/health`. Sidecar logs go to its stdout (spawned silently;
  run it standalone per §1 to see errors).
- For a hang: check Premiere for an open modal dialog (26.2.2 lost the suppression
  API — `bridge_status` / any tool will warn `dialogSuppression.available:false`).

## 5. After gates PASS

Report back — I'll tick the ROADMAP §6 Sprint-1 items "done", flip STATUS, and we
move to Sprint 2 (WS-1 UXP audio-fx completion + `transcribe_local`).
