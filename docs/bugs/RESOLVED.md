# RESOLVED BUGS — Tổng index (cập nhật 2026-05-24 sau v1.2.57)

> **Cách đọc:** mỗi dòng = 1 bug đã đóng. Cột "Fix" pin commit + version. Chi tiết kỹ thuật mỗi sweep ở [archive/bug.md](archive/bug.md). Bugs còn open xem [OPEN.md](OPEN.md); upstream-zombie xem [BLOCKED.md](BLOCKED.md).

**Tổng:** ~146 bug đã fix qua 41 sweep từ v1.2.13 đến v1.2.57.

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
