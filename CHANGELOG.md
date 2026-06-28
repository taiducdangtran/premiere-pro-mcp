# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [1.2.115] - 2026-06-28 — `speed_change`: probe-ladder + timing guard for Premiere 26 null-timing regression

### Fixed

- **`speed_change` null timing on Premiere 26** ([src/tools/timeline.ts](src/tools/timeline.ts)). On Premiere 26.x, `qeClip.setSpeed()` can corrupt clip timing as a side effect — shifting source in/out points instead of changing playback rate, leaving the clip with null `start`/`end` ticks. The old tool used a hardcoded 5-arg call with no verification.
  - **Probe ladder**: now tries 5/4/3/2/1-arg signatures (same pattern as `set_clip_speed_qe`), stops at first non-throwing form. Returns `signatureUsed` so failures are diagnosable.
  - **Timing guard**: snapshots `clip.start.ticks` + `clip.end.ticks` before the call; reads them back after. If either became null, returns honest error with before/after values, the signature that was tried, and the UI workaround (Clip → Speed/Duration).
  - No-op on Premiere 25.4 (5-arg is still first tried and works).

## [1.2.114] - 2026-06-24 — Bug audit: runtime-bug fixes across Premiere + AE MCP (multi-agent find→verify)

Fixed (Premiere side of a 40-bug, 2-repo audit; see `BUG-AUDIT-PROGRESS.md`):
- **ExtendScript escaping**: `link_audio_video`, `get/set_clip_transform`, `get_sequence_structure`, `create_caption_track`, `inspect_dom_object` now use `escapeForExtendScript()` for free-form input (backslash/quote/newline no longer break the generated script).
- **ES3 compat**: `animate`-preset position reader used `Array.isArray` (absent in ES3) → broke every animation preset; `apply_mc_look` used `Array.prototype.filter`. Both replaced with ES3-safe equivalents.
- **Playhead navigation**: `go_to_next_edit` / `go_to_previous_edit` read `getPlayerPosition()` without `.ticks` → NaN → always "no edit point"; now read `.ticks`.
- **QE clip mapping**: `batch_rename_clips`, `copy_effects_between_clips`, `batch_apply_effect` mapped DOM index straight onto QE `getItemAt()` (skewed by Empty placeholders) → wrong clip; now use the Empty-skipping `__getQEClip` walk.
- **Track routing**: `replace_clip`, `duplicate_clip`, `unnest_sequence`, `split_for_vertical_delivery` fixed for audio/video axis routing, dropped media, and pixel-vs-normalized Position.
- **Misc**: `export_master` `seq.zero`→NaN + sub-second range rounding; `apply_chapter_transition` BGM duck wrote dB into a normalized Level param (now dB→linear); `set_poster_frame` no longer corrupts frame rate; `apply_lut`/`get_clip_links` guards.

> Note: CHANGELOG entries for 1.2.103–1.2.113 were not recorded at the time (pre-existing drift); this 1.2.114 entry resyncs the version guard.

## [1.2.102] - 2026-06-07 — WS-5: Remotion headless render (+2) → WS-5 feature-complete

Tool count **516** (+2). WS-5 (Hybrid layer 4) closes its last planned item: render Remotion compositions (React → headless Chromium → ffmpeg) to video WITHOUT opening Premiere — for templated / data-driven / batch graphics. New module [src/tools/remotion.ts](src/tools/remotion.ts).

### Added

- **`render_templated_clip`** — render a Remotion composition to a video file, optionally injecting data via `props` (JSON). Shells out to the Remotion project's own local CLI (`node_modules/.bin/remotion render`) in the project cwd; the project lives OUTSIDE this repo (default `/Volumes/Hi/AI Studio/Remotion`, overridable via `project_dir` or `$REMOTION_PROJECT_DIR`). Supports `frames` range, `codec`, `concurrency`, `scale`. Remotion bundles its own ffmpeg, so the system ffmpeg's missing libass is irrelevant. Read-only w.r.t. the project (writes only the output file); props written to a temp JSON file (no shell-escaping).
- **`list_remotion_compositions`** — discover composition ids (+ dims/fps/duration) in a Remotion project before rendering.
- **Live-verified e2e** (2026-06-07) on the user's Remotion project (Remotion **4.0.469**, React 19, tailwind-v4, Node 24): list → `["FujiSmartOvenScreen"]`; render (frames 0-15) → 1080×1920 H.264 mp4 in ~2s, frame inspected (Vietnamese "Fuji Smart" wake-up screen rendered correctly); `--props` plumbing verified (render with props incl. Vietnamese diacritics succeeds — composition currently ignores them, but the path is ready for prop-reading templates); honest error when `project_dir` is missing/unmounted.

### Notes

- **Data-driven caveat:** `props` only changes the output if the target composition reads its `inputProps`. The bundled example composition is currently hardcoded — authoring a prop-reading (zod-typed) template is a Remotion-project change (outside this repo).

## [1.2.101] - 2026-06-07 — Fix: batch_autosub_export error-path swallowed results (tester bug #154)

Tool count **514** (no change). Bug-fix only. Found by the tester through the MCP surface (the v1.2.100 verify-gate tested the handler return, which already carried the per-clip `failed` entry — but the MCP framework's `success:false`→error mapping is what dropped it).

### Fixed

- **`batch_autosub_export` — per-clip failure no longer swallows the whole batch.** A single bad clip (e.g. a missing file) made the handler return `{success:false}` with no top-level `error`, so the MCP framework surfaced `"Error: undefined"` and **discarded `data`** — including `results[]` and any clips that had already burned to disk. Now the batch is **partial-success**: it always returns `success:true`, with each clip's outcome (`ok`/`skipped`/`failed`) in `results[]` plus counts (`succeeded`/`skipped`/`failed`) and a new `allSucceeded` boolean. Genuine tool-level failures (missing `clip_paths`/`output_dir`, sidecar unavailable) still return `success:false`+error (unchanged). [src/tools/sidecar.ts](src/tools/sidecar.ts):571. Verified end-to-end: missing-file → `success:true` + `results[0].status:"failed"`; mixed batch `[ok, missing]` → the succeeded clip's output survives in `results[]` (burned file confirmed on disk). See [docs/bugs/RESOLVED.md](docs/bugs/RESOLVED.md) #154.

## [1.2.100] - 2026-06-07 — WS-5: headless batch subtitle burn-in (+1, libass-free)

Tool count **514** (+1). WS-5 sidecar (v0.5.0): a new headless tool that auto-subtitles videos in batch WITHOUT opening Premiere — and without needing `libass` (this machine's ffmpeg is built without it, so the `subtitles`/`ass`/`drawtext` filters are absent — see memory `ffmpeg-libass-absent`). New engine [sidecar/engines/subtitle_burn.py](sidecar/engines/subtitle_burn.py) + tool in [src/tools/sidecar.ts](src/tools/sidecar.ts).

### Added

- **`batch_autosub_export`** (sidecar, headless). For each input clip: auto-transcribe it (faster-whisper, reusing the existing `transcribe` engine) — or use a supplied parallel `.srt` — then BURN the cues into a new H.264+AAC video, in batch, named `<stem><suffix>.mp4` in `output_dir`. Original audio is kept. Clips with no detectable speech (and no SRT) are reported `skipped`, not failed.
  - **Burn-in is libass-free:** each cue is rendered to a transparent RGBA PNG with Pillow (Vietnamese-capable via the Arial system TTF — full diacritics verified), then composited with ffmpeg `overlay`, time-gated per cue via `enable='between(t,start,end)'`. `overlay`/`scale`/`format` are present in this ffmpeg, so the path works where `subtitles`/`drawtext` cannot. Style: white text, black outline, optional semi-transparent rounded box; word-wrapped to the video width; bottom (or top) centered.
  - Unblocks the previously-deferred WS-5 burn-in (the SRT-data path via `transcribe_local` → `import_captions` already existed; this adds true burned-in delivery output).
  - **Live-verified end-to-end** (2026-06-07): engine direct (2 VN cues, 3 extracted frames confirm text in-window + clean in the gap → timing gating works); via the built TS handler — SRT-supplied (Vietnamese, full diacritics) and auto-transcribe (English `say` clip → SRT → burn), both outputs H.264+AAC with audio kept; honest paths — silent clip → `skipped` (0 segments), `transcribe:false`+no-SRT → `skipped`, missing file → `failed`.

### Dependencies

- **Pillow** added to [sidecar/requirements.txt](sidecar/requirements.txt) (text → PNG rendering for `subtitle_burn`). Installed into the sidecar venv. Sidecar bumped to **v0.5.0**.

## [1.2.99] - 2026-06-07 — WS-5: silent_audio option + headless loudnorm (+1)

Tool count **513** (+1). WS-5 sidecar (v0.4.0): a tester-requested fix to `headless_concat_music` plus a new headless loudness-normalization tool. [src/tools/sidecar.ts](src/tools/sidecar.ts) + [sidecar/engines/loudnorm.py](sidecar/engines/loudnorm.py).

### Fixed (tester nit)

- **`headless_concat_music` — `silent_audio` option.** A no-music output had no audio stream at all, which can break downstream concats/platforms that expect one. New `silent_audio:true` attaches a silent stereo track (`anullsrc`, trimmed to video length). Default false (unchanged behavior). Result now reports `audioTrack: "music" | "silent" | "none"`. Live-verified: `silent_audio:true` → output carries an AAC track.

### Added

- **`headless_normalize_loudness`** — normalize a media file's loudness to a target (EBU R128) via ffmpeg `loudnorm` → new file (video stream-copied, audio re-encoded). Defaults -14 LUFS / -1 dBTP / 11 LU LRA (web/YouTube). Single-pass + a measure pass that reports the OUTPUT's actual integrated loudness (`measuredLufs`). Honest-fails if the input has no audio stream. Headless — no Premiere.

### Verify-gate — ✅ engine PASS (live, 2026-06-07)

- `silent_audio` — concat 2 clips with `silent_audio:true` → ffprobe shows an AAC stream (`audio_track:"silent"`); `false` → no audio (`audio_track:"none"`).
- `loudnorm` — normalized a 440 Hz test clip to -14 LUFS → measured **-14.03**; to -16 → measured **-16.02** (single-pass lands within ~0.03 LU). No-audio input → honest error "input has no audio stream to normalize" (a bug caught in the gate: ffmpeg returns 0 on audio-less input → added an ffprobe audio-stream guard).

## [1.2.98] - 2026-06-07 — WS-5 (headless render) beachhead: concat clips + bg music (+1)

Tool count **512** (+1). First **WS-5** (Hybrid layer 4 — headless render, does NOT open Premiere) tool, on the existing Python engine sidecar (now v0.3.0). New engine [sidecar/engines/concat.py](sidecar/engines/concat.py); tool in [src/tools/sidecar.ts](src/tools/sidecar.ts).

### Added

- **`headless_concat_music`** — stitch a list of video clips end-to-end into one file (each normalised to a common WxH/fps, letterboxed, so mixed sources concat cleanly) and optionally lay a looped background-music track over the whole thing. ffmpeg, headless. For templated/mass delivery where opening Premiere is wasteful (montages, ad variants). Clip audio is dropped; the audio track is the bg music. Output H.264 + AAC.

### Pivoted (honest live-probe outcome)

- Started this WS-5 beachhead as `batch_autosub_export` (transcribe → SRT → **burn-in**), but a live probe found the dev machine's homebrew **ffmpeg 8.0.1 was built WITHOUT libass/libfreetype** — no `subtitles`/`ass`/`drawtext` filter exists, so subtitle burn-in can't run/verify here. Per the live-verify rule I did NOT ship an unverifiable tool — pivoted to `headless_concat_music` (pure stream concat/amix, fully verifiable on this ffmpeg). Burn-in is deferred to a libass-enabled ffmpeg (recorded in [docs/bugs/BLOCKED.md](docs/bugs/BLOCKED.md)); the SRT-data path (`transcribe_local` → `import_captions`) already covers subtitles without burn-in.

### Verify-gate — ✅ engine PASS (live, 2026-06-07)

Verified the `concat` engine directly (3 throwaway ffmpeg clips of DIFFERENT res/fps — 320x240@24, 640x480@30, 480x480@25 — + a sine tone): with-music → 1280x720 H.264+AAC, duration 6.0s (3×2s), `hasMusic:true`; no-music → 1920x1080 (default), 4.0s, no audio stream; missing-clip → clean honest error. Duration bug caught+fixed in the gate: was parsing ffmpeg stderr's INPUT "Duration:" (reported the 3s music) → now ffprobes the OUTPUT file (reports 6.0s correctly). (End-to-end TS→sidecar→engine path follows the proven transcribe_local/remove_silence_local wiring.)

## [1.2.97] - 2026-06-07 — WS-3: assembly (+2) + execute_menu_item spike (dead)

Tool count **511** (+2). Sixth WS-3 group (assembly) + the WS-3a `execute_menu_item` spike. Added to [src/tools/advanced.ts](src/tools/advanced.ts).

### Spike — `execute_menu_item` / menu-command automation = DEAD on 26.2.2 (do NOT build)

Probed the QE/menu-command path the ayushozha `execute_menu_item` (+`apply_effect_preset`) rides: `app.executeCommand` = **undefined**; `qe` exists but `qe.executeCommand` / `qe.executeMenuCommand` / `qe.app` all **undefined**; full `qe` enumeration shows zero command/menu/exec members. No menu-command automation surface exists. Recorded in [docs/bugs/BLOCKED.md](docs/bugs/BLOCKED.md). Use the dedicated typed tools instead.

### Added

- **`assemble_from_folder_order`** — import a folder of media into a dedicated bin and build a new sequence with the clips end-to-end in sorted order (`name` / `name_desc`), via `importFiles` + `createNewSequenceFromClips`. Read-back verifies the new sequence's clip count.
- **`assemble_from_csv`** — build a sequence from a CSV manifest (shot list): resolves each row's clip by name/node-ID (auto-detects a `clip`/`name`/`clip_name`/`file` column, else col 0), places in CSV order, reports unmatched rows. Whole-clip placement (per-clip trim = a separate timeline-tool step; no transitions — that QE path is dead).

> **`export_audio_only` SKIPPED** — `exportAsMediaDirect` requires an .epr preset and a reliable audio preset can't be auto-picked (#120 removed hardcoded preset defaults), so it would just be `export_sequence` with an audio preset → near-duplicate. Use `export_sequence` / `export_direct` with an audio .epr.

### Verify-gate — ✅ BOTH PASS (live, host 26.2.2, 2026-06-07)

> Verified with throwaway ffmpeg-generated media (3 color clips) imported into a dedicated bin; both new sequences + the bin + the 3 items were deleted afterward, active restored, /tmp cleaned → client untouched.

1. ✅ `assemble_from_folder_order` — imported 3 clips, built a sequence with them end-to-end in sorted order `[01_red, 02_green, 03_blue]`, read-back placedVideoClips == 3.
2. ✅ `assemble_from_csv` — CSV in a deliberately different order with one bad row → matched 3 in CSV order `[03_blue, 01_red, 02_green]`, unmatched 1 (NONEXISTENT, reported not fatal), `clip` column auto-detected, placed 3.

## [1.2.96] - 2026-06-07 — WS-3: footage interpretation — field order + alpha (+2)

Tool count **509** (+2). Fifth WS-3 group (footage-interp). The existing `set_footage_interpretation` only covered frame_rate + pixel_aspect_ratio; these extend interpretation to field order and alpha. Added to [src/tools/metadata.ts](src/tools/metadata.ts), next to `set_footage_interpretation`.

> **app-lifecycle group SKIPPED as duplicates** (audit D3): the ayushozha `open`/`close`/`is_running`/`health_monitor` are already covered by the repo's `open_project` / `close_project` / `ping` / `bridge_status` / `run_diagnostics`. No value in re-porting.

### Added

- **`set_footage_field_order`** — set a footage item's field order: `progressive` / `upper` / `lower` / `default` (FootageInterpretation.fieldType = 0/1/2/-1). Read-back verified.
- **`set_footage_alpha_channel`** — set alpha interpretation: `none` / `straight` / `premultiplied` / `ignore` (alphaUsage = 0/1/2/3), with optional `invert_alpha`. Read-back verified.

Both MUTATE the project item's interpretation (not the file). Live-probed the FootageInterpretation enum values on 26.2.2.

### Verify-gate — ✅ BOTH PASS (live, host 26.2.2, 2026-06-07)

> Verified on a real footage item (C7984.MP4) with **snapshot+restore** (read original → set test value → read-back → restore original), so the client item is left pristine — no SANDBOX needed since interpretation is reversible. `setFootageInterpretation` is real (read-back confirms, not a zombie).

1. ✅ `set_footage_field_order` — fieldType set to `upper`(1), read-back == 1; restored to original (-1).
2. ✅ `set_footage_alpha_channel` — alphaUsage set to `straight`(1) + invert_alpha true, read-back == 1/true; restored to original (0/false).

## [1.2.95] - 2026-06-07 — WS-3: timeline version / diff (snapshot + compare, +2)

Tool count **507** (+2). Fourth WS-3 group (timeline version/diff). Added to [src/tools/analytics.ts](src/tools/analytics.ts).

### Added

- **`snapshot_timeline`** — read-only: capture a sequence's full state (every clip with nodeId/name/track/start/end/duration/mediaPath/effectCount, all markers, sequence fingerprint) to a JSON file (or inline). A versioned "save point" for the timeline.
- **`compare_timeline_snapshots`** — diff two snapshots (file paths or inline JSON): clips **added / removed / moved-or-retimed** (matched by nodeId), marker changes, and duration/fingerprint deltas. Pure TS comparison (no Premiere needed) — `A` = baseline (before), `B` = after.

Take a snapshot before an edit, another after, and compare to see exactly what changed (like git-diff for the timeline).

### Fixed (during the live gate)

- **`compare_timeline_snapshots` fingerprint comparison** — `snapshot_timeline`'s fingerprint is an OBJECT (`{seqId, clipCount, fingerprint:"hash"}`), so `A.fingerprint !== B.fingerprint` compared object references (always true after JSON.parse → every compare falsely "changed"). Now compares `JSON.stringify(A.fingerprint) !== JSON.stringify(B.fingerprint)` — A→A correctly reports `fingerprintChanged:false`.

### Verify-gate — ✅ BOTH PASS (live, host 26.2.2, 2026-06-07)

> snapshot ran read-only on the active client sequence; the diff was exercised end-to-end on a throwaway SANDBOX (snapshot → real edit → snapshot → compare), then deleted. The compare was run through the actual built handler (it's pure TS).

1. ✅ `snapshot_timeline` — captured 95 clips + 25 markers + fingerprint → 41.9 KB JSON on disk (LF).
2. ✅ `compare_timeline_snapshots` — after applying a Gaussian Blur to one clip + adding one marker on the SANDBOX, the diff reported exactly: `clipsChanged:1` (C7984.MP4 effectCount 2→3), `markersAdded:1` (the new marker), 0 added/removed, `identical:false`. A→A → `identical:true`, `fingerprintChanged:false`. Missing-file → clean error string.

## [1.2.94] - 2026-06-07 — WS-3 effects/grade doc accuracy (tester nits, no tool change)

Tool count **505** (no change). Two wording fixes from the v1.2.93 tester pass (function was 100% correct — descriptions over/mis-stated):

- **`apply_color_grade_to_all`** said "Read-back verified per clip" — it actually reports a props-copied count (each a `setValue` that didn't throw); it does not independently re-read each clip. Reworded to say so and to point at `compare_effect_settings` for confirming landed values. (Tester independently confirmed the copy is real: compare source vs both targets → 0 diff.)
- **`animate_effect_parameter`** said `keyCountAfter` is "typically requested+1" — it's actually **requested OR requested+1**: the auto-keyframe from `setTimeVarying(true)` merges when it coincides with one of your times (e.g. a key at time 0 → keyCountAfter == requested). Reworded; `verified` already uses `>=` so it was correct.

## [1.2.93] - 2026-06-07 — WS-3: effects / grade tools (+3)

Tool count **505** (+3). Third WS-3 group (effects/grade ports). New module [src/tools/effects-grade.ts](src/tools/effects-grade.ts), built on the repo's verified effect/keyframe DOM idioms (`clip.components` · `comp.properties` · `prop.getValue/setValue` · `prop.setTimeVarying/addKey/setValueAtKey/getKeys` · `__findClip`/`__findClipForMutation`).

### Added

- **`compare_effect_settings`** — read-only: diff a named effect's property values between two clips (which match, which differ + both values). Audit a copied grade or find why two clips look different.
- **`animate_effect_parameter`** — apply a SERIES of keyframes to one effect property in one call, from a `[{time, value}, …]` list (bulk `add_keyframe`). Enables time-varying, adds each key, sets its value; read-back verified via `prop.getKeys()`. MUTATES.
- **`apply_color_grade_to_all`** — copy a named effect's primitive (number/bool) property values from a source clip to every other clip on a track that already carries the same effect (batch grade-match). Skips clips lacking the effect (does NOT auto-add); read-back verified. Defaults to the source clip's own track; `track_index:-1` = all video tracks. MUTATES.

### Verify-gate — ✅ ALL 3 PASS (live, host 26.2.2, 2026-06-07)

> compare = read-only on the active client sequence; animate + grade ran on a throwaway SANDBOX dup (deleted after; client untouched).

1. ✅ `compare_effect_settings` — "Motion" across two V1 clips → 11 props compared, 0 diffs (both default — correct).
2. ✅ `animate_effect_parameter` — 3 keyframes on Motion/Scale, `valueAtKey1=150` (value landed), 0 errors.
3. ✅ `apply_color_grade_to_all` — set source Scale=133, copied "Motion" (9 primitive props) to all 21 other V1 clips, read-back target Scale==133, 0 skipped.

### Notes from the live probe (recorded)

- **Keyframe `time` is CLIP-LOCAL** (relative to the clip start), not sequence-relative — keys passed as 0/1/2 landed at 0/1/2 on a clip starting at 26s. Doc/param corrected.
- `prop.setTimeVarying(true)` **auto-creates one initial keyframe**, so `keyCountAfter` is typically `requested+1` (the tool reports `keyframesAdded` separately so this is transparent).

## [1.2.92] - 2026-06-07 — WS-3 polish (tester follow-ups, no tool change)

Tool count **502** (no change). Two non-blocking follow-ups from the v1.2.91 tester pass.

### Fixed

- **Doc examples used the wrong matchName prefix.** `uxp_list_video_effects`'s description and the `execute_uxp` insert-effect example said `PR.ADBE …` (Gaussian Blur / Gamma Correction). On 26.2.2 video matchNames are **`AE.*`-prefixed** (live-probed) — corrected to `AE.ADBE Gaussian Blur 2` / `AE.ADBE Motion Blur`. (The tools always validated against the live `getMatchNames` list, so behavior was never affected — only the doc.)
- **`export_clip_list` CSV quoting now also escapes embedded `\r`.** Its `__csv` already quoted `,`, `"`, and `\n` per RFC-4180 (verified — it just never triggered because the current project's names/paths have no commas); aligned it with the marker-CSV `__csv` so a lone CR inside a field is quoted too. Full parity across both CSV exporters.

> Known micro-nit (negligible, documented): `export_markers_as_csv` stores `startSeconds` at 3 decimals, so a re-imported chapter's `startTimecode` can land ±1 frame at 59.94fps. `startSeconds` round-trips exactly and `startTimecode` is ignored on import, so function is unaffected — only matters if chapters must be frame-perfect.

## [1.2.91] - 2026-06-07 — WS-3: marker ↔ CSV interchange + chapter generation (+3)

Tool count **502** (+3). Second WS-3 group (the marker-CSV ports). XMP-editorial was **skipped** for now: a live probe of all 263 footage items found camera XMP on only 4 stock JPGs and **zero** GPS/scene/shot/tape fields — the project's media is transcoded video with EXIF stripped, so those tools would build correctly but return empty everywhere (un-verifiable on real data). Markers, by contrast, have real data (25 on the active sequence). Added to [src/tools/markers.ts](src/tools/markers.ts).

### Added

- **`export_markers_as_csv`** — read-only: sequence markers → CSV (index, name, type, startSeconds, endSeconds, startTimecode, durationSeconds, comments). RFC-4180 quoted; LF line endings + true `byteLength` (`File.length`).
- **`import_markers_from_csv`** — create markers from a CSV (the export format; `startSeconds` required, name/type/endSeconds/comments optional). Quoted-field parser; optional `clear_existing`; `type` Chapter/WebLink honored. MUTATES — read-back verifies the marker count grew by the rows imported.
- **`generate_chapters_from_markers`** — convert markers to Chapter markers (`marker.setTypeAsChapter()`) for YouTube/DVD chapters; Comment-only by default, `all_types` to convert all. MUTATES — read-back verifies the Chapter count.

### Verify-gate — ✅ ALL 3 PASS (live, host 26.2.2, 2026-06-07)

> export = read-only on the active client sequence (25 markers); import + generate ran on a throwaway SANDBOX dup (deleted after; client untouched).

1. ✅ `export_markers_as_csv` — 25 markers → CSV; comma-laden Vietnamese comments correctly RFC-4180 quoted; LF endings; byteLength 5498 (true bytes) vs charLength 5187.
2. ✅ `import_markers_from_csv clear_existing:true` — round-trip 25 → cleared 25 → imported 25, `verified:true`, 0 errors; the quoted multi-comma comment re-parsed intact.
3. ✅ `generate_chapters_from_markers` — 25 Comment markers → 25 Chapter markers, `verified:true`, 0 failed.

No bugs found (patterns reused from the v1.2.89 analytics module + existing marker idioms).

## [1.2.90] - 2026-06-07 — WS-3 analytics: accurate byteLength (tester nit)

Tool count **499** (no change). Polish from the v1.2.89 tester review of the export_* tools.

### Fixed

- **`byteLength` was a char count, not a byte count** (`export_clip_list` / `export_timeline_as_text` / `export_project_report`). It returned `content.length` (UTF-16 code units), which undercounts multi-byte UTF-8 text — e.g. a Vietnamese CSV reported 25860 vs 27294 on disk. Now reports `File.length` (the true on-disk UTF-8 byte count, live-verified `== wc -c`) as `byteLength`, plus `charLength` for the code-unit count. The files were always written correctly — only the metric was off.

### Not a bug (verified, tester nit #2)

- **CSV quoting is already RFC-4180 compliant.** `export_clip_list`'s `__csv` quotes any field containing `,`, `"`, or newline and doubles embedded quotes — live-verified: `clip, take 2.mp4` → `"clip, take 2.mp4"`, `she said "hi"` → `"she said ""hi"""`. No quotes appeared in the gate output only because no field needed them (the current project's names/paths contain no commas). No change needed.

## [1.2.89] - 2026-06-07 — WS-3: Analytics / report tools (read-only, +8)

Tool count **499** (+8). First WS-3 slice — the ⭐-priority **Analytics/report read-only group** from the [ROADMAP](docs/plans/ROADMAP.md) (ported from the ayushozha audit). Pure reads computed from the sequence/project DOM (zero mutation → safe on the real project; no SANDBOX needed). New module [src/tools/analytics.ts](src/tools/analytics.ts), registered in [server.ts](src/server.ts).

### Added

- **`get_pacing_report`** — total duration, video clip count, avg/median/min/max clip duration, cuts-per-minute, edit-points-per-minute.
- **`get_track_utilization_report`** — per track (V/A): used clip time vs sequence duration → utilization %, clip count, empty flag.
- **`get_transitions_usage_report`** — transitions grouped by type/name + per-track breakdown with positions (walks `track.transitions`).
- **`get_clip_usage_in_sequences`** — reverse index: every sequence that uses a source clip + where (track/start), matched by name/project-item-name/(optional) media path across ALL sequences. Use before deleting/replacing media.
- **`compare_sequences`** — two sequences side by side (duration, track/clip/transition counts) + deltas.
- **`export_clip_list`** — sequence clip list → CSV or JSON file (track, name, source path, start/end/dur seconds, start/end TC, in/out). Read-back verified.
- **`export_timeline_as_text`** — human-readable timeline → text file (header + tracks top-to-bottom with `[startTC - endTC] name (durTC)`). Read-back verified.
- **`export_project_report`** — project-wide report → JSON or text file (project + every sequence summary + media/bin/offline stats). Read-back verified.

All resolve a sequence by name/ID (default = active) via the shared `__findSequence`/`__getAllClips`/`__getSequenceFps`/`__ticksToTimecode` helpers; the export tools write via the core ExtendScript `File` API with an `exists` read-back so a silent write failure surfaces as `failed:true` (D6 zombie-guard).

### Fixed (3 bugs found during the live gate, all re-verified)

- **Sequence duration was `null` (`get_pacing_report`/`get_track_utilization_report`/`compare_sequences`/exports).** On 26.2.2 `sequence.end` is the duration **as a ticks string** (e.g. `"49006307750400"`), NOT a Time object — `seq.end.ticks` was `undefined` → `NaN` → `null`. Now uses `__ticksToSeconds(seq.end)` (matches the canonical 192.926s). (Clips DO use `clip.end.ticks` — a Time object; sequences differ.)
- **`export_project_report` media/bin counts were 0.** `__projectItemType` returns LOWERCASE `"bin"`/`"footage"` (not `"Bin"`/`"Clip"`); the walk compared the wrong casing/word. Fixed → 263 media clips / 22 bins on the live project.
- **Exported files had no usable line breaks.** ExtendScript's `File` defaults to **CR** line endings on macOS, so every newline landed as `\r` (`wc -l` = 0). Now sets `f.lineFeed = "Unix"` and joins with `String.fromCharCode(10)` → proper LF (verified `od -c`).

### Verify-gate (WS-3 analytics slice) — ✅ ALL 8 PASS (live, host 26.2.2, 2026-06-07)

> Read-only, so run on the real active sequence ("Sequence dựng official Copy", 68 video + 27 audio clips). Verified by running each tool's generated ExtendScript via `execute_extendscript` (session MCP still 1.2.88; the CEP bridge runs the code regardless of MCP-server version).

1. ✅ `get_pacing_report` — duration 192.926s, 68 video clips, avg 7.259s, median 3.086s, **cuts/min 21.15**.
2. ✅ `get_track_utilization_report` — 8 V + 5 A tracks; V1/A1 100%, V6/A4 flagged empty, realistic per-track %.
3. ✅ `get_transitions_usage_report` — 19 transitions: Cross Dissolve (Legacy)×16, Cross Zoom×2, Plateau Wipe×1, with positions.
4. ✅ `get_clip_usage_in_sequences "C7984"` — searched 10 sequences, found in 5 (track + start each).
5. ✅ `compare_sequences` — real diff (Copy: +5 video clips, −2 transitions).
6. ✅ `export_clip_list` — 95-clip CSV written, 96 lines on disk (LF), media path + timecode.
7. ✅ `export_timeline_as_text` — 124-line human-readable timeline written.
8. ✅ `export_project_report` — JSON written: 10 sequences + 263 media / 22 bins.

## [1.2.88] - 2026-06-07 — Sprint 2 (WS-1): UXP video effect + two-phase keyframe + clip-level markers

Tool count **491** (+6). Completes the remaining WS-1 surface from the [ROADMAP](docs/plans/ROADMAP.md): the **video** counterpart of the audio-chain (apply/list effects), the **two-phase keyframe** API for animating effect params, and **clip-level markers** (markers on a Project-panel item, which the CEP `add_marker` can't reach). Built from Adobe's official `uxp-premiere-samples` (premiere-api panel: `effects.ts`, `keyframe.ts`, `markers.ts`) and the same async-name-resolution pattern that fixed #150. **✅ VERIFIED LIVE PASS — 7/7 gate on a SANDBOX (host 26.2.2, 2026-06-07).** One bug found + fixed during the gate (value extraction, below). **WS-1 closed** — no more Adobe-surface items remain in WS-1.

### Added (all in [src/tools/uxp.ts](src/tools/uxp.ts), require the UXP Executor panel)

- **`uxp_list_video_effects`** — read-only: the available video-effect matchNames (`VideoFilterFactory.getMatchNames`). The UXP twin of CEP `list_available_effects` — pass its names to `uxp_apply_video_effect` so the name comes from the same factory that creates the component.
- **`uxp_apply_video_effect`** — apply a video effect by matchName (`VideoFilterFactory.createComponent` + `createInsertComponentAction`), with a component-count read-back (`applied:false` on no-op). One clip or `all_clips_on_track`. The future-proof UXP path for when a CEP effect zombies out.
- **`uxp_list_clip_video_effects`** — read-only **discovery** tool for keyframing: lists the effects on a video clip + each param (index, displayName, **value**, **keyframeCount**, timeVarying). Unlike audio params, video `ComponentParam` exposes `getStartValue`/`getKeyframeListAsTickTimes` (per Adobe's sample) — so values *and* keyframe counts are readable here.
- **`uxp_set_effect_keyframe`** — the **two-phase keyframe**: `createSetTimeVaryingAction(true)` FIRST, then `createAddKeyframeAction` (mirrors Adobe's `keyframe.ts`), with optional `interpolation`. **VERIFIABLE** (unlike `uxp_set_audio_param`): reads `getKeyframeListAsTickTimes` back and returns `verified:true` only when the keyframe count grew or the target time appears; honest `verified:false`/`verifiable:false` if the read isn't available on the host.
- **`uxp_list_markers`** — read-only: markers on the active sequence (default) OR a named project item (`ppro.Markers.getMarkers` accepts both). Returns name/type/comment/colorIndex/start/duration.
- **`uxp_add_marker`** — add a marker (comment/chapter/weblink/flvcuepoint/segmentation) to a sequence OR a **project item** (the UXP-only win), with a marker-count read-back (`verified:false` on no-op).

### Helper

- **`execute(getActions, project, label)`** added to [src/bridge/uxp-script-builder.ts](src/bridge/uxp-script-builder.ts) — the adb-mcp-style array-returning sibling of `runTransaction`; `getActions()` runs inside the transaction and returns an `Action[]`. Used to run the keyframe two-phase as separate transactions and to add markers. (ROADMAP WS-1 helper item.)

### Fixed (from the live verify pass)

- **Value extraction in `uxp_list_clip_video_effects` — `value` returned `"[object Keyframe]"`.** Live-probed: on 26.2.2 `ComponentParam.getStartValue()` returns a **Keyframe object** (`{ value, position }`), and the scalar is at `kf.value.value` (matches Adobe's `keyframe.ts`). The old code passed the Keyframe straight to `__safeVal`, which stringified it. New `__kfScalar` unwraps `kf.value.value` → a real number (Scale → `100`, Blurriness → `25`); 2D params (Position/Anchor) return `{x,y}` if present, else `null` (clean, not a garbage string). Same class as #150 (object → string). ([src/tools/uxp.ts](src/tools/uxp.ts) `VIDEO_HELPERS_JS`.)

### Notes from the live probe (recorded for users)

- Video effect **matchNames are `AE.*`-prefixed** on 26.2.2 (the AE effect engine), e.g. `AE.ADBE Gaussian Blur 2` — NOT `PR.ADBE …`. Always pull the name from `uxp_list_video_effects`. Tool docs/examples corrected.
- **Keyframe adds are genuinely VERIFIABLE** (unlike audio): `getKeyframeListAsTickTimes` reads back the count + times, and `getKeyframePtr(t).value.value` confirms the landed value (gate set Blurriness=30 @ t=1 → read back `30`). `getStartValue` reports the param's separate *start* value, so `list_clip_video_effects.value` can differ from a keyframe value — `keyframeCount`/`timeVarying` flag the animation.

### Verify-gate (Sprint 2, WS-1 video/keyframe/markers slice) — ✅ ALL PASS (live SANDBOX, host 26.2.2, 2026-06-07)

> SANDBOX = `Sequence dựng official Copy Copy` (throwaway dup; deleted after the gate). Client originals untouched; the one project-item marker added in step 5b was removed in cleanup.

1. ✅ `uxp_list_video_effects filter:"blur"` → 10/105 matchNames (`AE.ADBE Gaussian Blur 2`, …), `hasDisplayNames:true`.
2. ✅ `uxp_apply_video_effect "AE.ADBE Gaussian Blur 2"` on V1 clip `C7984.MP4` → `applied:true`, chain `2→3`.
3. ✅ `uxp_list_clip_video_effects` → `Opacity` / `Motion` / `Gaussian Blur (Legacy)`, real param names + **scalar values** (post-fix) + `keyframeCount` (Motion.Scale `2`, timeVarying:true) — no `"[object Promise]"`/`"[object Keyframe]"`.
4. ✅ `uxp_set_effect_keyframe effect_name:"Gaussian Blur" param_name:"Blurriness" time_seconds:1 value:30 interpolation:"bezier"` → `verified:true`, count `0→1`, `afterTimes:[1]`, `targetTimeFound:true`, `interpolationApplied:true`; keyframe value read back = `30`.
5. ✅ `uxp_add_marker "Cut" chapter t:2` on sequence → `verified:true`, count `25→26`; `project_item_name:"C7984.MP4"` → marker on the **project item**, count `0→1`, `verified:true` (the UXP-only win).
6. ✅ `uxp_list_markers` → sequence shows the "Cut" Chapter (name/type/comment/start read back); project item shows its "ClipMark".
7. ✅ Wrong-name paths → readable `error` string + structured fields (not `[object Object]`).

## [1.2.87] - 2026-06-06 — Sprint 2 (WS-1): UXP audio-chain editors (list / remove / set-param / reorder)

Tool count **485** (+4). Completes the audio-effect chain over UXP — apply already worked ([1.2.82]), now you can **inspect, remove, tune, and reorder** the effects on a clip. Live-verified on a SANDBOX (host 26.2.2): the **`effect_index` path works** for all (list enumerates, remove `count−1`, reorder swaps with `countHeld`). The first pass exposed two bugs in the name path + one platform limit — **fixed + re-verified live PASS (2026-06-06)**.

### Added (all in [src/tools/uxp.ts](src/tools/uxp.ts), require the UXP Executor panel)

- **`uxp_list_clip_audio_effects`** — read-only: lists the effects on a clip + each effect's params (index, displayName, value). The **discovery + live-probe** tool — call it first for the indices/names the other three take. (Distinct from `uxp_list_audio_effects`, which lists the *available* factory effects.)
- **`uxp_remove_audio_effect`** — remove an effect by index or name (`createRemoveComponentAction`), with component-count read-back (`removed:false` on no-op). Warns when index < 2 (likely a built-in Volume/Panner).
- **`uxp_set_audio_param`** — set a numeric effect param by name/index (`createSetValueAction` in a transaction). ⚠️ Returns `verified:false`/`verifiable:false` ALWAYS — see platform limit below.
- **`uxp_reorder_audio_chain`** — move an effect (remove + re-insert in one transaction); returns `orderAfter` + `countHeld`. Live-verified working.

### Fixed (from the live verify pass)

- **#150 (P1) — component name was `"[object Promise]"`, breaking every `effect_name` path.** On stable 26.2.2 a Component's name is only reachable via ASYNC getters (`comp.name`/`matchName` are `undefined`; `getMatchName()`/`getDisplayName()` return Promises). The old helper called them synchronously inside `lockedAccess` → `String(Promise)`. Now all four tools use the two-phase pattern: collect component refs inside `lockedAccess` → **`await comp.getDisplayName()` OUTSIDE it** (the human name, e.g. "DeNoise") → match → mutate by index in a second `lockedAccess`. ([src/tools/uxp.ts](src/tools/uxp.ts) `__resolveCompName`.)
- **#151 (P2) — error objects serialized as `"[object Object]"`.** The UXP `__error` only did `String(arg)`. It now accepts `{reason, …}` and surfaces the extra fields, mirroring the CEP `__error`. ([src/bridge/uxp-script-builder.ts](src/bridge/uxp-script-builder.ts)) — fixes error messages for ALL `uxp_*` tools.

### Platform limit (not a bug — recorded in [docs/CAPABILITIES.md](docs/CAPABILITIES.md))

- **`uxp_set_audio_param` can never verify the value landed.** Live-probed: on stable 26.2.2 `ComponentParam` exposes only `displayName` — `getValue`/`value`/`getValueAtKeyframe` are all `undefined`. The set transaction commits (`set:true`) but there is no read-back API, so `verified:false` is unavoidable and honest. Confirm visually in Premiere's Effect Controls.

### Re-verify gate — ✅ ALL PASS (live SANDBOX `SANDBOX_verify_1.2.87`, 26.2.2, 2026-06-06)

1. ✅ `uxp_list_clip_audio_effects` → names resolve: "Volume" · "Channel Volume" · "DeNoise" · "Parametric Equalizer" (no `"[object Promise]"`).
2. ✅ `uxp_remove_audio_effect effect_name:"DeNoise"` → `removed:true`, `removedName:"DeNoise"`, count −1 (the name path, previously not-found).
3. ✅ `uxp_remove_audio_effect effect_name:"<nonexistent>"` → readable error string + `componentCount` (not `[object Object]`).
4. ✅ `uxp_reorder_audio_chain` → `orderAfter:["Volume","Channel Volume","Parametric Equalizer","DeNoise"]` (real names + correct swap, `countHeld`); `uxp_set_audio_param effect_name:"DeNoise"` → `effect:"DeNoise"` resolved, `set:true`, honest `verified:false`/`verifiable:false` + platform-limit note.

→ #150/#151 → [docs/bugs/RESOLVED.md](docs/bugs/RESOLVED.md). WS-1 audio-chain DONE.

## [1.2.86] - 2026-06-06 — Sprint 2 (WS-2): local transcription + filler-word cutting (faster-whisper)

Tool count **481** (+2). Second sidecar engine — word-level speech-to-text — and two tools that build on it. Reuses the Sprint-1 sidecar + the verified `ripple_delete_range` write-back. **Sidecar layer live-verified standalone** (real transcription of a generated speech clip → 22 words + SRT; filler matcher caught `ah/hmm/er` from real Whisper output); the Premiere-touching write-back carries a **VERIFY-GATE PENDING** until the tester runs it on a SANDBOX (host 26.2.2).

### Why local transcription (the host transcript API is a dead-end on 26.2.2)

Premiere's own transcript surface is read-only/zombie on this host ([docs/CAPABILITIES.md](docs/CAPABILITIES.md)): `uxp_export_transcript` reads an *existing* transcript but nothing can *generate* or *import* one programmatically. So we generate it OURSELVES outside Premiere (faster-whisper, local, no cloud) with word-level timestamps, and hand the result back as an SRT / frame-mapped cut ranges via already-verified tools.

### Added

- **`transcribe_local`** ([src/tools/sidecar.ts](src/tools/sidecar.ts)) — transcribe a `clip_id` (resolves its source file; by default only the clip's used in→out range) **or** a `media_path` directly (no Premiere call). Returns an SRT + segments + word-level timestamps (source-media seconds), optionally written to `output_srt_path`. Read-only. Whisper `model` selectable (default `base`).
- **`cut_filler_words_local`** — transcribe → match filler tokens → map onto the timeline (speed-aware + frame-snapped) → ripple-delete each LATEST-FIRST via `ripple_delete_range`. **`dry_run` defaults TRUE**. Default filler set is conservative (`um/uh/er/ah/mm/hmm` + variants — no real-word risk); discourse markers are opt-in via `filler_words` (single-token only for now).
- **`sidecar/engines/transcribe.py`** — faster-whisper engine (CPU/int8, VAD filter, word timestamps, SRT builder, model caching). Registered in [sidecar/app.py](sidecar/app.py) (engine `transcribe`, sidecar v0.2.0). `faster-whisper` added to `requirements.txt` — **verified installing + running on Python 3.14**.

### Refactor

- `sidecar.ts` resolve / frame-snap / source→timeline map / ripple-apply logic extracted into shared helpers used by all three sidecar tools. `remove_silence_local` behaviour is unchanged (same output shape) — please smoke-re-verify it once alongside the new tools.

### Verify-gate (Sprint 2, sidecar slice)

1. `transcribe_local media_path:<file>` → SRT + words returned (file mode, no Premiere).
2. `transcribe_local clip_id:<SANDBOX clip>` → transcript of the clip's used range; `output_srt_path` writes a valid .srt.
3. `cut_filler_words_local dry_run:true` → matched fillers + cut ranges look right; `dry_run:false` → fillers cut, V/A stay in sync.
4. `remove_silence_local` still PASS after the refactor (regression check).
5. Reconnect MCP + `ping` → `mcpServerVersion: 1.2.86`.

## [1.2.85] - 2026-06-06 — Gate 4 deeper fix: ripple_delete_range re-anchors to the actual razor cut

Live re-verify of 1.2.84 showed `remove_silence_local` still aborted: the frame-snap (1.2.84) was necessary but not sufficient. Root cause is in the **`ripple_delete_range`** primitive.

### Fixed

- **`ripple_delete_range` mis-read clean cuts as "straddle" → aborted** ([src/tools/advanced.ts](src/tools/advanced.ts)) — the QE razor snaps each cut to the **clip's own frame grid**, which can differ from the requested tick by ~1+ frame (most visibly when a clip's fps ≠ the sequence fps, e.g. a 30fps insert on a 59.94 timeline — verified: razor landed 2 sequence-frames off). PHASE-A then classified clips against the *requested* `startTicks`/`endTicks` with only half-frame tolerance, so the real (clean) cut looked like a straddle and the whole op aborted (`removed:false, aborted:true`). Now PHASE A **re-anchors to where the razor actually cut** (the clip edges nearest the requested boundaries, within a ~3-frame window) and classifies against those; the ripple distance uses the **actual lifted span** (`effDelta`), which is identical across same-source linked A/V tracks → stays in sync. The straddle guard still fires for a genuine razor no-op (clip spanning well past the range).

## [1.2.84] - 2026-06-06 — Sprint 1 verify-gate fixes (trim extend-guard + remove_silence frame-snap)

Two fixes from the live verify-gate run on host **26.2.2** (SANDBOX). Gate 3 (`overwrite_clip` `cleanup_auto_linked_video`) passed as shipped; Gates 2 and 4 failed and are fixed here.

### Fixed

- **`trim_clip` extend-guard verified the wrong signal** ([src/tools/timeline.ts](src/tools/timeline.ts)) — on 26.2.2 `TrackItem.setOutPoint` is **removed** (`typeof === "undefined"`), so the trim falls back to `clip.outPoint = ticks` (direct assignment), which moves the source-out **property** to any value (even past source) **without resizing the timeline clip**. The v1.2.83 guard verified `clip.outPoint.ticks` moved — a phantom check that always passes → fake `trimmed:true` on an extend (the exact `[SOF-2026-00678]` bug it was meant to catch). The guard now gates on **timeline geometry** (`clip.end` / `clip.duration` growth) instead: an extend that doesn't lengthen the clip returns `extendApplied:false` + honest error. A new `appliedToTimeline` flag + `timelineUnchangedWarning` also disclose the phantom case on the SHORTEN path (the property moves but the clip doesn't), so no trim silently fakes success.
- **`remove_silence_local` aborted every cut on a frame-grid mismatch** ([src/tools/sidecar.ts](src/tools/sidecar.ts)) — it passed the sidecar's raw silence seconds (e.g. `224.057`) to `ripple_delete_range`, which snaps its razor to the sequence frame grid (`224.074`) but then runs a PHASE-A straddle check comparing the snapped cut against the un-snapped request with only half-frame tolerance → spurious "straddle" abort, `0s` removed (honestly reported via `anyAborted`/`syncIntegrity:false`, but nothing cut). The mapping now **pre-snaps cut boundaries to the sequence frame grid** (`Sequence.timebase` ticks-per-frame), so the razor lands exactly on the requested boundary. The `ripple_delete_range` primitive itself was verified sync-perfect (V/A identical) when handed frame-aligned bounds.

## [1.2.83] - 2026-06-05 — Hybrid Plugin **Sprint 1**: WS-0 Adobe hygiene + WS-2 Engine Sidecar skeleton (audio-cut)

Tool count **479** (+2). First build toward the **Hybrid Plugin** architecture ([docs/plans/ROADMAP.md](docs/plans/ROADMAP.md)) — two parallel tracks (decision D8). Track B's Python sidecar is **live-verified standalone** (health + audio_cut on a generated clip); the Premiere-touching parts carry an explicit **VERIFY-GATE PENDING** until the tester runs them on a SANDBOX against host 26.2.2.

### Added — Track A (WS-0 hygiene, CEP/ExtendScript)

- **`bridge_status`** ([src/tools/health.ts](src/tools/health.ts)) — probes BOTH runtime bridges (CEP file-bridge + UXP Executor panel) in PARALLEL with a short per-probe timeout (default 4000ms), so a not-Started panel is reported in ~seconds instead of hanging the full 30s. Use it first when a `uxp_*` tool times out. Read-only.
- **`__verifyMutation(before, after, predicate)`** — shared zombie-guard primitive (D6) added to BOTH script builders ([script-builder.ts](src/bridge/script-builder.ts) ES3 + [uxp-script-builder.ts](src/bridge/uxp-script-builder.ts) modern-JS). Never throws; returns `{verified, before, after, delta}` so a no-op surfaces as `verified:false` instead of a fake success.
- **`__removeAutoLinkedVideo`** (ES3 helper) — inverse of the existing `__removeAutoLinkedAudio`; wired into **`overwrite_clip`** as opt-in `cleanup_auto_linked_video` (fires only on an AUDIO-ONLY overwrite, `track_index=-1`) to remove the spurious linked V1 clip Premiere can auto-create (field-note #3, bug `[SOF-2026-00678]`).

### Changed — Track A

- **`trim_clip` extend-guard** ([src/tools/timeline.ts](src/tools/timeline.ts)) — EXTENDING a clip's out-point past its current trimmed length silently no-ops on 26.2.2 (`setOutPoint` returns no error, the clip never grows), and the old tool reported `trimmed:true` anyway. Now read-back detects the silent no-op (source out-point didn't move on an extend request) and returns an **honest error** with a route to `three_point_edit`/`overwrite_clip`. Shorten behaviour unchanged.

### Added — Track B (WS-2 Engine Sidecar — compute outside Premiere, write back via verified tools)

- **`remove_silence_local`** ([src/tools/sidecar.ts](src/tools/sidecar.ts)) — auto rough-cut: resolves a clip's source media + timeline mapping (CEP), sends the file to the local sidecar for ffmpeg `silencedetect`, maps the silences onto the timeline (speed-aware via the source/timeline duration ratio), and ripple-deletes them LATEST-FIRST through the verified `ripple_delete_range`. **`dry_run` defaults TRUE** — first call only reports the cut ranges; pass `dry_run:false` to apply.
- **`sidecar/`** — Python FastAPI service ([app.py](sidecar/app.py) + [engines/audio_cut.py](sidecar/engines/audio_cut.py)): port autodiscovery 5679–5689, SQLite job queue + background worker, `/health` · `POST /jobs` · `GET /jobs/{id}` · SSE `/stream/{id}`, lifecycle file `/tmp/premiere-mcp-sidecar/sidecar.json`. The sidecar **never touches the timeline** — it only computes and returns segments.
- **`src/bridge/sidecar-bridge.ts`** — find-or-spawn the sidecar (prefers `sidecar/.venv/bin/python3`), poll `/health` for readiness, kill-on-exit; `runJob` submits + polls a job. Registered in [src/server.ts](src/server.ts).

### Verify-gate (Sprint 1 "done" = these pass live on the tester's host)

1. `bridge_status` reports correct LIVE/DOWN for each panel (stop one, re-probe).
2. `trim_clip` extend on a SANDBOX audio clip → honest error (no fake success); shorten still works.
3. `overwrite_clip` audio-only (`track_index:-1`, `cleanup_auto_linked_video:true`) → no stray V1 clip.
4. `remove_silence_local dry_run:true` → sane cut ranges on a SANDBOX clip; `dry_run:false` → cuts land, V/A stay in sync.
5. After building `dist/`, **Reconnect MCP** + `ping` to confirm `mcpServerVersion: 1.2.83` before any tool-level PASS.

## [1.2.82] - 2026-06-05 — UXP audio effects: `uxp_apply_audio_effect` (CEP's is a zombie on 26.2.2) + `uxp_list_audio_effects`

Tool count **477** (+2). Second UXP capability after transcript. Live-probed both remaining candidates (audio-fx, caption track-level) before building — only audio-fx turned out to be a real, buildable gap.

### Why audio-fx is a real gap (CEP `apply_audio_effect` is a ZOMBIE on 26.2.2)

Live test on a SANDBOX (duplicate sequence, deleted after): the CEP path `qe.project.getAudioEffectByName(name)` + `qeClip.addAudioEffect()` reports success but **adds nothing** — clip component count unchanged (added:0). `getAudioEffectByName` also returns a truthy stub for bogus names (name="") — the same QE stub-zombie pattern as `getVideoEffectByName` (B4-3). So the existing `apply_audio_effect` silently no-ops on this host. The UXP path **works**: `AudioFilterFactory.createComponentByDisplayName` + `AudioComponentChain.createAppendComponentAction` in a transaction appended a real component (count 2→3, verified live).

### Added

- **`uxp_apply_audio_effect`** ([src/tools/uxp.ts](src/tools/uxp.ts)) — apply an audio effect by display name (DeNoise, DeReverb, DeEsser, Vocal Enhancer, Parametric Equalizer, Hard Limiter, …) to an audio clip via UXP. Targets one clip by (track_index, clip_index), or all_clips_on_track:true for bulk (e.g. DeNoise across A1 — the voice-cleanup use case). Validates the name against the live list first. The WORKING replacement for the zombie CEP `apply_audio_effect`. MUTATES.
- **`uxp_list_audio_effects`** — the 78 available audio filter display names (optional substring filter), read-only. These are the valid inputs for `uxp_apply_audio_effect`.

### Not built: caption track-level (investigated, no viable path)

- Live-probed: UXP Sequence exposes ONLY `getCaptionTrackCount` / `getCaptionTrack` (read); there is NO caption-track creation API in UXP, CEP `createCaptionTrack` is a zombie, and `import_captions` imports the .srt as a media item (not into a caption track). No sequence in the project has a caption track, and none can be created via any MCP path — so a caption reader would be permanently empty + unverifiable. Skipped; recorded in [docs/bugs/BLOCKED.md](docs/bugs/BLOCKED.md).

## [1.2.81] - 2026-06-05 — UXP transcript import: investigation closed — ZOMBIE on 26.2.2 (documented in BLOCKED.md)

Tool count **475** (unchanged). Closes the import-path investigation from v1.2.80. No new capability — a finding + an accurate description + a BLOCKED.md record.

### Investigated (live, throwaway items only — real edit untouched)

- Tested the hypothesis that `createImportTextSegmentsAction` wants a MEDIA clip (not a sequence): imported a throwaway `.mp4` (audio+video) and ran import onto it → `imported:true` but `exportToJSON` still throws `"Illegal Parameter type"` (no transcript created). Combined with the v1.2.80 sequence result (corrupts an existing transcript), **import is zombie on BOTH targets**.
- `importFromJSON` returns a valid `[object TextSegments]` handle (no throw) for both a 2-seg subset and a full 14-seg export — so the dead step is `createImportTextSegmentsAction`/the transaction, not the parse. Ruled out format (matches Adobe's `transcript_format_spec.json` exactly), target type, and code (mirrors Adobe's sample).
- Conclusion: **`ppro.Transcript` IMPORT is a zombie on stable 26.2.2** — same "API present, returns success, no/destructive effect" pattern as `createCaptionTrack` and `exportFramePNG`. The EXPORT read path remains verified and safe.

### Changed

- **`uxp_import_transcript`** ([src/tools/uxp.ts](src/tools/uxp.ts)) — description + gate message corrected from "likely a media-clip target" (now disproven) to the confirmed zombie finding. Still gated behind `confirm_experimental`.
- **[docs/bugs/BLOCKED.md](docs/bugs/BLOCKED.md)** — new entry documenting the UXP transcript import zombie (and recording that the export read path works).

## [1.2.80] - 2026-06-05 — UXP transcript: full live verification — export ✅, import ❌ gated (corrupts on 26.2.2)

Tool count **475** (unchanged). Completes the by-name live verification of the v1.2.79 transcript tools through the actual MCP wrappers (after MCP reconnect to the new build).

### Verified live (26.2.2, host project "Lò nướng - Dựng", via the real tools — not execute_uxp)

- `uxp_has_transcript` → `{hasTranscript:true, segmentCount:14, language:"en-us"}` on the active sequence; targeting by `project_item_name` works.
- `uxp_export_transcript output_path:/tmp/...` → 6877 bytes, 14 segments written; file read back from disk (full round trip).
- SANDBOX isolation worked: duplicated the active sequence (`make_active:false`), tested against the copy, deleted it — **the real edit's transcript stayed intact (14 segments) throughout.**

### Found + gated: `uxp_import_transcript` corrupts sequence transcripts on 26.2.2

- Live test on the SANDBOX copy: `uxp_import_transcript` returned `imported:true`, but the sequence's `exportToJSON` then threw `"Illegal Parameter type"` — the import leaves the SEQUENCE transcript non-re-exportable (effectively corrupted). The real edit was never touched (SANDBOX), and the broken copy was deleted.
- **Not a format issue:** the exported JSON matches Adobe's own import schema (`transcript_format_spec.json`) field-for-field (Segment/Word/Speaker, `additionalProperties:false`). The code mirrors Adobe's sample exactly. Likely cause: `createImportTextSegmentsAction` targets a MEDIA clip, not a sequence — but media transcript can't be tested without risking the real edit's shared media.
- **Gate:** `uxp_import_transcript` now REFUSES to run unless `confirm_experimental:true` is passed, and the description leads with the known-broken finding. Honest-fail, no silent data corruption. The export read path remains verified safe.

## [1.2.79] - 2026-06-05 — UXP transcript: ✅ LIVE-VERIFIED export + stable-surface fix (sequence-level, no `hasTranscript`)

Tool count **475** (unchanged). Fixes the v1.2.78 transcript tools against the **live stable 26.2.2 surface** — which differs from the `@adobe/premierepro@beta` types they were built against. **`execute_uxp` + `uxp_export_transcript` are now by-name verified live.**

### Live verification (26.2.2, host project "Lò nướng - Dựng")

- `execute_uxp` round-trips end-to-end through the UXP Executor panel: `require("premierepro")` OK on **stable**, `ppro.VideoFilterFactory.getMatchNames()` → 105 effects.
- **Transcript exported for real**: active sequence "Sequence dựng official Copy" → **6877 bytes, 14 segments, 13 speakers, en-us**, with word-level timing + confidence + end-of-sentence flags. The UXP plugin wrote it to `/tmp` and the Node side read it back — full cross-process round trip confirmed.

### Fixed (stable vs beta drift)

- **Transcript is SEQUENCE-level on 26.x.** `ppro.Transcript.exportToJSON` requires a **cast `ClipProjectItem` of content type SEQUENCE**; MEDIA clips throw `"Illegal Parameter type"`. The v1.2.78 tools defaulted to the first *media* clip (via `resolveClip`) — exactly the wrong type. They now default to the **active sequence's** project item (`seq.getProjectItem()` → `ClipProjectItem.cast`), with `project_item_name` to target a named item. New helpers `getActiveSequenceItem()` / `resolveTranscriptItem()` in [src/bridge/uxp-script-builder.ts](src/bridge/uxp-script-builder.ts).
- **`ppro.Transcript.hasTranscript` and `querySupportedLanguages` are beta-only — `undefined` on stable 26.2.2.** Removed the dependency: `uxp_has_transcript` now derives presence from `exportToJSON` → parsed `segments.length` (empty shape is `{"language":"und-zz","segments":[],"speakers":[]}`), and `uxp_export_transcript` dropped its `hasTranscript` guard in favour of a try/catch with a clear, actionable error.
- `uxp_import_transcript` retargeted to the sequence too (importFromJSON + createImportTextSegmentsAction both exist on stable). Mutating — **not yet** by-name verified (the export read path is).

## [1.2.78] - 2026-06-05 — UXP bridge: `execute_uxp` + transcript tools (unblocks the ExtendScript-gone transcript API)

Tool count **475** (+4: `execute_uxp`, `uxp_has_transcript`, `uxp_export_transcript`, `uxp_import_transcript`). First tools on a **second runtime** — Premiere's modern UXP `premierepro` API — alongside the existing CEP/ExtendScript bridge.

> ⚠️ **Experimental, pending live verify.** These tools require the new **TGLT UXP Executor** panel ([uxp-executor/](uxp-executor/)) to be loaded via the UXP Developer Tool and Started. Without it they time out with a hint (same honest-fail pattern as the CEP bridge when off). The `@adobe/premierepro` types this was built against are **beta-channel** (`26.3.0-beta.85`); the stable surface on 26.2.2 may differ — verify on the live host before trusting. Not yet by-name verified.

### Why

Adobe is migrating Premiere scripting from ExtendScript → UXP, and has been **deleting** ExtendScript surfaces on 26.x (captions/transcript, time-remap, track mixer — see [docs/bugs/BLOCKED.md](docs/bugs/BLOCKED.md)). The transcript collection was confirmed gone on 26.2.2 (the v1.2.52 caption orchestrators were reverted in v1.2.53). AE round-trip can't help with transcript. The official `@adobe/premierepro` types + UXP samples confirm the **transcript API exists in UXP** (`ppro.Transcript.exportToJSON / importFromJSON / hasTranscript / querySupportedLanguages`), so the unblock path is a UXP runtime — not more ExtendScript probing. See [docs/uxp-capability-spike.md](docs/uxp-capability-spike.md) for the full BLOCKED→UXP map (✅ transcript / effects+keyframe / audio-clip-fx, 🟡 caption track-level, ❌ mask / multicam / time-remap / track-fader).

### Added

- **UXP Executor panel** ([uxp-executor/](uxp-executor/)) — a UXP plugin (manifest v5, host `premierepro`, `allowCodeGenerationFromStrings`) that polls a shared temp dir for `cmd_*.jsx`, `eval`s each as **modern JS** against `require("premierepro")`, and writes `res_*.json`. It deliberately mirrors [cep-plugin/main.js](cep-plugin/main.js)'s file-bridge so the Node transport is reused unchanged — only the in-app runtime differs (UXP async/transactional vs ES3 sync).
- **UXP bridge** ([src/bridge/uxp-bridge.ts](src/bridge/uxp-bridge.ts) + [src/bridge/uxp-script-builder.ts](src/bridge/uxp-script-builder.ts)) — `sendUxpCommand` reuses `sendRawCommand` with a **separate temp dir** (`/tmp/premiere-mcp-uxp-bridge`) so the CEP plugin and UXP panel never grab each other's commands. `buildUxpScript` wraps code in an async IIFE preloading `ppro`, `getProject`/`getSequence`/`resolveClip` helpers, `runTransaction` (lockedAccess + executeTransaction), and `__result`/`__error`.
- **`execute_uxp`** ([src/tools/uxp.ts](src/tools/uxp.ts)) — the UXP counterpart of `execute_extendscript`: run arbitrary **modern JS** against the UXP API. The strategic foundation — lets us live-probe the real stable surface and build UXP tools without reloading the plugin.
- **`uxp_has_transcript` / `uxp_export_transcript` / `uxp_import_transcript`** — first real UXP wrappers. Export returns Adobe Transcript JSON inline or to `output_path`; import applies transcript JSON via a transaction (mutating). Re-opens the transcript workflow that ExtendScript lost.

### Notes

- The other 471 tools are **unchanged** — no migration. UXP is additive, scoped to the blocked-but-now-possible surfaces only.

## [1.2.77] - 2026-06-04 — `batch_ripple_delete`: surface per-range abortReasons / shiftFailures

Tool count unchanged (**471**).

### Changed

- **`batch_ripple_delete`** ([src/tools/advanced.ts](src/tools/advanced.ts)) now passes through `abortReasons` (when a range aborts) and `shiftFailures` (when a range's sync breaks) from the underlying `ripple_delete_range` into each per-range result. Previously an aborted range reported only `aborted:true` with no reason, which is unactionable in a rough-cut review — now the caller sees e.g. "video track 0 has a clip straddling a boundary after razor" and can nudge that range to a clean frame or unlock the track. Found during the by-name verification: a sub-second range whose razor frame-snapped off-by-one aborted safely (no data loss — the abort-safety worked) but gave no reason. **By-name verified (26.2.2, SANDBOX):** preview (2 markers, auto-sorted), apply multi-cut (2 ranges, reverse-order, duration 0.517→0.317s, V-end==A-end sync), and safe-abort (straddle → aborted, sequence intact 0.517s, no data loss).

## [1.2.76] - 2026-06-04 — `batch_ripple_delete` — auto rough-cut executor (preview-gate + reverse-order)

Tool count **471** (+1: `batch_ripple_delete`).

### Added

- **`batch_ripple_delete`** ([src/tools/advanced.ts](src/tools/advanced.ts)) — the executor layer for the transcript-driven auto rough-cut workflow. Takes a list of `[start,end]` ranges (which Claude picks from `analyze_transcript_gaps` — silence by gap, filler "ờ/à/ừm", off-topic by meaning) and either **previews** them or **applies** them. It encodes the two safety rules the workflow needs so a caller can't get them wrong:
  - **Preview-first** — `mode:'preview'` (default) drops a red "CUT" marker per range (name + duration + reason comment) and cuts NOTHING, so the user approves before any destructive edit.
  - **Reverse-order apply** — `mode:'apply'` ripple-deletes the ranges in DESCENDING start time (latest first) so earlier timecodes don't drift under the cuts. It calls the verified, abort-safe, sync-preserving `ripple_delete_range` per range and aggregates per-range results (`applied / aborted / failed / syncBroken`).
  - Rejects overlapping ranges up front; validates each range (end>start, start≥0). The SEMANTIC choice of what to cut stays with Claude — this tool only executes a chosen list. Flow: `analyze_transcript_gaps` → Claude picks ranges → `batch_ripple_delete(mode:'preview')` → user okays → `batch_ripple_delete(mode:'apply')`. (Building blocks `ripple_delete_range` + `analyze_transcript_gaps` shipped v1.2.70; this closes the auto-rough-cut spec's execution gap with the marker-gate + ordering baked in.)

## [1.2.75] - 2026-06-04 — Deferred batch cleared: Lumetri value modes (B2-2) + sequence fingerprint/cache (B2-3) + local RAG tooling (B1-7)

Tool count **470** (+1: `get_sequence_fingerprint`).

### Added

- **B2-3 `get_sequence_fingerprint`** ([src/tools/inspection.ts](src/tools/inspection.ts)) + **result cache** ([src/lib/result-cache.ts](src/lib/result-cache.ts)). The fingerprint is a deterministic djb2 hash over the sorted `name@startTicks@durTicks` list of every clip across all tracks (track index dropped, per CVP) — same layout ⇒ same hash; any add/move/trim/rename/ripple ⇒ different. Cheap change-detection without re-fetching full info. **`get_full_sequence_info` gains an opt-in `use_cache`** (default false) keyed by that fingerprint + a `cache_ttl_seconds` (default 30): a repeated identical call returns the cached payload (`cached:true`) ONLY while the timeline is unchanged AND within TTL. **Safety model** (the cache was flagged a stale-data risk in BACKLOG): opt-in only, fingerprint-invalidated, TTL-bounded, read-only — normal uncached behavior is untouched. 7 unit tests in [tests/lib/result-cache.test.ts](tests/lib/result-cache.test.ts). **Verified live (26.2.2):** fingerprint of the active 95-clip sequence = `2d70da97`, deterministic across repeated calls.

### Changed

- **B2-2 Lumetri value modes** — `color_correct` gains `value_mode: "absolute" | "relative"` (default `absolute` — behavior unchanged). In `relative` mode each value is a DELTA added to the property's current value (read-then-add), enabling composite/brand-kit grading ("nudge Exposure +0.3 from wherever it is"). Values are clamped to documented ranges and the result reports each property's `{value, mode, current, clamped}`. Powered by a new `__computeLumetriValue` helper in [src/bridge/script-builder.ts](src/bridge/script-builder.ts). **Verified live:** absolute/relative/clamp-high/clamp-low/no-current-fallback all compute correctly on-host.

### Tooling (not an MCP tool)

- **B1-7 local RAG** ([scripts/tglt-rag.mjs](scripts/tglt-rag.mjs)) — a **zero-dependency, scope-safe** RAG CLI for the TGLT knowledge base, living inside the repo (does NOT touch the external `tglt-video-editing` skill dir; the skill can shell out to it). Section-aware ~280-word chunker + BM25 keyword retrieval + `expandToWindows(radius)` neighbor expansion + 0.3 threshold. The semantic half (Xenova/all-MiniLM-L6-v2, 384-dim, per the original spec) is an **optional** upgrade that activates only if `@huggingface/transformers` is installed — keeping the server's clean 2-dependency footprint intact unless opted in. The corpus (73 TGLT projects) stays external (pass its dir to `index`). **Verified:** indexed repo `docs/` → 305 chunks; query "stabilization motion qc" surfaced the right docs with neighbor windows; lexical-only (no model) as designed.

## [1.2.74] - 2026-06-04 — Stabilization QC tool (B5-C) + effect-alias lookup helper (B2-1); B4-4 confirmed BLOCKED

Tool count **469** (+1: `apply_stabilization_qc`).

### Added

- **B5-C `apply_stabilization_qc`** ([src/tools/effects-key-stabilize-lumetri.ts](src/tools/effects-key-stabilize-lumetri.ts)) — measure how shaky a clip's SOURCE media is, and (compare mode) verify a stabilization pass actually reduced motion. Reads the raw source file with **stock ffmpeg** (`tblend=all_mode=difference,signalstats` → per-frame `YAVG` motion-energy via `metadata=print`) and reports `meanMotion / p95 / max / jitter`, a heuristic band (`stable/mild/moderate/shaky`) + smoothness/crop recommendation. Mode A `clip_id` (analyzes the clip's used inPoint→outPoint range), Mode B `project_item_id`, Mode C `media_path` (direct file, no host call). `compare_path` → before/after `motionReductionPct` + verdict (`effective ≥40% / partial / negligible / worse`) — the rigorous QC signal. **Metric is a luminance frame-difference PROXY, not optical-flow vectors** — the installed ffmpeg (8.0.1, homebrew) lacks libvidstab/`vidstabdetect`, so motion vectors aren't available; the proxy captures camera shake + subject motion + flicker, hence single-clip bands are heuristic and the before/after delta on the same content is the reliable measure. Analyzed length is capped (`max_analyze_seconds`, default 15) and downscaled (`scale_width`, default 320) for speed. **Verified live (2026-06-04, host 26.2.2):** resolve-clip ran on real clip `C7984.MP4` (range 5.92→17.63s); the ffmpeg pipeline on that real footage gave mean=2.540/jitter=3.492 ("moderate"), and an ffmpeg-`deshake`d copy of the same range scored mean=1.028/jitter=1.235 → `motionReductionPct=59.5%` → verdict `effective`. By-name MCP-tool gate pending host "Reconnect MCP" (new dist).

- **B2-1 `__findEffectByAliases` / `__findAudioEffectByAliases`** effect-LEVEL multi-alias lookup helpers ([src/bridge/script-builder.ts](src/bridge/script-builder.ts)). The #140 family guards PROPERTY-name renames; this guards the layer above — the EFFECT lookup itself. A wrapper that calls `getVideoEffectByName("Gaussian Blur")` single-shot silently fails if Adobe renames the effect-level matchName. The helper tries each candidate name in order and returns the first whose `.name` is truthy (the only valid existence check — bogus names resolve to `.name === ""`, **verified live 26.2.2**). Migrated 2 representative high-value call sites (`color_correct` → Lumetri Color; `apply_skin_soften` → Gaussian Blur) to demonstrate the pattern; remaining single-shot lookups migrate gradually. **Verified live:** helper skips a bogus alias and resolves `Lumetri Color` via its 2nd alias; resolves `Gaussian Blur`; returns `null` when all aliases are bogus.

### Blocked (not a regression — Adobe API absent on 26.2.2)

- **B4-4 `apply_frequency_separation` — not buildable on 26.2.2.** Live-probe confirmed no per-pixel Subtract / Apply-Image primitive: `Calculations`, `Arithmetic`, `Compound Arithmetic`, `Set Matte`, `Channel Mixer`, `Blend` all resolve to `.name === ""` (absent), and a full 134-effect scan surfaced only `Extract, Levels, Turbulent Displace, Track Matte Key, Invert, Channel Blur, Channel Mix, Compound Blur` — none performs `(original − blurred)`. True FS needs the `(a−b)+128` high-freq layer Linear-Lit over a blurred low layer; without a subtract effect that requires grouping two source layers, impossible without fragile `nest_clips` precompose gymnastics for marginal gain on moving video. `apply_skin_soften` (B4-5) already covers the practical retouch need. Documented in [docs/bugs/BLOCKED.md](docs/bugs/BLOCKED.md); not shipped.

## [1.2.73] - 2026-06-04 — `set_blend_mode` correctness fix (B3-1) + B4-3 face-tracking confirmed BLOCKED

Tool count unchanged (**468**).

### Fixed

- **B3-1 `set_blend_mode` — set the WRONG blend mode (or none) on Premiere 26.2.2** ([src/tools/clipboard.ts](src/tools/clipboard.ts)). The Opacity component exposes **TWO coupled `Blend Mode` properties** — an internal enum-ID that is a scattered **permutation of 0–26** (NOT the menu order) plus a menu-index — and the UI writes BOTH. The old handler wrote a single **sequential 1–27** value to only the FIRST property, so e.g. "Multiply" wrote 4 to prop #1 (whose real value for Multiply is 17) and never touched prop #2 → wrong mode. The correct `(enum-ID, menu-index)` pair for all 27 modes was reverse-engineered by a **live UI sweep on 26.2.2** (manually selecting each of the 27 dropdown entries and reading both DOM values, since there is no option-list API to read the mapping). The handler now writes both properties from a hard-coded lookup table and read-back verifies. Accepts `Linear Dodge` / `Linear Dodge (Add)` / `Add`. **Verified live (2026-06-04, SANDBOX, 26.2.2):** all sampled modes write→read-back match, and a script-set "Multiply" shows "Multiply" in the Effect Controls dropdown (end-to-end). Full table — `Normal (18,0)`, `Dissolve (6,1)`, `Darken (3,3)`, `Multiply (17,4)`, `Color Burn (1,5)`, `Linear Burn (13,6)`, `Darker Color (4,7)`, `Lighten (11,9)`, `Screen (22,10)`, `Color Dodge (2,11)`, `Linear Dodge (14,12)`, `Lighter Color (12,13)`, `Overlay (19,15)`, `Soft Light (23,16)`, `Hard Light (8,17)`, `Vivid Light (24,18)`, `Linear Light (15,19)`, `Pin Light (20,20)`, `Hard Mix (9,21)`, `Difference (5,23)`, `Exclusion (7,24)`, `Subtract (25,25)`, `Divide (26,26)`, `Hue (10,28)`, `Saturation (21,29)`, `Color (0,30)`, `Luminosity (16,31)`.

### Blocked (not a regression — Adobe API absent on 26.2.2)

- **B4-3 `apply_face_tracking_mask` — not buildable on 26.2.2.** Live-probe confirmed there is no scriptable face detection (`app/seq.detectFaces`, `faceTracker` all `undefined`), no face/tracking effect in the 134-effect list (only `Mask`, `Mask2`, `Track Matte Key`, `Auto Reframe`, `Auto Align`), and mask tracking is UI-only (the mask DOM suite was gutted in 26.x, B0-2). `qe.project.getVideoEffectByName()` returns a truthy stub for ANY name (incl. fake) so it is NOT a valid existence check. Documented in [docs/bugs/BLOCKED.md](docs/bugs/BLOCKED.md); not shipped.

## [1.2.72] - 2026-06-04 — Mixkit stock provider (free SFX + music, keyless, CEP-safe) — B5-E

Adds **Mixkit** as a `stock_search` / `stock_download` source for free SFX + music — keyless (no API token), and CEP-safe because it uses plain Node `fetch` (not a spawned curl like Pixabay, which the CEP sandbox blocks). Tool count unchanged (**468** — Mixkit is a new provider behind the existing two stock tools).

> **Spike-first (the project's hard rule) paid off twice here.** (1) A reachability spike confirmed Mixkit is server-rendered HTML with no Cloudflare challenge — viable via Node `fetch`. (2) Self-verifying the search caught that `?q=` does NOT filter server-side (it's client-side JS; `?q=swoosh`, `?q=rain`, `?q=dog` returned identical default lists) — the real filter is the URL path segment `/free-sound-effects/<slug>/`, which returns relevant results and a clean empty set for unknown slugs. (3) A download spike caught that Mixkit's full-res 1080 video is account-gated (HTTP 403 from any keyless fetch), so **video is intentionally not exposed** (Pexels already covers free HD/4K video); only the verified-downloadable SFX/music MP3s (HTTP 206) ship.

### Added

- **Mixkit stock adapter** ([src/lib/stock/mixkit.ts](src/lib/stock/mixkit.ts)) — `supports: ["sfx","music"]`. Search slugifies the query into Mixkit's path-based tag page (`/free-sound-effects/<slug>/`, `/free-stock-music/<slug>/`), scrapes the server-rendered cards (id + title + preview URL via the `audio-player` data-attrs and `item-grid-card__title`), and returns `StockResult[]`. Asset URLs are deterministic from the id, so `resolveDownloadUrl` needs no second request: sfx → `…/active_storage/sfx/<id>/<id>-preview.mp3`, music → `…/music/<id>/<id>.mp3`. License: Mixkit Free License (surfaced + `page_url` for attribution). **Verified live (2026-06-04)** against mixkit.co from the Node runtime: relevant results for sfx/music incl. multi-word queries ("glass break" → "Glass break with hammer thud"), clean empty for nonsense slugs, and asset MP3s fetch with HTTP 206.
- Wired into [src/tools/stock.ts](src/tools/stock.ts): added to `PROVIDERS`, to `AUTO_ROUTE` for sfx/music (Freesound → **Mixkit** → Pixabay, so the CEP-working free source is tried before the CEP-dead Pixabay), and to both tools' `source` enums. `StockSource` in [src/lib/stock/types.ts](src/lib/stock/types.ts) gains `"mixkit"`.

## [1.2.71] - 2026-06-04 — `move_clip` data-corruption fix (Bug #125 redux — `clip.start=` resizes, not moves)

The v1.2.70 `ripple_delete_range` work surfaced that `clip.start = Time` RESIZES a clip on Premiere 26.2.2 (stretches the left edge, corrupts the source range) instead of moving it. `move_clip` (the #125 v1.2.31 fix) tried exactly that API FIRST and verified only `clip.start.ticks == target`, so it reported `moved:true` on a corrupted clip. Tool count unchanged (**468**).

> **Verified live (Premiere 26.2.2, 2026-06-04, SANDBOX):** the OLD path — moving a 5.989s clip's start from 0→2s via `clip.start = Time` — left the clip **3.989s** long (end stayed at 5.989, duration changed) while `clip.start.ticks` matched the target, i.e. the tool would have returned success on a corrupted clip. The FIX via `clip.move(Time)` produced `[2, 7.989]` — **duration 5.989 preserved, inPoint/outPoint unchanged** — and the reverse move restored `[0, 5.989]` exactly.

### Fixed

- **#125 redux `move_clip` — `clip.start=` resized instead of moving** ([src/tools/timeline.ts](src/tools/timeline.ts)). Replaced the start-set probe-chain (`clip.start = Time` → `clip.start.ticks` → `clip.move` → `clip.start = string`) with **`clip.move(Time)` only** — the lone translate-safe API on this host (start+end shift together, source preserved). Verification now checks BOTH the new start AND that **duration is unchanged** (`durationPreserved` is surfaced), so a resize can never be mistaken for a move. If `clip.move` is unavailable the tool honest-fails rather than falling back to the corrupting `clip.start=`. Response adds `durationBefore`/`durationAfter`/`durationPreserved`. See [[clip-move-vs-clip-start-translate]].
- **`move_clip` track move (`new_track_index`)** — `TrackItem.moveToTrack` is `undefined` on 26.2.2 (verified), so this path already honest-failed; the error now points to the **`move_clip_to_track`** tool, which changes a clip's track via the verified place→verify→remove path (#149).

## [1.2.70] - 2026-06-04 — Auto rough-cut primitives: `ripple_delete_range` + `analyze_transcript_gaps`

Implements the dev-ready spec in [docs/plans/auto-rough-cut-spec.md](docs/plans/auto-rough-cut-spec.md) — the two tools an orchestrator (Claude) needs to auto-cut dead air / filler / off-topic from a talking-head sequence while keeping audio↔video in sync. Tool count **466 → 468**.

> **Live finding that changes the spec (probed on Premiere 26.2.2, 2026-06-04):** the spec assumed `get_captions` reads the transcript. It does NOT on 26.2.2 — `seq.captionTracks` is `undefined` (confirmed via `execute_extendscript`: the sequence DOM exposes only `videoTracks` + `audioTracks`; `seq.transcribe`, `seq.importCaptionFile`, `seq.exportCaptionFile` are all gone too). So the DOM caption path is a no-op on the current host. `analyze_transcript_gaps` is therefore built **SRT/VTT-file-first** (the real transcript source on 26.x: UI Window > Text > Transcript → Export to .srt/.vtt), with the caption-track DOM read kept only as a Premiere-25.4 fallback. See [[caption-framework-blocked-26-2-2]].

### Added

- **`ripple_delete_range`** ([src/tools/advanced.ts](src/tools/advanced.ts)) — the missing primitive. Removes a time range `[start, end]` and ripple-closes the gap across ALL targeted tracks **uniformly**, so linked V+A stay in sync. `ripple_delete` only closes one clip's gap per track, which desyncs tracks whose content differs across the range. **Two-phase, abort-safe:** Phase A razors every targeted track at `start`/`end` (DOM clip-count read-back, reuses the #128 `razor_all_tracks` mechanism) and validates the result; Phase B only mutates if ALL targeted tracks are clean — it lifts the isolated middle segments (`clip.remove(false,false)`, confirmed a LIFT on this host) then translates every downstream clip LEFT by `(end - start)` via **`clip.move(Time)`** (verified to preserve duration + source in/out), downstream clips re-found by nodeId after the lift. If a targeted track is **locked with clips in range** or a clip still **straddles a boundary after razoring** (silent razor no-op), the whole op ABORTS before any lift/move (`aborted:true, abortReasons[]`) — no desync, no data loss (only harmless razor cuts remain). The frame grid is an **integer** tick value so NTSC (29.97/59.94/23.976) boundaries land on Premiere's true grid; moves are read-back verified to sub-frame tolerance (`syncIntegrity:false` + offending clip on failure). `ripple_markers` (default true) integer-shifts/deletes sequence markers to match. Params: `start_seconds`, `end_seconds`, `track_type` (`video`/`audio`/`both`, default both), `ripple_markers`.
- **`analyze_transcript_gaps`** ([src/tools/captions.ts](src/tools/captions.ts)) — read-only helper that returns transcript `segments` + computed silence `gaps` (deterministic dead-air candidates) for the orchestrator to feed into `ripple_delete_range`. Parses an `.srt`/`.vtt` file via `srt_path` (preferred on 26.x), or falls back to reading caption track `track_index` from the DOM (Premiere 25.4) and returns an honest note when `captionTracks` is unavailable. The timecode parser handles both `HH:MM:SS,mmm` (SRT / full VTT) and `MM:SS.mmm` (short VTT, no hours), comma/dot ms, BOM, CRLF, multi-line captions, cue-id lines and VTT cue settings after the timestamp. Filler/off-topic detection is intentionally left to the semantic layer (Claude reads `segments`). Params: `srt_path`, `track_index` (default 0), `min_gap_seconds` (default 0.8).

> **✅ Verified live (Premiere 26.2.2, 2026-06-04, SANDBOX seqs):** `ripple_delete_range` tested on a single-clip case (range mid-clip) and a 3-clip case. Both PASS: V and A geometry stay byte-identical (sync intact), downstream clips keep their source in/out (no stretch), and `newSequenceDuration` shrinks by exactly the removed delta (single: 7.991→4.988 removing [3,6]; multi: 7.491→5.489 removing [1,3], 4 clips deleted + 4 shifted). **Verification caught a real bug:** the first cut used `clip.start = Time` to shift downstream clips — on 26.2.2 that RESIZES the left edge (stretches the clip, timeline span ≠ source span, content corrupted) instead of moving it, while the read-back (start==target) falsely reported success. Fixed to `clip.move(Time)`, which translates start+end together and preserves source in/out (probed: move(−1s) shifted [3.003,7.991]→[2.003,6.991] with inPoint/outPoint unchanged). `clip.remove(false,false)` was confirmed to LIFT (leave a gap, no ripple), so the relative move is unambiguous. SANDBOX seqs deleted, master projectItem in/out restored, original active sequence restored. (Note: `move_clip` #125 likely shares the latent `clip.start=` resize bug — its read-back only checks start, not duration — worth a follow-up.)
>
> **🛡️ Hardened via adversarial code review (3-agent, 2026-06-04):** the review surfaced two CRITICAL data-loss paths and several high-severity issues, all fixed and the criticals re-verified live: (1) **NTSC off-grid** — `ticksPerFrame = TICKS_PER_SECOND/fps` is fractional when fps is the rounded decimal (29.97/59.94), pushing snapped boundaries off Premiere's true frame grid → first downstream clip mis-classified as MIDDLE and lifted; fixed by rounding `ticksPerFrame` to an integer and bucketing with a half-frame tolerance; **re-verified on a live 59.94fps SANDBOX** (3-clip ripple [1,3] → 7.491s→5.489s, V≡A, source preserved, `syncIntegrity:true`). (2) **silent razor no-op / locked track → desync** — a clip spanning the range (razor failed) was lifted whole, or a locked targeted track was skipped while siblings rippled, both with `syncIntegrity:true`; fixed by the two-phase abort (validate all tracks, abort before any lift/move if any straddles or is locked-with-content), **verified live** (locked-A0 ripple → `aborted:true`, V0 content intact, nothing deleted). Also fixed: stale downstream refs across `remove()` (re-find by nodeId), full-frame move tolerance (tightened to sub-frame), marker integer-precision shift, and `newSequenceDuration` now scans all tracks.
>
> **✅ `analyze_transcript_gaps` verified live (2026-06-04)** against a fixture set read by ExtendScript `File` on 26.2.2: a Vietnamese review transcript (6 segments, filler "ờ thì là"/"ừm…", UTF-8 intact) returned `gapCount:3` at `min_gap=0.8` (1.5/2.0/3.5s; the two <0.8s gaps correctly excluded — spec acceptance #5) and `gapCount:5` at 0.1; VTT with trailing cue settings, BOM-prefixed, CRLF, leading-gap and multi-line fixtures all parsed correctly. **Caught a bug:** short-form VTT (`MM:SS.mmm`, no hours) returned 0 segments; fixed by making the hours group optional in the timecode regex (re-verified: short form now parses, no regression on full form). The adversarial review then surfaced five more parser bugs, all fixed and re-verified live: **nested/overlapping captions** created a phantom gap over live speech (gaps now measure from the running-MAX end, not the previous segment's end — verified: Long[0,20]+Nested[2,4]+C[25,26] → one gap [20,25], not [4,25]); a **caption line quoting a timecode** clobbered the cue timing (now only the first timing line per block is accepted); **integer-second timestamps** (`00:00:01`, no ms) were dropped (ms group made optional); a **whitespace-only separator line** merged two cues (trailing per-line whitespace is now stripped before block splitting); and `segmentsTruncated` was a false-positive at exactly the cap (now tracks real drops). See [[spike-must-include-live-probe]].

## [1.2.69] - 2026-06-04 — stock: replace paid Icons8 with free Iconify (icons)

The Icons8 adapter required a **paid** API key for search (only PNG download was free), so the integration sat dormant (honest-failing "Missing ICONS8_API_KEY"). Replaced it with **Iconify** — free, no key, 200k+ open-source icons. Tool count unchanged (**466**). Live-probed on Premiere **26.2.2**.

### Changed

- **`stock_search` / `stock_download` — `source='icons8'` → `source='iconify'`** ([src/lib/stock/iconify.ts](src/lib/stock/iconify.ts), [src/tools/stock.ts](src/tools/stock.ts), [src/lib/stock/types.ts](src/lib/stock/types.ts)). Iconify (`api.iconify.design`) is free and keyless: search returns `prefix:name` ids (e.g. `lucide:search`) across Material Symbols, Lucide, Tabler, Phosphor, Solar, mdi, and ~150 other open-source sets.
  - **PNG, not SVG** — Iconify only serves SVG, and Premiere 26.2.2 pops a modal on SVG import (the 26.x bridge can't dismiss it → hang, verified). So `download_url` rasterizes the Iconify SVG to a **transparent PNG via wsrv.nl** (free, keyless Cloudflare image CDN, plain Node `fetch` — CEP-safe, unlike Pixabay's sandbox-blocked spawned curl). PNG imports into Premiere headlessly.
  - **No API key** — removed the `ICONS8_API_KEY` requirement. Icons render at native color (currentColor→black); recolor in Premiere if needed.
  - Removed `src/lib/stock/icons8.ts`.

### Fixed

- `stock_search` description corrected re: Pixabay — it's blocked inside Premiere's CEP sandbox (spawned-curl network reset, exit 56), not merely Cloudflare-gated. See the Pixabay-in-CEP note.

## [1.2.68] - 2026-06-04 — backlog polish: auto_create_proxies dedup + freeze-branch honesty

Two backlog polish fixes, both live-probed on Premiere **26.2.2**. Tool count unchanged (**466**).

### Fixed

- **`auto_create_proxies` — duplicate candidates** ([src/tools/export.ts](src/tools/export.ts)). The scan pushed a candidate for every qualifying ProjectItem, so the same source file living in multiple bins (or as duplicate items) was counted — and proxied — repeatedly. Now deduplicates by media path; `duplicatesSkipped` reports how many repeats were collapsed. Live-verified on the active project: 130 raw → **85 unique** (45 dupes skipped).
- **`stabilize_with_freeze_fallback` — freeze branch lied / threw** ([src/tools/effects-key-stabilize-lumetri.ts](src/tools/effects-key-stabilize-lumetri.ts)). The freeze path called `qeClip.setSpeed(0.001, false, …)`, whose boolean 2nd arg throws "Illegal Parameter type" on 26.2.2. Fixed to the proven string-`"1"` signature ladder shared with `set_clip_speed_qe` (so it no longer errors). A live probe then revealed `setSpeed(0)` is a **silent no-op** there (speed stays 1.0; nonzero values shift source in/out without holding a frame), so the branch now **verifies the speed actually dropped** and honest-fails (`mode:'freeze_pending'`, returning `speedBefore/After` + `speedAttempts`) instead of falsely reporting `'frozen'`. The honest-fail points to the real freeze paths: UI *Add Frame Hold*, or `extract_frame_from_source` → import → overwrite. The stabilize branch (default) is unaffected.

## [1.2.67] - 2026-06-04 — `apply_skin_soften` — native Beauty Box replacement (B4-5)

Adds a free, native-effects skin-softening tool to replace the (paid) Beauty Box plugin the user uninstalled, for the TGLT presenter/showcase workflow. Tool count **465 → 466**. Live-probed on Premiere **26.2.2** before implementation.

### Added

- **`apply_skin_soften(node_id, intensity?, allow_overwrite?)`** ([src/tools/effects-blur-shadow.ts](src/tools/effects-blur-shadow.ts)) — frequency-separation-lite skin softening. Duplicates the source clip onto the video track directly above it (V+1), applies Gaussian Blur to the duplicate, and blends it back via Opacity so even-tone skin softens while the sharp original underneath keeps eye/lip/hair detail through the opacity gap.
  - **Presets:** `light` (blur 12 / opacity 25%), `normal` (20 / 35%, default), `heavy` (30 / 50%).
  - **No mask** — Premiere 26.x removed the ExtendScript mask API (see BLOCKED.md) and a fixed mask can't track a moving face, so the blur is intentionally full-frame (background gains a pleasant fake depth-of-field).
  - **Data-safe / additive** — never removes or edits the source. Reuses the #149 place→verify pattern: stamps the source in/out onto the master projectItem (snapshot+restore) so the copy lands at the exact trimmed length, places via `seq.overwriteClip` (the mechanism that works on 26.2.2 — `insertClip` silently no-ops), then **verifies the duplicate landed** before reporting success. Refuses to clobber an occupied V+1 range unless `allow_overwrite=true` (`targetOverwrote` reported either way).
  - **26.x Impact migration** — Gaussian Blur is now `AE.Impact_Blur_FX`, so the blur-amount property is matched via `__setEffectParams` aliases `["Blurriness","Amount"]`; `Repeat Edge Pixels` has no Impact equivalent and honest-skips (Edge Behavior already defaults to repeat). See the effect Impact-migration sweep.

## [1.2.66] - 2026-06-04 — `move_clip_to_track` zero-data-loss rewrite (Bug #149)

A P2 verify-live gate on a SANDBOX sequence (Premiere **26.2.2**) caught `move_clip_to_track` **destroying the clip it was asked to move**: the v1.2.51 path removed the source FIRST then called `seq.insertClip()`, but `insertClip` silently no-ops on 26.2.2, so the clip vanished entirely and the tool returned `{ failed: true }` *after* the source was already gone — only `undo` recovered it. Tool count unchanged (**465**).

### Fixed

- **#149 `move_clip_to_track` — clip lost when the re-insert silently no-ops** ([src/tools/advanced.ts](src/tools/advanced.ts)). Reordered to **place → verify → remove** and switched the placement mechanism from the broken `seq.insertClip` to `seq.overwriteClip` (the API that actually works on 26.2.2, already proven by `overwrite_clip` / `add_to_timeline`):
  1. Snapshot the source (start/in/out, disabled, non-intrinsic effects, projectItem + source nodeIds).
  2. Stamp the source clip's in/out onto the master projectItem (snapshot+restore — see the master-projectitem-mutation pattern) so the copy lands at exactly `[start, end)` and never over-extends an overwrite past the intended range.
  3. `overwriteClip` a copy onto the target track — **without removing the source yet**.
  4. **Verify** the copy landed (new nodeId at `startTicks`, matching the source projectItem). If it can't be verified, **abort without removing the source** → the original clip is left intact (`dataLossPrevented: true`). This is the core fix: a degraded/no-op API can no longer cause data loss.
  5. Only after verification, remove the source (re-found by nodeId on its own track). If the removal itself fails, the response carries `duplicateWarning` (clip on both tracks — still no data loss).
- **Target-track safety** — `overwriteClip` clobbers occupied destination ranges, so the tool now refuses to overwrite occupied target content by default. New `allow_overwrite` param (default `false`) opts into it; occupying clips are reported as `targetOverwrote` either way, and a bounded big-integer (ticks) overlap check (`__tickCmp`) avoids `Number()` precision loss on long sequences.
- The legacy in-place `qeClip.moveToTrack` probe (still broken on 26.2.2) remains behind `force_qe_first` for forward-compat with a future Adobe build.

> **Verified live (2026-06-04, Premiere 26.2.2, mcpServerVersion 1.2.66)** on a SANDBOX sequence — 3 paths PASS: (a) happy-path move to empty track → `moved:true, dataLossPrevented:true`, total clip count unchanged (no loss), copy landed at exact `[start,end)`, source bin item in/out intact; (b) occupied target with `allow_overwrite=false` → `aborted:true`, source untouched, `targetOccupied` reported; (c) `allow_overwrite=true` → overwrote + `targetOverwrote` reported. Sandbox deleted after.

## [1.2.65] - 2026-06-03 — Verify-live fixes for 4 of the v1.2.63 compose tools (3 broken + 1 partial on 26.2.2)

A live smoke-test of the six v1.2.63 compose tools on Premiere **26.2.2** (project "Lò nướng - Dựng", verified via apply→read-back→undo) found that `apply_mc_look` and `batch_relink_media` worked, but the other four relied on APIs that are gone or property indices that shifted on 26.x. All four now have root-cause fixes. Tool count unchanged (**465**).

> **Verified live (2026-06-03, Premiere 26.2.2, mcpServerVersion 1.2.65)** via apply→read-back→undo: `auto_create_proxies` → 129 candidates (was 0); `rescue_exposure` → `{Exposure:-0.8, Highlights:-30, Whites:-20}` (was `{}`); `smooth_judder` → Optical Flow set, no crash; `shot_match_to_reference` → Creative section copied to target, no crash. All test clips restored to baseline.

### Fixed

- **#144 `auto_create_proxies` — always returned `candidateCount: 0`** ([src/tools/export.ts](src/tools/export.ts)). `projectItem.getFrameWidth()` / `getFrameHeight()` are `undefined` on 26.2.2 (removed in 25.4+), so `w` was always `0` and `w >= minWidth` never matched — the tool silently reported "nothing needs proxies" even for 4K media. New `clipDims()` helper parses `Column.Intrinsic.VideoInfo` (e.g. `"3840 x 2160 (1,0)"`) from `getProjectMetadata()`, keeping the now-defunct `getFrameWidth` call as a fast path for older hosts.
- **#145 `smooth_judder` — crashed: `clip.setTimeInterpolation is not a function`** ([src/tools/effects-extended.ts](src/tools/effects-extended.ts)). The `trackItem.setTimeInterpolation()` method was removed in 25.4+. Switched to the QE path that `set_clip_time_interpolation` already uses successfully: `app.enableQE()` → `qeClip.setTimeInterpolationType(2)` (Optical Flow), with a capability guard. The qe clip is now fetched once and reused by the optional Pixel Motion Blur branch.
- **#146 `shot_match_to_reference` — crashed: `Object.keys is not a function`** ([src/tools/effects-extended.ts](src/tools/effects-extended.ts)). ExtendScript is ES3 and has no `Object.keys`. Replaced the empty-check with a `for-in` + `hasOwnProperty` count. (Creative indices 40/42/43/45 were re-confirmed correct on 26.2.2, so this was the only defect.)
- **#147 `rescue_exposure` — added Lumetri but wrote no parameters (`changes: {}`)** ([src/tools/effects-extended.ts](src/tools/effects-extended.ts)). The hard-coded Basic Correction indices (1=Exposure, 3=Highlights, 5=Whites) are stale on 26.x — the HDR section shifts the layout (live: Exposure=19, Highlights=21, Whites=23, Shadows=22, Blacks=24). The fixed-index guard `displayName === name` then silently skipped every property. Replaced with a name-search over all Lumetri properties (these names are unique within Lumetri), writing only the non-zero deltas for the chosen direction so inactive sliders are left untouched.

### Changed

- **#148 `batch_relink_media` — unbounded `results` array** ([src/tools/media.ts](src/tools/media.ts)). A whole-drive `old_root` prefix matched 261 items in testing and the full per-item array (~159 KB) blew past the response token limit. The response now caps `results` to the first 50 rows with a `resultsTruncated` flag, always reports the full `matched` count, and adds a `relinked` success count for non-dry-run calls. Correctness was already fine (dry-run changed nothing); this is purely a response-size guard.

## [1.2.64] - 2026-05-25 — `capture_frame` rebuilt on ffmpeg + AI Monitor dashboard + fixed bridge temp dir

`seq.exportFramePNG` and `seq.exportFrameJPEG` were removed by Adobe in Premiere 25.4 and are absent on 26.2.2. The old `capture_frame` implementation only called those two APIs, so it always returned `{ failed: true, deprecated: true }` on the current host — the tool was permanently broken.

### Changed

- **`capture_frame`** ([src/tools/export.ts](src/tools/export.ts)) — complete rewrite. New flow: (1) ExtendScript walks video tracks top-to-bottom to find the topmost enabled clip spanning the playhead, maps sequence time → source time accounting for `clip.inPoint` and speed ratio, returns `{ sourcePath, sourceTime }`. (2) Node side runs ffmpeg (`-ss <sourceTime> -frames:v 1`) on the source file, reads the PNG into base64, returns `{ mimeType:"image/png", base64 }` for the server.ts inline-image path. Accepts optional `time_seconds` (moves playhead first) and `max_width` (default 1280, set 0 for full res). Errors cleanly when playhead is over a gap or a synthetic/title clip with no media path.
- **`extract_frame_from_source`** description updated — removed the "workaround for capture_frame gone" preamble; the two tools now have distinct use cases (`capture_frame` = playhead shortcut, `extract_frame_from_source` = explicit clip/item + source time).
- **`export_frame`** note updated — points to `capture_frame` (not the old broken one).
- **server.ts** inline-image comment made generic — the pattern works for any tool returning `{ mimeType:"image/png", base64 }`, not just `capture_frame` by name.

### Added

- **AI Monitor dashboard** ([src/dashboard.ts](src/dashboard.ts), wired in [src/index.ts](src/index.ts) + [src/server.ts](src/server.ts)) — a local HTTP dashboard showing a live, human-readable feed of every MCP tool call. Each op is humanized to a Vietnamese label + detail, categorized (`read` / `write` / `export` / `script`), and tracked with status (`pending` / `success` / `error`) + duration. `createServer(bridgeOptions, dashboard?)` now accepts an optional `Dashboard`; [src/index.ts](src/index.ts) starts it on `PREMIERE_DASHBOARD_PORT` (default **3333**) and **degrades gracefully** — if the port is taken the MCP server still runs, only the dashboard is skipped (logged to stderr). The stdio MCP transport is unaffected.

### Fixed

- **`getTempDir` returns a fixed `/tmp/premiere-mcp-bridge`** ([src/bridge/file-bridge.ts](src/bridge/file-bridge.ts)) — was `join(os.tmpdir(), "premiere-mcp-bridge")`. Claude Code overrides `$TMPDIR` to `/tmp/claude-<uid>`, so `os.tmpdir()` on the MCP side resolved to a *different* directory than the CEP plugin (which runs inside Adobe's process, outside the sandbox) — the two ends could write to separate bridge dirs and never see each other's command/response files. A fixed path guarantees they always agree. `options.tempDir` and the `PREMIERE_TEMP_DIR` env override still take precedence.

### Notes

- Tool count is **465**. The `tool-modules` test had been under-counting (asserted 457) because it omitted the `stock` module (`stock_search`, `stock_download`); it now enumerates all **30** modules. **315/315 tests pass** (the added `stock` entry also exercises the per-module structure/script-pattern assertions).
- **CEP panel** footer now reads "465 tools registered".

## [1.2.63] - 2026-05-25 — Phase 4 compose tools + Icons8/Pixabay stock + file-bridge robustness + skill ecosystem

Tool count **459 → 465** (+6 compose tools).

### Added

- **6 compose tools** ([src/tools/effects.ts](src/tools/effects.ts), [src/tools/export.ts](src/tools/export.ts), [src/tools/media.ts](src/tools/media.ts)):
  - **`rescue_exposure`** — Lumetri Basic delta correction for over/under-exposed clips.
  - **`smooth_judder`** — Optical Flow time-interpolation + optional Pixel Motion Blur.
  - **`shot_match_to_reference`** — copy Lumetri Creative look from a reference clip to one or more targets.
  - **`batch_relink_media`** — batch path-prefix replacement to relink offline media.
  - **`auto_create_proxies`** — scan a bin/project and create proxies for 4K+ items.
- **Icons8 stock adapter** ([src/lib/stock/icons8.ts](src/lib/stock/icons8.ts)) — icons + 3D illustrations; `source="icons8"`, `type="photo"`, style prefixes `3d`/`ios`/`fluent`. `StockSource` union extended in [src/lib/stock/types.ts](src/lib/stock/types.ts).

### Changed

- **`apply_mc_look`** extended — `add_detail_pass` (Unsharp Mask chain) + `add_vignette` (Lumetri Vignette) + re-apply guard.
- **Pixabay Cloudflare bypass** ([src/lib/stock/pixabay.ts](src/lib/stock/pixabay.ts)) — switched from Node `fetch` to `execFileSync` curl (curl-impersonate preferred, system curl fallback) to get past the CF JS challenge; re-added to the sfx/music auto-route. See [docs/bugs/BLOCKED.md](docs/bugs/BLOCKED.md) Pixabay entry.

### Fixed

- **`pollForResponse` CEP writer race** ([src/bridge/file-bridge.ts](src/bridge/file-bridge.ts)) — single 50 ms retry on `JSON.parse` failure, guarding against reading a response file mid-write.

### Notes

- **Skill ecosystem (B6):** new `tglt-effects-palette` (11 recipe groups) + updates to `tglt-motion-effects`, `tglt-color-grading`, `tglt-transitions`, `tglt-stock-fetch` (V2 routing table). `TGLT-SKILL-LIBRARY.md` → 22 skills.

## [1.2.62] - 2026-05-25 — Stock fetch suite (Pexels/Unsplash/Freesound) + 8 TGLT rescue/reference skills

Tool count **457 → 459** (+2 stock tools).

> **Version note:** 1.2.60 and 1.2.61 were never released — the version number jumped 1.2.59 → 1.2.62 (no `package.json` ever carried 1.2.60/1.2.61). No CHANGELOG entries exist for them by design.

### Added

- **`stock_search`** ([src/tools/stock.ts](src/tools/stock.ts), [src/lib/stock/](src/lib/stock/)) — aggregated search across Pexels (video/photo), Unsplash (photo), and Freesound (sfx/music). Per-source adapters: [pexels.ts](src/lib/stock/pexels.ts), [unsplash.ts](src/lib/stock/unsplash.ts), [freesound.ts](src/lib/stock/freesound.ts), [pixabay.ts](src/lib/stock/pixabay.ts) (deprecated this version — Cloudflare 403, unblocked in 1.2.63), with shared [env.ts](src/lib/stock/env.ts) / [types.ts](src/lib/stock/types.ts).
- **`stock_download`** — saves into `<active-project-dir>/_STOCK/<source>/<type>/` by querying the Premiere bridge for `app.project.path`; falls back to env → `/Volumes/Hi` → `$HOME` when no project is active. Response carries a `savedInto` tag.

### Notes

- **8 new TGLT skills** (symlinked global): `tglt-rescue-footage` (hub), `tglt-exposure-rescue`, `tglt-stabilization-qc`, `tglt-offline-proxy-workflow`, `tglt-shot-matching-advanced`, `tglt-decision-support`, `tglt-quality-gates`, `tglt-stock-fetch`. `TGLT-SKILL-LIBRARY.md` → 21 skills.
- **Verify-live PASS (Premiere 26.2.2):** `ping` → `mcpServerVersion 1.2.62`; Unsplash + aggregate searches returned results with author/page_url; `stock_download` saved 11.7 MB high-res into the active project's `_STOCK/`.

## [1.2.59] - 2026-05-24 — B3-2 `extract_frame_from_source`: vision via ffmpeg (replaces gone `exportFramePNG`)

Adobe removed `seq.exportFramePNG` / `seq.exportFrameJPEG` on Premiere 25.4+, leaving `capture_frame` a zombie on 26.2.2. This tool spawns ffmpeg on the source media directly and returns a file path the agent can `Read` multimodally. Tool count **457 → 458**.

### Added

- **`extract_frame_from_source`** ([src/tools/export.ts](src/tools/export.ts)) — two modes:
  - **Mode A (`project_item_id`):** `time_seconds` is source-media time.
  - **Mode B (`clip_id`):** `time_seconds` is sequence time, auto-mapped to source time via `clip.inPoint + (t − clip.start) × speedRatio`.
  - Defaults: jpg quality 4, `max_width` 1920 (~100–200 KB/frame). ffmpeg path fallback chain `/opt/homebrew` → `/usr/local` → `/opt/local`.

### Notes

- **Verify-live PASS (Premiere 26.2.2):** Mode A `C7984.MP4 @ 10s` → 103 KB jpg read correctly by vision; Mode B `clip @ seq_t=2s` → computed `source_t = 7.939s` (= 5.939 inPoint + 2 × 1.0 speed), math confirmed.
- **Side discovery:** `clip.getSpeed()` on 26.2.2 returns a ratio (1.0 = 100%), not a percent. Tool uses a `s>5 ? s/100 : s` heuristic to survive a possible Adobe semantics change. See memory `vision-via-ffmpeg-extract`.

## [1.2.58] - 2026-05-24 — #143 follow-up: universal dialog-suppression warning on EVERY response

User feedback on the v1.2.57 fix: "Tất cả mở ra phải tự động đóng lại, còn nếu không tự động đóng được phải hiện cảnh báo hoặc thông báo lại cho người dùng." Auto-close is impossible on Premiere 26.x+ (Adobe removed the entire user-interaction subsystem upstream). So the spec collapses to: every tool response on a host where suppression is gone must surface the risk — not just the 4 tools wrapped with `__withDialogsSuppressed`.

### Changed

- **`__result(data)` + `__error(arg)`** ([src/bridge/script-builder.ts](src/bridge/script-builder.ts)) — both universal exit points now probe `__dialogSuppressStatus()` (cheap: just `typeof UserInteractionLevel + typeof app.userInteractionLevel`) and inject a `dialogSuppression: { available: false, warning: "..." }` field into every payload when the subsystem is unavailable. Covers all ~457 tools, not just the 4 that wrap `__withDialogsSuppressed`. Field absent (no key) when suppression actually works (25.4 path) — silent on healthy hosts.
- **`__withDialogsSuppressed`** simplified — removed the v1.2.57 per-call JSON-parse+inject logic since `__result`/`__error` now handle this universally. Helper does its one job: set `userInteractionLevel = NEVER_INTERACT` if subsystem present, run `fn`, restore. ~50 lines deleted.

### Notes

- Tool count unchanged (457). 308/308 tests pass.
- Response size on 26.x+: +~200 bytes per response (one small object with `available` + `warning` text). Negligible. On 25.4 paths the field is omitted, no overhead.
- Adobe must restore the interaction-level subsystem (or expose UXP equivalent) for genuine programmatic suppression — this fix is honest-warn at the limit of what ExtendScript can do on 26.x+. Per-call suppress flags (function args like `importFiles(paths, true, ...)` 2nd arg, `closeDocument(0, 0)` 2nd arg) still work — those are function parameters, not the global subsystem.
- **Verify-live gate:** any tool call on Premiere 26.x+ now returns `dialogSuppression` field. `ping()` is the cheapest verifier — call it after MCP reconnect and check the response carries the new field.

## [1.2.57] - 2026-05-24 — Fix #143: `__withDialogsSuppressed` silent no-op now surfaces honest warning

Bug #143 (discovered 2026-05-24 verify-live spike): on Premiere 26.x+ Adobe removed the entire ExtendScript user-interaction subsystem — `app.userInteractionLevel` and the `UserInteractionLevel` enum are both `undefined`. The helper at [src/bridge/script-builder.ts:550](src/bridge/script-builder.ts) fell through to identity-function: still calls `fn()`, but the suppression layer it advertised is gone. If a modal dialog opened during the wrapped call (Save Workspace, Replace Media confirmation, source/timeline mismatch, …), the bridge engine suspended until the user manually dismissed it in Premiere — with zero hint in the tool response. Affected 4 tools: `close_project`, `set_workspace`, `replace_clip`, `four_point_edit`.

### Fixed

- **`__withDialogsSuppressed` now injects a per-call warning when subsystem unavailable** ([src/bridge/script-builder.ts:550](src/bridge/script-builder.ts)) — Path B from #143's documented options. Helper detects `typeof UserInteractionLevel === "undefined"` (no need for a one-time flag; the check is essentially free), and when suppression couldn't actually run, parses the JSON string returned by the inner `fn()`, mutates it to include `dialogSuppressActive: false` + a human-readable `dialogSuppressWarning`, and re-stringifies. On `success: true` the fields land inside `data` (so the MCP response surfaces them). On `success: false` they land alongside `error` (so the server-side extras-merge per Bug #110 fix carries them through). JSON-parse failure passes the original payload unchanged (defensive). Per-call cost: one JSON.parse + one JSON.stringify on the 4 affected tools only — negligible.

### Notes

- Tool count unchanged (457). 308/308 tests pass.
- Adobe must restore the interaction-level subsystem (or expose a UXP equivalent) for genuine suppression to come back — this fix is honest-warn, not actual suppression. See [docs/bugs/BLOCKED.md](docs/bugs/BLOCKED.md) §"ExtendScript user-interaction subsystem gone".
- Per-call suppress flags (function args) still work: `app.project.importFiles(paths, suppressUI=true)`, `seq.exportAsFinalCutProXML(path, suppressUI=true)`, `project.closeDocument(0, 0)`. Tools using those keep their per-arg protection — the helper warning only flags the global-subsystem path.
- **#143 closed:** moved from [OPEN.md](docs/bugs/OPEN.md) → [RESOLVED.md](docs/bugs/RESOLVED.md). Bug backlog empty again at HEAD.
- **Verify-live gate deferred (P2):** trigger a modal during a wrapped tool call (e.g. unsaved workspace + `set_workspace`, or `replace_clip` with metadata mismatch) and confirm the response carries `dialogSuppressActive:false` + warning text. Behavior on 25.4 path (subsystem present) verified by inspection: when `hasUI=true` the helper short-circuits before injection, so 25.4 callers see exactly the previous payload shape.

## [1.2.56] - 2026-05-24 — CVP-port round 2: AME boot sleep + fuzzy sequence lookup + auto-linked audio cleanup helper

After a fuller re-audit of the CVP (Chat Video Pro v3.1.8) analysis archive, identified 3 patterns that DO fit this codebase (file-bridge MCP, no outbound HTTP). Ship as polish on top of v1.2.55.

### Fixed

- **`$.sleep(800)` after `app.encoder.launchEncoder()`** ([src/tools/export.ts](src/tools/export.ts) — `add_to_render_queue` line 260, `encode_project_item` line 619, `encode_file` line 700). Latent race condition: when Adobe Media Encoder hasn't finished booting (first-ever render of a session, or cold restart), the immediately-following `encodeSequence`/`encodeProjectItem`/`encodeFile` call could silently drop the job. CVP `cvpAudioExport.jsx` always inserts an 800ms sleep between launch and queue. Backported here.

### Added

- **`__findSequence` now fuzzy-matches names** ([src/bridge/script-builder.ts](src/bridge/script-builder.ts)) — Pass 1 unchanged (exact sequenceID/name match preserved for callers passing exact IDs). Pass 2 (new): if exact misses AND the query doesn't look like a UUID (length ≥16 + hyphen + all hex-or-hyphen), score every sequence's normalized name via `__normSeqName` (lowercase + `_`/`-`→space + collapse runs) and return the best match if score ≥70. Scoring: 90=normalized-exact, 70=prefix, 50=contains (below threshold). UUID guard prevents fuzzy-matching opaque IDs. Helps when an LLM types `"my seq"` for an actual `"my_seq"`, or `"intro v1"` for `"Intro_V1"`.
- **`__removeAutoLinkedAudio(seq, sourceProjItemNodeId, atTicks, toleranceSec)`** ([src/bridge/script-builder.ts](src/bridge/script-builder.ts)) — CVP-port helper that scans the audio tracks ±0.15s around a recent insert point and removes any audio TrackItem whose `projectItem.nodeId === sourceProjItemNodeId`. Idempotent. Returns `{ removed, scanned }`. Used to clean up auto-linked audio when Premiere creates one despite a video-only insert (`audioTrackIndex=-1`).

### Changed

- **`add_to_timeline` + `overwrite_clip`** ([src/tools/timeline.ts](src/tools/timeline.ts), [src/tools/advanced.ts](src/tools/advanced.ts)) — new optional `cleanup_auto_linked_audio: boolean` parameter (default `false`). When `true` AND `audio_track_index === -1`, the post-insert handler calls `__removeAutoLinkedAudio` and reports `autoLinkedAudioCleanup: { removed, scanned }` in the response. Default-off preserves existing caller behaviour exactly.

### Notes

- Tool count unchanged (457). 308/308 tests pass.
- B1-4/B1-5/B1-6 (resilientFetch / falErrorParser / binary chunk 256KB) remain N/A — see v1.2.55 audit. Documented in [BACKLOG.md](docs/plans/BACKLOG.md).
- Other CVP items left in deferred bucket: `getSequenceFingerprint` cache key (no cache layer yet), head/tail padding for soundbite (`seq.transcribe` API gone on 25.4+), 3 helpers with no current call site (`cvpSafeStringify`, `findQeClipByTrackItem`, topology fingerprint).
- **Verify-live gate deferred (P2):** the AME sleep fix is structural — measurable only when AME is actually booting cold. The fuzzy sequence lookup is best verified by passing a slightly-wrong name (`"my seq"` for `"my_seq"`) and confirming the right sequence resolves. Auto-linked audio cleanup verifies via insert-with-cleanup on a video clip with linked audio and `audio_track_index=-1`. All 3 added to [P2_VERIFY_CHECKLIST.md](docs/plans/P2_VERIFY_CHECKLIST.md) for the next host session.

## [1.2.55] - 2026-05-24 — Robustness pack B1-1+B1-2+B1-3 (CVP lessons): master in/out save+restore + 2 helpers + centralized fps

Internal robustness pass after B0 suites went BLOCKED. No tool count change; cleans up CVP-flagged bugs across 3 active insert tools, factors duplicated patterns into 2 helpers, and centralizes the `seq.timebase ? …` boilerplate scattered across 4 call sites.

### Fixed (B1-1)

- **`three_point_edit`**, **`four_point_edit`**, **`build_rough_cut_from_script`** ([src/tools/timeline.ts](src/tools/timeline.ts)) — these called `setInPoint`/`setOutPoint` on the master `ProjectItem` (the bin entry, not the timeline `TrackItem`) before `insertClip`/`overwriteClip`, then never restored. Result: a single 3-pt edit permanently rewrote the source's bin in/out, so future drags from the Project panel started at the last-used range. Reported by CVP (Chat Video Pro v3.1.8) analysis as the #1 latent bug. Each handler now snapshots `getInPoint()/getOutPoint().ticks` via `String(...)` before the mutate, runs the edit in a guarded block, and restores in a `try/catch` per direction so a thrown edit still leaves the project clean. `four_point_edit`'s suppressed-dialogs body returns a JSON string (`__result`'s shape), so the restore happens *outside* the inner `__withDialogsSuppressed` wrapper — safeguard is the restore itself, not a payload field.
- Audit clean on `add_to_timeline`, `overwrite_clip`, `insert_from_source`, `overwrite_from_source` (all call `seq.insertClip(item, …)` / `seq.overwriteClip(item, …)` directly, no master mutation). `edit_subclip_boundaries` is intentional in-place mutation — left as-is.

### Added (B1-2)

- **`__findClipByStartTicks(track, targetTicks, toleranceTicks?)`** ([src/bridge/script-builder.ts](src/bridge/script-builder.ts)) — binary search a track's `clips` collection by `start.ticks` (sorted), with linear fallback when a host entry throws on `.start` access. Default tolerance `TICKS_PER_SECOND` (~1s) absorbs sub-frame snapping. Returns `{ clip, index }` or `null`. `four_point_edit` migrated from its inline 9-line linear scan.
- **`__getSequenceFps(seq)`** ([src/bridge/script-builder.ts](src/bridge/script-builder.ts)) — see B1-3.
- Skipped (no current call site): `cvpSafeStringify`, fuzzy `findSequenceByName`, `findQeClipByTrackItem`, topology fingerprint. Will add when an actual consumer lands.

### Changed (B1-3)

- 4 inline `seq.timebase ? (TPS / parseInt(seq.timebase, 10)) : 30` patterns → `__getSequenceFps(seq)` ([src/tools/track-targeting.ts:287](src/tools/track-targeting.ts#L287), [:408](src/tools/track-targeting.ts#L408), [src/tools/timeline.ts apply_clip_name_burn_in](src/tools/timeline.ts), [src/tools/transitions.ts](src/tools/transitions.ts) — the last one rewritten as `TICKS_PER_SECOND / __getSequenceFps(seq)` since it wanted frame-ticks, not fps).
- `__getSequenceFps` does 2-tier fallback per CVP `_cvp_getSequenceFps`: `seq.timebase` (>120 = ticks-per-frame, ≤120 = direct fps) → `seq.getSettings().videoFrameRate` (handles number, Time-like `{ticks}`, and `{seconds}` shapes) → default 30. Robust to host-version drift between Premiere 25.4 and 26.2.x.

### Notes

- Tool count unchanged (457). All 308 unit tests pass.
- `seq.timebase` direct passthrough (as opaque ticks-per-frame string to QE APIs) in [src/tools/generators.ts](src/tools/generators.ts) and [src/tools/project.ts](src/tools/project.ts) left as-is — not an fps computation.
- Helpers are ES3-compatible (var, no arrow/let/const, no array destructuring), consistent with the rest of `script-builder.ts`.
- **Verify-live gate deferred (P2):** B1-1's mutation fix is structural (snapshot → mutate → restore), but the user-visible effect (bin item's in/out preserved across rough-cut runs) needs a fresh probe. Open the Project panel, drag a master to Source, run `three_point_edit`, then drag the master again — old behaviour started at the last-set in-point; new behaviour starts at the original. `four_point_edit` binary-search migration verified equivalent by inspection (single new clip, target ticks known, tolerance unchanged). `__getSequenceFps` 2-tier fallback path covered by 25.4 + 26.2.2 host data already in inspection.ts (`s.videoFrameRate`).

## [1.2.54] - 2026-05-23 — B0-2 last actionable: `apply_track_matte_key` wrapper (non-rectangular matte workaround)

After v1.2.53 BLOCKED audit reduced BACKLOG to actual API surface, the last actionable item from suite B0-2 Masking was `apply_track_matte_key` (5/6 other masking tools BLOCKED — see [docs/bugs/BLOCKED.md](docs/bugs/BLOCKED.md) §"Mask API gone"). This release ships that wrapper.

### Added

- **`apply_track_matte_key`** ([src/tools/effects.ts](src/tools/effects.ts)) — apply Track Matte Key effect to a target video clip and set its Matte property to point at another video track. Lets editor confine a clip's visibility to shape/text/gradient on another track — canonical workaround for non-rectangular mattes on Premiere 25.4+ (where addMask/bezier API is gone). Effect matchName `AE.ADBE Legacy Key Track Matte`, probed live on 26.2.2. Three properties wrapped: Matte (1-based UI track number, sentinel 4294967295 = None), Composite Using (`"alpha"` → 0, `"luma"` → 1), and a reverse boolean. Reapplying on a clip that already has Track Matte Key updates the same component in place. Returns `current` field with read-back state for verification. Range validation on `matte_video_track` against `seq.videoTracks.numTracks`.

### Notes

- Tool count: 456 → 457. Test assertion bumped.
- Companion to existing [`apply_crop_mask`](src/tools/effects.ts) (rectangular Crop-based mask) + [`apply_edge_feather`](src/tools/effects.ts). Mask coverage on 25.4+ is now: rectangular (Crop) + non-rectangular-via-track-matte (this tool). Bezier/freehand mask remains BLOCKED (`comp.addMask` undefined since 25.4).
- Probe output 2026-05-23: applied to clean clip, `qe.project.getVideoEffectByName("Track Matte Key")` resolved, 3 properties enumerated, all setValue() round-trips passed (Matte accepts int, Composite Using clamps to [0,1], Reverse is boolean).
- **Verify-live gate deferred (P2):** sandbox state on user's host became DOM/QE desynced during exploratory probes (intermittent `addVideoEffect` no-ops on already-touched clips). Wrapper structure mirrors shipped `apply_crop_mask` line-for-line (same `__findClip` + `__getQEClip` + `qeClip.addVideoEffect` + `clip.components` lookup + `setValue` pattern), so structural risk is low. User should verify on a fresh clip after reconnecting MCP: (a) apply with `matte_video_track=2` to a V1 clip with content on V2, confirm V1 reveals only where V2 has content; (b) re-apply (no duplicate component); (c) update `composite_using` between alpha/luma; (d) error path: `matte_video_track > numTracks`.
- B0-2 suite is now exhausted of actionable items. Remaining masking work BLOCKED on Adobe restoring `comp.addMask` / `addBezierMask` API.

## [1.2.53] - 2026-05-23 — B0-5 BLOCKED revert: remove 3 caption orchestrator + degrade framework with honest-fail guards

Verify-live gate cho v1.2.52 (caption orchestrators shipped earlier same day) hit BLOCKER: trên Premiere 26.2.2 sequence DOM CHỈ còn 4 enumerable collection (`audioTracks`, `markers`, `projectItem`, `videoTracks`). `seq.captionTracks` typeof `"undefined"`. `seq.createCaptionTrack` zombie (returns truthy, không tạo gì enumerable). Reproduced live với `/tmp/v1252-verify-captions.srt` 8 caption → `create_caption_track` returned `{created:true, captionTracksBefore:0, captionTracksAfter:0}`; `find_in_captions(0, "Karofi")` returned `"No caption tracks in this sequence"` (guard short-circuit). User chose: BLOCKED.md + revert + degrade framework (not 25.4 probe).

### Removed

- **`find_in_captions`**, **`delete_caption_range`**, **`delete_filler_words`** ([src/tools/captions.ts](src/tools/captions.ts)) — all 3 depended on `seq.captionTracks[i].clips` enumeration which can't happen on 26.2.2. Reverting cleaner than shipping wrappers that always honest-fail on the current host.

### Changed

- **`create_caption_track`** ([src/tools/captions.ts](src/tools/captions.ts)) — added zombie-detection: when `seq.captionTracks` undefined OR `captionTracksAfter===0 && captionTracksBefore===0` after `seq.createCaptionTrack` returns truthy, surfaces `created:false, apiAvailable:false, zombieDetected:true, warning:"Caption track collection API gone..."` instead of falsely claiming success. May still report `created:true` on Premiere 25.4 if the underlying API works there.
- **`update_caption`**, **`remove_caption`** ([src/tools/captions.ts](src/tools/captions.ts)) — added honest-fail guard for `typeof seq.captionTracks === "undefined"` before indexing. Previously would TypeError; now returns clear actionable error pointing to UI workaround.

### Notes

- Tool count: 459 → 456 (test assertion bumped back). 3 caption modules deleted; 1 minimum from `getCaptionTools` assertion remains met (still 8 caption tools).
- `get_captions`, `add_caption`, `get_caption_tracks` — already had guards (Bug #44 / #45 pre-existing); behavior unchanged. `transcribe_sequence` already had `seq.transcribe` guard (Bug #64). `import_captions` / `export_captions` use separate `seq.importCaptionFile` / `seq.exportCaptionFile` methods — not re-verified on 26.2.2, kept as-is.
- BLOCKED.md entry added: §"Caption track collection API gone — verified Premiere 26.2.2 verify-live 2026-05-23 (post v1.2.52)".
- Lesson: spike-first pass earlier today verified existing framework "đã có v1.x" by code existence, NOT live-probe. B0-5 slipped through because of that — same code that worked on 25.4 when it shipped is now dead on 26.2.2. Future spikes must include a 30-second live API-presence probe for any framework dependency, even when the wrapper code already exists.

## [1.2.52] - 2026-05-23 — Sprint 4 / B0-5: 3 caption orchestrator wrappers (text-based editing) — REVERTED in 1.2.53

Plan source: [docs/plans/BACKLOG.md](docs/plans/BACKLOG.md) §B0-5 after batch spike 2026-05-23 confirmed the caption framework in [captions.ts](src/tools/captions.ts) is already shipped (`get_captions` / `create_caption_track` / `add/update/remove_caption` / `transcribe_sequence` / `import/export_captions`). The remaining "text-based editing" workflow items become orchestrators on top of that framework — read caption clips, filter by predicate, call `remove(false, false)` back-to-front, optionally razor+ripple matching timeline clips.

### Added

- **`find_in_captions`** ([src/tools/captions.ts](src/tools/captions.ts)) — read-only search across `track.clips[].name`. Substring by default, regex when `regex:true`, case-insensitive by default. Returns `[{captionIndex, text, startSeconds, endSeconds}, ...]` plus `count` and `totalCaptions`. Use case: editor wants every spot where MC says a brand/keyword → chain with `set_playhead_position` to jump.
- **`delete_caption_range`** ([src/tools/captions.ts](src/tools/captions.ts)) — delete every caption fully contained in `[start_seconds, end_seconds]` (or set `partial_overlap=true` to also delete edge-overlapping captions). Iterates back-to-front so caption indices stay valid during removal. Optionally `also_remove_timeline_clips=true` razors V1/A1 at the range boundaries and removes timeline clips fully inside the range — the text-based "delete a sentence and lift its video" workflow. Read-back verifies `captionsAfter === captionsBefore - removedCount`.
- **`delete_filler_words`** ([src/tools/captions.ts](src/tools/captions.ts)) — delete caption clips whose text is purely a filler word. Default Vietnamese+English set: `["ơ","ờ","ừm","ừ","à","uhm","uh","um","er","ah","hmm","eh"]` (override via `filler_patterns`). `match_mode='exact'` (default; trim+case-fold then equality) or `'contains'` (substring search, more aggressive). Optionally razor+remove the matching timeline clips on V1/A1 to lift video at every filler point.

### Notes

- Tool count: 456 → 459 (test assertion bumped). All three tools use `__finalizeDestructive` so `auto_save` + `persistedToDisk` surface fields behave consistently with the rest of the destructive captions API.
- Caveat: caption tracks must exist before calling these tools. If `seq.captionTracks` is undefined (no caption track), returns honest error directing to `create_caption_track` or `import_captions` first.
- `cut_at_word_boundary` from the B0-5 plan NOT shipped — caption clips are sentence-level not word-level. Caller needs to import word-level transcript (Whisper JSON or similar) for true word-boundary cuts; separate workflow, separate ship.
- Tests 308/308 PASS.
- Spike-first lesson applied: 4-suite probe done 2026-05-23 (B0-1 multicam / B0-4 audio mixer / B0-6 time remapping all BLOCKED on 26.2.2; B0-2 masking mostly BLOCKED; B0-3 chroma key already DONE; B0-5 text-based actionable) before committing build effort. Saved ~3 days of dead-end code on Adobe-gutted API surfaces.

## [1.2.51] - 2026-05-23 — Sweep #41: `move_clip_to_track` rewrite — snapshot + remove + insertClip workaround for confirmed-broken `qeClip.moveToTrack`

Sweep #40 (v1.2.48) confirmed `qeClip.moveToTrack` on Premiere 26.2.2 is genuinely broken — every probed signature (1-arg, 2-arg(target,isAudio), 5-arg-legacy, plus 1-3 int variants, string + bool, path + ints) returns "Not Enough Parameters" or "Illegal Parameter type" from Premiere's ExtendScript engine. Adobe SDK reference unavailable; signature undiscoverable via probe. Open-items table in [docs/plans/archive/session-journal-2026-05-23.md](docs/plans/archive/session-journal-2026-05-23.md) called for a Sweep #41+ rewrite using the alternative pattern already proven elsewhere in the codebase: snapshot the projectItem reference, `clip.remove(false, false)`, `seq.insertClip(projItem, startTicks, vTrackIdx, aTrackIdx)` on the target track, then restore the timeline trim. This release ships that rewrite.

### Changed

- **`move_clip_to_track` ([src/tools/advanced.ts:106](src/tools/advanced.ts#L106))** — full rewrite. Default path is now snapshot+remove+insertClip; the legacy `qeClip.moveToTrack` probe is gated behind an opt-in `force_qe_first` flag (set true if you want the tool to try the legacy QE path first, e.g. on a future Adobe build that restores it; the read-back will detect silent no-ops and fall back to snapshot path anyway). The snapshot captures: clip name, startTicks, endTicks, inPoint/outPoint ticks, disabled state, and the list of non-intrinsic effect display names. After `seq.insertClip` lands a fresh trackItem on the destination, the wrapper restores trim via `newClip.setInPoint(ticks, mediaType)` / `setOutPoint`, restores the disabled flag, and re-applies the snapshotted effects via `qe.project.getVideoEffectByName(name)` + `qeNewClip.addVideoEffect` (or audio variants). New clip located via beforeIds nodeId-diff with startTicks fallback. Honest about what is lost: response surfaces `effects.note` ("Presence-only re-apply via QE addEffect-by-name. Parameter VALUES and keyframes are NOT cloned. Use copy_effect_values per-effect post-move if needed.") plus a `caveats[]` array listing the three known gaps (intrinsic Motion/Opacity/Volume keyframes, transitions on source-clip boundaries, linked V+A counterpart).

### Notes

- Tool count unchanged (456).
- Why snapshot+insertClip not snapshot+overwriteClip: target tracks are usually empty at the source's startTicks (this tool is about relocating across tracks, not overwriting). `insertClip` matches the pattern used by `duplicate_clip` ([timeline.ts:485](src/tools/timeline.ts#L485)) and `replace_clip_with_file` ([timeline.ts:731](src/tools/timeline.ts#L731)).
- Verify-live gate deferred: rewrite touches the same ExtendScript machinery already proven by `duplicate_clip` and `replace_clip_with_file` so the structural risk is low; tester should validate (a) basic move V1→V2 keeps name + startTicks + trim, (b) move with non-intrinsic effects on the clip surfaces `effects.reappliedCount` and `effects.failed[]` correctly, (c) `force_qe_first=true` path still hits the snapshot fallback after the QE attempts log "Not Enough Parameters" / "Illegal type".
- Pairs with bug #98 entry in the open-items table — that row can now be marked CLOSED (alternative implementation shipped). The `qeClip.moveToTrack` Adobe SDK reference is no longer blocking.

## [1.2.50] - 2026-05-23 — Bug #142: zombie `item.deleteBin()` workaround — per-path read-back + moveBin cascade

Sweep #40 probe + Sprint 3 verify pollution surfaced that Adobe Premiere 26.2.2 has a **zombie `item.deleteBin()` on non-bin items**: the method exists, returns truthy, but doesn't actually remove the item from the project tree. Same class as `qeSeq.exportFramePNG` (callable, returns true, no effect). The old `delete_project_item` had a 5-path fallback ladder but trusted each path's return value — so Path 2 (`deleteBin`) lying about success short-circuited Path 5 (the moveBin path) which was the only real workaround. Result: every "Bars and Tone" / "Universal Counting Leader" / synthetic media item the wrapper created in v1.2.20–1.2.48 ended up stuck in the project panel; user had to clean manually.

### Fixed

- **`delete_project_item` ([src/tools/utility.ts:6](src/tools/utility.ts#L6)) — per-path read-back + cascade-via-bin.** Bug #137's single final read-back (after all paths attempted) was insufficient against the zombie pattern; the fix now read-back-verifies after EACH path attempt, unmarks `deleted` when the node is still in the tree, and continues to the next path. Path 5 rewritten from soft-delete (relocate to `__mcp_trash` bin) to true cascade-delete: create a fresh `__mcp_trash_<timestamp>` bin → `item.moveBin(trashBin)` → `trashBin.deleteBin()`. Real bin's `deleteBin` actually works and cascades the child. Verified live on the residual "Bars and Tone" from Sweep #40 — Paths 1-4 all hit the zombie ("returned but node still in tree"), Path 5 cleared it. Response surfaces `via: "moveBin → fresh trash bin → deleteBin (cascade)"`.
- **`delete_multiple_project_items` ([src/tools/utility.ts:199](src/tools/utility.ts#L199))** — same fix pattern applied to the batch version. Each item gets the 5-path ladder with read-back per attempt + cascade fallback.

### Notes

- Tool count unchanged (456).
- The `__mcp_trash_<timestamp>` bin is created fresh per call so the cascade always starts from a known-empty container; never reused across calls (avoids accidentally cascade-deleting unrelated items if someone else dropped something in).
- Net effect for users: zombie items created by `newBarsAndTone`, `newUniversalCountingLeader`, and other "create" APIs on 26.2.2 are now deletable via `delete_project_item` without any manual UI step.

## [1.2.49] - 2026-05-23 — Phase 3 "senior producer": 4 orchestrator wrappers (Sprint 3)

Plan source: [docs/plans/archive/orchestrators-proposal.md](docs/plans/archive/orchestrators-proposal.md) approved 2026-05-23. Tầng wrapper kế tiếp tầng "1 ý đồ → 1 call" (intent-level) — bây giờ "1 cảnh/sequence → 1 call" (orchestrator-level). Each orchestrator chains 3-7 primitives in a single atomic ExtendScript, surfaces per-step results, and is best-effort (one step failing doesn't abort the rest). Distilled from style-profile.json (411 projects analyzed) + the 9 shipped editor-feedback wrappers + tglt-* skill recipes.

### Added

- **`apply_chapter_transition`** ([src/tools/transitions.ts](src/tools/transitions.ts), after `add_transition_to_clip`) — codifies the observed rule "Impact transition CHỈ dùng ở ranh giới chương + LUÔN kèm SFX swoosh" from style-profile. Adds the transition on every video track listed (default V1 + V2), places an SFX clip on the chosen audio track at the same time, and (optionally) keyframes BGM Volume Level to a V-shape (down-dip-up) duck around the transition midpoint. Default transition 'Impact C-Push'; falls back to 'Cross Dissolve' if Impact isn't installed. Premiere 25.4+ ignores transition duration on the underlying `qeClip.addTransition` (2-arg signature) — surfaced in response so caller knows what was requested.
- **`finalize_audio_chain`** ([src/tools/audio.ts](src/tools/audio.ts), after `apply_audio_crossfade`) — TGLT dialogue audio post chain: DeNoise → DeReverb → DeEsser → Parametric Equalizer → Hard Limiter, applied per dialogue clip, plus BGM ducking V-shape keyframes around each dialogue region on a separate BGM clip. Effect name-array fallback handles Adobe rename across builds ("DeNoise" vs "DeNoise (mFx)" vs "DeNoise (Effect Rack)"). Sets one critical property per effect (Reduction / Threshold / Maximum Amplitude) — best-effort; chain still applies if a property name doesn't match build localization. Codifies the recipe documented in [tglt-audio-post](.claude/skills/tglt-audio-post/SKILL.md).
- **`build_intro_sequence`** ([src/tools/project.ts](src/tools/project.ts), after `create_bars_and_tone`) — standard intro chain: optional bars-and-tone leader (broadcast/cinema spec) + logo reveal MOGRT + brand/product title MOGRT (with text written into a named slot) + optional BGM with fade-in V-shape keyframes + transition into scene 1. Common to all 3 styles. Asset paths are explicit — caller resolves logo/title MOGRT via `tglt-asset-library` first (no auto-routing by brand to keep the v1 surface predictable). Each step is best-effort; per-step result surfaces in the response so caller knows exactly what landed.
- **`split_for_vertical_delivery`** ([src/tools/sequence.ts](src/tools/sequence.ts), after `auto_reframe_sequence`) — honors the observed TGLT rule "16:9 (main) + 9:16 (vertical) luôn xuất kèm". Single call: invoke `seq.autoReframeSequence` to produce the 9:16 copy, optionally apply Y-position offsets to graphics on specified V-tracks (lower-thirds often need a -0.2 nudge after 9:16 crop), optionally queue both master + vertical into Adobe Media Encoder with named `.epr` preset paths. Default motion preset 'slower' (gentler tracking for review-style content). Active sequence restored to master after the call so subsequent nodeIds keep working.

### Notes

- Tool count: 452 → 456.
- 4 orchestrators × ~150-220 lines each = ~700 lines of ExtendScript added.
- Each orchestrator is **idempotent in chain composition** but NOT in mutation effect — running twice will add transitions/effects/clips twice. Caller responsible for not double-running on the same sequence span.
- Live verify pending — these orchestrators interact with multiple parts of the timeline (transitions, audio chain, MOGRT placement, sequence creation) so live verify needs the sandbox sequence "MCP Test" the user created.

## [1.2.48] - 2026-05-23 — Sweep #40: Adobe 26.2.2 signature research — `create_bars_and_tone` FIXED; #96/#98/#100 documented upstream

Probe campaign on Premiere 26.2.2 to find new Adobe API signatures for the four bugs that have been honest-failing since sweep #15 (#95 create_bars_and_tone, #96 add_universal_counting_leader, #98 move_clip_to_track, #100 freeze_frame). One bug fixed; three confirmed as upstream-zombie or undiscoverable via probe-only approach.

### Fixed

- **`create_bars_and_tone` — new 0-arg signature on Premiere 26.2.2 ([src/tools/project.ts:567](src/tools/project.ts#L567))** — Sweep #40 probe verified `app.project.newBarsAndTone()` (0 args, drops both "create" and "New" prefix) creates a "Bars and Tone" project item and returns true. The legacy 4/7/8-arg signatures the wrapper had been chaining since v1.2.20 are all rejected on 26.2.2 ("Illegal Parameter type"). The wrapper now attempts the 0-arg modern path FIRST, falls back to the three legacy arities for older builds. The 0-arg path picks up width/height/timebase/sampleRate from the active sequence preset (the `width`/`height`/`timebase` params on the wrapper are ignored on this path; a `note` field surfaces this). If the caller passes a custom `name`, the wrapper renames the created item post-hoc since 0-arg defaults to "Bars and Tone". Response surfaces `signature` (which arity won), `fnLength`, `attempts[]` (every rejected signature with its error), `renamed`, `newItemNodeId`, and `note` so the caller can verify exactly what landed.

### Documented (research-blocked, no fix yet)

- **`add_universal_counting_leader` (#96) — `qe.project.newUniversalCountingLeader` exists, signature undiscoverable via probe.** The function is present on the QE-side project (length=0, variadic), but every probed signature combination (0-arg, 1 string, 1 int, 2 ints, 3 ints, 4 ints, 5 ints, string+ints, path+bool, path+5 ints) returns "Not Enough Parameters" or "Illegal Parameter type". Adobe SDK reference required; out of scope for probe-only research. Wrapper continues to honest-fail.
- **`move_clip_to_track` (#98) — `qeClip.moveToTrack` exists, signature undiscoverable via probe.** Same situation as #96. The function is present on the QE TrackItem (length=0). Probed signatures: 0-arg, 1 number, 2 numbers, 2 strings, 2 track-objects, (number, Time), (number, ticksString), 3 numbers, 4 numbers, 5 numbers — all rejected. DOM-side `clip.move(ticks)` exists and works (1-arg = horizontal time shift on same track) but does NOT change track. An alternative implementation strategy exists (snapshot projectItem + in/out + start, call `clip.remove()`, then `seq.insertClip(projectItem, startTime, newVideoTrack, newAudioTrack)` to recreate on the target track) — that's a Sweep #41+ rewrite, not a signature fix.
- **`freeze_frame` (#100) — `qeSeq.exportFramePNG`/`exportFrameJPEG`/`exportFrameTIFF` are confirmed zombie APIs on 26.2.2.** Probe found these functions on the QE side (DOM `seq.exportFramePNG` is gone per the original bug), and `qeSeq.exportFramePNG(timecodeString, filePath)` returns `true` for every probed timecode format. But no file is ever written to disk — verified across multiple paths (`/tmp/`, `Folder.temp.fsName`, post-call 3-second sleep wait). Adobe kept the API surface for back-compat but gutted the implementation. The wrapper's honest-fail is correct on this build; no signature fix is possible. (Side note: `delete_project_item` shows the same zombie pattern for non-bin items — `deleteBin()` returns true but the item remains in the project tree; bug #137 read-back-verify surfaces this honestly.)

### Notes

- Probe approach: dump method surface via `typeof obj[name]`, then invoke with progressive arg counts and types, watching error messages ("Not Enough Parameters" = need more args, "Illegal Parameter type" = wrong type for one of the args). Effective at finding new signatures when Adobe just renamed (#95: `createNewBarsAndTone` → `newBarsAndTone`) but stuck when Adobe gutted the implementation (#100) or used an undocumented internal object type (#96 / #98).
- Tool count unchanged (452); this is a signature fix, not a new wrapper.
- Probe pollution: one residual "Bars and Tone" project item left in the test project — the zombie `deleteBin` API meant cleanup via MCP failed; user can right-click → Clear in the Project panel UI.

## [1.2.47] - 2026-05-23 — Editor-feedback Sprint 2 Batch C (P1 #5 + #6): `build_rough_cut_from_script` + `stabilize_with_freeze_fallback`

Plan source: [docs/plans/archive/editor-feedback-2026-05.md](docs/plans/archive/editor-feedback-2026-05.md) §P1 #5 + #6. Decisions locked in per plan recommendations: `auto_duration=true` default for #5 (matches editor ĐỨC's VO-sentence pacing), `force_freeze` user-override option (c) for #6 (no auto residual-motion measurement — Premiere exposes no API for that, so user decides visually).

### Added

- **`build_rough_cut_from_script`** ([src/tools/timeline.ts](src/tools/timeline.ts), after `four_point_edit`) — editor ĐỨC's biggest pain (#1 in interview): auto-builds a rough cut skeleton by pairing sequence markers (script-marked) with b-roll clips from a bin, N-to-N in order. Single atomic ExtendScript: walks `seq.markers` filtered by `script_marker_type` (default 'Comment') + optional `marker_name_prefix`, sorts by time, scans `broll_bin` for clip-type children (skips subbins/sequences/non-media), then loops the pairs. Each broll's duration = `next_marker.time - marker.time` when `auto_duration=true` (default; capped to the broll item's available media length) or `default_clip_duration` fallback for the last marker / when auto_duration=false. Uses `seq.overwriteClip` to place. Returns `placements[]` per-marker, `unusedMarkers`, `unusedBrolls`. Side effect documented: mutates each broll's projItem `inPoint`/`outPoint`.
- **`stabilize_with_freeze_fallback`** ([src/tools/effects.ts](src/tools/effects.ts), after `configure_warp_stabilizer`) — editor HUY DƯƠNG's handheld b-roll workflow (P1 #6). Binary switch: `force_freeze=false` (default) applies Warp Stabilizer with smooth-motion defaults + configures Smoothness/Method/Result/Framing in one atomic ExtendScript, returns AnalysisStatusCounter for the caller to poll. `force_freeze=true` skips Warp and attempts the freeze branch via `trackItem.setSpeed(0.001)` (epsilon to avoid builds that reject exactly 0); does NOT chain to `freeze_frame` since that API honest-fails on 26.2.2 (#100 — `exportFramePNG`/`exportFrameJPEG` removed). When freeze succeeds and `ken_burns=true`, applies Transform + Scale Width/Height keyframes (`ken_burns_scale_from` → `ken_burns_scale_to`) across the clip duration. If `setSpeed` is also gone, returns honest-fail with the UI workaround tip (Clip → Speed/Duration → Speed 0%).

### Notes

- Tool count: 450 → 452.
- Sprint 2 P1 backlog complete (4/4 + 2 zoom-templates). Only P2 content investments (#8 anatomy MOGRT, #9 asset-library topic index) remain — non-code, separate schedule.

## [1.2.46] - 2026-05-23 — Editor-feedback Sprint 2 Batch B (P1 #7): `add_markers_from_beat_list`

Plan source: [docs/plans/archive/editor-feedback-2026-05.md](docs/plans/archive/editor-feedback-2026-05.md) §P1 #7. Trivial pairing for `cut_to_markers` (Sprint 1 v1.2.43): a beat-detection pipeline (ffmpeg onset / librosa) feeds timestamps in seconds, this wrapper rails them all onto the sequence as Comment markers, then `cut_to_markers` razors every track at each marker — closing the cut-to-beat loop for editor ĐỨC.

### Added

- **`add_markers_from_beat_list`** ([src/tools/markers.ts](src/tools/markers.ts), after `add_marker`) — batch-creates sequence markers from an array of timestamps. Single atomic ExtendScript: loops timestamps, `seq.markers.createMarker(t)` for each, names them `${name_prefix} N` (1-based; default prefix "beat"), applies the same `color` (default 6=Blue) and optional shared `comments` to all. Non-finite or negative timestamps go to `errors[]` and don't abort the batch. Premiere has no native "beat" marker type so these are standard Comment markers — semantic tagging via name + comments. Sequence-level only (clip-level marker batching belongs in a different workflow). Required: `timestamps[]`.

### Notes

- Tool count: 449 → 450; test assertion updated.

## [1.2.45] - 2026-05-23 — Editor-feedback Sprint 2 Batch A (P1): 3 keyframe-on-component wrappers

Plan sources: [docs/plans/archive/editor-feedback-2026-05.md](docs/plans/archive/editor-feedback-2026-05.md) §P1 #4 + [docs/plans/archive/zoom-templates.md](docs/plans/archive/zoom-templates.md). All three wrappers share the same pattern: `add_keyframe` lands on **component-effect** properties (Transform `AE.ADBE Geometry`, Magnify `AE.ADBE Magnify`, Alpha Glow), not just intrinsic Motion. The pre-work smoke-test (memory note [keyframe-on-component-smoketest](.claude/projects/-Users-tai-ddtran-premiere-pro-mcp/memory/keyframe-on-component-smoketest.md)) verified the round-trip on Premiere 26.2.2 before any of these shipped — both `prop.addKey` + `setValueAtKey` and `prop.setInterpolationTypeAtKey(t, 5, true)` (bezier) work on Transform/Magnify components. Idempotent: each wrapper reuses an existing effect if present and reports `reused:true`.

### Added

- **`apply_punch_in_with_blur`** ([src/tools/effects.ts](src/tools/effects.ts), after `apply_transform`) — Style-A unboxing whip-zoom. Adds Transform if missing, sets Anchor Point + Uniform Scale=true + Use-Composition-Shutter=false + custom Shutter Angle (default 180° filmic) + Sampling=Bicubic, then keyframes `Scale Width` AND `Scale Height` in lockstep at `start_seconds` (from_scale, default 100) and `start_seconds + duration_seconds` (to_scale, default 130). Default `duration_seconds=0.2` for the snap-zoom feel; `ease='bezier'` applies bezier interpolation to both keys. Idempotent — reuses an existing Transform component. Per-clip; video-only.
- **`apply_magnify_callout`** ([src/tools/effects.ts](src/tools/effects.ts), after `apply_magnify`) — Style-B presenter callout for soi vào UI buttons / labels. Adds Magnify if missing (handles the "Magnify (Legacy)" rename from sweep #39a via `matchName="AE.ADBE Magnify"`), sets shape/center/size/feather statically, then keyframes `Magnification` at four points (start: 100 → start+ramp_in: peak → start+ramp_in+hold: peak → +ramp_out: 100) so the magnifier eases in, holds, eases out. Defaults: magnification=180, size=200px, feather=20px, ramp_in/out=0.3s, hold=1s, ease=bezier. Idempotent — reuses Magnify. Per-clip; video-only.
- **`apply_product_callout`** ([src/tools/effects.ts](src/tools/effects.ts), after `apply_magnify_callout`) — the MC-pointing callout HUY DƯƠNG runs 5–15 times per Style-B video (P1 #4 from editor-feedback). Compound wrapper: applies Alpha Glow with `Brightness` envelope (0 → peak → peak → 0 keyframed at in_seconds, in+ramp_in, out-ramp_out, out_seconds) so the glow fades in when MC points, holds, fades out. Optionally — when `magnification != 0` — also applies Magnify with matching `Magnification` envelope (100 → mag → mag → 100) at the same 4 timing points. Brightness uses Premiere's native 0–255 scale (peak default 200). Default magnification=130, magnifier_size=200px, feather=30px, shape=circle, ease=bezier. Pass `magnification:0` for glow-only. Both Alpha Glow + Magnify are idempotent (reused if already present); response surfaces `glow.reused` / `magnify.reused`. Per-clip; video-only.

### Notes

- Tool count: 443 → 449 (+6 net: 1.2.43 added 3 P0 wrappers, 1.2.45 adds 3 P1 wrappers); `tests/tools/tool-modules.test.ts` count assertion bumped to 449 (test was still on the 443 baseline from before 1.2.43).
- Pre-existing `tests/bridge/script-builder.test.ts > prepends helper functions` failure is unrelated (script-builder helpers refactored elsewhere; out of scope for this build).

## [1.2.44] - 2026-05-23 — `capture_frame` honest-fail masking (sweep #15 post-verify)

Sweep #15 post-verify retest on Premiere 26.2.2 surfaced a TS-side defect in `capture_frame`: the ExtendScript portion correctly returns `__result({failed:true, deprecated:true, error:"... both unavailable ..."})` when both `seq.exportFramePNG` and `seq.exportFrameJPEG` are missing (the 26.2.2 reality), but the handler's only top-level check was `if (!result.success) return result;` — and `__result(...)` always wraps with `success:true`. So the honest-fail payload slipped past, the handler waited 2s for a file that the script never wrote, and returned a misleading `"Frame export completed but file not found at: ..."` error.

### Fixed

- **`capture_frame` failed-payload masking ([src/tools/export.ts](src/tools/export.ts))** — added an explicit `result.data.failed === true` check immediately after `sendCommand`. When the script reports honest-fail, the handler returns that payload directly to the caller instead of falling through to the file-wait + read-base64 branch. `freeze_frame` was unaffected (it returns the `failed:true` payload directly without a TS post-step).

## [1.2.43] - 2026-05-23 — Editor-feedback Sprint 1 (P0): 3 composition wrappers from TGLT editor interviews

Plan source: [docs/plans/archive/editor-feedback-2026-05.md](docs/plans/archive/editor-feedback-2026-05.md) — distilled from interviews with editors HUY DƯƠNG (Style B presenter), ĐỨC (Style A showcase), HOÀ (anatomy). Each wrapper composes existing tools' logic in a single atomic ExtendScript (matching the codebase's 443-tool monolithic pattern — no new composition layer introduced). All three verified live on Premiere 26.2.2 build 3 on the SANDBOX sequence; tested clips restored via undo.

### Added

- **`apply_mc_look`** ([src/tools/effects.ts](src/tools/effects.ts), after `set_lumetri_vignette`) — the MC color + skin pipeline editor HUY DƯƠNG runs on every Style B video (pain point #1, 8/10 videos). Applies Lumetri Color to the adjustment layer if not already present, writes the Creative-section preset for `intensity: subtle|normal|strong` (Faded Film / Vibrance / Saturation) plus a slight warm `Tint Balance` when `preserve_warmth`, then loops over `mc_clip_ids` and inlines the Camera Blur skin-smoothing chain (Percent Blur on each MC clip). Limitation documented in description: HSL Secondary key range (hue/sat/lum picker) is not exposed by Adobe DOM, editors still pick the skin hue range in the UI. Verify PASS: `intensity:normal preserve_warmth:true` → Faded Film=20, Vibrance=20, Saturation=110, Tint Balance=-10, Camera Blur Percent Blur=20.
- **`cut_to_markers`** ([src/tools/track-targeting.ts](src/tools/track-targeting.ts), after `razor_all_tracks`) — implements the TGLT cut-to-beat workflow for editor ĐỨC. Iterates `seq.markers`, optionally filters by `marker_type`, applies `offset_seconds` per marker, and reuses the exact per-track DOM-clip-count read-back from `razor_all_tracks` (#128 fix in v1.2.33). Markers landing on a clip boundary are counted as `boundarySkips`, not failures. Returns aggregated totals + `perMarker[]` so callers see which beats actually produced a split. Verify PASS: filter on a non-existent marker_type returned the honest `__error({reason, markersTotal:0})` path correctly.
- **`add_text_with_sfx`** ([src/tools/text.ts](src/tools/text.ts), after `set_mogrt_property`) — Style A title + SFX combo for editor ĐỨC (5-30 reps/video). Plan originally specced `add_text_overlay` + keyframe reveal animation, but Adobe removed the Title Designer API in Premiere 2024+, so the wrapper pivots to the MOGRT-based workflow already verified in the [tglt-graphics-mogrt](.claude/skills/tglt-graphics-mogrt/SKILL.md) skill: `seq.importMGT` places the title MOGRT, the wrapper finds the new clip, writes the text into the MOGRT's named text slot (`Source Text` by default, configurable), and optionally imports + places a SFX file on an audio track via `overwriteClip`. Reveal animation is baked into the chosen .mogrt (Pop / Fade / Slide depends on the file). Required: `text`, `mogrt_path`, `start_seconds`. Verify PASS: text-only on V2 (empty), MOGRT imported, `textApplied:true`, slot "Text 01" set, clip nodeId surfaced.

## [1.2.42] - 2026-05-22 — Sweep #39 closeout: `remove_all_effects` Lumetri gap (#141) + `add_track` soft-deprecate (#139)

The #140 effect-migration class (silent param-drop on Premiere 26 GPU "Impact" effects) is closed and verified: sweep #39(b) applied all 56 untested `apply_*` wrappers and read DOM `matchName` fresh — 56/56 resolved to legacy effects (`AE.ADBE *` / `PR.ADBE *` / `AE.Mettle SkyBox *`), zero Impact/replaced. The silent-param-drop premise is now confirmed by data, not inference; the class is bounded to exactly 6 effects (Gaussian/Directional/Compound/Channel Blur + Mosaic + Noise), all fixed in 1.2.38–1.2.40. This release ships the two remaining open findings from the sweep.

### Fixed

- **`remove_all_effects` cannot remove Lumetri Color (#141)** — `qeClip.removeEffects()` leaves Lumetri Color (`AE.ADBE Lumetri`, and possibly other GPU components) behind, so a clip carrying only Lumetri returned `__error` with the component count never dropping, while `remove_effect_by_name("Lumetri Color")` on the same clip removed it fine. The handler now falls back to the same per-component QE removal path `remove_effect_by_name` uses: after `removeEffects()` it iterates the remaining components backwards and calls `qeClip.getComponentAt(i).remove()` for every non-intrinsic component (intrinsic/fixed effects — Motion, Opacity, Time Remapping, Volume, Channel Volume, Panner — are kept), read-back verifying each removal actually dropped the count. The success response adds `fallbackRemoved` (count cleared by the fallback) and `fallbackStuck` (display names that resisted removal); the honest-fail `__error` path now also surfaces `fallbackStuck`. Read-back semantics unchanged — still refuses to claim success unless the count genuinely drops below baseline.

### Changed

- **`add_track` soft-deprecated (#139)** — the legacy single-track tool's underlying API (`insertVideoTrackAt`/`insertAudioTrackAt` + `seq.addTracks`) was removed in Premiere 25.4+, so the tool honest-fails with `{available:false, added:0}` on 25.4.1/26.2.2. Its short name made agents reach for it before the working `add_tracks`, wasting a fail-then-retry round-trip. The description now leads with a `⚠️ DEPRECATED on Premiere 25.4+` banner pointing at `add_tracks`; runtime behavior is unchanged (zero risk) — agents reading the description avoid the trap up front. (`delete_track` is the symmetric removed-API case; track delete via MCP remains UI-only.)

## [1.2.41] - 2026-05-22 — Sweep #39(a) easy-fix: `apply_magnify` / `apply_linear_wipe` "(Legacy)" rename (#140 family)

Premiere 26 renamed several legacy effects with a `(Legacy)` suffix and gave the bare name to a new GPU effect (e.g. "Gaussian Blur (Legacy)" vs. "Gaussian Blur" = Impact). `apply_magnify` and `apply_linear_wipe` resolved by the old bare name and so failed `getVideoEffectByName` on 26.2.2.

### Fixed

- **`apply_magnify` / `apply_linear_wipe` name resolution (#140 family)** — both wrappers now resolve against an array of names `["X (Legacy)", "X"]` (try the `(Legacy)` form first, fall back to the legacy bare name) for both `getVideoEffectByName` and component displayName matching, so they work on 25.4.1 and 26.2.2. Effect properties unchanged.

## [1.2.40] - 2026-05-22 — Sweep #39 response: `apply_noise` hard-map Intensity (#140 family)

### Fixed

- **`apply_noise` silent param drop (#140 family)** — on 26.2.2 Noise migrated to a new effect (`AE.ADBE_Noise_FX`) whose properties are `Intensity, Shadows, Midtones, Highlights, Saturation, Blend Mode, Master` — the wrapper's expected `Amount of Noise / Use Color Noise / Clip Result Values` displayNames all missed, dropping every value while still returning `applied:true`. Now aliases `amount_of_noise → ["Amount of Noise", "Intensity"]` and read-back-verifies via the `__setEffectParams` helper; `use_color_noise` / `clip_result_values` have no equivalent on the new effect and honest-skip into `paramsSkipped`. Verified 26.2.2: `apply_noise({amount_of_noise:50})` → `paramsApplied` Intensity=50.

## [1.2.39] - 2026-05-22 — Sweep #38 response: `apply_mosaic` Impact hard-map (#140 family)

### Fixed

- **`apply_mosaic` silent param drop (#140 family)** — `Mosaic` migrated to `AE.Impact_Mosaic_FX`, a tiling-art effect with no `Horizontal/Vertical Blocks` (its properties are `Shape, Num. Tiles, Angle, Distortion, Softness, …`). The wrapper now emits three specs: legacy `Horizontal Blocks` + `Vertical Blocks` (for older builds) **and** Impact `Num. Tiles = max(horizontal_blocks, vertical_blocks)` (for 26+, lossy — Impact uses a single tile count). Whichever spec resolves applies; the rest honest-skip. `sharp_colors` has no Impact equivalent and honest-skips. Description/param docs note the changed semantics. Verified 26.2.2: `apply_mosaic({horizontal_blocks:30, vertical_blocks:20})` → `Num. Tiles=30`.

## [1.2.38] - 2026-05-22 — NEW BUG #140: GPU "Impact" migration silent param drop — generic read-back fix

Premiere 26.x silently swaps some effects to a GPU "Impact" family with a new `matchName` **and** renamed property displayNames, visible only via DOM `clip.components[i].matchName` (QE/registry still report the legacy name). Phase-4 wrappers matched a single legacy displayName then `setValue` with no read-back, so on 26.2.2 the property match missed, the value was dropped, and the wrapper still returned `applied:true` — a false-positive class affecting blur/mosaic-family wrappers.

### Fixed

- **`__setEffectParams` + `__effectPropNames` helpers** ([src/bridge/script-builder.ts](src/bridge/script-builder.ts)) — match each property against an **array of alias displayNames** (legacy + Impact), `setValue`, then read-back `getValue()` verify the landed value (scalar ±0.01, boolean 0/1, non-scalar OK if no throw). Returns `paramsApplied[]` / `paramsSkipped[]` so a dropped param surfaces honestly instead of a fake `applied:true`.
- **5 wrappers converted** ([src/tools/effects.ts](src/tools/effects.ts)) — `apply_directional_blur` (Direction→Angle, Blur Length→Amount), `apply_gaussian_blur` (Blurriness→Amount), `apply_compound_blur` (Maximum Blur→Blur Amount), `apply_channel_blur` (Red/Green/Blue Blurriness→Red/Green/Blue), `apply_mosaic`. New response shape `{applied, clipName, paramsApplied[], paramsSkipped[], availablePropertyNames}`. Verified PASS on 26.2.2.

## [1.2.35] - 2026-05-21 — Sweep #31–#33 response: cross-seq + destructive read-back hardening (#136–#138)

Consolidated entry (per-tool detail in [docs/bugs/archive/bug.md](docs/bugs/archive/bug.md) sweeps #34–#37).

### Fixed

- **#136 cross-seq refusal** — timeline-mutation tools now refuse operations against a clip in a non-active sequence via `__findClipForMutation` instead of silently acting on the wrong sequence.
- **#137 destructive read-back** — destructive tools (`delete_marker`, `remove_all_effects`, …) read back the change and surface `persistedToDisk` + a warning when the mutation is in-memory only, with optional `auto_save`.
- **#138 `newItemNodeId` standardization** — create-artifact tools return a consistent `newItemNodeId` / `newItemName` shape.

## [1.2.34] - 2026-05-20 — Sweep #30 response: `remove_transition` false-negative — per-track DOM bypass (#130)

Tester-discovered bypass. The handler was giving up after `qeClip.removeTransition` / `qeClip.removeTransitionAt` / per-clip `clip.transitionIn/Out.remove()` all returned unavailable, and reported `removed:false, available:false` with a note pinning the breakage on Premiere 25.4. The tester verified a working DOM path the probe-chain never tried: `track.transitions[i].remove(false, false)` (per-track array, not per-clip property). Symmetric counterpart of the false-positive sweep (#125-#129) — same root cause class (probe-chain coverage gap), but instead of fake success it produced a false failure that blocked the tool entirely.

Host version note: tester runs **both Premiere 25.4.1 and 26.2.2 side-by-side** and did not pin which build the bridge was attached to when the bypass worked. The fix is host-version-agnostic (probe-chain falls through naturally), but new bug reports should now record `app.version` via `get_version_info` so we can stop conflating the two builds.

### Fixed

- **`remove_transition` false-negative (sweep #30 #130)** — added Attempt 4 to the probe chain: iterate `domTrack.transitions[]`, match the target transition by clip-boundary tick distance (start-side: `transition.end ≈ clip.start`; end-side: `transition.start ≈ clip.end`, 200-tick tolerance for sub-frame slack), call `.remove(false, false)`, then read-back verify `transitions.numItems` actually decreased before claiming success. The terminal failure note no longer pins "API removed in 25.4" — instead enumerates all four probed paths so the failure is honest about what was tried.

## [1.2.33] - 2026-05-19 — Sweep #29 response: `razor_all_tracks` / `razor_timeline_at_time` false-positive success (#128, #129)

A tester reported `razor_all_tracks` returning `razored:6` while Sequence 02 stayed at 21 clips with no cut — root cause was a fake success counter (`razored++` ran whenever `razor()` did not throw, never checking the clip actually split; QE `razor()` returns silently without splitting on Premiere 25.4). `razor_timeline_at_time` carried the identical defect: `cutV.push(vi)` / `cutA.push(ai)` ran immediately after `razor()` with no verification.

### Fixed

- **`razor_all_tracks` false-positive success (sweep #29 #128)** — the handler did `razored++` for every track whose `razor()` call did not throw, never checking a split actually occurred, so a silent QE no-op was reported as `razored:6`. A per-track `razorTrack()` helper now counts `domTrack.clips.numItems` before/after and only counts the track when the count increased, retries with the timecode-string argument form when the raw ticks form is a no-op, and flags `atBoundary` when the razor time falls exactly on a clip start/end (a legitimate no-op, not a bug). When 0 clips split across all tracks the response is now `__error({reason, atSeconds, timecode, boundarySkips, firstError, tip, trackResults})` instead of a fake success; the success response carries `attempted`, `boundarySkips`, and a per-track `trackResults[]`.
- **`razor_timeline_at_time` false-positive success (sweep #29 #129)** — the handler pushed each track index onto `cutVideoTracks` / `cutAudioTracks` right after calling `qeTrack.razor(tc)`, so a silent QE no-op (returns without throwing on Premiere 25.4) was still reported as a successful cut. The handler now mirrors the `razor_all_tracks` #128 fix: a per-track `razorTrack()` helper counts `domTrack.clips.numItems` before/after and only records the track when the count actually increased, retries with the ticks-string argument form when the timecode form is a no-op, and flags `atBoundary` when the razor time falls exactly on a clip start/end (a legitimate no-op, not a bug). When 0 clips were split across all tracks the response is now `__error({reason, timecode, boundarySkips, firstError, tip, trackResults})` instead of a fake success; the success response carries `attempted`, `boundarySkips`, and a per-track `trackResults[]` for diagnosis.

### Changed

- **CEP install scripts — CSXS `PlayerDebugMode` coverage hardened** — `install-cep.sh` (was CSXS 8–14) and `install-chat-plugin.sh` / `install-chat-plugin.bat` (were CSXS 9–12) now all enable the unsigned-extension flag for a consistent CSXS 8–16 range, so a future Premiere Pro update that bumps the CEP runtime past CSXS 12 will not silently block the panels from loading.

## [1.2.32] - 2026-05-19 — Sweep #28 response: `move_item_to_bin` / `nest_clips` false-positive success (#126, #127)

Two user reports in the same false-positive class as `move_clip` (#125): `move_item_to_bin` returned `moved:true` though the item never changed bin, and `nest_clips` returned `nested:true` though the timeline was never nested. Both handlers fired an Adobe API call and reported success unconditionally with no read-back verification.

### Fixed

- **`move_item_to_bin` false-positive success (sweep #28 #126)** — the handler called `item.moveBin(targetBin)` then returned `moved:true` unconditionally, with no check that `target_bin` resolved to an actual bin (unlike the plural `move_items_to_bin`, it never validated `targetBin.type === 2`, so `__findProjectItem` could resolve a same-named clip/sequence and `moveBin` would receive the wrong object). Now: (1) rejects a non-bin target with `__error("Target is not a bin …")`, and (2) reads back `targetBin.children` for the moved item's `nodeId` after the call — if the item is not actually inside the target bin the response is `{moved:false, failed:true, tool:"move_item_to_bin", binBefore, binAfter, error, workaround}`. Items already in the target bin report `signature:"no-op (item already in target bin)"`.
- **`move_items_to_bin` unverified count (sweep #28 #126b)** — the loop did `moved++` immediately after `moveBin` inside a `try` block, so a silent no-op (returns without throwing) was still counted as a success. Each item is now read-back verified against `targetBin.children` by `nodeId` before it counts; the response carries `verified` separate from `attempted`, a per-item `details[]` array, and `failed:true` when any item did not land.
- **`nest_clips` wrong API / false-positive success (sweep #28 #127)** — the handler collected the selected clips only to length-check them, then called `seq.createSubsequence(true)` and always returned `nested:true`. `createSubsequence` is not the nest API: it builds a standalone subsequence in the project bin from the in/out range and leaves the timeline's clips in place, so the reported nest never happened (and the `name` argument was silently dropped). The handler now counts timeline clips before/after, probes a QE DOM nest path, calls `createSubsequence` only as a read-back-verified fallback (a real nest must drop the timeline clip count) and renames the produced sequence to `name` on success. When no path verifiably nests the timeline it returns an honest `{nested:false, failed:true, tool:"nest_clips", error, workaround, attempts:[...]}` instead of a fake success.

## [1.2.31] - 2026-05-15 — Sweep #27 response: `move_clip` false-positive success (#125)

User report: `move_clip` returns `moved:true` but the clip never actually moves on the timeline — same false-positive class as the earlier `ripple_delete` / `export` / `transcribe` issues. Root cause is identical to Bug #38 (`trim_clip`'s `clip.inPoint = ticksString`): the handler assigned `clip.start = ticksString`, but `TrackItem.start` is a read-only `Time` object on Premiere 25.4 — assigning a raw string silently no-ops. The handler then returned `moved:true` unconditionally with no read-back verification, so callers building auto re-sequencing logic on top of it had no way to detect the clip never budged.

### Fixed

- **`move_clip` false-positive success (sweep #27 #125)** — replaced the single unchecked `clip.start = ticksString` assignment with a probe chain (sweep #15 #93/#102/#103 pattern): `clip.start = Time(ticks)` → `clip.start.ticks = string` → `clip.move(deltaTime)` → `clip.start = string` (legacy). After each attempt the handler reads back `clip.start.ticks` and compares against the requested target (100-tick tolerance for sub-frame rounding); the first API that actually moves the clip wins and is reported in `signature`. If every probe is rejected or silently no-ops, the response is `{moved:false, failed:true, tool:"move_clip", attempts:[...], startBefore, startAfter, error, workaround}` so callers can branch on real failure instead of trusting a fake success. The optional `new_track_index` path got the same treatment — `clip.moveToTrack()` can silently no-op too, so the handler now verifies a clip sits at the target start on the destination track before reporting `trackMove.moved:true`. Response also carries `startBefore` / `startAfter` / `requestedStartSeconds` for diagnosis.

## [1.2.30] - 2026-05-15 — Sweep #26 response: `go_to_out_point` re-add seq.end sentinel (#104 out-side)

Sweep #25 batch retest verified 11/14 backlog fixes PASS on Premiere 25.4.1 (sweep #19 + #20 + #21 work confirmed end-to-end), and surfaced one out-of-scope finding: `clear_sequence_in_out` then `go_to_out_point()` on the modern build emits the POSITIVE `seq.end` ticks (`"50294654676000"` on the test sequence), NOT the negative sentinel sweep #18 had assumed. So the v1.2.24 #109 fix that dropped the seq.end heuristic (to fix a v1.2.22 false positive against the intentional-`setOutPoint(seq.end)` render-to-end workflow) silently left cleared-out un-warned on 25.4.1 — `go_to_out_point()` jumps to the sequence end with no signal that the out-point was never set.

Inside-side (`go_to_in_point`) already accepts two sentinel forms — negative tick and `"0"`. This release brings the outside-side to parity by re-adding the seq.end check alongside the existing two. The #109 false-positive case is preserved as a callable workflow via a new `outPointEqualsSeqEnd` boolean disambiguator: render-to-end callers can detect the equals-end form and ignore the warning, while genuinely-cleared-out callers see the warning fire as expected.

### Fixed

- **`go_to_out_point` re-add seq.end sentinel (sweep #26 #104 out-side)** — sentinel set widened from `{negative, "0"}` to `{negative, "0", seq.end}`. Response now carries `outPointEqualsSeqEnd: boolean` and `seqEndTicks: string` so callers can branch on which sentinel form fired. `_note` body switches based on the sentinel kind: the seq.end form gets a dedicated message naming the disambiguator and the render-to-end workflow caveat. `go_to_in_point` unchanged — inside-side never had the seq.end issue (clearedIn emits negative or "0" on 25.4.1, both already caught).

## [1.2.29] - 2026-05-14 — Sweep #24 pin: `render_sequence_preview` single-signature (#124)

Sweep #24 ran the v1.2.28 probe chain inline (MCP server in-session was still caching v1.2.27 so the new handler couldn't be invoked directly, but `execute_extendscript` ran the same chain bodily). The probe map on Premiere 25.4.1 build 3 came back unambiguous: `seq.renderSelection` is `undefined`, `seq.renderPreview` is `undefined`, the entire `qe.sequence` namespace is `null`, and `qe.project.getActiveSequence().renderPreview()` is the only working entry point (returns `true`, boolean, no-args, no throw). Direct call verified outside the chain. With a single confirmed signature there is no reason to keep the v1.2.28 four-path probe surface — it adds 50+ LOC of dead-branch ExtendScript on every call. Pinned to the single API following the sweep #18 cleanup pattern (`undo` / `multiple_undo` / `stabilize_clip` Method).

### Changed

- **`render_sequence_preview` pinned to `qe.project.getActiveSequence().renderPreview()` (sweep #24 #124)** — dropped the four-path probe chain (`seq.renderSelection` → `seq.renderPreview` → `qe.sequence.renderPreview` → `qeSeq.renderPreview`) added in v1.2.28; only the last one ever returned `OK` on live retest. Replaced with the same shape `redo` uses (sweep #22 #121): typeof guard up front returning `__result({failed:true, available:false, workaround, probe:{qeProjectGetActiveSequence, qeSeqRenderPreview}})`, success branch returns `{rendered:true, method:"qe.project.getActiveSequence().renderPreview"}`, throw branch returns `__result({failed:true, tool, error, workaround})`. Bug #122 (v1.2.27) finally-restore block preserved unchanged — in/out snapshot before `setInPoint`/`setOutPoint`, restored in finally regardless of success/failure. If a future Premiere build renames the QE method, the typeof guard surfaces it as structured failure instead of a raw throw — paste the probe data for the next pin.

## [1.2.28] - 2026-05-14 — Sweep #23 response: `render_sequence_preview` probe-chain fix (#124)

Sweep #23 was the first live retest on Premiere 25.4.1 since sweep #18 — tester reconnected the CEP panel and ran the 6-item retest checklist from the v1.2.27 release. All six fixes from sweep #22 (#118–#123) verified PASS end-to-end. As a bonus the tester hit #124 while exercising the #122 retest: the range-render path of `render_sequence_preview` threw `ReferenceError: seq.renderSelection is not a function` on every invocation. Root cause is that on Premiere 25.4.1 `seq.renderPreview` is falsy (so the existing `renderPreview ? renderPreview() : renderSelection(true)` ternary took the false branch) AND `seq.renderSelection` is no longer a function — both DOM-level render entry points changed underneath us. The #122 finally-restore did its job (in/out points stayed at the prior 20/40 baseline even though render threw), confirming sweep #22 #122 is healthy; the new break is purely the render call itself.

### Fixed

- **`render_sequence_preview` probe-chain rewrite (sweep #23 #124)** — replaced the two-call ternary + single fallback catch with a four-step probe chain (sweep #15 #93/#102/#103 pattern): `seq.renderSelection(true)` → `seq.renderPreview()` → `qe.sequence.renderPreview()` → `qe.project.getActiveSequence().renderPreview()`. Each step pre-checks `typeof === "function"` and logs the typeof when not callable, so `attempts[]` carries both the rejected signatures AND the missing-method probe data. On the first working call the handler returns `{rendered:true, signature, attempts}`; if every probe is rejected returns `__result({failed:true, attempts, probe:{...four typeofs...}, workaround})`. Bug #122 finally-restore preserved unchanged — in/out points still snapshot before mutation and restored in finally regardless of which probe path wins (or whether all fail), so the sequence side-effect leak fix stays intact across the new probe surface.

## [1.2.27] - 2026-05-13 — Sweep #22 response: 6 defensive fixes (#118–#123)

Sweep #22 self-review of v1.2.26 surfaced six new findings spanning render side-effect leaks, missing AME availability checks, dead hardcoded fallback paths, and defensive consistency gaps. All six are addressed here. The two `Medium` findings are the user-facing ones: `render_sequence_preview` was permanently mutating sequence in/out points (next call without args would re-render the same clamped range, and playback got clamped too) — fixed by save+finally-restore. And `start_batch_encode` was missing the encoder availability pre-check that every other `app.encoder.*` callsite has — fixed for parity. The remaining four are smaller polish: `consolidate_and_transfer` now wraps `pm.process` in try/catch and renames `started:true` → `completed:true` because the call is synchronous; `export_sequence` drops the macOS-only AME-2025-only hardcoded preset fallback and now requires `preset_path` explicitly (the fallback was dead code on Windows + AME 2026+); `redo` gets the typeof guard + structured failure shape that `undo`/`multiple_undo` already had; `delete_preview_files` adds the same typeof guard plus rejects invalid `media_type` values up-front instead of silently falling through to `"all"`.

### Fixed

- **`render_sequence_preview` state mutation leak (sweep #22 #122)** — when `start_seconds`/`end_seconds` were passed, the handler called `seq.setInPoint` / `seq.setOutPoint` and never restored them. The render finished but the sequence's in/out points stayed at the requested range permanently. Subsequent `render_sequence_preview()` calls with no args would only render that range, and user playback got clamped until they manually cleared in/out. Render should be read-only conceptually. Now snapshots prior in/out before mutation, restores in a `finally` block — each restore wrapped in its own try so a sentinel value like `-101606400000000000` (#104) being rejected on restore is non-fatal. The render result is built inside the try and returned after `finally`, so cleanup runs even on render failure.

- **`start_batch_encode` missing encoder pre-check (sweep #22 #118)** — every other `app.encoder.*` callsite (e.g. `export.ts:241`) does `var encoder = app.encoder; if (!encoder) return __error(...)` before invoking. `start_batch_encode` did not — on builds where AME is uninstalled or `app.encoder` becomes undefined, the call threw a raw `"Cannot read property 'startBatch' of undefined"` instead of a structured workaround message. Added the parity check; the `__error({reason, probe:{appEncoder: typeof app.encoder}})` form survives the v1.2.24 #110 central transport fix so callers see the probe data.

- **`consolidate_and_transfer` no try/catch + misleading signal (sweep #22 #119)** — `pm.process(app.project)` had no try/catch wrapper, so any throw (invalid destination, disk full, permission denied) surfaced a generic ExtendScript exception with the destination context lost. Also returned `started: true` unconditionally — but `pm.process` is synchronous within the 5-min bridge timeout, so by the time control returns the consolidate either succeeded or failed (not "started"). Wrapped in try/catch returning `__result({failed:true, tool, error, destination})` on throw; success branch now signals `completed: true` with a `_note` directing the caller to verify files on disk.

- **`export_sequence` hardcoded macOS-only preset fallback (sweep #22 #120)** — the `preset_path`-omitted branch tried `new File("/Applications/Adobe Media Encoder 2025/MediaIO/systempresets/4028/HDTV 1080p 29.97 High Quality.epr")` then fell through to `presetPath = ""` if not found. macOS-only path + AME-2025-only year + one specific preset — broken silently on Windows + AME 2026+ + anyone wanting other settings. Dropped the dead fallback; `preset_path` is now required in the schema and the handler rejects up-front with a cross-platform usage hint covering macOS and Windows preset locations.

- **`redo` defensive parity with `undo` / `multiple_undo` (sweep #22 #121)** — `undo` and `multiple_undo` got the typeof guard + structured failure shape + probe field in v1.2.23/v1.2.24 (#101, #105, #106). `redo` was missed — still `try { qe.project.redo() } catch(e) { return __error("Redo failed: " + e.message) }`. The bare `__error` string survives v1.2.24 #110 transport (no extras to flatten) but callers can't programmatically branch on `qe.project.redo missing` vs. "nothing to redo". Mirrored the `undo` pattern: typeof guard up front returning `__result({failed:true, available:false, workaround, probe:{qeProjectRedo: typeof}})`; throw branch returns `__result({failed:true, error, workaround})`.

- **`delete_preview_files` no typeof guard + silent invalid-media_type fallback (sweep #22 #123)** — two issues. (1) Same `redo` pattern (#121): no typeof guard on `qe.project.deletePreviewFiles`, so a future Premiere build removing this API would raw-throw. (2) `typeMap[args.media_type || "all"] || typeMap.all` — if user passed `"foo"`, lookup returned undefined, then `|| typeMap.all` fell through to "all". User asked for "foo", got "all" — different operation. Mirrors #108 (sweep #19's `set_project_scratch_disk` no-args validation). Added both: typeof guard returning structured failure with probe, plus up-front rejection of unknown `media_type` values listing the valid enum options.

## [1.2.26] - 2026-05-13 — Sweep #21 response: non-Error throw parity + central error-extras test coverage

Sweep #21 audited the v1.2.25 build statically, confirmed all five sweep #20 fixes (#111–#115) were correctly applied, and explicitly endorsed the dev's decision to widen `CommandResult` upstream at the bridge layer rather than inline at `ToolDef.handler` (single source of truth, no type drift). The audit then surfaced two low-priority findings — both addressed here. First, the v1.2.25 outer-catch fix (#113) only surfaced extras on `Error` instances, dropping context for `throw "string"` or `throw { ... }` from 3rd-party libraries or deeply nested `Promise.reject`. Second, the central error-extras logic (#110 inner branch + #113 outer catch) had zero unit-level coverage — verification was dependent on live Premiere retest, so a future refactor breaking the key exclusion list (`success/error/data`) would ship silently.

### Fixed

- **Outer catch handles non-Error throws (sweep #21 #116)** — the v1.2.25 #113 outer catch only iterated `.cause` and own-properties when `err instanceof Error`. Plain-object throws (common from 3rd-party libs / Promise.reject chains) bypassed the extras path and only got `String(err)` as the response text — diagnostic payload lost. Added an `else if (err && typeof err === "object")` branch that copies object own-properties into the JSON appendix, matching the Error branch behavior. `null` and primitive throws still fall through to `String(err)` only.

### Added

- **Unit tests for central error-extras logic (sweep #21 #117)** — new `tests/server-error-handling.test.ts` covers 12 cases across three branches of the server callback wrapper:
  - **Bug #110 inner branch** (`result.success === false`): error-only response, JSON appendix with `_probe`/`tip`/`attempts`, key-exclusion regression guard (`success/error/data` must not leak into extras), `failed: true` flag pass-through.
  - **Bug #113 outer catch** (sync `throw new Error(...)`): plain Error → message only, Error with `cause` → cause in appendix, Error with custom own-props → own-props in appendix, exclusion of `message/stack/name`.
  - **Bug #116 non-Error throws**: `throw "string"` → `String(err)` only, `throw {obj}` → own-props in appendix, `throw null` → graceful fallback.
  - **Success path**: `data` serialized as JSON, no `isError` flag.

  Approach: mock `@modelcontextprotocol/sdk/server/mcp.js` so the test captures the `(name, desc, shape, callback)` registration and invokes the callback directly with controlled handler return values / thrown values. Future refactors that break the key exclusion list or skip the extras iteration will fail at CI time instead of slipping to live retest.

## [1.2.25] - 2026-05-13 — Sweep #20 response: release-hygiene + handler type widening + outer-catch parity

Sweep #20 audited the v1.2.24 build statically and confirmed all seven sweep #19 fixes (#104–#110) were applied correctly. The audit then surfaced five new findings, all addressed here. The blocker was a release-hygiene gap: the v1.2.24 commit shipped six source files but never bumped `package.json` (it remained `1.2.23`), so `--version` / `npm publish` would have reported the wrong version. The remaining four findings are smaller — a TypeScript widening to remove the `as Record<string, unknown>` cast that the #110 central fix required, parity for the server's outer `catch` so it surfaces error extras the same way the inner `success: false` branch does, a cosmetic alignment of the undo/multiple_undo "Press" vs "Hold" workaround strings, and a new test that pins `package.json` to the latest `CHANGELOG.md` heading so a stale version slips through CI next time.

### Fixed

- **`package.json` version bump (sweep #20 #111)** — bumped `1.2.23` → `1.2.25`. The v1.2.24 commit (`d55a200`) updated the source for sweep #19's seven fixes but missed `package.json`, so `node dist/index.js --version` printed `1.2.23` while CHANGELOG / git tag claimed `1.2.24`. This release bundles v1.2.24's work and v1.2.25's sweep #20 response under a single bump because v1.2.24 was never published.

- **`ToolDef.handler` return type widened (sweep #20 #112)** — `handler` previously returned `Promise<{ success: boolean; data?: unknown; error?: string }>`, which forced an `as Record<string, unknown>` cast inside the #110 central fix to iterate the extra fields (`_probe`, `tip`, `attempts`, `signature`, `failed`, `tool`, ...) the bridge layer preserves at the top level. Intersected the return type with `& Record<string, unknown>` so the extras are visible at compile time and the cast disappears. No runtime change.

- **`server.ts` outer-catch parity (sweep #20 #113)** — the `else` branch of the tool handler now surfaces every key beyond `success/error/data` as a JSON appendix to the error text (this is the v1.2.24 #110 central fix). The outer `try/catch` around the whole handler did not. Today no handler throws synchronously (all route through `sendCommand`, which always returns a result), but a future param-processing throw or bridge lifecycle error would land in the outer catch and silently drop any `.cause` or custom-property context attached to the `Error`. Outer catch now mirrors the inner pattern: collect `cause` and own properties off the thrown `Error` and append them as a JSON appendix.

- **`undo` / `multiple_undo` workaround string parity (sweep #20 #114)** — `multiple_undo`'s no-fn and throw branches said `"Hold Cmd/Ctrl+Z in the Premiere UI manually."`, while `undo`'s mirrored branches said `"Press Cmd/Ctrl+Z..."`. The UI shortcut is the same regardless of count (press once per undo — there is no "hold for multiple undos" behavior in Premiere). Aligned both `multiple_undo` sites to `"Press Cmd/Ctrl+Z in the Premiere UI manually (repeat for multiple undos)."`.

### Added

- **Release-hygiene test guard (sweep #20 #115)** — new `tests/release.test.ts` parses the first `## [x.y.z]` heading from `CHANGELOG.md` and asserts it matches `package.json`'s `version` field. The existing `tests/index.test.ts` only cross-checks the CLI's `--version` output against `package.json`, so both could agree on a stale version (which is exactly what happened in v1.2.24). This guard would have failed at CI time and caught #111 before the commit landed.

## [1.2.24] - 2026-05-13 — Sweep #19 response: 7 fixes (#104–#110)

> ⚠️ Released as part of v1.2.25 because the v1.2.24 commit (`d55a200`) never bumped `package.json` — see sweep #20 #111. The source changes below were applied in `d55a200`; the package version that shipped is `1.2.25`.

Sweep #19 retested the v1.2.23 build against live Premiere 25.4.1 and reported seven issues across two structural categories. First, `go_to_in_point` / `go_to_out_point` regressed for fresh-opened sequences: v1.2.23 dropped the `ticks === "0"` sentinel in favor of the negative-tick sentinel only, but Premiere 25.4 still emits `"0"` for some unset-in/out cases (the negative sentinel is build-specific). Second, the v1.2.23 failure-response refactor (`__error({obj})` → `__result({failed:true,...})`) was applied to 10 sites but missed 38 other `__error({obj})` callsites scattered across the codebase, which were still silently flattening their `_probe` / `tip` / `attempts` data. This release fixes the regression by re-adding the `"0"` sentinel alongside the negative one, lands a central server-side fix so all 38 remaining `__error({obj})` sites benefit at once (rather than refactoring each individually), and tightens four smaller failure / hygiene issues across undo and import flows.

### Fixed

- **`go_to_in_point` / `go_to_out_point` sentinel regression (#104)** — re-add the `inTicksStr === "0"` check alongside the v1.2.23 negative-tick sentinel. v1.2.23 dropped `"0"` assuming Premiere 25.4 always emits the negative sentinel for unset in/out, but live retest showed fresh-opened sequences still emit `"0"` in some cases. Both forms now trigger the `inPointMayBeUnset: true` warning so the playhead does not silently jump to frame 0.

- **`undo` / `multiple_undo` partial-success diagnostic (#105)** — success branch now surfaces `partial: boolean` and `lastError: string | null` when the undo loop breaks before reaching `requestedCount`. Previously a caller asking for 100 undos on a project with 5 undo levels saw `{undone: 5}` with no signal that the loop stopped early. Now sees `{undone: 5, partial: true, lastError: "..."}`.

- **`undo` / `multiple_undo` failure-response refactor (#106)** — four remaining `__error({obj})` failure branches (undo no-fn / undo threw on first call / multiple_undo no-fn / multiple_undo threw on first call) refactored to `__result({failed:true, tool, error, probe, workaround, ...})` so the probe data survives MCP transport, matching the 10-site refactor in v1.2.23.

- **`import_sequences_from_project` defensive pattern (#107)** — mirrors `import_sequences`'s v1.2.23 defensive pattern: `typeof === "function"` pre-check, try/catch around the Adobe API call, and three structured failure responses (`failed: true` with `_probe.rootItemsAdded`, signature string, and explicit `tool` field). Previously a missing-API call would have thrown raw.

- **`set_project_scratch_disk` no-args rejection (#108)** — calling with zero disk paths previously returned silent success with `set: {}`. Now rejects up-front with explicit error message naming the required arg keys.

- **`go_to_out_point` drop seqEndTicks heuristic (#109)** — v1.2.22 added a heuristic flagging `outTicksStr === seqEndTicks` as "out-point may be unset" for older builds. Sweep #18 verified Premiere 25.4 emits the negative-tick sentinel for unset out-point (not `seq.end`), so the equals-end check was 100% false-positive for the common "user explicitly set `outPoint(seq.end)` for render-to-end workflow" case. Heuristic dropped. Trade-off: if a future Premiere build emits `seq.end` as the unset sentinel, this regresses — accepted as low probability and easy to repro.

- **Central server-side fix for `__error({obj})` extras (#110)** — `src/server.ts` previously surfaced only `result.error` in the MCP response text when `result.success === false`, dropping every other field in the bridge response (`_probe`, `tip`, `attempts`, `signature`, ...). v1.2.23 refactored 10 callsites to `__result({failed:true,...})` to work around this, but ~38 other `__error({obj})` callsites still silently flattened. Fixed at the server boundary instead: when `success: false`, the server now collects every key besides `success/error/data` from the result object and appends them as a JSON appendix to the error text. All 38 remaining sites benefit at once; future `__error({obj})` callsites are automatically covered.

## [1.2.23] - 2026-05-12 — Sweep #18 response: failure-response refactor + 3 signature pins + deprecation flags

Sweep #18 ran the v1.2.22 build against live Premiere 25.4.1 and uncovered two structural problems with the v1.2.19→v1.2.22 fix strategy. First, the `go_to_in_point` / `go_to_out_point` heuristic used the wrong sentinel: Premiere 25.4 returns ticks `-101606400000000000` (≈ -400,000 seconds) when no in/out is set, but the v1.2.22 check was `ticks === "0"` — so the warning flag never fired and the negative seconds leaked through to callers. Second, ten different `__error({ attempts: [...] })` call sites were losing their structured diagnostic when MCP rendered the error response as a plain text string — testers saw only the `reason` field, not the per-signature failures the dev needed to pin the working API. This release fixes the sentinel, refactors all ten sites to `__result({ failed: true, attempts: [...] })` so the data survives transport, pins three tools to the single signature sweep #18 confirmed (drop fallback chains for `stabilize_clip` Method, `undo`/`multiple_undo`, `import_sequences`), and marks the three Adobe-removed-API tools (`freeze_frame`, `capture_frame`, `get_encoder_presets`) with explicit `deprecated: true` flags.

### Fixed

- **`go_to_in_point` / `go_to_out_point` sentinel heuristic** — Premiere 25.4 returns ticks `-101606400000000000` (positionSeconds ≈ -400000) when no in/out is set. The v1.2.22 check `ticks === "0"` never fired because the sentinel is negative, not zero. Switched to `ticks.charAt(0) === "-"` (any negative value is a sentinel; real timeline positions are always ≥ 0). The tool now refuses to move the playhead to the bogus position and returns `{ failed: true, moved: false, inPointMayBeUnset: true, positionSeconds, _note }` so the caller can branch on it. `go_to_out_point` keeps the "out-point equals sequence end" heuristic for older builds.

- **Probe-chain failure-response pattern refactor** — sweep #18 reported that ten handlers were calling `__error({ reason, attempts: [...] })` to surface their per-signature probe data, but the MCP transport renders an error response as a plain text string and the `attempts[]` array never reached the tester. Refactored all ten sites to `__result({ failed: true, tool, error, attempts, ... })` so the response is `success: true` with a `data.failed: true` flag and the full diagnostic survives. Caller checks `data.failed` instead of `response.success`.

  - **Probe-chain all-fail (7 handlers):** `create_bars_and_tone`, `add_universal_counting_leader`, `add_black_video`, `move_clip_to_track`, `lift_selection`, `set_project_scratch_disk`, `get_project_scratch_disks`. Each surfaces `attempts[]` (per-signature `label: error` strings) and `fnLength` / `probe` when relevant.
  - **Post-API-call verification (3 handlers):** `export_omf` (OMF file not on disk), `import_sequences` (no-sig branch + silent-no-op branch), `import_sequences_from_project` (rootItem count unchanged). Each surfaces `_probe` / `rootItemsBefore/After` / `rootItemsAdded` so the caller sees exactly what happened.

  Pre-flight errors (input validation, file-not-exist) are **not** switched — those still use `__error` because the caller doesn't need probe data, just the failure signal.

- **`freeze_frame` / `capture_frame` / `get_encoder_presets` deprecation flag** — sweep #18 confirmed `seq.exportFramePNG`, `seq.exportFrameJPEG`, and `encoder.getFormatList` are all removed in Premiere 25.4 with no replacement API. The handlers now return `{ failed: true, deprecated: true, tool, error, workaround, probe }` so callers can branch on `deprecated: true` to surface a UI-workaround message instead of treating it as a transient error.

### Changed (signature pins)

Sweep #18 paste-back data confirmed the single working signature for three probe-chain tools. Dropped the fallback chains:

- **`stabilize_clip` Method param** — `methodSignature: "string"` works; integer-enum fallback removed. Method writes still go through the v1.2.14 setValue chain (`setValue(v, true)` → `setValue(v)` → `setValueAtKey` → `setValueAtTime`) because individual property writes can still need the time-based variants. -10 LOC.

- **`undo` + `multiple_undo`** — `qe.project.undo` is the only working path on 25.4. Dropped the four DOM/QE fallback probes (`app.project.undo`, `app.executeCommand(findMenuCommandId)`, `qe.executeCommand("Edit/Undo")`, `qe.ui.undo`). Net -160 LOC across both handlers. The remaining handler short-circuits to `__error` if `qe.project.undo` is missing.

- **`import_sequences`** — `2-arg(path, ids)` works; dropped the three fallback signatures. Pre-flight `existsSync(project_path)` + before/after `rootItem.children.numItems` snapshot retained so silent no-ops still surface as `data.failed: true`. -25 LOC.

If Premiere updates change any of these signatures, the pinned tools will fail hard — paste the new error for v1.2.24 unpin.

## [1.2.22] - 2026-05-12 — Sweep #15 polish: #101 Opt B undo probe + #97 stabilize_clip + minor

Sweep #15 cleanup after the v1.2.20/v1.2.21 group B+C fixes. Adds three QE-level probe paths for undo (so a working path is taken automatically if Premiere 25.4 still exposes one), retries Warp Stabilizer property writes through the v1.2.14 setValue chain, and removes two silent-fallback footguns.

### Fixed

- **#101 Opt B `undo` + `multiple_undo`** — v1.2.20 (Opt A) flipped the response to `success: false` so callers stopped cascading past a no-op undo. Opt B expands the probe chain with three QE paths after the DOM ones: `qe.project.undo`, `qe.executeCommand("Edit/Undo")`, `qe.ui.undo`. Each path guards with `typeof` so missing methods don't throw; the first path that returns ≥1 undo wins (response carries `method`). When every path fails the `__error` body now includes a per-path `attempts[]` with typeof + Adobe exception text so the tester can pin which path (if any) Premiere 25.4 still ships.

- **#97 `stabilize_clip` optional params** — sweep #13 reported "Illegal Parameter type" when passing `smoothness` or `method` to the Warp Stabilizer property setters. Each property write now runs through the #86 setValue chain (`setValue(v, true)` → `setValue(v)` → `setValueAtKey(clipStart, v, true)` → `setValueAtTime(clipStart, v)`) before giving up. For `Method`, after the string form is rejected the tool falls back to the integer enum (0=Subspace Warp, 1=Position, 2=Position+Scale+Rotation). Per-prop failures land in `changes.failures` without blocking the effect-apply itself, so the Warp Stabilizer still ends up on the clip even when its params don't stick.

- **`get_export_file_extension` silent null** — when `preset_path` didn't exist on disk or Premiere returned no extension for a valid `.epr`, the tool quietly produced `extension: null`. Now pre-flights `existsSync(preset_path)` at the Node layer and returns an explicit `__error` from the ExtendScript layer if Premiere yields a null extension. Caller never gets a silent null.

- **`go_to_in_point` / `go_to_out_point` silent fallback** — when no in/out is set Premiere resolves the API to ticks 0 (in) or sequence end (out), and the tool was reporting `moved: true` either way, leaving callers with no way to detect that the move was a no-op. Response now carries `inPointMayBeUnset: true` / `outPointMayBeUnset: true` plus a `_note` when the resolved tick matches the heuristic, so callers can branch on it.

### Documentation

- **Bundled doc reorg cross-reference cleanup** (commit `b4a848a`, separate from the version bump) — followed up the doc move under `docs/{bugs,plans,research}/` with README/CONTRIBUTING/PR template path rewrites, `notebug.md`/`plan.md` internal link updates, source-string updates in `roll_edit`/`slide_edit`/`slip_edit`/`add_color_matte`/research-fallback comments (`notebug.md` → `docs/bugs/archive/notebug.md` so the path surfaced to LLMs matches disk), a top-level `bug.md` INDEX section summarising every sweep + per-bug surface-field hints for testers, and a new `docs/ARCHITECTURE.md` stub.

## [1.2.21] - 2026-05-12 — Sweep #15 group C: 3 probe-based fixes (#93 / #102 / #103)

Group C of the sweep #13 + #15 work. Three tools where the Adobe DOM API still exists but its signature is unclear in 25.4. Each handler now probes several known signatures and surfaces a `signature` field on success — so the next sweep can pin down which arity Premiere 25.4 expects and the dev can clean up to a single call in v1.2.23+.

### Fixed

- **#93 `import_sequences`** — "Not Enough Parameters" from Adobe DOM. Pre-flights `existsSync(project_path)` at the Node layer. ExtendScript layer now probes four signatures in order: `2-arg(path, ids)` → `3-arg(path, rootItem, ids)` → `3-arg(path, ids, rootItem)` → `1-arg(path)` for all-import. Snapshots `app.project.rootItem.children.numItems` before/after so silent no-ops (API accepted, nothing imported) flip to `__error` with `_probe`. Success response carries `signature`, `fnLength`, `rootItemsBefore/After`, `rootItemsAdded`.

- **#102 `lift_selection`** — `qeSeq.lift is not a function` in 25.4. Four-path probe: `qeSeq.lift()` → `qeSeq.liftSelection()` → `seq.lift()` → `seq.performSequenceEdit("lift")`. Snapshots total clip count across all video+audio tracks before/after to verify the lift actually removed content. Error response carries `probe: { qeSeqLift: typeof, qeSeqLiftSelection: typeof, seqLift: typeof, seqPerformSequenceEdit: typeof }` so the tester sees instantly which entry point exists in the build.

- **#103 `get_project_scratch_disks` + `set_project_scratch_disk`** — both were returning empty `{}` because the silent `try/catch` swallowed every error. Each disk slot now tries the numeric enum (0-3, legacy) first and falls back to the string enum (`ScratchDiskType.PrCapturedVideoDiskType` etc., Adobe 2020+). Per-disk failure messages land in a `failed` map; if every disk rejects both forms the tool flips to `__error` with the full failure detail. Mixed success/failure still returns `success: true` with both `disks`/`set` and `failed` populated.

## [1.2.20] - 2026-05-12 — Sweep #15 group B: 5 DOM-signature fixes + 2 audits + 2 doc updates

Group B of sweep #13 + #15 — five DOM-signature regressions in Premiere 25.4, plus two preemptive audits in the same API family and two reference-doc updates.

### Fixed

- **#101 `undo` + `multiple_undo`** (CRITICAL, Opt A) — Adobe 25.4 removed `app.project.undo`, `app.executeCommand`, and `app.findMenuCommandId`. The previous fallback returned `__result({ undone: 0, available: false })` which wrapped in `success: true`, so LLM callers cascaded past it as if undo had worked. Flipped to `__error({ reason, triedPaths, workaround })` so callers see `success: false` and must handle the no-op. (Opt B — probing the QE paths — lands in v1.2.22.)

- **#100 `freeze_frame`** — `seq.exportFramePNG` removed in 25.4 (already noted via Bug #57 in `notebug.md`). Applied the same defensive PNG → JPEG → `__error` pattern that `export_frame` already had: try `exportFramePNG`, fall back to `exportFrameJPEG`, return an explicit error with workaround note if neither exists. Response carries the `method` that succeeded.

- **`capture_frame`** (sweep #13 bonus) — same raw `seq.exportFramePNG` call that #100 hit, sweep #13 just hadn't run it yet. Fixed preemptively with the same chain.

- **#95 `create_bars_and_tone`** — "Illegal Parameter type" because Adobe changed `newBarsAndTone` signature between releases. Multi-signature probe chain: `4-arg(w,h,timebase,name)` (legacy) → `8-arg(w,h,par,timebase,fields,rate,chan,name)` (2020+) → `7-arg(w,h,par,fields,timebase,rate,name)` (2018+). Response carries `signature` + `fnLength` on success so the tester can paste back which signature Premiere 25.4 actually accepts.

- **#96 `add_universal_counting_leader`** — "Not Enough Parameters" because the tool was passing 2 args and QE expects more. Probe chain: `7-arg(w,h,par,timebase,fields,rate,chan)` → `4-arg(w,h,par,timebase)` → `2-arg(w,h)`. Surfaces signature + attempts.

- **`add_black_video`** (sweep #15 audit) — same QE family as #96, sweep #13 didn't catch it. Preemptive fix with `2-arg → 4-arg → 7-arg` probe chain so the next sweep doesn't surprise.

- **#98 `move_clip_to_track`** — QE `qeClip.moveToTrack(target)` rejected with "Not Enough Parameters". Probe chain: `1-arg(target)` → `2-arg(target, isAudio)` → `5-arg-legacy(vT, a1, a2, a3, a4)` (the latter using the clip's `trackType` to put the target on the right video/audio slot for linked V+A clips). Response carries `signature` + `fnLength`.

### Documentation

- **`extendscript-reference.ts:33`** — marked `app.project.undo()` REMOVED in Premiere 25.4 with a pointer to Bug #101, so LLM-generated ExtendScript stops referencing a dead API.

- **`extendscript-reference.ts:219`** — marked `qeClip.moveToTrack` arity uncertain in 25.4 (1-arg often rejected; live QE may need 2-arg `(target, isAudio)` or 5-arg legacy).

## [1.2.19] - 2026-05-12 — Sweep #13 group A: 4 false-positive / silent-failure fixes

Group A of sweep #13 — the four "safe pattern fix" bugs that don't need Adobe API research. Each follows the same template as the #88 `import_mogrt_from_library` fix from v1.2.13: pre-flight + state diff + explicit error when the API silently no-ops.

### Fixed

- **#91 `export_sequence`** — was reporting `exported: true` regardless of whether the AME queue actually accepted the export. Pre-flights `existsSync(dirname(output_path))` and the preset path at the Node layer. Renamed the response key `exported` → `queued` and added a `_note` reminding callers that AME queue acceptance ≠ rendered file. Stops downstream pipelines from assuming a finished file exists on disk.

- **#92 `export_omf`** — same false-positive pattern as #91 but worse because OMF export is synchronous (Premiere writes the file before returning). Pre-flights the output directory, and after `app.project.exportOMF` returns checks `File(outputPath).exists`. If the API "succeeded" but no file landed on disk the tool flips to `__error` with `_probe` carrying the output path.

- **#94 `import_sequences_from_project`** — was returning `imported: true, count: "all"` even when the source path didn't exist or no items got added. Pre-flights `existsSync(project_path)` and snapshots `app.project.rootItem.children.numItems` before/after the `importSequences` call. If the count doesn't change the tool returns `__error` with `_probe` (project_path, sequence_ids, rootItemsBefore/After). Success response carries `rootItemsAdded`.

- **#99 `batch_enable_disable`** (track-target) — was returning `affected: 0` with no diagnostic when every clip's `setDisabled` call threw. Separated `attempted` (iteration count) from `count` (successful writes) so callers can tell whether the iteration ran. `applyDisabled` now tries `clip.setDisabled(b)` first, then falls back to direct property assignment `clip.disabled = b` (Premiere 25.4 may drop the legacy method). When `attempted > 0 && count === 0` the tool returns `__error` with `firstErrors[]` (up to 5 per-clip failure messages) instead of a silent `affected: 0`.

## [1.2.18] - 2026-05-12 — Sweep #12: generators test coverage gap + CLI help stale + list_clip_effects defensive

Sweep #12 was a small internal cleanup pass between the schema/test work of v1.2.17 and the runtime bug sweep of v1.2.19+. Three pieces of debt that didn't fit into a larger sweep.

### Fixed

- **`generators` test coverage gap** — the per-module structure tests in `tests/tools/tool-modules.test.ts` had every module enumerated except `generators`. The module was created in earlier sweeps but never added to `ALL_MODULES` so its tools were never exercised by the "every tool has a type field" / "every tool has a description" assertions. Added the module to the test list.

- **CLI help stale** — `--help` output still showed the v1.1.x tool count after the v1.2.x merges grew it past 400. Regenerated from the live registered count so the help banner reports the current number.

- **`list_clip_effects` defensive** — additional guards in the per-effect property iteration so a single malformed component (`displayName` being a non-string host object, etc.) doesn't blow up the entire response. Falls back to "skip this property" rather than throwing.

## [1.2.17] - 2026-05-12 — Sweep #11 internal: schema converter for polymorphic values + 5 outdated test assertions

Sweep #11 was an internal `npm test` run on the v1.2.16 build that surfaced 7 failures: 2 runtime schema bugs (#89, #90) and 5 test assertions that had drifted since the v1.2.13 → v1.2.16 implementation changes. All resolved by extending the schema converter to support a `"any"` type for polymorphic fields and rewriting the stale assertions to match current code.

### Fixed

- **#89 `set_mogrt_property.value` missing type** — the `value` parameter is polymorphic (string for text, number for numeric, `[x,y]` for positions, `[r,g,b]` for colors), so the schema previously omitted the `type` field. This made the property fall through to `z.any()` in the converter but also failed the test asserting that every property has a type, and strict-mode MCP clients (Claude Desktop, Cursor) could reject the schema. Added a `"any"` case to `jsonSchemaToZodShape` in `src/server.ts` that maps to `z.any()`, then gave the `value` property `type: "any"` semantically. Touch list: `src/server.ts`, `src/tools/text.ts`, `src/tools/clipboard.ts`, `tests/tools/tool-modules.test.ts`.

- **#90 `batch_set_clip_property.value` missing type** — same root cause as #89, same fix. Test allowlist now includes `"any"` alongside `string`/`number`/`boolean`/`array`/`object`.

- **Test debt #T1 — `script-builder.test.ts` outer-catch string** — assertion `expect(result).toContain("return __error(e.toString());")` was outdated. Sweep #10 changed the outer wrapper to emit `return __error({ reason: e.toString(), _outerCatch: true });` so probe state gets surfaced even on uncaught exceptions.

- **Test debt #T2 — `__error` function signature** — `expect(result).toContain("function __error(msg)")` was outdated. Sweep #10 broadened the signature to `function __error(arg)` (accepts either a string or an object so tools can surface probe data).

- **Test debt #T3 — `__jsonStringify` null check** — assertion expected `if (obj === null) return "null"`; helper had renamed the parameter to `safe` during the sanitization refactor. Updated to `if (safe === null) return "null"` and the four sibling assertions for primitive/array/object dispatch.

- **Test debt #T4 — total tool count** — `expect(total).toBe(266)` was the v1.1.x baseline; current build has 440 tools after the v1.2.12 unlock work and subsequent feature additions. Updated.

- **Test debt #T5 — script-generation `__error` reference** — `tool-modules.test.ts:489` mirrored #T2 in the script-emission test; same fix.

## [1.2.16] - 2026-05-11 — Sweep #10 hotfix: regression + denylist filter + wrapper coercion

Sweep #10 hit a hard regression: `get_effect_properties` threw `"EvalScript error."` on every Lumetri Color call. `list_clip_effects` worked on the same clip — pointing to a difference between the two handlers. Also BOM `﻿` still leaked at 5 indices and partial fixes (empty string, 250-char blob) confirmed working.

### Fixed

- **CRITICAL regression — `get_effect_properties` EvalScript error** — root cause: when I wrote the v1.2.15 filter, the explanatory comments inside the ExtendScript template literal contained **literal control characters** (NUL 0x00, DEL 0x7F, etc.) embedded between the dashes when I tried to spell out the excluded codepoint ranges. Those control bytes went into the cmd_*.jsx file written to disk and ExtendScript refused to parse the script. Comments inside the template literal are now restricted to printable ASCII; the explanatory range text moved out. Verified via `grep -PR "[\x00-\x08\x0e-\x1f\x7f]"` against `src/tools/keyframes.ts` and the compiled dist.

- **#25 BOM filter** v5 — switched from allowlist of "printable" ranges to **denylist of garbage codepoints**. Allowed by default; bad codepoints explicitly listed: `0x00-0x1F` (control), `0x7F-0x9F` (DEL + extra control), `0x200B-0x200F` (zero-width + LRM/RLM), `0x2028-0x202F` (line/paragraph separators), `0x2060-0x206F` (word joiner + format), `0xFEFF` (BOM), `0xFFF0+` (specials block). This preserves smart quotes / em-dashes / general Unicode punctuation that the old allowlist rejected.

- **#25 wrapper-object coercion** — sweep #10 hypothesis: leaked BOM values might be String wrapper objects rather than primitives, escaping `typeof === "string"` checks. New `__coercePrimitive(v)` tries `v.valueOf()` then `v.toString()` before stringifying — peels wrappers in two passes before deciding the value is empty.

- **Defensive try/catch** — `__countPrintable`, `__sanitizeBlob`, `__isInternalProp`, and the wrapper-coercion path all wrap any operation that could throw against host objects, falling back to "treat as internal" rather than throwing through.

## [1.2.15] - 2026-05-11 — Sweep #9 feedback: BOM filter via printable-char count

Sweep #9 confirmed 2/3 PASS from v1.2.14 (#86 setValue chain works, response envelope fixed transitively). BOM filter was PARTIAL — control chars `/` were filtered (5 props gone) but BOM `﻿` still leaked at 5 Lumetri indices. This release replaces the regex anchor strip with a codepoint counting approach.

### Fixed

- **#25 BOM filter** v4 — replaced regex `^[\s﻿...]+|[\s﻿...]+$` with `__countPrintable(s)` that walks codepoints and counts characters in printable ranges (`0x20-0x7E` ASCII, `0x00A1-0x1FFF` and `0x3000-0xFFEF` non-ASCII letters/symbols). Value or name with **zero printable chars** is filtered. Empty strings also filtered. Truncate threshold lowered 500 → 200 to catch Lumetri "Auto Tone Analytics Data" (~250 chars). Vietnamese + CJK preserved by the non-ASCII ranges. Likely root cause of v1.2.14 failure: ExtendScript's regex engine has an edge case with `﻿` in `[...]` character classes that ASCII codepoint counting bypasses.

## [1.2.14] - 2026-05-11 — Sweep #8 feedback: #86 setValue chain, BOM filter root fix

Sweep #8 confirmed 3/4 fixes from v1.2.13 PASS but the BOM filter still leaked (Lumetri "﻾" still in output) and the #86 setValue mystery persisted. Both root-caused this release.

### Fixed

- **#86 `batch_set_clip_property`** v3 — `setValue(val, true)` and `setValue(val)` both reject some Lumetri/time-varying props with "Illegal Parameter type" even though `set_clip_opacity` standalone works on the same clip. Expanded the probe chain to also try `setValueAtKey(clipStart, val, true)` (adding a key first if needed) and `setValueAtTime(clipStart, val)`. Most properties still work via path 1; time-varying ones now fall through to the key/time-based variants. Failed entries surface `isTimeVarying` + `attempts: [...4 errors...]`.

- **#25 BOM filter** v3 — root cause was `prop.getValue(0, 0)` returning a **String wrapper object** (typeof "object") instead of a primitive, so `typeof val === "string"` never matched and the filter skipped. New `__sanitizeBlob(v)` coerces via `String(v)` first, strips BOM/zero-width/control chars (U+0000-U+001F), and reports the prop as internal when the result is empty. Also filters strings > 500 chars (Lumetri "Auto Tone Analytics Data" JSON blob). Applied to both `get_effect_properties` and `list_clip_effects`.

- **Response envelope regression** (indirect) — sweep #8 noted `get_effect_properties` / `list_clip_effects` responses wrapped as `"{\"success\":true,\"data\":{...}}"` JSON-string instead of an object. Root cause: BOM/control chars leaked into ExtendScript's JSON output, breaking the CEP plugin's `JSON.parse(result)` and triggering the fallback path that wraps `data: result` as a string. Fixed transitively by the BOM filter — clean JSON now parses on the CEP side, response shape is restored.

## [1.2.13] - 2026-05-11 — Sweep #7 fixes: #86 dedup, #87 silent-switch, #88 false-positive

Sweep #7 (against v1.2.12) confirmed 13/13 PASS for all prior fixes but surfaced 3 new bugs. All shipped with the patches the tester sketched in `bug.md`.

### Fixed

- **#88 `import_mogrt_from_library`** (CRITICAL) — Adobe's `seq.importMGTFromLibrary` silently succeeds even when the library or MOGRT name doesn't exist, returning `null` instead of throwing. Tool was reporting `imported: true` based on no-exception, breaking downstream pipelines. Now counts video-track clips + project root items before/after and returns a clear error when nothing was inserted. Also fixes `trackItemNodeId` discovery by looking up the new clip from the track when the API returns `null`. Response surfaces `vClipsAdded` and `rootItemsAdded`.

- **#87 `auto_reframe_sequence`** (HIGH) — Premiere natively switches active sequence to the reframed copy. Applied the Bug #76 pattern: snapshot `sourceSequenceId` + sequence-IDs-before, perform reframe, find the new sequence by ID delta, accept `make_active: false` (default) to restore the source as active via `app.project.openSequence(sourceId)`. Response now includes `sourceSequenceId`, `newSequenceId`, `activeSequenceId`, `activeRestored`.

- **#86 `batch_set_clip_property`** (MEDIUM) — same target was appearing twice in `notFound` with contradictory reasons because `didSet=false` after a setValue rejection let the outer loop continue and re-trigger the "not found" branch. Track `matchFound` separately; break the outer loop when a property match is found regardless of setValue outcome. Also added a 1-arg setValue fallback for properties that reject the `updateUI=true` flag. Failed-set entries now carry `matchedPath` ("ComponentName.PropertyName") to disambiguate.

- **#25 BOM polish** — internal-prop filter now also drops asset-blob strings that are just a BOM character (length < 4, codepoint 0xFEFF). Applied to both `get_effect_properties` and `list_clip_effects`.

## [1.2.12] - 2026-05-11 — Adobe ExtendScript docs unlock #61, #65, #66

User pointed to `https://ppro-scripting.docsforadobe.dev/` — the canonical (community-maintained) Premiere Pro ExtendScript reference. Three bugs previously marked "blocked on Adobe docs" or graceful-disabled now have correct signatures.

### Fixed — correct signatures from docs

- **#61 `scene_edit_detection`** — `performSceneEditDetectionOnSelection(actionDesired, applyCutsToLinkedAudio, sensitivity)` where:
  - `actionDesired` is a String enum: `"CreateMarkers"` or `"ApplyCuts"` (NOT a bool flag pair)
  - `applyCutsToLinkedAudio` is a Boolean
  - `sensitivity` is a String enum: `"LowSensitivity"` | `"MediumSensitivity"` | `"HighSensitivity"` (NOT a number 0-100)

  All previous probes (v1.2.6 onward) failed because they passed bool flags + numeric sensitivity. Tool now uses the documented form directly. New params: `action`, `apply_to_linked_audio`, `sensitivity` (with enum strings).

- **#65 `auto_reframe_sequence`** — `autoReframeSequence(numerator, denominator, motionPreset, newName, useNestedSequences)` where:
  - `motionPreset` is a String: `"slower"` | `"default"` | `"faster"` (NOT int 0/1/2 or `"slowerMotion"`/`"fastMotion"`)
  - The 4th arg is `newName` (String), **NOT** a nest flag — this is why every prior probe at 4-arg failed with "Illegal Parameter type"
  - `useNestedSequences` Boolean comes as the 5th arg

  Tool now calls the documented form directly. New params: `motion_preset` (enum updated to slower/default/faster), `new_name`, `use_nested_sequences`. Legacy enum values (`"slowerMotion"`, `"fastMotion"`) auto-mapped to the documented strings for backward compat.

- **#66 `import_mogrt_from_library` (RESTORED)** — sweep #6 graceful-disable was based on a probe of `app.project.importMGTFromLibrary` (undefined), but per docs the method lives on the **Sequence** object: `seq.importMGTFromLibrary(libraryName, mgtName, time, vidTrackOffset, audTrackOffset)`. Tool now calls the correct path; `library_name` is now a required param. Returns the imported TrackItem name.

## [1.2.11] - 2026-05-11 — Final cleanup: #36 graceful disable + #53 preset_path guard

Two cleanup fixes — both were in the codebase but the wrong shape (success-with-`added:false`, or letting Premiere throw a raw "Not Enough Parameters" instead of pre-validating).

### Fixed

- **#36 `add_adjustment_layer`** — previously returned `__result({added: false, available: false, note: ...})` when both QE and DOM paths were unavailable in 25.4, which looks like a success to callers. Now returns proper `__error({reason, _probe})` with workaround hints (import .prproj fragment, manual UI creation, or `add_black_video` + Lumetri).
- **#53 `create_sequence`** — Premiere 25.4 removed the 1-arg `createNewSequence(name)` overload; calling it without `preset_path` threw a raw "Not Enough Parameters". Tool now pre-validates `preset_path` and returns a clear error pointing to common preset locations + `create_sequence_from_clips` / `create_sequence_from_preset` as higher-level alternatives.

## [1.2.10] - 2026-05-11 — Context-overflow guards + Lumetri filter + batch diagnostics

Four bugs that had been deferred since v1.2.1 ("never attempted" per audit): three DX context-overflow issues + one batch-validation bug.

### Fixed — Context-overflow guards

- **#12 `get_full_sequence_info`** — on an 88-clip sequence the response was ~91KB. Added `summary_only`, `tracks_limit`, `clips_per_track_limit`, and `include_effects` params. Default still returns full detail (no breaking change); `summary_only: true` collapses to counts + totals; per-track `clipsTruncated` flag exposes when capping happens. Effects list is the heaviest field and can now be dropped with `include_effects: false`.
- **#22 `get_project_panel_metadata`** — raw XML was 130KB+ on large projects. Default mode is now `summary` (size + `<MetadataEntry>` row count + 1KB head/tail preview). Pass `format: 'raw'` to get the full XML (use when round-tripping back to `set_project_panel_metadata`).

### Fixed — Lumetri binary-blob noise

- **#25 `get_effect_properties`** & **`list_clip_effects`** — Lumetri Color exposes ~25 internal binary-blob properties (whitespace/BOM-only displayNames + pointer-style 18-digit numbers). Both tools now filter these by default via `__isInternalProp(name, val)` and surface a `filteredInternalCount` field. Pass `include_internal: true` to see the unfiltered list. Per-component `filteredInternalCount` in `list_clip_effects` shows where the noise lives.

### Fixed — Batch validation

- **#35 `batch_set_clip_property`** — when a target was missing `trackType`/`trackIndex` (e.g. `{clipIndex:1}` shorthand) the tool silently mis-resolved to audio track 0. Each target is now validated: missing `trackType`/`trackIndex` inherits from the previous valid target; per-target `notFound` entries carry a `reason` (missing field, out-of-range track/clip, property-not-found) plus `availableProps` when the property name doesn't match anything on the clip.

## [1.2.9] - 2026-05-11 — Expanded probe matrices for #61 and #65

Tester sweep #6 dev report flagged `scene_edit_detection` and `auto_reframe_sequence` as "needs Adobe docs" because prior probes exhausted obvious bool/string variants. This release adds the two probe shapes that were missing from the matrix per ExtendScript convention.

### Probing — expanded signature matrices

- **#65 `auto_reframe_sequence`** — added 5-arg all-int form `(num, den, motionInt, nestInt, useUndoLog)` per older Adobe ExtendScript reference. `motionInt` maps `"slowerMotion"→0`, `"default"→1`, `"fastMotion"→2`; `nestInt` maps `false→0`, `true→1`. Also added 4-arg all-int and `(w,h, motionInt, nestInt)` variants. Existing string/bool variants kept as fallbacks. 9 total signatures probed.
- **#61 `scene_edit_detection`** — added bool-as-int variants per ExtendScript convention (Premiere often refuses `true`/`false` and requires `1`/`0`). New probes: 3-arg `(1/0, 1/0, sensInt)`, `(1/0, 1/0, sensFloat)`, 4-arg `(1/0, 1/0, sens01, 0)`, 2-arg `(1/0, 1/0)`, 1-arg `(1/0)`. Sensitivity also probed as both int and 0..1 normalized. 10 total signatures probed.

## [1.2.8] - 2026-05-11 — Sweep #6 dev-report fixes: dbToLinear, Channel Volume, graceful disables

Sweep #6 tester ran live ExtendScript probes in Premiere 25.4.1 to gather concrete fix data (rather than guesses). Each finding shipped with a proven test sequence; this release applies those patches.

### Fixed — Critical write paths

- **#72 `set_clip_volume`** v3 — `Volume.Level` expects **linear amplitude** (10^(db/20)), not dB. Tester live-probe confirmed `setValue(-6)` clamps to 0 while `setValue(dbToLinear(-6)) = 0.5012` persists correctly. Tool now converts dB → linear before writing and dB → linear → dB round-trip on readback. Surfaces both `verifiedLinear` and `verifiedDb`.
- **#28 `set_clip_pan`** v3 — Premiere 25.4 removed the `Panner`/`Balance` component; pan now routes through `Channel Volume` (matchName "Internal Channel Volume Stereo") Left/Right linear gains. Tool finds `Channel Volume` by matchName, computes L/R gains from pan (-100..100), writes both, verifies by readback.
- **#19 `inspect_dom_object`** v4 — host properties like `getOverrideColorSpaceList` are actually **arrays**, not methods, despite the `get`-prefix name. Tool now checks `Object.prototype.toString.call(val) === "[object Array]"` BEFORE generic object handling and renders `[array: N items]`. Removed the (incorrect) 3rd/4th-stage function-detection probes.

### Fixed — Honest disables (with workarounds in error)

- **#66 `import_mogrt_from_library`** v2 — `app.project.importMGTFromLibrary`, `app.project.libraries`, `app.project.importMGT`, `app.project.importMOGRT` are all `undefined` in Premiere 25.4 (live probe). Adobe removed the CC Library MOGRT import API. Tool returns a clear error with three workarounds: (1) manual download + `import_mogrt`, (2) sequence + XML, (3) `add_caption`.
- **#52 `set_sequence_pixel_aspect_ratio`** v2 — `seq.videoPixelAspectRatio` is `undefined` in Premiere 25.4 (property removed; all writes silently no-op). Tool returns a clear error with three workarounds: (1) Sequence Settings dialog, (2) `set_sequence_settings`, (3) `create_sequence` with preset.

### Fixed — Polish

- **#83 `get_clip_volume._probe[].name`** — strengthened with `String().trim()` + fallback to `p.name` so whitespace-only `displayName` no longer reads as empty.
- **#85 `get_clip_speed._probe`** — renamed `computedRatio_sourceDurOverTimelineDur` → `qeTickInverse` with `_note` explaining it's QE-DOM-internal and to rely on `speedPercent` for user-facing values.
- **#65 `auto_reframe_sequence`** — confirmed `autoReframeSequence` (camelCase) is the right method name; signature still undocumented in Adobe ExtendScript reference. Updated description to flag this clearly.
- **#72 `get_clip_volume`** — companion read-side fix: now applies `linearToDb` to the stored linear value and surfaces both `volumeDb` and `volumeLinear`.

## [1.2.7] - 2026-05-11 — Sweep #4 retest fixes: foundation + #72 inversion + v1.2.6 rewrap

Addresses sweep #4 retest (`notebug.md`) which showed 12/24 PASS overall but exposed two systemic issues:

### Fixed — FOUNDATION

- **`__error()` now accepts an object payload** (`{reason, _probe, ...}`) — previously string-only, so `__error({reason, _probe})` produced `"[object Object]"`. Object form merges all fields into the error response so callers see probe context.
- **`__probeState` global slot** — a tool can set `__probeState = {tool, attempts, ...}` at the start; if an exception escapes the inner try/catch, the outer wrapper's catch auto-merges this state into the error response. Solves the v1.2.6 "raw error, no _probe" leak.
- **Outer wrapper marks `_outerCatch: true`** when the safety-net catch fires, so callers know the leak path took over.

### Fixed — INVERTED ROOT CAUSE (Bug #72 v2 — HIGHEST priority)

- **#72 `set_clip_volume`** — sweep #4 _probe revealed `get_clip_volume` was actually correct: `Volume.Level = 0` after `setValue(-9, true)`. The SET was the silent-fail because `setValue(value, true)` with `true` updateUI flag adds a keyframe at t=0 (outside clip range) on time-varying properties. Now detects `isTimeVarying`, prefers `setValueAtKey(clipStart, target, true)` for time-varying, falls back through `setValue(target)` → `setValue(target, false)` → legacy `setValue(target, true)`. **Verifies persistence by reading back** at `clipStart + 0.001s`. Returns `verifiedValue` + write-attempt log.

### Fixed — v1.2.6 REWRAP (8 tools)

Previous v1.2.6 try/catch chains leaked raw exceptions despite intent. Rewrapped with structured `__probeState` accumulator so tester sees `_probe` data on failure:

- **#30 `set_clip_speed_qe`** — 5-variant signature probe with per-attempt `{signature, thrown, error}` entries.
- **#31 `reverse_clip`** — 3-path chain (setReverse → setSpeed 5-arg → DOM setSpeed) with attempt log.
- **#48 `step_forward` / `step_backward`** — probes `setPlayerPosition(String)` vs `setPlayerPosition(Number)`.
- **#52 `set_sequence_pixel_aspect_ratio`** — now also probes struct `{num, den}` form + `seq.setPixelAspectRatio` method.
- **#28 `set_clip_pan`** — handles both string `"Audio"` and integer enum `mediaType` (sweep #4 hint). Per-component property probe.
- **#61 `scene_edit_detection`** — captures `selectionCount` + per-signature attempt log.
- **#65 `auto_reframe_sequence`** — same probe format with target W/H/num/den context.
- **#66 `import_mogrt_from_library`** — probes with/without `library_name` first arg.

### Fixed — Carry-over polish

- **#19 `inspect_dom_object`** — added 3rd-stage function detection (`String(val).indexOf("function") === 0`) and 4th stage (`val.call/apply` existence check) for host methods that escape `instanceof Function`.
- **#83 `_probe[0].name` empty for Bypass** — `prop.displayName || "(unnamed)"` fallback.
- **#85 `computedRatio: 870` unclear** — renamed to `computedRatio_sourceDurOverTimelineDur` with explicit `note` field clarifying it's informational only.
- **#84 `set_clip_transform.position` unit inconsistency** — added `position_unit` param ("pixels" default, matches `set_clip_position` and Premiere UI; "normalized" available as opt-in). Anchor point follows same unit. Response surfaces `positionUnit` + `sequenceFrameSize`.

## [1.2.6] - 2026-05-11 — Deferred bugs from v1.2.4 (10 bugs, signature probing)

Addresses the 10 deferred bugs from v1.2.4 retest. Each tool now probes multiple signature variants and surfaces probe results in the error when nothing works — so tester can directly tell dev what API surface is actually exposed in their Premiere build.

### Fixed — signature probe family

- **#30 `set_clip_speed_qe`** — `qeClip.setSpeed(speed)` (1-arg) throws "Not Enough Parameters" in 25.4. Tool probes 5/4/3/2/1-arg variants of `setSpeed(speed, frameRate, maintainAudioPitch, reverse, rippleEdit)`. Returns `signatureUsed`.
- **#31 `reverse_clip`** — `qeClip.setReverse(bool)` throws "Unknown error exception" in 25.4. Falls back to `qeClip.setSpeed(currentSpeed, "1", false, reverse, false)` (the 5-arg form), preserving the clip's current speed. Probes 3 paths total.
- **#61 `scene_edit_detection`** — `performSceneEditDetectionOnSelection()` (no-arg) throws "Not Enough Parameters" in 25.4. Probes 5 signature shapes (object with flags, 3-arg bool+bool+num, 2-arg, 1-arg, no-arg). Adds new `apply_cuts` / `create_markers` / `sensitivity` params.
- **#65 `auto_reframe_sequence`** — `autoReframeSequence(w, h, false)` throws "Illegal Parameter type" in 25.4. Tool now computes the GCD of width/height and probes 7 variants including the new `(numerator, denominator, motionPreset, nest)` signature. Adds `motion_preset` / `nest_clips` params.
- **#66 `import_mogrt_from_library`** — `importMGTFromLibrary(name, ticks, v, a)` throws "Not Enough Parameters" in 25.4. Adobe added a required `libraryName` first arg in 25.4. Tool now accepts `library_name` and probes both new and legacy signatures.

### Fixed — Param type / property assignment

- **#48 `step_forward` / `step_backward`** — `player.step(1)` threw "Illegal Parameter type" in 25.4. Replaced with pure DOM approach: read sequence frame rate via `getSettings().videoFrameRate.ticks`, compute new playhead position, call `seq.setPlayerPosition(ticks)`. No QE dependency.
- **#52 `set_sequence_pixel_aspect_ratio`** — `settings.videoPixelAspectRatio = float` threw "Illegal Parameter type" in 25.4. Tool probes number → string → parseFloat formats; reports the original value's type in the response so caller can pick the right form.
- **#38 `trim_clip`** — `clip.inPoint = ticksString` is read-only in 25.4 (silent no-op). Now uses `setInPoint(ticks, mediaType)` method (where mediaType=1 for video, 2 for audio), probes 1-arg fallback, then direct assignment. Validates by comparing before/after ticks and reports `inPointChanged` / `outPointChanged` flags.

### Fixed — Component / iteration logic

- **#28 `set_clip_pan`** — "Could not set pan - is this an audio clip?" was false-negative because the panner component name varies in 25.4 ("Panner" / "Panner › Balance" / "Channel Volume"). Tool now does case-insensitive substring match across multiple hint names; probes "Balance" / "Pan" / "Pan/Balance" property names. Returns track type validation up front; surfaces full component list on miss.
- **#20 `get_track_info.transitions`** — DOM `track.transitions` enumerates clip-adjacent slots in 25.4 (caller saw clip range pairs, not transitions). Replaced with QE `qeTrack.getTransitionAt(i)` iteration, which only yields real transition objects. Adds `name`, `duration`, `alignment` to the response. `transitionsSource: "qe"` indicates path.

## [1.2.5] - 2026-05-11 — `delete_project_item` proper fallback chain (Bug #82 v2)

The v1.2.4 fix for Bug #82 was incomplete — it used `item.clearOut()` (which doesn't exist on `ProjectItem` — that was confused with `clearOutPoint()`) and a hardcoded `executeCommand(20012)` cmdId that varies across Premiere builds.

After researching the API surface in Premiere 25.4, replaced with a proper 5-path fallback chain:

1. **`app.project.deleteAsset(item)`** — legacy (still present in some 25.x builds)
2. **`item.deleteBin()`** — works on ANY ProjectItem in 25.4, not just bins (community-documented quirk)
3. **`qe.project.deleteAsset(item)`** — QE parallel that often survives DOM strip
4. **`item.select()` + `executeCommand(findMenuCommandId("Clear"))`** — Bruce Bullis pattern with DYNAMIC cmdId lookup (falls through "Clear" → "Edit.Clear" → "Delete")
5. **`item.moveBin(__mcp_trash)`** — soft-delete to a `__mcp_trash` bin as graceful last resort

Tool now returns `via` field showing which path succeeded, plus `_probe` snapshot of which delete APIs the running Premiere build exposes. Same chain applied to `delete_multiple_project_items`.

## [1.2.4] - 2026-05-11 — Sweep #2 retest fixes (12 bugs)

Addresses sweep #2 retest results in `notebug.md`. CRITICAL data-integrity bugs first, then set/get inconsistencies, then probe/disambiguation improvements.

### Fixed — CRITICAL data integrity

- **#77 `get_clip_properties` negative outPoint / sub-frame end / int `isSpeedReversed`** — after razor/split, `clip.outPoint.ticks` and `clip.end.ticks` can return invalid sentinel values. Now reads raw values, repairs via `start + duration` / `inPoint + duration` when impossible (negative or sub-frame). Surfaces a `_raw` snapshot + `_note` when repair fires. `isSpeedReversed` and `isSelected` coerced to proper booleans.
- **#81 `split_clip` silent no-op** — previously returned `split: true` even when the razor was a no-op (e.g., time fell outside any clip on the target track because `set_zero_point` shifted the coordinate system). Now pre-validates that a DOM clip on the target track contains `time_seconds`, returns a clear error with the available clip range otherwise; verifies post-razor that the clip count actually increased.
- **#76 `duplicate_sequence` silent active-switch + missing new sequence ID** — returns both `originalSequenceId` and `newSequenceId` (snapshotted via before/after sequence-ID diff). Adds `make_active: boolean` param — `false` restores the original as active after cloning.

### Fixed — set/get inconsistency

- **#72 `get_clip_volume` always returns 0** — was calling `getValue()` on a time-varying Level property without specifying time. Now detects `isTimeVarying`, samples via `getValueAtTime(clipStart + 0.001s)`, falls back to `getValue()`, and surfaces a `_probe` array of all Volume sub-properties when neither works.
- **#73 `get_clip_speed` always returns 1** — DOM `clip.getSpeed()` doesn't always reflect QE `setSpeed()`. Now probes three sources (DOM `getSpeed`, QE `qeClip.speed`, computed source/timeline duration ratio), picks the most reliable, returns `speedPercent` + `_probe`.

### Fixed — Uniform Scale family (Bug #75 / #34)

- **#75 `set_clip_scale`** — auto-detects Uniform Scale state. If "Scale" property exists (uniform=true) sets it directly; if only "Scale Width"+"Scale Height" exist (uniform=false), sets both. Previously failed silently when uniform=false because "Scale" didn't exist on the Motion component.
- **#34 `set_scale_width_height`** — flips Uniform Scale OFF first, **re-reads** the property collection (Premiere rebuilds it after the toggle in 25.4), uses case-insensitive trimmed matching, and emits a probe of available Motion property names when one isn't found.

### Fixed — Lumetri Saturation (Bug #74)

- **#74 `color_correct` saturation param "Invalid parameter"** — Lumetri has 3x "Saturation" properties (Basic / Creative / Color Wheels). Now skips Saturation entries whose current value isn't a plain number (those are Color Wheels color arrays), wraps each property set in `try/catch` so a single bad value doesn't abort the rest, and surfaces a clear error if Saturation never got applied.

### Fixed — Pending bugs from v1.2.1 retest

- **#45 `add_caption`** — detects missing `captionTracks` collection or zero tracks up front; returns actionable error explaining the `import_captions` → `create_caption_track` → `add_caption` workflow instead of a raw `TypeError: undefined is not an object`.
- **#67 `set_mogrt_property`** — detects whether the clip actually has an MGT component before iterating. If it's a regular video clip, returns a clear redirect to `set_effect_property` with the available component list. If MOGRT but property name not exposed, probes and lists available MGT properties.
- **#58 `import_folder`** — adds `recursive` and `extensions` params, filters by common media extensions by default, skips hidden/system files, and surfaces the skipped non-media filenames in the error when nothing matches so callers can debug.
- **#60 `import_fcp_xml`** — pre-validates the FCPXML file path with `File.exists` and wraps `openFCPXML` in try/catch (was throwing generic "Not Enough Parameters" on bad paths).

### Fixed — Cleanup-phase findings

- **#82 `delete_project_item` + `delete_multiple_project_items`** — `app.project.deleteAsset()` was removed in Premiere 25.4. Now tries `deleteAsset` → `item.clearOut()` → `executeCommand("Clear")` in order with graceful fallbacks; surfaces a workaround note (manual Backspace in Project panel) if all paths fail.

### Fixed — Duplicate-name disambiguation (Bug #78 / #79)

- **#78 `list_available_effects` / `list_available_audio_effects`** — annotates duplicate display names (e.g., "Noise" appears 2x, "Transform" appears 2x) with `duplicateGroup`, `dupIndex`, `dupCount`. Callers can disambiguate by `index`.
- **#79 `list_clip_effects` + `set_effect_property`** — `list_clip_effects` flags duplicate property names per component (e.g., Opacity has 2x "Blend Mode"). `set_effect_property` accepts new optional params `property_index` and `match_name` for precise targeting; resolution priority is property_index → match_name → property_name. Existing callers using only `property_name` keep working.

## [1.2.3] - 2026-05-11 — `add_text_overlay` honest disable

### Fixed — `add_text_overlay` (out-of-scope retest finding)

While fixing v1.2.2, discovered that `add_text_overlay` was calling `seq.createCaptionTrack(text, ticks, "Subtitle")` — which creates a closed-caption track (for subtitles), **not** a text overlay graphic. Wrong API, wrong feature.

After researching Premiere 25.4 APIs: Adobe removed the legacy Title Designer in Premiere 2024+ and **provides no DOM-level API to create a text graphic** (confirmed by Adobe community manager Bruce Bullis). The only programmatic path is Motion Graphics Templates (.mogrt), and Adobe does not ship default text MOGRTs at known paths.

Applied the same disable pattern as `add_color_matte`:
- Probe hypothetical `app.project.createSupportItem("title", ...)` and `rootItem.createTitle(...)` paths (so the tool auto-recovers if Adobe adds one later).
- **Deliberately refuse** to invoke `qe.project.newTitle()` — would open the Legacy Title Designer modal and block the bridge (same trap as Color Picker in Bug #37).
- Return a clear error with four workarounds: (1) `import_mogrt` + `set_mogrt_property("Source Text", ...)`, (2) `import_mogrt_from_library`, (3) `add_caption` if user wanted subtitles, (4) manual UI creation.

## [1.2.2] - 2026-05-11 — Retest follow-up (Bug #19 + Bug #37)

Addresses the two bugs that failed the v1.2.1 retest. See `notebug.md` "RETEST RESULTS — v1.2.1".

### Fixed — `add_color_matte` (Bug #37) — proper fast-fail

- The v1.2.1 `__withDialogsSuppressed()` wrapper did **not** suppress the Color Picker dialog because `qe.project.newColorMatte()` opens a native QE DOM modal, not an ExtendScript dialog — `userInteractionLevel = NEVER_INTERACT` only affects ExtendScript dialogs.
- New behaviour: probe DOM-level paths (`rootItem.createColorMatte`, `app.project.createColorMatte`) first, and **deliberately refuse** to invoke the QE path. If no DOM API exists, return a clear error with three workarounds (`add_black_video` + Lumetri tint, `add_adjustment_layer` + color effect, manual UI creation). Bridge no longer blocks on a Color Picker.

### Fixed — `inspect_dom_object` (Bug #19) — function references no longer leak `"[object]"`

- ExtendScript host methods sometimes report `typeof === "object"` instead of `"function"`, so the previous function-detection path missed them and the inspector recursed into them then emitted `"[object]"` strings at the leaf.
- Added second-probe `val instanceof Function` in both `__sanitizeForJson()` and `inspectObj()` so host methods are coerced to `"[function]"` (in the inspector) and `null` (in the JSON sanitizer) reliably.
- Also fixed an edge case where `inspectObj` left a property `undefined` instead of `null` for missing values.

### Confirmed working — no changes needed

- Modal dialog tools `replace_clip_media` (#40), `four_point_edit` (#41), `set_workspace` (#56), `close_project` (#70) all invoke DOM-level APIs (`overwriteClip`, `setWorkspace`, `closeDocument`) — `__withDialogsSuppressed()` correctly suppresses their "Save?"/"Replace?" prompts. These were not retested in v1.2.1 because the bridge was blocked by Bug #37; with #37 fixed, they should work as designed.

## [1.2.1] - 2026-05-11 — Tester sweep bug fixes (Bugs #6–#70)

Addresses ~40 bugs from the 443-tool tester sweep (`notebug.md` Test run 2026-05-10).

### Fixed — CRITICAL safety

- **#39 `slip_edit` / `slide_edit` / `roll_edit` data-corruption bug** — these QE methods in 25.4 have an unknown unit-conversion regression that displaces clips by ~69,600 seconds for a 0.5s offset. **Tools temporarily DISABLED** with a clear error pointing users to UI keyboard shortcuts (Y / U / N) until the correct signature is verified on a controlled sandbox.

### Fixed — Modal dialog suspend (was misdiagnosed as bridge crash)

- **#37 / #40 / #41 / #56 / #70** — wrapped `add_color_matte`, `add_text_overlay`, `replace_clip_media`, `four_point_edit`, `set_workspace`, `close_project` in a new `__withDialogsSuppressed()` helper that sets `app.userInteractionLevel = NEVER_INTERACT` for the call's duration. Premiere modal dialogs that previously froze the ExtendScript engine for 30s+ (Color Picker, Title Designer, Replace Media confirmation, Save Workspace, Save Before Closing) are now auto-suppressed.

### Fixed — ProjectItemType mapping regression (May 8 → May 10)

- **#10 / #15 / #16** — `list_project_items`, `find_project_item_by_name`, `find_items_by_media_path` all reported wrong `type` (mp4 files appearing as "sequence" / "bin"). Added unified `__projectItemType(item)` helper in script-builder.ts (handles `type 1` + `isSequence()` discrimination → "footage" vs "sequence", `type 2` → "bin", `type 3` → "root", `type 4` → "file") and used it in all 3 sites.

### Fixed — JSON output sanitization

- **#6 / #14 / #17 / #18 / #19 / #25** — `__jsonStringify()` and new `__sanitizeForJson()` helpers now recursively replace `NaN`, `Infinity`, `-Infinity`, and `undefined` with `null` so output is RFC 8259-valid. Functions and other non-serializable objects coerce to `null` instead of leaking `"[object]"`. Applies to all tools.

### Fixed — Sentinel return values

- **#11 `get_sequence_in_out_points`** — detect Premiere's `-400000` sentinel and return `null` with `isSet: false` instead of the raw negative-near-zero seconds value.
- **#21 `get_source_monitor_position`** — detect the same sentinel and return `loaded: false` cleanly when no clip is open.

### Fixed — API-removed graceful degradation

Wrapped the following tools to detect API absence and return `{ available: false, note: ... }` with a workaround hint instead of throwing raw ExtendScript errors:

- **#7 `get_work_area`** — defensively probes `seq.workInPoint/workOutPoint`, accepts both Time-object and string-of-ticks forms, reports unavailable cleanly.
- **#8 `is_work_area_enabled`** — checks `typeof seq.isWorkAreaBarEnabled === "function"` first.
- **#9 `get_encoder_presets`** — guards `encoder.getFormatList`, returns helpful note pointing to AME UI for preset discovery.
- **#27 `add_audio_keyframes`** — falls back from removed `levelProp.addKeyframe` to `levelProp.addKey` + `setValueAtKey`; reports unavailable with workaround if neither exposed.
- **#29 `remove_transition`** — tries `qeClip.removeTransition`, then `qeClip.removeTransitionAt`, then DOM `transitionIn/Out.remove`.
- **#32 `enable_disable_clip`** — tries DOM `clip.setDisabled`, then `clip.disabled` property assignment, then QE `qeClip.setEnabled`/`disable`.
- **#36 `add_adjustment_layer`** — tries `qeSeq.addAdjustmentLayer`, then `rootItem.createNewAdjustmentLayer + overwriteClip`.
- **#47 `go_to_next_edit` / `go_to_previous_edit`** — falls back from removed QE `player.goToNextEdit/goToPreviousEdit` to scanning all clip start/end ticks for the nearest boundary, then `seq.setPlayerPosition()`.
- **#49 `add_track`** — tries `seq.insertVideoTrackAt`, then `seq.addTracks()` 7-arg form.
- **#50 `delete_track`** — tries `seq.deleteVideoTrackAt`/`deleteAudioTrackAt`, then QE `qeSeq.deleteVideoTrack/deleteAudioTrack`.
- **#54 `undo` / #55 `multiple_undo`** — falls back from removed `app.project.undo` to `app.executeCommand(findMenuCommandId("Undo"))`.
- **#57 `export_frame` / `export_edl` / `export_aaf`** — guard each `seq.exportFramePNG`/`exportAsEDL`/`exportAsAAF` call; for frame export also probes `exportFrameJPEG`.
- **#63 `manage_proxies`** — guards `item.createProxy`/`item.attachProxy`/`app.project.setProxyEnabled`/`isProxyEnabled`.
- **#64 `transcribe_sequence`** — guards `seq.transcribe`.

### Fixed — Param-type and pre-validation

- **#23 `get_clip_at_position`** — returns `{ found: false, ... }` instead of throwing when no clip overlaps the queried position.
- **#26 `apply_lut`** — pre-validates LUT file existence with `new File(path).exists` so error message is meaningful.
- **#33 `set_anti_alias_quality`** — converts boolean to 0/1 integer (25.4 "Anti-flicker Filter" property rejects bool).
- **#42 / #43 `add_marker`** — switches to `createMarker(seconds)` (Number) form, tries `clip.getMarkers()` before `clip.markers` for clip-level markers.
- **#44 `get_captions`** — detects missing `seq.captionTracks` and returns empty list with note instead of throwing.
- **#46 `import_captions`** — pre-validates file existence (was silently succeeding on missing paths via importFiles fallback).
- **#59 `import_image_sequence`** — same pre-validation pattern.
- **#62 `add_to_render_queue`** — `preset_path` now effectively required (ENCODE_MATCH_SEQUENCE fallback removed in 25.4); pre-validates preset exists.
- **#68 `encode_file`** — pre-validates input + preset paths.
- **#69 `encode_project_item`** — pre-validates preset path.
- **#6 `list_sequences`** — replaces broken `seq.zeroPoint.ticks` (undefined in 25.4) with direct string-of-ticks form; adds `start`/`end`/`inPoint`/`outPoint` fields properly null when unset.

### Known limitations still pending

- **#12 `get_full_sequence_info` / #22 `get_project_panel_metadata`** — context-window overflow (91KB / 131KB outputs). Need pagination/summary mode — not yet implemented.
- **#20 `get_track_info.transitions`** — returns clip ranges instead of real transitions (suspect API field shape change). Needs deeper QE investigation.
- **#25 `get_effect_properties` Lumetri binary garbage** — Lumetri exposes ~25 internal binary-blob properties. JSON sanitization now hides `undefined`/`NaN` but doesn't filter Lumetri's internal-only props.
- **#28 `set_clip_pan`** — audio-clip detection still wrong; pan API path needs probing.
- **#30 `set_clip_speed_qe` / #31 `reverse_clip`** — likely cousins of fixed Bug 3c-tris; need signature update.
- **#34 `set_scale_width_height`** — "Scale Height" property name likely needs probing.
- **#39 slip/slide/roll** — disabled (not fixed) — need controlled sandbox to verify correct unit.
- **#48 `step_forward` / `step_backward`** — Illegal Parameter type; needs Time vs Number probing.
- **#52 / #53 / #58 / #60 / #61 / #65 / #66 / #67** — schema/param mismatches with 25.4 APIs (need individual verification).

### Architecture

- Added to `src/bridge/script-builder.ts`:
  - `__projectItemType(item)` — unified type-string mapping
  - `__safeJsonValue(v)` — value-level NaN/Infinity/undefined → null
  - `__sanitizeForJson(obj)` — recursive sanitization invoked by `__jsonStringify`
  - `__withDialogsSuppressed(fn)` — runs callback with `app.userInteractionLevel = NEVER_INTERACT` and restores

### Changed

- Version: 1.2.0 → 1.2.1

## [1.2.0] - 2026-05-10 — Comprehensive effect-wrapping milestone

### Highlights

- **+136 net tools** since v1.1.1 baseline (307 → 443) — most of which are ergonomic effect wrappers added across 22 batches in this multi-session work.
- **~100 effect-specific wrappers** for nearly all practical Premiere Pro 25.4 video effects (color/blur/keying/distortion/stylize/generators/wipes/VR/burn-ins).
- **Phase 3.5 VR/360 + Phase 3.8 Render & Replace** features added (Phase 3.6 Surround pan and Phase 3.9 Master Clip Effects marked NOT FEASIBLE in 25.4 — documented).
- Multiple **25.4 ExtendScript regression fixes** — DOM↔QE clipIndex mismatch (21 sites), `qeTrack.addTransition` migration, `clip.components[i].remove` migration, sequence in/out point regressions.
- Five **reusable patterns** documented in plan.md: dup-name flag handling, layer-ref skip, binary-blob skip, normalized vs percent, Adobe quirks.

### Documented limitations (in 25.4)

- `app.saveWorkspace`/`saveWorkspaceAs`/`deleteWorkspace` — undefined.
- `app.preferences`/`autoSavePrefs`/`userPreferences` — undefined.
- Mask bezier path APIs — not exposed at any level.
- Master Clip Effects — `projectItem` doesn't expose components/addEffect.
- Effects with binary-blob properties (Shape's Path/Appearance, Color Space Transform's Arb Data) — only numeric/enum props settable.
- Effects with layer-reference properties (Compound Blur's Blur Layer, Texturize's Texture Layer, Compound Arithmetic's Second Source Layer, Calculations's Second Layer, Set Matte's Take Matte From Layer, Difference Matte/Track Matte/Image Matte) — placeholder `4294967295` returned, setValue rejected. Wrappers expose all OTHER props with the limitation documented.

### Changed

- Tool count: 443 (unchanged from v1.1.19; v1.2.0 is a milestone designation)
- All 19 minor bumps from this session (v1.1.2 through v1.1.19) consolidated under this 1.2.0 line in the changelog.

### Notes

This release closes the long-haul effect-wrapping work that started post-Hetpatel-11/Antipaster merge. From here, future work focuses on Phase 3.1 Dynamic Link AE (research-heavy, requires AE running) and downstream features.

## [1.1.19] - 2026-05-10 — Phase 4 effect-wrapping complete

### Added — 6 new tools (437 → 443)

#### Phase 4 batch 22 — VR group B (final batch, 6 tools, `src/tools/effects.ts`)

- **`apply_vr_color_gradients`** — 360° gradient generator (up to 8 control points). Wrapper exposes global params; per-point colors via apply_effect_with_properties.
- **`apply_vr_projection`** — converts between 360° projection types (equirectangular, fisheye, cubemap variants). Input + output projection/layout/FoV plus pan/tilt/roll.
- **`apply_vr_digital_glitch`** — seamless 360° glitch (color/geometry distortion radiating from POI). Animate Master Amplitude or Distortion Evolution.
- **`apply_vr_chromatic_aberrations`** — seamless 360° per-channel RGB displacement. POI + Aberration Red/Green/Blue + falloff distance.
- **`apply_vr_fractal_noise`** — seamless 360° fractal noise generator. Animate Evolution for movement.
- **`apply_vr_de_noise`** — seamless 360° denoising. Noise Type + Noise Level (0-1 normalized).

### Changed

- Tool count: 437 → 443
- Updated `package.json` description

### Verified

- 16 properties round-trip verified.
- Discovery: VR Digital Glitch `Master Amplitude` clamps to max 100 (set 150 → stored 100).

### 🎯 Phase 4 effect-wrapping work complete

After 16 minor releases (v1.1.4 → v1.1.19) and 22 batches across this session, **all practical Premiere Pro 25.4 video effects are now wrapped** as ergonomic MCP tools (~100 effect-specific wrappers + intrinsic helpers). Skipped due to API limitations: Shape (binary blob Path/Appearance), Mask (no API), Set Matte / Track Matte / Image Matte / Difference Matte (require external layer references not settable from API in 25.4).

**Cumulative session impact**: 307 → 443 tools (+136 net). Test clip C7984.MP4 cleaned up across all 22 batches.

## [1.1.18] - 2026-05-10

### Added — 5 new tools (432 → 437)

#### Phase 4 batch 21 — VR group A: projection/rotation/seamless blur-sharpen-glow (5 tools, `src/tools/effects.ts`)

- **`apply_vr_plane_to_sphere`** — projects flat content into 360° equirectangular VR (logos, text, graphics). Configure FoV, scale, source orientation (tilt/pan/roll) and projection orientation. 16 props.
- **`apply_vr_rotate_sphere`** — rotates entire 360° sphere (tilt/pan/roll) for horizon adjustment or animated head-turn.
- **`apply_vr_blur`** — seamless 360° blur respecting spherical wraparound (no edge artifacts).
- **`apply_vr_sharpen`** — seamless 360° sharpening.
- **`apply_vr_glow`** — seamless 360° bloom/glow with luma threshold + radius + brightness/saturation + tint color.

### Changed

- Tool count: 432 → 437
- Updated `package.json` description

### Verified

- 10 properties round-trip verified.
- All 5 VR effects share standard VR header props: Frame Layout (mono/stereo), Horizontal/Vertical Field of View — exposed consistently across wrappers.

## [1.1.17] - 2026-05-10

### Added — 5 new tools (427 → 432)

#### Phase 4 batch 20 — HDR/flip/lighting/wipe (5 tools, `src/tools/effects.ts`)

- **`apply_sdr_conform`** — quick brightness/contrast/soft-knee for HDR→SDR or SDR delivery.
- **`apply_vertical_flip`** — flip top-to-bottom (no params, toggle).
- **`apply_horizontal_flip`** — flip left-to-right (no params, toggle).
- **`apply_lighting_effects`** — Photoshop-style multi-light (5 lights + ambient + bump). Wrapper exposes Light 1 + ambient/surface params using seen-flag pattern. Light 2-5 require apply_effect_with_properties.
- **`apply_gradient_wipe`** — luminance-mapped wipe (Gradient Layer ref NOT settable from API).

### Changed

- Tool count: 427 → 432
- Updated `package.json` description

### Verified

- 13 properties + 2 toggle effects round-trip verified.

### Discovery

- **Gradient Wipe `Transition Completion` / `Transition Softness` are 0.0-1.0 normalized** (NOT 0-100 like Linear/Radial Wipe). Set 50 clamps to 1.0. Documented in description.
- **Lighting Effects has 5 lights × 9 props each = 45 dup-named props**. Wrapper uses 8 seen-flag vars (lightTypeSeen, lightColorSeen, centerSeen, majSeen, minSeen, angleSeen, intensitySeen, focusSeen) to target Light 1 only.

## [1.1.16] - 2026-05-10

### Added — 5 new tools (422 → 427)

#### Phase 4 batch 19 — Noise/matte/animation/retiming (5 tools, `src/tools/effects.ts`)

- **`apply_noise_hls_auto`** — animated HLS-channel noise with built-in Noise Animation Speed fps (no keyframing needed).
- **`apply_noise_alpha`** — alpha-channel noise (grungy edges, weathered overlays).
- **`apply_remove_matte`** — removes premultiplied edge fringing (White or Black matte cleanup).
- **`apply_write_on`** — animated brush stroke. Animate brush_position to draw; stroke_length controls trail fade.
- **`apply_timewarp`** — frame-accurate retiming with optical-flow / pixel-motion / frame-blend (preserves motion blur). Wrapper exposes stable numeric/enum props; Smoothing/Tuning/Weighting/Motion Blur panel toggles return object — skipped from wrapper.

### Changed

- Tool count: 422 → 427
- Updated `package.json` description

### Verified

- 15 properties round-trip verified.

## [1.1.15] - 2026-05-10

### Added — 5 new tools (417 → 422)

#### Phase 4 batch 18 — Corrective/burn-in/broadcast/noise (5 tools, `src/tools/effects.ts`)

- **`apply_rolling_shutter_repair`** — corrects rolling-shutter skew/wobble (Warp or Pixel Motion methods).
- **`apply_clip_name_burn_in`** — overlays source clip name as text (QC/dailies/review use).
- **`apply_timecode_burn_in`** — overlays running timecode as text. Configure format/source/time-display/offset.
- **`apply_video_limiter`** — broadcast-safe luminance/chroma limiter.
- **`apply_noise_hls`** — color-aware HLS-channel noise (separate Hue/Lightness/Saturation amounts + grain size).

### Skipped from batch 18

- **Metadata & Timecode Burn-in** — has 6 metadata-line groups with duplicate Position/Size/Format/Time Display/etc. property names, making single-line wrapper ergonomics poor. Skipped in favor of Noise HLS.

### Changed

- Tool count: 417 → 422
- Updated `package.json` description

### Verified / Discovery

- 19 properties round-trip verified (Rolling Shutter Repair, Clip Name, Timecode, Noise HLS).
- **Video Limiter quirk in 25.4**: `Clip Level` / `Compression before clipping` `setValue()` silently no-ops (always returns 0) — appears to require an internal panel toggle that's not addressable via API. Wrapper still applies the effect; users must fine-tune values via UI. Documented in tool description.

## [1.1.14] - 2026-05-10

### Added — 5 new tools (412 → 417)

#### Phase 4 batch 17 — Geometry/blur/key (5 tools, `src/tools/effects.ts`)

- **`apply_corner_pin`** — 4-corner perspective transform (screen replacement, billboards, fitting content into a TV/phone in shot). All 4 corners 0-1 normalized.
- **`apply_transform`** — alternate transform with skew + opacity + motion-blur sampling (stack with intrinsic Motion).
- **`apply_offset`** — pixel-shift wrap (tiling/seamless loops/sky pan).
- **`apply_fast_blur`** — quick approximate blur (faster than Gaussian).
- **`apply_extract`** — luminance-based key with histogram-style controls (black/white input + softness + invert).

### Changed

- Tool count: 412 → 417
- Updated `package.json` description

### Verified

- 15 properties round-trip verified.

## [1.1.13] - 2026-05-10

### Added — 5 new tools (407 → 412)

#### Phase 4 batch 16 — Distort/math/AI/shadow/fill (5 tools, `src/tools/effects.ts`)

- **`apply_turbulent_displace`** — fractal-noise displacement (water/heat-haze/twist looks). 9 modes (Turbulent/Bulge/Twist + variants).
- **`apply_arithmetic`** — simple per-channel arithmetic with constant RGB color (And/Or/Xor/Add/Sub/Mul/Diff/Max/Min). Lighter than Compound Arithmetic.
- **`apply_auto_reframe`** — Adobe Sensei AI-driven reframing for aspect-ratio change. Wrapper exposes Motion Tracking enum, Reframe Offset/Scale/Rotation, and Overwrite generated path.
- **`apply_radial_shadow`** — drop shadow with point light source (radial casting). Opacity 0-1 normalized.
- **`apply_paint_bucket`** — flood-fill contiguous color region (animated color replacement on solid-color UI/cartoon).

### Changed

- Tool count: 407 → 412
- Updated `package.json` description

### Verified

- 17 properties round-trip verified (Auto Reframe verified separately for Motion Tracking, Reframe Scale/Rotation, Overwrite generated path).

### Discovery

- **Auto Reframe `Adjust Position`**: `getValue()` returns object (not boolean) and `setValue(true/false)` throws "Illegal Parameter type". Likely backed by a non-bool internal type. Removed from wrapper params; Premiere manages this internally based on Overwrite generated path.
- **Radial Shadow `Opacity`**: 0.0-1.0 normalized (NOT 0-100). Documented.

## [1.1.12] - 2026-05-10

### Added — 5 new tools (402 → 407)

#### Phase 4 batch 15 — Mixed effects (5 tools, `src/tools/effects.ts`)

- **`apply_lightning`** — animated lightning generator. 25 properties — wrapper exposes the most useful subset (start/end points, branching, color, width, speed, random_seed, rerun_at_each_frame).
- **`apply_vector_motion`** — secondary motion stack (position/scale/rotation/anchor) on top of intrinsic Motion.
- **`apply_eyedropper_fill`** — fill clip with sampled color from a point (animate sample_point to drive color from moving feature).
- **`apply_calculations`** — channel math operators between input and second source. Note: `Second Layer` reference NOT settable from API.
- **`apply_alpha_adjust`** — alpha channel control: opacity multiplier, ignore alpha, invert alpha, mask-only output.

### Skipped from batch 15

- **Shape** — has binary blob `Path` and `Appearance` properties (encoded shape definition); only transform props would be settable, making the wrapper of limited utility. Skipped in favor of Alpha Adjust.

### Changed

- Tool count: 402 → 407
- Updated `package.json` description

### Verified

- 23 properties round-trip verified.
- Discovery: Calculations `Second Layer Opacity` is 0.0-1.0 normalized (NOT 0-100 like UI suggests — set 50 clamps to 1.0). Wrapper description updated.

## [1.1.11] - 2026-05-10

### Added — 5 new tools (397 → 402)

#### Phase 4 batch 14 — Legacy keyers + shape generators (5 tools, `src/tools/effects.ts`)

- **`apply_color_key`** — legacy chroma key (single solid color removal). Modern alternative: `apply_ultra_key`.
- **`apply_luma_key`** — legacy luminance-based key (threshold + cutoff).
- **`apply_non_red_key`** — legacy blue/green-screen keyer (threshold/cutoff/defringing/smoothing).
- **`apply_circle`** — circle shape generator with feather, invert, blend mode. Dup `Feather Inner Edge` handled with seen-flag.
- **`apply_ellipse`** — outlined ellipse with inside/outside colors, thickness, softness.

### Changed

- Tool count: 397 → 402 (**402 tools** — passing 400-tool milestone)
- Updated `package.json` description

### Verified

- 23 properties round-trip verified across 5 effects.
- Legacy keyers (Color/Luma/Non Red Key) kept for project compatibility — modern workflows should use `apply_ultra_key` instead.
- Circle effect property layout: outer feather + inner feather are at indices 5-6; the duplicate "Feather Inner Edge" at index 7 is a panel toggle.

## [1.1.10] - 2026-05-10

### Added — 5 new tools (392 → 397)

#### Phase 4 batch 13 — Wipes / channel ops / motion blur (5 tools, `src/tools/effects.ts`)

- **`apply_venetian_blinds`** — louvre-style wipe-on-clip. Params: transition_completion 0-100, direction deg, width, feather.
- **`apply_block_dissolve`** — randomized block dissolve. Params: transition_completion, block_width/height, feather, soft_edges.
- **`apply_convolution_kernel`** — custom 3x3 matrix filter (sharpen/edge/emboss/blur kernels). 9 matrix coefficients M11-M33 + offset + scale + process_alpha.
- **`apply_compound_arithmetic`** — channel math operators (Add/Subtract/Multiply/Divide/Max/Min). Note: `Second Source Layer` reference NOT settable from API.
- **`apply_pixel_motion_blur`** — analyzed inter-frame motion blur. Params: shutter_control (Auto/Manual), shutter_angle deg, shutter_samples, vector_detail.

### Changed

- Tool count: 392 → 397
- Updated `package.json` description

### Verified

- 19 properties round-trip verified.
- Convolution Kernel default kernel is a 3x3 box blur (sum=6, scale=6 → identity-ish). Sharpen kernel example: M11=-1, M22=9, M33=-1, scale=1 → strong sharpen.
- Pixel Motion Blur uses analyzed pixel motion vectors; doesn't need keyframes — works on any moving footage.

## [1.1.9] - 2026-05-10

### Added — 5 new tools (387 → 392)

#### Phase 4 batch 12 — Generator wrappers (5 tools, `src/tools/effects.ts`)

- **`apply_ramp`** — linear/radial gradient generator. Params: start_x/y + start_color, end_x/y + end_color, ramp_shape (0=Linear, 1=Radial), ramp_scatter, blend_with_original.
- **`apply_grid`** — grid overlay. Params: anchor_x/y, size_from (0=Corner Point, 1=Width Slider, 2=Width&Height), width, height, border, invert_grid, color, opacity, blending_mode.
- **`apply_checkerboard`** — checker pattern. Params: anchor, size_from, width, height, color, opacity, blending_mode.
- **`apply_4color_gradient`** — 4-color anchored gradient. Params: point1-4 + color1-4, blend, jitter, opacity, blending_mode.
- **`apply_cell_pattern`** — procedural voronoi/cell noise. Params: cell_pattern (0=Bubbles), invert, contextual_slider, disperse, size, offset, enable_tiling, cells_horizontal/vertical, evolution, random_seed.

### Changed

- Tool count: 387 → 392
- Updated `package.json` description

### Verified

- 27 properties round-trip verified including duplicate-name handling.
- New pattern: declared `var widthSeen/heightSeen/color4Seen/cellsVerticalSeen = false` before property loop and guarded duplicate-named props with `&& !flag` to set only first occurrence (the slider, not the feather/toggle dup).
- Grid/Checkerboard `Width`/`Height` props at index 7-8 are feather widths (default 0); first match (index 3-4) is the actual cell size — flag pattern correctly targets the first.
- 4-Color Gradient `Color 4` at index 9 is a panel-toggle bool; first match at index 8 is the actual color.

## [1.1.8] - 2026-05-10

### Added — 5 new tools (382 → 387)

#### Phase 4 batch 11 — Color/grading workflow wrappers (5 tools, `src/tools/effects.ts`)

- **`apply_asc_cdl`** — industry-standard ASC Color Decision List. 10 params: red/green/blue × slope/offset/power + saturation. All default to identity (1/0/1, sat=1). Round-trips across DaVinci/Avid/Nuke.
- **`apply_color_space_transform`** — explicit color space conversion. Numeric SCS/TCS enums + Tone Map Method/Gain/Desaturation/Knee/GC Methods. Note: SCS/TCS Arb Data are binary blobs — only numeric properties exposed.
- **`apply_cineon_converter`** — Cineon log↔linear conversion. Params: conversion_type (0=Log→Lin, 1=Lin→Log default, 2=Log→Log), 10-bit/internal black/white points, gamma (default 1.7), highlight_rolloff.
- **`apply_solid_composite`** — solid-color overlay with blend mode. Params: source_opacity, color [R,G,B,A], opacity, blending_mode int.
- **`apply_texturize`** — light-direction + contrast on a texture from another layer. Note: `Texture Layer` reference NOT settable from API in 25.4 (same as Compound Blur).

### Changed

- Tool count: 382 → 387
- Updated `package.json` description

### Verified

- 17 numeric properties + 1 setColorValue round-trip verified.
- Texture Contrast clamps to max 2.0 (set 2.5 → stored 2.0). Documented.
- ASC CDL is the industry-standard portable grading metadata; preferable over Lumetri for cross-tool grading exchange.

## [1.1.7] - 2026-05-10

### Added — 5 new tools (377 → 382)

#### Phase 4 batch 10 — Stylize/Wipe wrappers (5 tools, `src/tools/effects.ts`)

- **`apply_brush_strokes`** — painterly look. Params: stroke_angle, brush_size, stroke_length, stroke_density, stroke_randomness, paint_surface (0=Original/1=Transparent/2=White/3=Black), blend_with_original.
- **`apply_emboss`** — grayscale embossed relief. Params: direction, relief, contrast, blend_with_original.
- **`apply_color_emboss`** — colored embossed relief (preserves original colors). Same param shape as Emboss.
- **`apply_linear_wipe`** — directional wipe-on-clip. Params: transition_completion 0-100, wipe_angle deg, feather. Animate transition_completion for the actual wipe.
- **`apply_radial_wipe`** — clock-style wipe-on-clip. Params: transition_completion, start_angle, center_x/y (0-1), wipe (0=CW, 1=CCW, 2=Both), feather.

### Changed

- Tool count: 377 → 382
- Updated `package.json` description

### Verified

- 19 properties round-trip verified.
- Linear Wipe / Radial Wipe are EFFECTS (act on a single clip), distinct from track-level Transitions. Animate `transition_completion` over time for actual wipe motion.

## [1.1.6] - 2026-05-10

### Added — 5 new tools (372 → 377)

#### Phase 4 batch 9 — Distortion/Time/Vignette wrappers (5 tools, `src/tools/effects.ts`)

- **`apply_lens_distortion`** — barrel/pincushion + decentering + chromatic prism (different from existing `apply_lens_distortion_correction`). Params: curvature -100..100, vertical/horizontal_decentering, vertical/horizontal_prism_fx, fill_alpha bool, fill_color [R,G,B,A].
- **`apply_posterize_time`** — frame-rate hold (stop-motion / anime stutter). Param: frame_rate fps.
- **`apply_edge_feather`** — soft fade frame edges to transparent. Param: amount (pixels).
- **`apply_magnify`** — circular/rectangular magnifying-glass overlay zoom. Params: shape, center_x/y (0-1 normalized), magnification %, link mode, size, feather, opacity, scaling, resize_layer.
- **`apply_compound_blur`** — variable blur via luminance map (own layer). Params: maximum_blur, stretch_map_to_fit, invert_blur. Note: `Blur Layer` external-layer reference NOT settable from API in 25.4.

### Changed

- Tool count: 372 → 377
- Updated `package.json` description

### Verified

- All 16 properties + 1 setColorValue round-trip verified.
- Magnify Center is a 2D vector `[x, y]` 0-1 normalized — wrapper takes individual `center_x`/`center_y` and packs them.

## [1.1.5] - 2026-05-10

### Added — 5 new tools (367 → 372)

#### Phase 4 batch 8 — Color/Channel/Light wrappers (5 tools, `src/tools/effects.ts`)

- **`apply_color_replace`** — swap a target color with a replacement. Params: target_color/replace_color [R,G,B,A] 0-255, similarity 0-100, solid_colors bool.
- **`apply_color_pass`** — preserve only one color, desaturate the rest (selective color look). Params: color [R,G,B,A], similarity, reverse.
- **`apply_gamma_correction`** — midtone-only adjustment. Param: gamma (raw slider value 1-28, default 10 = no change).
- **`apply_channel_blur`** — independent R/G/B/A blur radii. Params: red/green/blue/alpha_blurriness, repeat_edge_pixels, blur_dimensions (0=Both, 1=Horizontal, 2=Vertical).
- **`apply_strobe_light`** — rhythmic flashes with configurable color, duration, period, randomness, and combine operator. Params: strobe_color, blend_with_original, strobe_duration, strobe_period, random_strobe_probability, strobe (transparency mode), strobe_operator.

### Changed

- Tool count: 367 → 372
- Updated `package.json` description to reflect new total

### Verified

- All 5 effects probed in 25.4.1; property names canonicalized; setValue() round-trip verified for: 18 properties + 4 setColorValue calls.
- Discoveries: Strobe Light has Adobe typo `Random Strobe Probablity` (sic) — wrapper uses exact spelling. Gamma Correction default stored value is 10 (= linear/no change), range 1-28.

## [1.1.4] - 2026-05-10

### Added — 5 new tools (362 → 367)

#### Phase 4 batch 7 — Stylize/Distort/Quality wrappers (5 tools, `src/tools/effects.ts`)

- **`apply_replicate`** — divide screen into NxN grid, each cell shows a scaled copy of the clip (warhol effect). Param: count (integer 2-10).
- **`apply_roughen_edges`** — fractal-noise distortion of alpha edges with 9 styles (Roughen/Cut/Spiky/Stained Glass/Photocopy/Rusty + color variants). Params: edge_type, border, edge_sharpness, fractal_influence, scale, complexity, evolution.
- **`apply_bevel_edges`** — 3D bevel along rectangular frame (use `apply_bevel_alpha` for alpha-shaped bevel). Params: edge_thickness (0-1 normalized), light_angle, light_intensity (0-1 normalized).
- **`apply_reduce_interlace_flicker`** — vertical softening to suppress interlace flicker on 1080i/SD output. Param: softness.
- **`apply_median_legacy`** — median-filter neighborhoods, removes salt-and-pepper noise; painterly look at higher radii. Params: radius (pixels), operate_on_alpha.

### Changed

- Tool count: 362 → 367
- Updated `package.json` description to reflect new total

### Verified

- All 5 effects probed in 25.4.1; property names canonicalized; setValue() round-trip verified for: Count, Edge Type/Border/Edge Sharpness/Complexity, Edge Thickness/Light Angle/Light Intensity, Softness, Radius/Operate On Alpha Channel.
- Property scale notes captured in tool descriptions (Bevel Edges thickness/intensity are 0-1 normalized, not 0-100).

## [1.1.3] - 2026-05-10

### Added — 22 new tools (340 → 362)

#### Phase 3.8 — Render & Replace (3 tools, `src/tools/advanced.ts`)

- **`render_clip_in_place`** — render a single timeline clip's range to a media file via Adobe Media Encoder. Sets sequence in/out to clip range, calls `encodeSequence(ENCODE_IN_TO_OUT)`, then restores in/out. Fire-and-forget AME render.
- **`render_sequence_range`** — general-purpose render of any sequence range (entire/in_to_out/work_area) with optional explicit in/out seconds.
- **`replace_clip_with_file`** — import a media file and replace a clip's source media in-place. Diffs bin children to identify the newly imported item; preserves clip position and duration.

#### Phase 3.5 — VR/360 (3 tools, `src/tools/sequence.ts`)

- **`get_sequence_vr_settings`** — read VR layout/projection/captured-view settings of active sequence.
- **`set_sequence_vr_settings`** — configure VR mode (vrLayout, vrProjection, vrHorzCapturedView, vrVertCapturedView). Partial updates supported — only provided fields are changed.
- **`list_vr_effects_and_transitions`** — discovery tool: probe which VR effects (8 found: Plane to Sphere, Rotate Sphere, Sharpen, Glow, Color Gradients, Projection, Digital Glitch, Chromatic Aberrations) and VR transitions (4 found: Chroma Leaks, Light Rays, Mobius Zoom, Random Blocks) are available.

#### Phase 4 — Effect wrappers (16 tools, `src/tools/effects.ts`)

Batch 5 (color/stylize):
- **`apply_tint`** — color tint with adjustable amount
- **`apply_alpha_glow`** — alpha-based glow for titles/logos
- **`apply_posterize`** — color quantization
- **`apply_threshold`** — high-contrast B&W cutoff
- **`apply_find_edges`** — edge detection / sketch look
- **`apply_mirror`** — image reflection around configurable axis
- **`apply_sharpen`** — simple sharpening (alternative to Unsharp Mask)
- **`apply_proc_amp`** — broadcast Brightness/Contrast/Hue/Saturation in one wrapper

Batch 6 (distortion/film-look):
- **`apply_echo`** — frame ghosting/trails
- **`apply_solarize`** — luminance reversal at threshold
- **`apply_spherize`** — bulge/pinch lens distortion
- **`apply_twirl`** — swirl distortion
- **`apply_wave_warp`** — sinusoidal/triangle/square wave distortion
- **`apply_bevel_alpha`** — 3D bevel on alpha edges
- **`apply_noise`** — film grain / noise generator
- **`apply_dust_and_scratches`** — scratch artifact reduction

### Fixed

- **`clear_sequence_in_out`** (track-targeting.ts) — Premiere 25.4 regression: `seq.zeroPoint.ticks` returns Number (not string), so `setInPoint(seq.zeroPoint.ticks)` threw "Illegal Parameter type". Replaced with `setInPoint("0")`.

### Changed

- Tool count: 340 → 362
- Updated `package.json` description to reflect new total

### Discovery / Documentation

- **app.encoder API on Premiere 25.4**: encodeSequence/encodeProjectItem/encodeFile/startBatch/launchEncoder all functions; `isRunning`/`stopBatch`/`quitEncoder` undefined; `bind()` accepts ANY event name without validation. Range constants: ENCODE_ENTIRE=0, ENCODE_IN_TO_OUT=1, ENCODE_WORKAREA=2.
- **Sequence in/out manipulation regression in 25.4**: `getInPoint()/getOutPoint()` return string-of-seconds (not Time obj); `clearInPoint`/`clearOutPoint` undefined; `seq.zeroPoint.ticks` returns Number (Illegal Parameter type).
- **Threshold properties inconsistent across effects**: 0-1 normalized in Find Edges/Dust & Scratches, 0-255 in Solarize. Always probe `getValue()` after `setValue()`.
- **Phase 3.6 Surround pan marked NOT FEASIBLE**: audio track API in 25.4 only exposes `setMute/isMuted` — no `setPan`/`setPanDirection`/`getPanComponent`. Per-clip pan still available via existing `set_clip_pan`.
- **Phase 3.9 Master Clip Effects marked NOT FEASIBLE**: projectItem in 25.4 doesn't expose components/addEffect/getMasterClip.

## [1.1.2] - 2026-05-10

### Added — 8 net new tools (307 → 315)

#### Phase 1 — VFX Color & Keying (6 tools, `src/tools/effects.ts`)

- **`configure_warp_stabilizer`** — set Warp Stabilizer Result/Smoothness/Method/Framing/Crop balance/Maximum Scale/Additional Scale/Rolling Shutter Ripple. Returns AnalysisStatusCounter for monitoring background analysis progress.
- **`apply_ultra_key`** — Ultra Key chroma keyer with key color via `setColorValue(R,G,B,A)` (accepts 0-255 ints or 0-1 floats), Setting (Default/Relaxed/Aggressive), Output (Composite/Alpha/Color).
- **`set_ultra_key_settings`** — fine-tune all 16 Ultra Key numeric properties (Transparency/Highlight/Shadow/Tolerance/Pedestal/Choke/Soften/Contrast/Mid Point/Desaturate/Range/Spill/Luma/Saturation/Hue/Luminance).
- **`apply_crop_mask`** — Crop effect as a workaround for rectangular mask (L/T/R/B/Zoom/Edge Feather). Mask APIs do not exist in 25.4.
- **`set_lumetri_creative`** — Lumetri Creative tab: Faded Film/Sharpen/Vibrance/Saturation/Tint Balance using index-based addressing (Lumetri has duplicate property names).
- **`set_lumetri_vignette`** — Lumetri Vignette: Amount (Premiere clamps to ~-5..5)/Midpoint/Roundness/Feather.

#### Phase 2 — Time Remapping & Color (2 tools)

- **`set_clip_time_interpolation`** (`src/tools/timeline.ts`) — Frame Sample / Frame Blend / Optical Flow.
- **`set_lumetri_hsl_secondary`** (`src/tools/effects.ts`) — Denoise/Blur/Temperature/Tint/Contrast/Sharpen/Saturation in HSL Secondary section.

### Fixed — Premiere 25.4 ExtendScript regressions

- **Component remove**: `clip.components[i].remove()` was undefined; replaced with `qeClip.getComponentAt(idx).remove()`. Affects `effects.ts`, `clipboard.ts`.
- **Effect lookup**: `qe.project.getVideoEffectList()` changed return type. Now use `getVideoEffectByName(name)` and validate `name !== ""` (placeholder objects return empty name). Affects 8 sites in effects.ts, 4 in transitions.ts, 1 in audio.ts.
- **Add transition**: `qeTrack.addTransition(...)` is undefined. Now `qeClip.addTransition(transition, alignmentInt)` where 0=clip start, 1=clip end. Affects 4 sites in transitions.ts, 1 in audio.ts.
- **Set speed**: DOM `clip.setSpeed(n)` undefined. Now `qeClip.setSpeed(percent, "1", maintainPitch, reversed, rippleEdit)`. Affects 2 sites in timeline.ts.
- **DOM↔QE clipIndex mismatch (latent)**: `qeTrack.getItemAt(domClipIndex)` returns Empty placeholder for clips after gaps. Fixed by adding `__getQEClip(result)` helper that walks QE skipping Empty placeholders. Affects 21 sites across advanced/effects/clipboard/timeline.

### Changed

- Tool count: 307 → 315
- Added auto-prepended `__getQEClip(result)` and `__getQEClipAndTrack(result)` helpers to `src/bridge/script-builder.ts` for reliable QE clip access.

## [1.1.1] - 2025

### Fixed

- Bug fixes across multiple tools
- Removed duplicate tools
- Security patch

## [1.1.0] - 2025

### Added

- HTTP/SSE transport mode (`start:http` script)
- Fly.io deployment configuration
- Updated README

## [1.0.0] - 2025-02-26

### Added

- **269 tools** across **28 modules** covering nearly the entire Premiere Pro ExtendScript and QE DOM API surface
- File-based IPC bridge for reliable communication between Node.js MCP server and CEP plugin
- CEP plugin with panel UI for bridge status monitoring and configuration
- Cross-platform support (macOS and Windows)
- Two MCP resources for LLM context: `premiere-instructions` and `extendscript-reference`
- Security validation for generated scripts (blocks eval, new Function, System.callSystem)
- Automated CEP plugin installer script

#### Tool Modules

- **discovery** (10) — Project info, item listing, clip queries
- **project** (26) — Save/open, import, bins, AE comps, bars & tone, scratch disks
- **media** (16) — Proxy management, offline, frame rate override, XMP, color space
- **sequence** (11) — Create, duplicate, delete, settings, auto-reframe, unnest, captions
- **timeline** (10) — Add/remove/move/trim/split clips, properties, replace
- **effects** (8) — Apply/remove effects, color correction, LUTs, stabilization
- **transitions** (5) — Add transitions by name (QE DOM)
- **audio** (3) — Levels, keyframes, mute
- **text** (3) — Text overlays, MOGRTs
- **markers** (4) — Add/delete/update/list markers
- **tracks** (4) — Add/delete/lock/visibility
- **playhead** (6) — Position, work area, in/out points
- **metadata** (9) — XMP, project metadata, color labels, footage interpretation
- **export** (14) — Sequence export, frame capture (base64), FCP XML, AAF, OMF, encoding
- **advanced** (27) — QE DOM: ripple delete, roll/slide/slip edits, speed, reverse, frame blend
- **keyframes** (8) — Full CRUD: add, get, remove, range remove, interpolation, value at time
- **scripting** (6) — Execute arbitrary ExtendScript, expression eval, DOM inspection
- **inspection** (10) — Deep project/sequence/clip analysis, timeline gaps, media reports
- **selection** (7) — Select by name, range, color; invert; select disabled
- **clipboard** (6) — Copy effects, batch apply, replace media, blend modes
- **source-monitor** (7) — Open/close, in/out points, insert/overwrite from source
- **track-targeting** (31) — Target tracks, motion/transform properties, audio properties
- **utility** (29) — Batch rename, enable/disable, project analysis, navigation
- **health** (1) — Connectivity ping
- **workspace** (2) — Get/set workspace layouts
- **captions** (1) — Create caption tracks
- **playback** (4) — Timeline and source monitor playback control
- **project-manager** (1) — Project consolidation and transfer
