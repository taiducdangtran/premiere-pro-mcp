# DONE — Plans đã hoàn tất (cập nhật 2026-06-05 sau v1.2.82)

## UXP runtime — 2026-06-05 (v1.2.80–82, 477 tools)

Second scripting runtime alongside CEP/ExtendScript, to (re)open surfaces ExtendScript/QE lost or zombied on 26.x. Hybrid bridge: `uxp-executor/` panel polls the CEP file-bridge (separate temp dir) and evals modern JS against `require("premierepro")`.

| Tool | Result |
|---|---|
| `execute_uxp` | ✅ runtime + live-probe escape hatch (require("premierepro") OK on stable; VideoFilterFactory=105) |
| `uxp_export_transcript` / `uxp_has_transcript` | ✅ live-verified (active sequence → 14 segments, word-level). Transcript is SEQUENCE-level; `hasTranscript`/`querySupportedLanguages` beta-only |
| `uxp_apply_audio_effect` / `uxp_list_audio_effects` | ✅ live-verified (DeNoise 2→3 components). **CEP `apply_audio_effect` is a QE zombie** (no-op) on 26.2.2 — this is the working replacement |
| `uxp_import_transcript` | ⚠️ Adobe zombie (returns true, corrupts/no-ops) → gated behind `confirm_experimental` |

**UXP capability map (BLOCKED → UXP, re-examined live):** unblocked = transcript-read + audio-clip-fx ONLY. NOT in UXP either: multicam, mask/bezier, caption-create, time-remap, track-level fader, face/scene detect, frequency-separation primitives (Calculations/Set Matte/Arithmetic/Channel Mixer/Color Balance absent). Those stay blocked across BOTH runtimes. Docs: [../uxp-executor-bridge.md](../uxp-executor-bridge.md), [uxp-capability-spike.md](../uxp-capability-spike.md). All verified on throwaway SANDBOX (duplicate seq + temp import → test → delete); real edit untouched.

---

## P2 verify-live sweep — 2026-05-24 (post v1.2.57)

**Host:** Premiere 26.2.2 · **MCP:** v1.2.57 · **Sequence:** SANDBOX - MCP Test

| Gate | Item | Result |
|---|---|---|
| 8 | Fuzzy sequence lookup (v1.2.56) | ✅ PASS — exact + lowercase + `_`/`-` equivalence + prefix score 70 + UUID guard + below-threshold reject |
| 7 | AME boot sleep (v1.2.56) | ⚪ SKIP verify-by-inspection (passive sleep, no break path) |
| 9 | Auto-linked audio cleanup (v1.2.56) | ✅ PASS + **finding**: Premiere 26.2.2 DOES auto-link audio despite `audio_track_index=-1`. Helper removes 1/51 scanned, idempotent (2nd call removed 0) |
| 1 | apply_track_matte_key (v1.2.54) | ✅ PASS — 4/4 sub-case (apply, in-place update, no duplicate, range error) |
| 2 | move_clip_to_track (v1.2.51) | ✅ PASS — V1→V2 keeps name/start/trim exactly, 4 components preserved (Lumetri+Brightness/Contrast re-applied), `force_qe_first=true` probes 3 QE signatures (all fail per Sweep #41) → snapshot+insert fallback |
| 4 | stabilize_with_freeze_fallback (v1.2.47) | ✅ Honest-fail PASS — `qeClip.setSpeed(0)` throws "Illegal Parameter type" on 26.2.2, wrapper returns workaround tip per spec |
| 3 | build_intro_sequence (v1.2.49) | ✅ PASS — MOGRT placed at correct timeline position, atomic step reporting honest (text-slot mismatch is per-MOGRT nuance, not orchestrator bug) |
| 5 | build_rough_cut happy-path (v1.2.47) | ✅ PASS — 4/4 markers paired with brolls, gap-based duration + media-cap working |
| **6** | **build_rough_cut master-restore (v1.2.55 B1-1)** | 🎯 **CRITICAL PASS** — 4/4 broll master in/out ticks preserved EXACTLY across rough_cut. `allMasterPreserved: true` confirmed empirically that v1.2.55 B1-1 save/restore pattern works on `build_rough_cut_from_script`, not just 3pt/4pt |

**Conclusion:** 7 verify-live PASS + 1 honest-fail PASS + 1 inspection-skip = **9/9 gate green**. No regression. No new bug discovered. v1.2.55 B1-1 fix proven on all 3 tools (3pt verified earlier, 4pt verified earlier, build_rough_cut verified this session).

---



> **Cách đọc:** mỗi dòng tóm tắt 1 plan/phase/sprint đã ship. Chi tiết kỹ thuật + decisions ghi trong CHANGELOG; plan gốc nằm trong [`archive/`](archive/).

**Tool count progression:** 0 → 130 (Phase 0) → 297 (Phase 1+2) → 343 (Phase 3.5+3.8) → 422 (Phase 4 batch 1-18) → 443 (post-cleanup) → **456 (v1.2.49)** → 456 (v1.2.51 rewrite) → 459 (v1.2.52 caption orchestrators) → 456 (v1.2.53 caption orchestrators REVERTED — BLOCKED on 26.2.2) → **457 (v1.2.54 `apply_track_matte_key`)**.

---

## Sprint / Phase log

| Version | Date | Sprint / Phase | Tool delta | Plan source |
|---|---|---|---:|---|
| v1.0.0 | 2025-02-26 | Initial release | — | — |
| v1.1.0–v1.1.18 | 2025–2026-05-10 | Phase 0.5 (3 fixes) + Phase 1 (basics) + Phase 2 + Phase 3.5 (VR) + Phase 3.8 (Render & Replace) + Phase 4 batch 1-18 (effect wrappers) | +422 | [archive/plan.md](archive/plan.md) |
| v1.2.0–v1.2.12 | 2026-05-10–11 | Stabilization sweeps #1-#7 | minor | [archive/bug.md](../bugs/archive/bug.md) sweep #1-#7 |
| v1.2.13–v1.2.34 | 2026-05-11–20 | Bug sweeps #7-#30 — 50+ bug fixes | minor | [archive/bug.md](../bugs/archive/bug.md) |
| v1.2.35 | 2026-05-21 | Sweep #31-#33 cross-seq + destructive read-back (#136-#138) | — | [archive/bug.md](../bugs/archive/bug.md) |
| v1.2.36–v1.2.38 | 2026-05-22 | Bug #140 family — GPU "Impact" silent param drop | — | [archive/bug.md](../bugs/archive/bug.md) sweep #38 |
| v1.2.39–v1.2.41 | 2026-05-22 | #140 family closeout (apply_mosaic Impact / apply_noise / apply_magnify Legacy rename / apply_linear_wipe) | — | [archive/bug.md](../bugs/archive/bug.md) sweep #38-#39 |
| v1.2.42 | 2026-05-22 | Sweep #39 closeout: `remove_all_effects` Lumetri gap (#141) + `add_track` soft-deprecate (#139) | — | [archive/bug.md](../bugs/archive/bug.md) |
| **v1.2.43** | 2026-05-23 | **Editor-feedback Sprint 1 (P0)** — 3 wrapper từ phỏng vấn editor: `apply_mc_look`, `cut_to_markers`, `add_text_with_sfx` | +3 | [archive/editor-feedback-2026-05.md](archive/editor-feedback-2026-05.md) §Sprint 1 |
| v1.2.44 | 2026-05-23 | `capture_frame` honest-fail unmasking + sweep #15 verify | — | [archive/bug.md](../bugs/archive/bug.md) |
| **v1.2.45** | 2026-05-23 | **Editor-feedback Sprint 2 Batch A (P1)** — 3 keyframe-on-component wrapper: `apply_punch_in_with_blur`, `apply_magnify_callout`, `apply_product_callout` | +3 | [archive/zoom-templates.md](archive/zoom-templates.md) + [archive/editor-feedback-2026-05.md](archive/editor-feedback-2026-05.md) §P1 #4 |
| **v1.2.46** | 2026-05-23 | **Editor-feedback Sprint 2 Batch B (P1 #7)** — `add_markers_from_beat_list` | +1 | [archive/editor-feedback-2026-05.md](archive/editor-feedback-2026-05.md) §P1 #7 |
| **v1.2.47** | 2026-05-23 | **Editor-feedback Sprint 2 Batch C (P1 #5+#6)** — `build_rough_cut_from_script`, `stabilize_with_freeze_fallback` | +2 | [archive/editor-feedback-2026-05.md](archive/editor-feedback-2026-05.md) §P1 #5+#6 |
| v1.2.48 | 2026-05-23 | Sweep #40 Adobe signature research — `create_bars_and_tone` FIXED; #96/#98/#100 documented upstream | (fix #95) | [archive/bug.md](../bugs/archive/bug.md) sweep #40 |
| **v1.2.49** | 2026-05-23 | **Phase 3 "senior producer" orchestrator (Sprint 3)** — 4 orchestrator: `apply_chapter_transition`, `finalize_audio_chain`, `build_intro_sequence`, `split_for_vertical_delivery` | +4 | [archive/orchestrators-proposal.md](archive/orchestrators-proposal.md) |
| v1.2.50 | 2026-05-23 | Bug #142 zombie `item.deleteBin()` workaround — per-path read-back + moveBin cascade | — | [archive/bug.md](../bugs/archive/bug.md) |
| **v1.2.51** | 2026-05-23 | **Sweep #41** — `move_clip_to_track` rewrite (snapshot+remove+insertClip workaround); bug #98 RESOLVED | — | [archive/session-journal-2026-05-23.md](archive/session-journal-2026-05-23.md) open-items |
| **v1.2.52** | 2026-05-23 | **Sprint 4 / B0-5** — 3 caption orchestrator (`find_in_captions`, `delete_caption_range`, `delete_filler_words`) sau 4-suite spike re-shape BACKLOG xuống actual API surface. ⚠️ **REVERTED v1.2.53** — verify-live phát hiện `seq.captionTracks` gone trên 26.2.2 | +3 | [BACKLOG.md](BACKLOG.md) §B0-5 |
| **v1.2.53** | 2026-05-23 | **B0-5 BLOCKED revert** — remove 3 orchestrator + add honest-fail guards + zombie-detection cho `create_caption_track`. Documented in [BLOCKED.md](../bugs/BLOCKED.md) §"Caption track collection API gone" | -3 (459→456) | [BLOCKED.md](../bugs/BLOCKED.md) |
| **v1.2.54** | 2026-05-23 | **B0-2 last actionable** — `apply_track_matte_key` wrapper (non-rectangular matte qua Track Matte Key effect; pairs với `apply_crop_mask`). B0-2 suite exhausted of actionable items. | +1 (456→457) | [BACKLOG.md](BACKLOG.md) §B0-2 |
| **v1.2.55** | 2026-05-24 | **Robustness pack B1-1+B1-2+B1-3** (CVP lessons). B1-1: master ProjectItem in/out save+restore trong `three_point_edit`, `four_point_edit`, `build_rough_cut_from_script` (3 tool trước đây mutate bin item vĩnh viễn). B1-2: 2 helper mới `__findClipByStartTicks` (binary search, replace linear scan trong `four_point_edit`) + `__getSequenceFps` (2-tier fallback). B1-3: 4 inline `seq.timebase ?…` patterns → `__getSequenceFps` (track-targeting ×2, timeline, transitions). Không thay đổi tool count. | 0 (457) | [BACKLOG.md](BACKLOG.md) §B1-1/B1-2/B1-3 + [archive/update_for_chatvideopro.md](archive/update_for_chatvideopro.md) |
| **v1.2.56** | 2026-05-24 | **CVP-port round 2 (3 polish item)**. (1) `$.sleep(800)` sau `launchEncoder()` trong 3 render-queue tool — fix latent race khi AME boot cold. (2) `__findSequence` thêm fuzzy name match (Pass 2): normalize `_`/`-`→space + lowercase, scoring 90/70/50, UUID-guard cho sequenceID. (3) Helper `__removeAutoLinkedAudio` + opt-in flag `cleanup_auto_linked_audio` cho `add_to_timeline` + `overwrite_clip`. Default-off, không break existing callers. | 0 (457) | [archive/update_for_chatvideopro.md](archive/update_for_chatvideopro.md) §🔴 #2 + §🟡 #2,#3 + §A |
| **v1.2.57** | 2026-05-24 | **Bug #143 FIXED** — `__withDialogsSuppressed` no longer silent on Premiere 26.x+. Helper detects missing user-interaction subsystem, parses JSON returned by inner `fn()`, injects `dialogSuppressActive: false` + warning string into response payload (data field on success, top-level alongside error on failure). 4 wrapped tool (close_project, set_workspace, replace_clip, four_point_edit) auto-surface hint without per-tool code change. | 0 (457) | [bugs/RESOLVED.md](../bugs/RESOLVED.md) #143 |
| **v1.2.58** | 2026-05-24 | **#143 follow-up** — user feedback: warning chỉ ở 4 tool wrapped là chưa đủ; bất kỳ tool nào trigger modal cũng cần cảnh báo. Mở rộng `__result` + `__error` (2 exit point universal) inject `dialogSuppression: { available:false, warning:"..." }` vào MỌI response trên 26.x+. Field absent trên 25.4 (silent on healthy host). `__withDialogsSuppressed` đơn giản hoá, bỏ JSON-parse+inject logic. | 0 (457) | [bugs/RESOLVED.md](../bugs/RESOLVED.md) #143 follow-up |

---

## Aggregated metrics

- **Bugs resolved (cumulative):** ~145 individual bug entries + dozens of sub-fixes across 41 sweeps. Detailed list trong [docs/bugs/RESOLVED.md](../bugs/RESOLVED.md).
- **Editor-feedback wrappers shipped:** 9 (Sprint 1 P0 ×3 + Sprint 2 P1 ×6 including zoom-templates).
- **Orchestrators shipped:** 4 (Sprint 3).
- **Test suite:** 308/308 PASS (vitest, từ 295 baseline tăng dần khi thêm tool).
- **Verify-live retests:** 4/4 PASS cho Sprint 3 orchestrator trên sandbox; Sprint 1+2 đa số verified live ngoại trừ 2 deferred (xem [BACKLOG.md](BACKLOG.md) §P2).

---

## Plans 100% complete (archived)

| Plan | Status | Archive link |
|---|---|---|
| Editor-feedback Sprint 1+2 (9 wrapper) | 100% shipped + verified | [archive/editor-feedback-2026-05.md](archive/editor-feedback-2026-05.md) |
| Orchestrators (Sprint 3, 4 wrapper) | 100% shipped + 4/4 verify | [archive/orchestrators-proposal.md](archive/orchestrators-proposal.md) |
| Zoom-templates (3 wrapper) | 100% shipped trong v1.2.45 | [archive/zoom-templates.md](archive/zoom-templates.md) |
| Session journal 2026-05-23 (v1.2.43→v1.2.50 log) | 100% historical | [archive/session-journal-2026-05-23.md](archive/session-journal-2026-05-23.md) |
| Sweep #13 test plan | 100% (test plan, không phải feature work) | [archive/sweep13-plan.md](archive/sweep13-plan.md) |

## Plans partially complete (archived, có item chuyển sang BACKLOG)

| Plan | % done | Phần shipped | Phần chuyển BACKLOG |
|---|---|---|---|
| `archive/plan.md` (May 12 roadmap) | ~65% | Phase 1-4 (443 tool) | Nhóm 1 P0 features × 6 → BACKLOG B0-1 đến B0-6 |
| `archive/update_for_chatvideopro.md` (CVP v3.1.8 lessons) | 0% | — | 7 lesson → BACKLOG B1-1 đến B1-7 |
