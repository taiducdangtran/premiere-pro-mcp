# RESOLVED BUGS — Tổng index (cập nhật 2026-05-24 sau v1.2.57)

> **Cách đọc:** mỗi dòng = 1 bug đã đóng. Cột "Fix" pin commit + version. Chi tiết kỹ thuật mỗi sweep ở [archive/bug.md](archive/bug.md). Bugs còn open xem [OPEN.md](OPEN.md); upstream-zombie xem [BLOCKED.md](BLOCKED.md).

**Tổng:** ~146 bug đã fix qua 41 sweep từ v1.2.13 đến v1.2.57.

---

## v1.2.101 (2026-06-07 — WS-5 batch tool error-path, found by tester via MCP surface)

> First real (non-doc) bug of the session. Functional paths all passed; the bug was a return-shape issue on the per-clip failure path, only visible THROUGH the MCP surface (the built-handler test saw the data; the framework's success:false→error mapping is what swallowed it). Lesson: verify batch tools through the MCP surface, not just the handler return.

| # | Tool | Symptom | Fix |
|---|---|---|---|
| **#154** (P2→P1) | `batch_autosub_export` | A per-clip failure (e.g. one missing file) returned `{success:false}` with NO top-level `error` → MCP surfaced `"Error: undefined"` and **discarded `data`** (results[] + any clips that already burned to disk). | Batch is now **partial-success**: returns `success:true` always; per-clip outcomes (ok/skipped/failed) live in `results[]` + counts `succeeded`/`skipped`/`failed` + new `allSucceeded`. Genuine TOOL-level failures (bad args / sidecar down) still return `success:false`+error (unchanged). [src/tools/sidecar.ts](../../src/tools/sidecar.ts):571. Verified: missing-file → `success:true`+`results[0].status:"failed"`; mixed batch `[ok, missing]` → succeeded clip's output survives in `results[]` (burned file on disk confirmed). |

## v1.2.89 (2026-06-07 — WS-3 analytics/report ports, found live, Premiere 26.2.2)

> Found + fixed live during the v1.2.89 WS-3 analytics gate (8/8 PASS). All three are 26.2.2 DOM/ExtendScript surface gotchas, not logic errors. [CHANGELOG](../../CHANGELOG.md) v1.2.89.

| Bug | Tool(s) | Symptom | Fix |
|---|---|---|---|
| **#153a** | pacing / track-util / compare / exports | Sequence duration `null` → cuts/min 0, util 0 | `sequence.end` is a ticks STRING on 26.2.2, not a Time object → use `__ticksToSeconds(seq.end)`, not `seq.end.ticks`. (Clips DO use `clip.end.ticks`.) |
| **#153b** | `export_project_report` | media/bin counts 0 | `__projectItemType` returns lowercase `"bin"`/`"footage"` (not `"Bin"`/`"Clip"`) → compare lowercase. Live: 263 media / 22 bins |
| **#153c** | all 3 export_* tools | written files had CR-only line breaks (`wc -l`=0) | ExtendScript `File` defaults to CR on macOS → set `f.lineFeed = "Unix"` + join with `String.fromCharCode(10)` → LF (verified `od -c`) |

---

## v1.2.88 (2026-06-07 — WS-1 UXP video effect param value-read, Premiere 26.2.2)

> Found + fixed live on SANDBOX (26.2.2) during the v1.2.88 WS-1 video/keyframe/marker verify-gate (7/7 PASS). Same object→string class as #150. API detail: [CHANGELOG](../../CHANGELOG.md) v1.2.88.

| Bug | Tool | Symptom | Fix | Verify |
|---|---|---|---|---|
| **#152** (P2) | `uxp_list_clip_video_effects` | Param `value` = `"[object Keyframe]"` — `ComponentParam.getStartValue()` returns a Keyframe object, the old code stringified it | `__kfScalar` unwraps `kf.value.value` (scalar; matches Adobe `keyframe.ts`); 2D params → `{x,y}` if present, else `null`. [src/tools/uxp.ts](../../src/tools/uxp.ts) `VIDEO_HELPERS_JS` | ✅ live: Scale `100`, Blurriness `25` (numbers); Position → `null` (clean, not garbage) |

> **Note (not a bug):** video keyframe adds ARE verifiable on 26.2.2 — `getKeyframeListAsTickTimes` (count+times) + `getKeyframePtr(t).value.value` (landed value, gate read back `30`). `list_clip_video_effects.value` shows the param's *start* value via `getStartValue`, which can differ from a keyframe value; `keyframeCount`/`timeVarying` flag animation. Effect matchNames are `AE.*`-prefixed on 26.2.2 (not `PR.*`).

---

## v1.2.87 (2026-06-06 — WS-1 UXP audio-chain name path + error serialize, Premiere 26.2.2)

> Found + re-verified live on SANDBOX (26.2.2) trong cùng phiên tester verify WS-1. Cả 2 đều FIXED + RE-VERIFIED LIVE. Chi tiết API: memory `uxp-component-api-26-2-2`.

| Bug | Tool | Symptom | Fix | Verify |
|---|---|---|---|---|
| **#150** (P1) | 4 UXP audio-chain tool | Component name = `"[object Promise]"` → đường `effect_name` (remove/set/reorder) đều not-found; list/orderAfter hiện Promise | `__compName` (sync) → `__resolveCompName` async dùng `await comp.getDisplayName()` NGOÀI `lockedAccess` (stable 26.2.2: `comp.name`/`matchName`=undefined; `getMatchName()`=GUID async; `getDisplayName()`=human name async). 4 tool restructure two-phase: gom comp refs trong lock → resolve name ngoài → match → mutate by index ở lock thứ 2. [src/tools/uxp.ts](../../src/tools/uxp.ts) | ✅ live: list trả "Volume/Channel Volume/DeNoise/Parametric Equalizer"; remove `effect_name:"DeNoise"` → removed:true; reorder orderAfter tên thật + swap; set_audio_param `effect:"DeNoise"` resolved |
| **#151** (P2) | tất cả `uxp_*` | Error object serialize ra `"[object Object]"` | UXP `__error` ([src/bridge/uxp-script-builder.ts](../../src/bridge/uxp-script-builder.ts)) nhận object `{reason,…}` + surface extras (mirror CEP `__error`) | ✅ live: sai-tên → error string đọc được + `componentCount` |

> **Không phải bug (platform limit → [CAPABILITIES.md](../CAPABILITIES.md)):** `uxp_set_audio_param` luôn `verified:false` — ComponentParam stable 26.2.2 không có value-read API. Honest disclosure, không fix được.

---

## v1.2.70–v1.2.71 (2026-06-04 — auto rough-cut build + clip.move data-corruption fixes, Premiere 26.2.2)

> Found while building/verifying the auto rough-cut primitives + a 3-agent adversarial review. All verified live on SANDBOX (26.2.2). See [CHANGELOG](../../CHANGELOG.md).

| Bug | Tool / area | Symptom | Fix version | Notes |
|:---:|---|---|:---:|---|
| #125 redux | `move_clip` | `clip.start = Time` RESIZES the clip (stretches, corrupts source) instead of moving; verified-only-on-start → reported `moved:true` on a corrupted clip | **v1.2.71** | Switched to `clip.move(Time)` only (translate-safe); verify start AND duration (`durationPreserved`); honest-fail (no `clip.start=` fallback) if unavailable. Track move points to `move_clip_to_track`. Live: 5.989s clip 0→2s stayed 5.989s (was 3.989s under old path). [src/tools/timeline.ts](../../src/tools/timeline.ts) · [[clip-move-vs-clip-start-translate]] |
| (new) | `ripple_delete_range` | n/a (new tool) — uniform multi-track range ripple keeping V/A sync | **v1.2.70** | Two-phase abort-safe; integer frame grid (NTSC); `clip.move` translate; re-find by nodeId. 2 CRITICAL data-loss caught by review (NTSC off-grid, silent-razor/locked desync) fixed + re-verified live (59.94fps + locked-abort). [src/tools/advanced.ts](../../src/tools/advanced.ts) |
| (new) | `analyze_transcript_gaps` | n/a (new tool) — transcript segments + silence gaps (SRT/VTT-first; captionTracks gone on 26.x) | **v1.2.70** | 6 parser bugs caught+fixed+verified (short-form VTT, nested-caption phantom gap, timecode-in-text, no-ms, whitespace separator, truncated flag). [src/tools/captions.ts](../../src/tools/captions.ts) |

---

## v1.2.66 (2026-06-04 — P2 verify-live gate data-loss fix, Premiere 26.2.2)

> Found by P2 verify-live gate on a SANDBOX sequence. **Verified live 2026-06-04 on mcpServerVersion 1.2.66** (SANDBOX, 26.2.2): happy-path move (no data loss, copy at exact length, bin item intact), occupied-target abort (source untouched), and `allow_overwrite=true` override all PASS. 315/315 tests + build clean. See [CHANGELOG 1.2.66](../../CHANGELOG.md).

| Bug | Tool / area | Symptom | Fix version | Notes |
|:---:|---|---|:---:|---|
| #149 | `move_clip_to_track` | **DATA-LOSS**: `clip.remove()` ran then `seq.insertClip()` silently no-op'd on 26.2.2 → moved clip vanished entirely (tool returned `failed` after source already gone; undo-only recovery) | **v1.2.66** | Reordered to **place → verify → remove**: `overwriteClip` a copy onto target → verify it landed → only then remove source; if unverifiable, abort WITHOUT removing (`dataLossPrevented:true`). Switched `insertClip`→`overwriteClip` (works on 26.2.2). projItem in/out snapshot+restore bounds the copy length; new `allow_overwrite` (default false) guards occupied target ranges. Supersedes the #98/v1.2.51 snapshot+insertClip path that never ran on this host. [src/tools/advanced.ts:106](../../src/tools/advanced.ts#L106) |

---

## v1.2.65 (2026-06-03 — verify-live smoke-test of v1.2.63 compose tools, Premiere 26.2.2)

> Found by live apply→read-back→undo on project "Lò nướng - Dựng". 2/6 tools already worked (`apply_mc_look`, `batch_relink_media`). **Verified live 2026-06-03 on mcpServerVersion 1.2.65** (apply→read-back→undo, all clips restored): auto_create_proxies→129 candidates, rescue_exposure→3 params written, smooth_judder→Optical Flow, shot_match→Creative copied. See [CHANGELOG 1.2.65](../../CHANGELOG.md).

| Bug | Tool / area | Symptom | Fix version | Notes |
|:---:|---|---|:---:|---|
| #144 | `auto_create_proxies` | Silent `candidateCount: 0` even for 4K media | **v1.2.65** | `projectItem.getFrameWidth/getFrameHeight` undefined on 26.x → `w=0`. Parse `Column.Intrinsic.VideoInfo` from `getProjectMetadata()`. [src/tools/export.ts](../../src/tools/export.ts) |
| #145 | `smooth_judder` | Crash: `clip.setTimeInterpolation is not a function` | **v1.2.65** | trackItem method gone in 25.4+. Use QE `qeClip.setTimeInterpolationType(2)` (same path as `set_clip_time_interpolation`). [src/tools/effects-extended.ts](../../src/tools/effects-extended.ts) |
| #146 | `shot_match_to_reference` | Crash: `Object.keys is not a function` | **v1.2.65** | ES3 violation — no `Object.keys` in ExtendScript. Replaced with `for-in` + `hasOwnProperty` count. Creative indices 40/42/43/45 re-confirmed OK. |
| #147 | `rescue_exposure` | Adds Lumetri but writes nothing (`changes: {}`) | **v1.2.65** | Hard-coded Basic Correction indices 1/3/5 stale on 26.x (HDR shift: Exposure=19, Highlights=21, Whites=23, Shadows=22, Blacks=24). Name-search by unique displayName; write only non-zero deltas. |
| #148 | `batch_relink_media` | Unbounded `results` array blew response token limit (261 items ≈ 159 KB) | **v1.2.65** | Correctness was fine. Cap `results` to 50 + `resultsTruncated` flag, keep full `matched` count, add `relinked` success count. [src/tools/media.ts](../../src/tools/media.ts) |

---

## v1.2.52 → v1.2.57 (post-P0 robustness + CVP-port sessions)

| Bug | Tool / area | Sweep | Fix version | Notes |
|:---:|---|:---:|:---:|---|
| #143 | `__withDialogsSuppressed` silent false-protection on Premiere 26.x+ | (post-#41) | **v1.2.57 → v1.2.58** | v1.2.57: helper auto-injects warning vào response cho 4 tool wrap. v1.2.58 (user follow-up — "tất cả modal phải auto-close, không thì cảnh báo MỌI tool"): mở rộng `__result`/`__error` (2 universal exit point) inject `dialogSuppression: {available:false, warning:"..."}` vào MỌI response trên 26.x+. Bridge subsystem vẫn gone (Adobe upstream) — fix là honest-warn full coverage. Xem [src/bridge/script-builder.ts:606](../../src/bridge/script-builder.ts#L606). |

---

## v1.2.43 → v1.2.51 (2026-05-23 sprint sessions)

| Bug | Tool / area | Sweep | Fix version | Notes |
|:---:|---|:---:|:---:|---|
| #98 | `move_clip_to_track` — Adobe `qeClip.moveToTrack` signature gone | #41 | **v1.2.51** | Rewrite snapshot+remove+insertClip workaround; xem [src/tools/advanced.ts:106](../../src/tools/advanced.ts#L106) |
| #142 | `delete_project_item` — zombie `item.deleteBin()` cho non-bin items | (post-#40) | **v1.2.50** | Per-path read-back + moveBin cascade; xem [src/tools/utility.ts:6](../../src/tools/utility.ts#L6) |
| #95 | `create_bars_and_tone` — 4/7/8-arg signatures rejected on 26.2.2 | #40 | **v1.2.48** | Adobe rename → `newBarsAndTone()` 0-arg; wrapper tries 0-arg first |
| #141 | `remove_all_effects` — Lumetri Color không clear bởi `removeEffects()` | #39 | v1.2.42 | Per-component QE fallback |
| #139 | `add_track` soft-deprecate | #39 | v1.2.42 | Doc redirect to alternative paths |
| #140 family | GPU "Impact" silent param drop (mosaic / noise / magnify / linear_wipe / Legacy rename) | #38-#39a | v1.2.38–v1.2.41 | Generic read-back fix + hard-map Intensity/parameters |

## v1.2.32 → v1.2.42 (sweep #28 → #39)

| Bug | Tool / area | Sweep | Fix |
|:---:|---|:---:|:---:|
| #136, #137, #138 | Cross-seq DOM mutation refuse + destructive read-back hardening | #31-#33 | v1.2.35 |
| #130 | `remove_transition` false-negative — per-track DOM bypass | #30 | v1.2.34 |
| #128, #129 | `razor_all_tracks` / `razor_timeline_at_time` false-positive success | #29 | v1.2.33 |
| #126, #126b, #127 | `move_item_to_bin` / `nest_clips` false-positive | #28 | v1.2.32 |

## v1.2.27 → v1.2.31 (sweep #22 → #27)

| Bug | Tool / area | Sweep | Fix |
|:---:|---|:---:|:---:|
| #125 | `move_clip` false-positive success | #27 | v1.2.31 |
| #124 | `render_sequence_preview` probe-chain + single signature pin | #23-#24 | v1.2.28-v1.2.29 |
| #116, #117 | sweep #21 response | #21 | v1.2.26 |
| #118–#123 | 6 defensive fixes (sweep #22 batch) | #22 | v1.2.27 |

## v1.2.23 → v1.2.25 (sweep #18 → #20)

| Bug | Tool / area | Sweep | Fix |
|:---:|---|:---:|:---:|
| #104–#110 | 7 fixes (sweep #19 response batch) | #19 | v1.2.24 |
| #111–#115 | 5 fixes (sweep #20 response) | #20 | v1.2.25 |
| #104 out-side | `go_to_out_point` re-add seq.end sentinel | #26 | v1.2.30 |
| Sweep #18 refactor | Failure-response refactor + 3 signature pins + deprecation flags (15+ touch) | #18 | v1.2.23 |
| Sweep #21 | Non-Error throw parity + central error-extras test coverage | #21 | v1.2.26 |
| Sweep #20 hygiene | Release-hygiene + handler type widening + outer-catch parity | #20 | v1.2.25 |

## v1.2.19 → v1.2.22 (sweep #13 + #15)

| Bug | Tool | Sweep | Fix |
|:---:|---|:---:|:---:|
| #91 | `export_sequence` queued/_note surface | #13 | v1.2.19 |
| #92 | `export_omf` _probe field | #13 | v1.2.19 |
| #93 | `import_sequences` signature/fnLength/rootItemsAdded | #15 | v1.2.21 |
| #94 | `import_sequences_from_project` _probe | #13 | v1.2.19 |
| #97 | `stabilize_clip` optional params probe | #15 polish | v1.2.22 |
| #99 | `batch_enable_disable` attempted/firstErrors | #13 | v1.2.19 |
| #101 | `undo` + `multiple_undo` Opt A + Opt B | #15 + #15 polish | v1.2.20 + v1.2.22 |
| #102 | `lift_selection` signature + probe map | #15 | v1.2.21 |
| #103 | `get/set_project_scratch_disks` signature per disk | #15 | v1.2.21 |
| BONUS `add_black_video` | preemptive signature surface | #15 | v1.2.20 |
| BONUS `capture_frame` | broken sibling #100 method surface | #15 | v1.2.20 |
| MINOR `get_export_file_extension` | explicit error preset missing | polish | v1.2.22 |
| MINOR `go_to_in_point`/`go_to_out_point` | inPointMayBeUnset/outPointMayBeUnset | polish | v1.2.22 |
| DOC `extendscript-reference.ts:33` | `undo()` REMOVED note | #15 | v1.2.20 |
| DOC `extendscript-reference.ts:219` | `moveToTrack` arity note (sau update v1.2.51 → confirmed broken) | #15 → #41 | v1.2.20 → v1.2.51 |

## v1.2.13 → v1.2.18 (sweep #7 → #12)

| Bug | Tool / area | Sweep | Fix |
|:---:|---|:---:|:---:|
| #86 | `clip.inPoint` setValue chain + envelope + BOM v2 | #7-#8 | v1.2.13-v1.2.14 |
| #87 | `auto_reframe_sequence` switches active seq pattern | #7 | v1.2.13 |
| #88 | `duplicate_sequence` missing new ID | #7 | v1.2.13 |
| #89, #90 | Test outdated + 5 fixes | #11 | v1.2.17 |
| BOM filter | Asset blob single-BOM char filter | #9-#10 | v1.2.15-v1.2.16 |
| generators test gap | CLI help + `list_clip_effects` defensive | #12 | v1.2.18 |

## v1.1.x phase work (CHANGELOG-derived; primarily feature shipping, not bug-driven)

| Phase / Batch | Versions | Items shipped |
|---|---|---|
| Phase 0.5 | (pre-v1.1.0) | 3 critical fixes (qeClip.setSpeed, qeClip.addTransition, component remove pattern) |
| Phase 1 | v1.1.0–v1.1.2 | Basic primitives |
| Phase 2 | v1.1.0–v1.1.2 | Sequence/clip operations |
| Phase 3.5 | v1.1.2 | VR/360 (3 tool) |
| Phase 3.6 | — | Surround pan NOT FEASIBLE (track no pan API) |
| Phase 3.8 | v1.1.2 | Render & Replace (3 tool) |
| Phase 4 batch 1-18 | v1.1.3–v1.1.15 | ~80 effect wrapper |

---

## Pattern: surfacing field cho tester

Bugs nhóm probe-chain (#93/#95/#96/#98/#102/#103/`add_black_video`) đều surface field `signature` trong response success → tester paste lại cho dev pin **single working signature** ở v1.2.23+ cleanup. Nếu mọi path fail, response carry `attempts[]` với typeof + Adobe error message per path. Pattern documented trong [archive/bug.md](archive/bug.md) §"Pattern signature surfacing".

---

## Cross-references

- **Disabled tools** (Bug #39 data-corruption family — roll/slide/slip): xem [BLOCKED.md](BLOCKED.md) §"Disabled tools"
- **Upstream-zombie bugs** (#96, #100): xem [BLOCKED.md](BLOCKED.md) §"Confirmed upstream-zombie"
- **CHANGELOG** (authoritative version log): [CHANGELOG.md](../../CHANGELOG.md)
- **Detail mỗi sweep** (đầy đủ probe transcripts + decisions): [archive/bug.md](archive/bug.md), [archive/notebug.md](archive/notebug.md), [archive/sweep15-debug.md](archive/sweep15-debug.md)
