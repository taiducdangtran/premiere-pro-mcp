# BACKLOG — Actionable feature work (cập nhật 2026-05-23, sau v1.2.51)

> **Cách đọc:** đây là DANH MỤC việc CHƯA làm. Item nào ship thì xoá khỏi đây + thêm vào [DONE.md](DONE.md). Item bị Adobe API chặn thì chuyển sang [../bugs/BLOCKED.md](../bugs/BLOCKED.md). Lịch sử chi tiết của từng plan gốc nằm trong [`archive/`](archive/).

**Tool count hiện tại:** 456 (sau v1.2.51).

---

## P0 — Feature suites (từ `archive/plan.md` Nhóm 1)

Mỗi suite gồm 4-6 tool. Khi build cần spike API trước trên Premiere 26.2.2 (1-2h) để xác định khả thi.

### ~~B0-1. Multicam editing~~ → MOVED to [../bugs/BLOCKED.md](../bugs/BLOCKED.md)

**Spike 2026-05-23 trên Premiere 26.2.2** (host hiện tại của user, `app.version` confirm): Adobe đã gỡ TOÀN BỘ multicam ExtendScript API — `createNewMulticamSource` / `syncClipsByAudio` / `clip.flatten` / `qeClip.setMulticamCamera` đều undefined. Scan 11 candidate names ở qe.project trả ZERO match. `app.executeCommand` cũng undefined nên không có UI command fallback. 4/4 tool không khả thi. Multicam workflow phải 100% trong Premiere UI. Xem [BLOCKED.md](../bugs/BLOCKED.md) §"Multicam editing API gone".

### B0-2. Masking + Track Mattes — 6 tool

| Tool | Mô tả ngắn |
|---|---|
| `add_mask_to_effect` | Thêm mask shape vào effect component |
| `set_mask_path` | Set polygon/bezier mask path |
| `set_mask_feather` | Mask feather amount |
| `set_mask_expansion` | Mask expansion px |
| `enable_mask_tracking` | Bật mask tracking (background analysis) |
| `apply_track_matte_key` | Track matte key effect cho compositing |

**Risk:** mask path API có thể hạn chế ở preset shape; tracking là background analysis, response cần polling pattern như Warp Stabilizer.
**Effort estimate:** 1 ngày.

### B0-3. Chroma Key / Ultra Key — 3 tool

| Tool | Mô tả ngắn |
|---|---|
| `apply_ultra_key` | (đã có ở effects.ts — verify còn live trên 26.2.2) |
| `set_ultra_key_settings` | Key color, matte cleanup, spill suppression |
| `pick_key_color_at_frame` | Eyedropper từ frame → key color |

**Risk:** color picker cần frame export → pixel read NGOÀI Premiere (Node spawn ffmpeg + sharp). Adobe không expose pick-color-at-frame qua ExtendScript.
**Effort estimate:** 0.5 ngày cho set_ultra_key_settings + 1 ngày cho pick (cross-process pipeline).

### ~~B0-4. Audio Mixer + Auto-Ducking~~ → MOVED to [../bugs/BLOCKED.md](../bugs/BLOCKED.md)

**Spike 2026-05-23 trên Premiere 26.2.2** (host hiện tại, `app.version` confirm): track-level mixer API hoàn toàn gone — `track.setVolume` / `setPan` / `setSolo` / `setSendVolume` / `setOutput` / `insertEffect` đều undefined (cả DOM lẫn QE). Essential Sound `clip.setEssentialSoundType` / `essentialSoundRole` / `autoDuck` / `normalize` undefined. Sequence `audioMixer` / `applyAutoDuck` / `normalizeAudio` undefined. CHỈ `track.setMute` còn (đã có ở `mute_track`). 6/6 tool BLOCKED.

**Workaround đã có sẵn:** auto-ducking use case ĐÃ COVER bởi [`finalize_audio_chain`](../../src/tools/audio.ts) (v1.2.49) — dùng CLIP-level Volume keyframe thay vì track mixer. Clip-level audio (`set_clip_volume`, keyframes) vẫn full work. Xem [BLOCKED.md](../bugs/BLOCKED.md) §"Audio Mixer + Essential Sound API gone".

### B0-5. Text-based Editing / Transcript — 5 tool

| Tool | Mô tả ngắn |
|---|---|
| `get_transcript_with_timecodes` | Pull transcript + word-level timecodes |
| `delete_transcript_range` | Xoá clip + transcript range cùng lúc |
| `delete_filler_words` | Auto-detect "ơ", "ừm" + remove |
| `find_in_transcript` | Search transcript → return clip positions |
| `cut_at_word_boundary` | Razor tại từng word boundary (word-level cuts) |

**Risk:** transcript format trong sequence metadata cần research (~1 ngày mapping). Premiere 26.x có Speech-to-Text built-in nhưng format có thể không expose qua ExtendScript.
**Effort estimate:** spike research 1 ngày → 1-1.5 ngày build.

### ~~B0-6. Time Remapping~~ → MOVED to [../bugs/BLOCKED.md](../bugs/BLOCKED.md)

**Spike 2026-05-23 trên Premiere 26.2.2** (host hiện tại của user, `app.version` confirm): Adobe đã ẩn Time Remap component khỏi `clip.components`, cả DOM lẫn QE đều không có `enableTimeRemap` / `timeRemapEnabled` / `setTimeRemap`. 4/5 tool không khả thi. Tool còn lại (`enable_optical_flow`) đã tồn tại ở [`set_clip_time_interpolation`](../../src/tools/timeline.ts#L1163) với enum `"Optical Flow"`. Xem [BLOCKED.md](../bugs/BLOCKED.md) §"Time Remapping keyframe API gone".

---

## P1 — Tooling & robustness (từ `archive/update_for_chatvideopro.md`)

Bài học rút từ ChatVideoPro v3.1.8 — apply về MCP. Không tăng tool count, tăng tin cậy.

### B1-1. Insert-tool ProjectItem mutation audit
Audit `add_to_timeline`, `overwrite_clip`, `insert_from_source`, `three_point_edit`, `four_point_edit` xem có mutate master `projItem.getInPoint()/getOutPoint()` không. Áp save/restore pattern từ CVP. Tham khảo [archive/update_for_chatvideopro.md:15-26](archive/update_for_chatvideopro.md).

### B1-2. 5 ES helper utility vào `script-builder.ts`
- `cvpSafeStringify` (circular reference safe)
- `findSequenceByName` fuzzy với scoring
- `findQeClipByTrackItem`
- Binary search clip by ticks
- `_cvpComputeTrackTopologySig` (track topology fingerprint)

Tham khảo [archive/update_for_chatvideopro.md:32-50](archive/update_for_chatvideopro.md).

### B1-3. `_cvp_getSequenceFps` 2-tier fallback
`seq.timebase` → `seq.getSettings().videoFrameRate` → default 30. Robust hoá mọi tool đọc fps. Tham khảo [archive/update_for_chatvideopro.md:102-109](archive/update_for_chatvideopro.md).

### B1-4. `resilientFetch` cho HTTP calls
3x retry, exponential backoff với ±25% jitter, endpoint failover, no-timeout cho upload/long-poll. `dns.setDefaultResultOrder('ipv4first')`. Tham khảo [archive/update_for_chatvideopro.md:123-139](archive/update_for_chatvideopro.md).

### B1-5. `falErrorParser`
Multi-schema error extraction (FastAPI `detail`, webhook payload, `error`, `message`). Split technical detail vs user message + enrich actionable guidance. Tham khảo [archive/update_for_chatvideopro.md:127-137](archive/update_for_chatvideopro.md).

### B1-6. Binary chunk transfer 256KB
Pattern: 256KB chunk qua CSXS event để pipe large data vào Premiere. Plus `MEDIA_MODEL_REGISTRY` cho versioning. Tham khảo [archive/update_for_chatvideopro.md:144-156](archive/update_for_chatvideopro.md).

### B1-7. Local RAG cho skill `tglt-video-editing`
Chunk 73 TGLT project (~280 word/chunk), embeddings all-MiniLM-L6-v2 384-dim, hybrid semantic+keyword search với `expandToWindows`. Tham khảo [archive/update_for_chatvideopro.md:72-75](archive/update_for_chatvideopro.md).
> **Note:** đây là META/tooling cho skill TGLT, KHÔNG phải MCP tool. Có thể defer.

---

## P2 — Verify gate deferred (đã code, chờ live test)

| Item | File | Gate |
|---|---|---|
| `build_intro_sequence` happy-path | [src/tools/project.ts](../../src/tools/project.ts) | Cần sandbox sequence sạch (không phá master); sandbox hiện có clip ở 0s gây conflict |
| `stabilize_with_freeze_fallback` freeze branch | [src/tools/effects.ts](../../src/tools/effects.ts) | `force_freeze=true` path chưa probe live trên 26.2.2 |
| `move_clip_to_track` (v1.2.51) | [src/tools/advanced.ts:106](../../src/tools/advanced.ts#L106) | Verify gate: (a) basic V1→V2 keeps name+start+trim, (b) effects re-applied at defaults, (c) `force_qe_first=true` fallback works |
| `build_rough_cut_from_script` happy-path | [src/tools/timeline.ts](../../src/tools/timeline.ts) | Bin lookup verified; happy-path overwriteClip cần test sequence sạch (production sequence có 21 marker, không thể test) |

---

## P3 — Nội dung / external (KHÔNG phải code)

| Item | Status | Action |
|---|---|---|
| MOGRT anatomy library (4 model Sprint 1 + 2 Sprint 2) | Brief delivered | Motion designer build 6-12 ngày — xem [MOGRT_ANATOMY_BRIEF.md](/Volumes/Hi/#EDITOR/Premiere%20Pro/Premiere%20MCP%20Video%20Editor/MOGRT%20and%20Library/skill/tglt-asset-library/MOGRT_ANATOMY_BRIEF.md) |

---

## Khuyến nghị thứ tự build (cập nhật 2026-05-23 sau spike B0-6)

1. ~~B0-6 Time Remapping~~ → MOVED to BLOCKED (spike phát hiện Adobe gutted API)
2. **B1-1 + B1-2 + B1-3** — tooling improvement, KHÔNG cần spike (~1 ngày). Đề xuất build đầu tiên.
3. **B0-1 Multicam spike** — 1-2h probe trên 26.2.2 trước khi commit build (rủi ro tương tự B0-6)
4. **B0-4 Audio Mixer** — spike Essential Sound API trước (rủi ro tương tự, Adobe có thể đã rút)
5. **B0-2 Masking** — spike mask path API
6. **B0-3 Chroma Key** + **B0-5 Text-based** — depends on prior

**Bài học từ spike B0-6:** mọi feature suite trong P0 cần SPIKE TRƯỚC (1-2h) thay vì commit build. Pattern: probe API surface qua `evaluate_expression` + `inspect_dom_object`, xác nhận key methods tồn tại ngoài life của tool description nó.
