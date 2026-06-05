# BACKLOG — Actionable feature work

> **Updated 2026-06-05** — HEAD v1.2.82 (477 tools). Reorg gốc 2026-05-25: chỉ giữ item CHƯA làm. DONE → [DONE.md](DONE.md). BLOCKED → [../bugs/BLOCKED.md](../bugs/BLOCKED.md). Lịch sử suite cũ (B0-B6 đầy đủ + spike notes inline) → [`archive/backlog-history-pre-v1263.md`](archive/backlog-history-pre-v1263.md).

**Tool count:** 477 (v1.2.80–82 = +6 UXP tools: `execute_uxp`, `uxp_export_transcript`, `uxp_has_transcript`, `uxp_apply_audio_effect`, `uxp_list_audio_effects`, `uxp_import_transcript`[gated]; v1.2.76 = +`batch_ripple_delete`; v1.2.75 = +`get_sequence_fingerprint`; v1.2.74 = +`apply_stabilization_qc`; v1.2.70 = +`ripple_delete_range` +`analyze_transcript_gaps`; v1.2.67 = +`apply_skin_soften`; v1.2.63 = v1.2.62 + 6 compose tools từ B5-B).

**Recently shipped:**
- **UXP runtime + transcript/audio tools** (v1.2.80–82, 2026-06-05) — second scripting runtime (`uxp-executor/` panel + CEP file-bridge reuse + `execute_uxp`) for surfaces ExtendScript/QE lost on 26.x. Shipped `uxp_export_transcript`/`uxp_has_transcript` (transcript read — `captionTracks` gone) + `uxp_apply_audio_effect`/`uxp_list_audio_effects` (**CEP `apply_audio_effect` is a QE zombie no-op** on 26.2.2 → UXP is the working path). `uxp_import_transcript` gated (Adobe zombie). Live-verified on SANDBOX. Map: [../uxp-capability-spike.md](../uxp-capability-spike.md), [../uxp-executor-bridge.md](../uxp-executor-bridge.md).
- **`batch_ripple_delete`** (v1.2.76, 2026-06-04) — executor cho auto rough-cut: nhận list ranges (Claude chọn từ `analyze_transcript_gaps`), `mode:preview` (default) drop marker "CUT" từng range (cut nothing → user duyệt), `mode:apply` ripple-delete reverse-order (latest-first, chống lệch time) gọi `ripple_delete_range` per range. Overlap-reject + per-range result. Đóng execution-gap của auto-rough-cut-spec với marker-gate + ordering baked-in. Preview verified live SANDBOX; apply primitive đã verified v1.2.70. `src/tools/advanced.ts`.
- **DEFERRED batch cleared** (v1.2.75, 2026-06-04) — B2-2 Lumetri value_mode (absolute/relative + clamp on `color_correct`), B2-3 `get_sequence_fingerprint` + opt-in result cache (`use_cache` on `get_full_sequence_info`, safe default-off), B1-7 zero-dep local RAG (`scripts/tglt-rag.mjs`). All live/unit-verified. **Backlog now empty except BLOCKED.**
- **B5-C `apply_stabilization_qc` + B2-1 alias helper** (v1.2.74, 2026-06-04) — `apply_stabilization_qc`: motion-energy QC qua **stock ffmpeg** (`tblend difference + signalstats YAVG`; libvidstab/vidstabdetect KHÔNG có trên ffmpeg 8.0.1 homebrew → dùng frame-difference proxy). 3 mode (clip_id/project_item_id/media_path) + `compare_path` cho before/after reduction% + verdict. Live-verified: clip thật C7984.MP4 mean=2.540 → deshaked 1.028 → reduction 59.5% "effective". `src/tools/effects-key-stabilize-lumetri.ts`. B2-1: `__findEffectByAliases`/`__findAudioEffectByAliases` effect-level alias lookup (guard rename effect-level, trên #140 property-level); migrate 2 call-site đại diện (color_correct Lumetri, skin_soften Gaussian Blur); live-verified. `src/bridge/script-builder.ts`. **B4-4 frequency separation probed cùng ngày → BLOCKED** (no Subtract/Calculations primitive trên 26.2.2; xem [../bugs/BLOCKED.md](../bugs/BLOCKED.md)).
- **B3-1 `set_blend_mode` fix** (v1.2.73, 2026-06-04) — Opacity has 2 coupled "Blend Mode" props (enum-ID = permutation of 0–26, NOT menu order, + menu-index); old code wrote 1 sequential value to 1 prop → wrong mode. 27-mode UI sweep → paired table; writes both props + read-back. Verified end-to-end. `src/tools/clipboard.ts`. (B4-3 face-tracking probed same day → BLOCKED, see [../bugs/BLOCKED.md](../bugs/BLOCKED.md).)
- **B5-E Mixkit stock provider** (v1.2.72, 2026-06-04) — free SFX + music, keyless, CEP-safe (Node fetch). Path-slug search (Mixkit `?q=` is fake client-side; verified). Video dropped (1080 account-gated HTTP 403; Pexels covers free HD/4K). Node-runtime verified live. **By-name MCP-tool verify-gate CLOSED 2026-06-04** (ping 1.2.73): `stock_search source=mixkit` ✅ sfx+music; `stock_download` ✅ `savedInto:project` (sfx 19KB + music 4.7MB valid MP3 cạnh .prproj). Caveat: music free-text nhiều từ (`upbeat corporate`) → rỗng; Mixkit music khớp theo category/mood slug curated, dùng 1 từ mood. `src/lib/stock/mixkit.ts`.
- **Auto rough-cut primitives** (v1.2.70, 2026-06-04) — `ripple_delete_range` (xoá khoảng [start,end] + dồn gap đồng bộ V/A, 2-pha abort-safe, NTSC integer-grid) + `analyze_transcript_gaps` (SRT/VTT-first vì captionTracks gone trên 26.x). Live-verified SANDBOX + 3-agent adversarial review → 2 CRITICAL data-loss fixed. Spec: [auto-rough-cut-spec.md](auto-rough-cut-spec.md).
- **`move_clip` #125-redux fix** (v1.2.71, 2026-06-04) — `clip.start=Time` RESIZES (méo clip) trên 26.2.2 → đổi sang `clip.move(Time)` + verify start AND duration; `new_track_index` honest-fail → `move_clip_to_track`. Live-verified.
- **B4-5 `apply_skin_soften`** (v1.2.67, 2026-06-04) — native Beauty Box replacement; live-probed + verify-gated trên SANDBOX 26.2.2 (Impact `AE.Impact_Blur_FX` → blur prop = `Amount`; overwriteClip place→verify; source untouched; span khớp; occupancy-abort OK).
- **v1.2.68 polish (2026-06-04):** `auto_create_proxies` dedup theo media path (live: 130→85, 45 dupes); `stabilize_with_freeze_fallback` freeze branch — fix "Illegal Parameter type" (đổi sang signature `setSpeed(spd,'1',…)` của set_clip_speed_qe) + verify→honest-fail (setSpeed(0) là **silent no-op** trên 26.2.2 — verified; không còn báo "frozen" giả).
- **#149 `move_clip_to_track` data-loss** (v1.2.66, 2026-06-04) — place→verify→remove + overwriteClip; 3 paths verified live SANDBOX. Xem [../bugs/RESOLVED.md](../bugs/RESOLVED.md).

**Smoke v1.2.63 — DONE (verify-live 2026-06-04, host 26.2.2 MCP v1.2.67):** 5 compose tools đã verify trước đó (#144–#148 + auto_create_proxies dedup live 130→85). Stock: **Pexels ✅, Freesound ✅** (Node fetch, OK trong CEP). **Icons8** honest-fail "Missing ICONS8_API_KEY" (chưa cấu hình key — không phải lỗi). **Pixabay ❌** — `curl exit 56` trong CEP (shell curl ra 200; CEP-spawned curl bị chặn net, nhiều khả năng app-sandbox; Node fetch thì CF-block). Pixabay coi như chết trong CEP — xem [[pixabay-cloudflare-block]]. KHÔNG respike (Pexels/Unsplash/Freesound đã đủ phủ).

---

## 🟢 ACTIONABLE NEXT (không cần spike)

| ID | Item | Effort | Notes |
|---|---|---|---|
| ~~B3-1~~ | Blend Mode enum — fix `set_blend_mode` | — | ✅ **SHIPPED v1.2.73.** 27-mode UI sweep done (user-driven); built paired (enum-ID, menu-index) table — enum-ID = permutation of 0–26, not menu order (that was the bug). Handler writes BOTH props + read-back verify. Verified live + end-to-end (script-set Multiply → UI shows Multiply). |

## 🟡 WAITING ON SPIKE (probe trước khi code)

| ID | Item | Spike cost | Likely outcome |
|---|---|---|---|
| ~~B4-3~~ | `apply_face_tracking_mask` | — | ❌ **BLOCKED** (probed 2026-06-04) → moved to [../bugs/BLOCKED.md](../bugs/BLOCKED.md). No scriptable face detection (`detectFaces`/`faceTracker` undefined), no face/track effect in the 134-effect list, mask-track UI-only. `getVideoEffectByName` returns truthy for any name (not a valid check). |
| ~~B5-C~~ | `apply_stabilization_qc` | — | ✅ **SHIPPED v1.2.74.** Stock-ffmpeg motion-energy QC (libvidstab absent → frame-difference proxy, not vidstab vectors). 3 input modes + compare-mode before/after delta. Live-verified (deshake reduction 59.5% → "effective"). |
| ~~B5-E Mixkit~~ | ✅ **SHIPPED v1.2.72 + by-name verify-gate CLOSED** | — | sfx/music only (keyless, CEP-safe Node fetch). Path-slug search (`?q=` is fake client-side); video dropped (1080 account-gated 403, Pexels covers HD). Node-verified live + by-name MCP-tool test 2026-06-04 (search+download `savedInto:project`). Music free-text caveat: dùng 1 từ mood (category-slug match). |

## ⚪ DEFERRED — ✅ ALL CLEARED v1.2.75 (user "launch" request was the trigger)

- ~~**B2-1** `__findEffectByAliases` helper~~ → ✅ **SHIPPED v1.2.74**. Helper + 2 migration; gradual adoption tiếp tục.
- ~~**B2-2** Lumetri value system (relative/clamp)~~ → ✅ **SHIPPED v1.2.75**. `__computeLumetriValue` helper + `value_mode` (absolute/relative) + clamp wired into `color_correct` (default absolute = no behavior change). Live-verified.
- ~~**B2-3** Cache layer + `getSequenceFingerprint`~~ → ✅ **SHIPPED v1.2.75**. `get_sequence_fingerprint` tool + `src/lib/result-cache.ts` (opt-in, TTL, fingerprint-invalidated, read-only) + `use_cache` on `get_full_sequence_info`. 7 unit tests. Live-verified (95-clip seq fp=`2d70da97`, deterministic). Built SAFE despite premature-cache risk: default off, never changes uncached behavior.
- ~~**B4-4** `apply_frequency_separation`~~ → ❌ **BLOCKED v1.2.74** (probed): no Subtract/Calculations primitive trên 26.2.2 → true FS bất khả thi without nesting gymnastics; `apply_skin_soften` covers retouch. Xem [../bugs/BLOCKED.md](../bugs/BLOCKED.md).
- ~~**B1-7** Local RAG cho `tglt-video-editing`~~ → ✅ **SHIPPED v1.2.75** (scope-safe core). `scripts/tglt-rag.mjs` — zero-dep BM25 + section-aware chunker + expandToWindows; semantic (all-MiniLM-L6-v2) optional via `@huggingface/transformers`; corpus external. Lives in-repo (skill dir untouched per [[scope-premiere-only]]). Verified on repo docs (305 chunks).

> **Backlog hoàn toàn cạn:** không còn ACTIONABLE, SPIKE, hay DEFERRED item nào. Chỉ còn ❌ BLOCKED (Adobe API gone) — bất khả thi tới khi Adobe khôi phục.

## ❌ BLOCKED (Adobe API gone trên 26.2.2)

> **UXP re-examined 2026-06-05 (v1.2.82) — không cứu được cái nào còn lại.** Probe live qua `execute_uxp`: VideoFilterFactory (105 effects, KHÔNG có Calculations/Arithmetic/Set Matte/Channel Mixer/Color Balance → FS + obsolete-fx vẫn bất khả thi), clip prototype (chỉ `getSpeed`/`isSpeedReversed` → no time-remap; component chain chỉ Opacity+Motion), AudioTrack (no volume/pan → no track fader), `ppro` top-level (no multicam/face/scene detect), caption (read-only, no create). UXP CHỈ gỡ được transcript-read + audio-clip-fx (đã ship v1.2.80–82). Phần dưới blocked ở **CẢ 2 runtime** — đừng respike; dùng `execute_uxp` re-probe khi Adobe update host.

Xem [BLOCKED.md](../bugs/BLOCKED.md). Tóm tắt suite-level:
- **B0-1** Multicam (4/4 tool gone, no UI command fallback)
- **B0-2** Mask custom/bezier (5/6 gone — chỉ `apply_track_matte_key` ship v1.2.54)
- **B0-4** Audio Mixer track-level (6/6 gone — workaround `finalize_audio_chain` đã có)
- **B0-5** Caption framework (`seq.captionTracks` undefined — v1.2.52 reverted v1.2.53)
- **B0-6** Time Remap keyframe (4/5 gone — Optical Flow đã có trong `set_clip_time_interpolation`)
- **B4-2** Eye/Teeth brighten (mask-dependent, workaround: track matte recipe trong `tglt-style-presenter`)
- **B4-3** Face-tracking mask (no scriptable face detect + mask-track UI-only — probed v1.2.73)
- **B4-4** Frequency separation (no Subtract/Calculations primitive — probed v1.2.74; `apply_skin_soften` covers retouch)

## P2 — Verify-live gate ✅ DONE 2026-06-04 (trên SANDBOX, 26.2.2)

5 tool verify-live xong qua sequence SANDBOX:

- ✅ `apply_track_matte_key` (v1.2.54) — PASS, read-back matte=4 / Composite=Alpha.
- ✅ `build_rough_cut_from_script` — PASS, 3 marker↔broll ghép đúng + cap theo media length; **B1-1 master in/out restore verified** (item bin về nguyên trạng).
- ✅ `build_intro_sequence` — PASS, orchestrator chạy hết: bars-tone placed + MOGRT import+place (Adobe built-in .mogrt). Text-slot honest-report `textApplied:false` khi slot name không khớp MOGRT (per-MOGRT, không phải lỗi tool).
- ✅ `stabilize_with_freeze_fallback` — PASS nhánh stabilize (Warp áp đúng, analysis nền). Freeze-branch follow-up **DONE v1.2.68**: chuyển sang signature `setSpeed(spd,'1',…)`, nhưng `setSpeed(0)` là silent no-op trên 26.2.2 → verify→honest-fail (trỏ UI Add Frame Hold / `extract_frame_from_source`). Không còn "frozen" giả.
- ✅ `move_clip_to_track` (v1.2.51) — was **FAIL: DATA-LOSS** (`clip.remove` OK nhưng `seq.insertClip` no-op → mất clip) → **FIXED + verified live v1.2.66** (#149: place→verify→remove + overwriteClip; 3 paths PASS SANDBOX). Xem [../bugs/RESOLVED.md](../bugs/RESOLVED.md).

> Verify trên sequence SANDBOX (tạo từ footage thật → test → delete). Quy tắc mới: KHÔNG apply→undo trên bản dựng official.

## P3 — Nội dung / external (KHÔNG phải code)

- **MOGRT anatomy library** (4 model Sprint 1 + 2 Sprint 2) — brief delivered, motion designer build 6–12 ngày. Xem [MOGRT_ANATOMY_BRIEF.md](/Volumes/Hi/#EDITOR/Premiere%20Pro/Premiere%20MCP%20Video%20Editor/MOGRT%20and%20Library/skill/tglt-asset-library/MOGRT_ANATOMY_BRIEF.md)

---

## Khuyến nghị thứ tự build kế tiếp

> ✅ Đã xong: B4-5 (v1.2.67), Smoke v1.2.63 stock gate, auto rough-cut (v1.2.70), move_clip #125-redux + #149 (v1.2.66/71). **Bug backlog = 0.** Các item còn lại đều cần spike hoặc quyết định đầu tư.

> ✅ B4-3 (BLOCKED), B3-1 (SHIPPED v1.2.73), B5-E Mixkit (SHIPPED v1.2.72 + by-name gate CLOSED), **B5-C + B2-1 (SHIPPED v1.2.74), B4-4 (BLOCKED v1.2.74)** đều đã xử lý 2026-06-04. **Không còn ACTIONABLE/SPIKE item nào.** Còn lại chỉ DEFERRED chờ trigger (B2-2, B2-3, B1-7) + BLOCKED (Adobe API gone). Git: push lên origin/main sau khi commit v1.2.74.

1. (trống — backlog actionable đã cạn; xem nhóm ⚪ DEFERRED bên dưới nếu có trigger mới)

## Bài học (rút từ 4 spike batch + B0-5 revert)

- **Adobe ExtendScript surface trên 26.2.2 nhỏ hơn `plan.md` gốc assume** — track-level audio mixer, multicam, time-remap, custom mask, frame export, caption track collection — đều rút.
- **Spike-first đáng đầu tư:** 15-30 phút probe API surface tiết kiệm 1-2 ngày code dead-end.
- **Spike code-existence ≠ verify-live:** PHẢI live-probe framework có sẵn trước khi count +tool. Lesson từ B0-5 ship→revert cycle.
