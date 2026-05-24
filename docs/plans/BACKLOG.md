# BACKLOG — Actionable feature work (cập nhật 2026-05-25, sau v1.2.63 ship 6 compose tools + Icons8 + Pixabay bypass + skill ecosystem)

> **Cách đọc:** đây là DANH MỤC việc CHƯA làm. Item nào ship thì xoá khỏi đây + thêm vào [DONE.md](DONE.md). Item bị Adobe API chặn thì chuyển sang [../bugs/BLOCKED.md](../bugs/BLOCKED.md). Lịch sử chi tiết của từng plan gốc nằm trong [`archive/`](archive/).

**Tool count hiện tại:** 465 (v1.2.52: 456→459, v1.2.53 revert: 459→456, v1.2.54: 456→457, v1.2.58: extract_frame_from_source, v1.2.60: stock_search + stock_download = 457→459, v1.2.61: stock_download default → project dir, **v1.2.63: +6 compose tools** = rescue_exposure + smooth_judder + shot_match_to_reference + batch_relink_media + auto_create_proxies + apply_mc_look extended = 459→465).

---

## P0 — Feature suites (từ `archive/plan.md` Nhóm 1)

Mỗi suite gồm 4-6 tool. Khi build cần spike API trước trên Premiere 26.2.2 (1-2h) để xác định khả thi.

### ~~B0-1. Multicam editing~~ → MOVED to [../bugs/BLOCKED.md](../bugs/BLOCKED.md)

**Spike 2026-05-23 trên Premiere 26.2.2** (host hiện tại của user, `app.version` confirm): Adobe đã gỡ TOÀN BỘ multicam ExtendScript API — `createNewMulticamSource` / `syncClipsByAudio` / `clip.flatten` / `qeClip.setMulticamCamera` đều undefined. Scan 11 candidate names ở qe.project trả ZERO match. `app.executeCommand` cũng undefined nên không có UI command fallback. 4/4 tool không khả thi. Multicam workflow phải 100% trong Premiere UI. Xem [BLOCKED.md](../bugs/BLOCKED.md) §"Multicam editing API gone".

### B0-2. Masking — 5/6 BLOCKED, 1/6 actionable (spike 2026-05-23)

| Tool | Status |
|---|---|
| `add_mask_to_effect` | ❌ BLOCKED — `comp.addMask` / `addMaskShape` undefined (codebase đã document từ v1.1.x trong `apply_crop_mask` description: "no real mask API") |
| `set_mask_path` (bezier) | ❌ BLOCKED — same |
| `set_mask_feather` (per-mask) | ❌ BLOCKED — same |
| `set_mask_expansion` | ❌ BLOCKED — same |
| `enable_mask_tracking` | ❌ BLOCKED — tracking UI-only, không có ExtendScript path |
| ~~`apply_track_matte_key`~~ | ✅ **SHIPPED v1.2.54** — non-rectangular matte qua Track Matte Key effect + Matte property |

**Workaround sẵn có:** [`apply_crop_mask`](../../src/tools/effects.ts#L2116) (rectangular mask qua Crop effect) + [`apply_track_matte_key`](../../src/tools/effects.ts) (non-rectangular qua track matte) + [`apply_edge_feather`](../../src/tools/effects.ts#L8832). Mask CUSTOM/bezier/tracking phải dùng UI. Xem [BLOCKED.md](../bugs/BLOCKED.md) §"Mask API gone".

**B0-2 suite exhausted of actionable items** — 5/6 BLOCKED, 1/6 SHIPPED.

### ~~B0-3. Chroma Key~~ → DONE (đã tồn tại) + 1 tool BLOCKED

**Spike 2026-05-23 trên Premiere 26.2.2:**

| Tool | Status |
|---|---|
| `apply_ultra_key` | ✅ ALREADY EXISTS — [effects.ts:1938](../../src/tools/effects.ts#L1938) |
| `set_ultra_key_settings` | ✅ ALREADY EXISTS — [effects.ts:2030](../../src/tools/effects.ts#L2030) |
| `apply_color_key` (legacy) | ✅ ALREADY EXISTS — [effects.ts:6796](../../src/tools/effects.ts#L6796) |
| `apply_non_red_key` (legacy) | ✅ ALREADY EXISTS — [effects.ts:6926](../../src/tools/effects.ts#L6926) |
| `pick_key_color_at_frame` | ❌ BLOCKED — frame export `seq.exportFramePNG` undefined trên DOM; `qeSeq.exportFramePNG` zombie per bug #100 (returns true, no file). Frame export NGOÀI ExtendScript (spawn ffmpeg + sharp) khả thi nhưng phức tạp |

**Hành động:** không có actionable item mới. B0-3 effectively DONE qua tool đã có.

### ~~B0-4. Audio Mixer + Auto-Ducking~~ → MOVED to [../bugs/BLOCKED.md](../bugs/BLOCKED.md)

**Spike 2026-05-23 trên Premiere 26.2.2** (host hiện tại, `app.version` confirm): track-level mixer API hoàn toàn gone — `track.setVolume` / `setPan` / `setSolo` / `setSendVolume` / `setOutput` / `insertEffect` đều undefined (cả DOM lẫn QE). Essential Sound `clip.setEssentialSoundType` / `essentialSoundRole` / `autoDuck` / `normalize` undefined. Sequence `audioMixer` / `applyAutoDuck` / `normalizeAudio` undefined. CHỈ `track.setMute` còn (đã có ở `mute_track`). 6/6 tool BLOCKED.

**Workaround đã có sẵn:** auto-ducking use case ĐÃ COVER bởi [`finalize_audio_chain`](../../src/tools/audio.ts) (v1.2.49) — dùng CLIP-level Volume keyframe thay vì track mixer. Clip-level audio (`set_clip_volume`, keyframes) vẫn full work. Xem [BLOCKED.md](../bugs/BLOCKED.md) §"Audio Mixer + Essential Sound API gone".

### ~~B0-5. Text-based Editing~~ → MOVED to [../bugs/BLOCKED.md](../bugs/BLOCKED.md) (v1.2.52 REVERTED in v1.2.53)

**Verify-live 2026-05-23 trên Premiere 26.2.2 phát hiện BLOCKER:** spike batch (2026-05-23 sáng) check "framework có sẵn" chỉ ở mức code-existence, KHÔNG live-probe. Khi verify v1.2.52 orchestrator bằng `/tmp/v1252-verify-captions.srt` → `seq.captionTracks` typeof `"undefined"`, `seq.createCaptionTrack` zombie (returns truthy, không tạo gì enumerable), sequence chỉ còn 4 collection: audioTracks/markers/projectItem/videoTracks.

**Result:**
- v1.2.52 3 orchestrator (`find_in_captions`, `delete_caption_range`, `delete_filler_words`) REVERTED ở v1.2.53. Tool count 459 → 456.
- Framework cũ (`get_captions`, `add/update/remove_caption`, `create_caption_track`, `get_caption_tracks`) — wrappers kept nhưng add honest-fail guard cho `seq.captionTracks === undefined`. Trên 26.2.2 tất cả return error/warning instead of silent misbehavior.
- `import_captions` / `export_captions` may still work (use `seq.importCaptionFile/exportCaptionFile` directly) — không re-verified.
- Framework may still work trên 25.4 — untested (user chose to stay on 26.2.2).

Xem [BLOCKED.md](../bugs/BLOCKED.md) §"Caption track collection API gone" + [DONE.md](DONE.md) v1.2.53 revert entry.

**Lesson learned:** spike-first không đủ nếu chỉ check code existence — phải live-probe cả framework có sẵn lẫn tool mới. Đã áp dụng pattern này lên các BLOCKED khác (B0-1/B0-4/B0-6) nhưng B0-5 trượt vì "framework đã có v1.x". Memo: verify-live PHẢI là gate trước khi đếm tool count tăng.

### ~~B0-6. Time Remapping~~ → MOVED to [../bugs/BLOCKED.md](../bugs/BLOCKED.md)

**Spike 2026-05-23 trên Premiere 26.2.2** (host hiện tại của user, `app.version` confirm): Adobe đã ẩn Time Remap component khỏi `clip.components`, cả DOM lẫn QE đều không có `enableTimeRemap` / `timeRemapEnabled` / `setTimeRemap`. 4/5 tool không khả thi. Tool còn lại (`enable_optical_flow`) đã tồn tại ở [`set_clip_time_interpolation`](../../src/tools/timeline.ts#L1163) với enum `"Optical Flow"`. Xem [BLOCKED.md](../bugs/BLOCKED.md) §"Time Remapping keyframe API gone".

---

## P1 — Tooling & robustness (từ `archive/update_for_chatvideopro.md`)

Bài học rút từ ChatVideoPro v3.1.8 — apply về MCP. Không tăng tool count, tăng tin cậy.

### ~~B1-1. Insert-tool ProjectItem mutation audit~~ → DONE v1.2.55
Audit kết quả 2026-05-24: 4 insert tool (`add_to_timeline`/`overwrite_clip`/`insert_from_source`/`overwrite_from_source`) clean (chỉ gọi `seq.insertClip/overwriteClip`); 3 tool dirty (`three_point_edit`, `four_point_edit`, `build_rough_cut_from_script`) đã add save+restore in/out trên master. `edit_subclip_boundaries` intentional mutate, không patch.

### ~~B1-2. ES helper utility vào `script-builder.ts`~~ → DONE v1.2.55 (subset)
Ship subset có call site ngay: `__findClipByStartTicks` (binary search + linear fallback, replace 9-dòng linear scan trong `four_point_edit`) và `__getSequenceFps` (cùng B1-3). Skip (không call site): `cvpSafeStringify`, `findSequenceByName` fuzzy, `findQeClipByTrackItem`, topology fingerprint — có thể add khi cần.

### ~~B1-3. `_cvp_getSequenceFps` 2-tier fallback~~ → DONE v1.2.55
`__getSequenceFps(seq)`: tries `seq.timebase` (>120 = ticks/frame, ≤120 = fps trực tiếp) → `seq.getSettings().videoFrameRate` (number / Time-like / seconds) → 30. Replace 4 inline patterns (track-targeting ×2, timeline `apply_clip_name_burn_in`, transitions `remove_transition`).

### ~~B1-4. `resilientFetch` cho HTTP calls~~ → N/A (architecture mismatch, 2026-05-24)
Audit kết quả: codebase này KHÔNG có outbound HTTP. `grep fetch|axios|undici` trong `src/`: zero matches. `http-server.ts` là INBOUND (nhận MCP request), không gọi ngoài. CVP `resilientFetch` được thiết kế cho CVP backend `generation-service.cjs` proxy đến FAL.ai/OpenAI/Google — pattern không apply ở MCP server thuần stdio/HTTP bridge này. Mis-port từ CVP analysis. Nếu tương lai thêm AI-call tool (vd. transcribe qua OpenAI Whisper), revisit.

### ~~B1-5. `falErrorParser`~~ → N/A (architecture mismatch, 2026-05-24)
Parser FAL-specific error schema. Codebase không gọi FAL hay AI provider nào. Error path hiện tại (`__error` + `_probe` trong `script-builder.ts`) đã đa schema cho ExtendScript exception, đủ dùng. Mis-port cùng B1-4.

### ~~B1-6. Binary chunk transfer 256KB~~ → N/A (different transport, 2026-05-24)
CVP pattern: CEP panel `sendBytesAsEvent` chia file thành chunk 256KB qua CSXS event để bypass `evalScript` size limit. Codebase này dùng file-bridge filesystem polling — ghi/đọc file không giới hạn size (script-builder check 500KB guardrail nhưng đó là cho ExtendScript source, không phải data). Transport khác hẳn → không cần.

### B1-7. Local RAG cho skill `tglt-video-editing`
Chunk 73 TGLT project (~280 word/chunk), embeddings all-MiniLM-L6-v2 384-dim, hybrid semantic+keyword search với `expandToWindows`. Tham khảo [archive/update_for_chatvideopro.md:72-75](archive/update_for_chatvideopro.md).
> **Note:** đây là META/tooling cho skill TGLT, KHÔNG phải MCP tool. Defer indefinite — không có lợi ích cho MCP layer.

---

## B2 — Preventive refactors (trigger-conditional, 2026-05-24)

Sau audit CVP lần 2 (post v1.2.56), 3 item "lớn hơn refactor" được đánh giá: không đáng làm bây giờ vì zero current pain point. Đặt vào backlog với điều kiện trigger cụ thể — khi điều kiện xảy ra, code đã hiểu, ship nhanh.

### B2-1. Effect multi-lookup helper `__findEffectByAliases` 🟡 PREVENTIVE
**Vấn đề:** 100+ wrapper trong [effects.ts](../../src/tools/effects.ts) gọi `qe.project.getVideoEffectByName("displayName")` single-shot. Nếu Adobe rename effect-level matchName (như đã làm với property names ở Bug #140 family), toàn bộ wrapper silent-fail.

**Solution:** helper mới `__findEffectByAliases(["Lumetri Color", "AE.ADBE Lumetri", "AE.Impact_Lumetri"])` thử list theo thứ tự, fallback matchName form khi displayName fail. Drop-in replacement cho `getVideoEffectByName`. ~20 dòng helper + migrate gradually.

**Trigger revisit:**
- Premiere 27 beta announce HOẶC
- 1 effect-level lookup wrapper fail trên production (user report).

### B2-2. Lumetri value system (relative vs absolute + clamp) ⚪ LOW VALUE
**Vấn đề:** 4 entry point Lumetri (`color_correct`, `set_lumetri_creative`, `set_lumetri_hsl_secondary`, `set_lumetri_vignette`) gọi bare `prop.setValue(X, true)` — luôn absolute, không clamp, không phân biệt relative.

**Analysis:** Premiere Lumetri properties đã luôn absolute (setValue overwrites). Premiere tự clamp internally. CVP `computeLumetriValue` là CVP-internal abstraction để wrap API riêng, KHÔNG fix Premiere bug. Mình không cần.

**Trigger revisit:** build composite Lumetri orchestrator (vd. `apply_brand_kit` style cần biết current value để adjust delta-only).

### B2-3. Cache layer + `getSequenceFingerprint` 🔴 PREMATURE
**Vấn đề:** Zero cache infrastructure. CVP fingerprint = sorted list `name@startTicks` per audio clip (drop track index) → cache key cho transcribe. Tránh re-transcribe khi seq layout không đổi.

**Analysis:** Use case chính của CVP (transcribe expensive) chết trên codebase mình vì `seq.transcribe` API gone 25.4+. Tools đắt khác (`get_full_sequence_info`, `inspect_dom_object`) là single-shot lookup, fingerprint không giúp. MCP semantic stateless; cross-call cache cần persistence layer riêng. Cost: 2-3 ngày code + risk cache-invalidation bug.

**Trigger revisit:**
- Xuất hiện tool MCP gọi external paid API (vd. AI captioning qua OpenAI Whisper) HOẶC
- User complaint cụ thể về performance trên large-seq operations.

---

## B3 — Visual & runtime introspection (tester-driven 2026-05-24)

Session post-v1.2.57. Editor cần (a) confirm enum mapping runtime, (b) đọc khung hình để dựng video không có thoại (TVC/showcase). Xử lý tuần tự.

### B3-1. Blend Mode enum mapping verify 🟡 SMALL

**Vấn đề:** clip 000f46b4 (Saber sequence) Blend Mode raw `value=11` lần này, lần trước `value=18`. Mapping `value → "Linear Dodge (Add)" / "Add" / khác` chưa biết chắc trên Premiere 26.2.2. Editor cần biết để (a) verify lần restore này có đúng look không, (b) lập bảng tra cho các tool dùng Blend Mode về sau.

**Action:**
1. Probe `OptionList` của Blend Mode property qua ExtendScript — đọc full label list theo index trên 26.2.2.
2. Document bảng mapping vào helper file hoặc inline comment trong tool nào set Blend Mode (`set_blend_mode` ở [src/tools/timeline.ts](../../src/tools/timeline.ts)).
3. Nếu raw value khác giữa MOGRT vs MP4 → ghi note vào tool description.

**Status:** in-progress — probe ngay sau khi commit plan này.

### ~~B3-2. `extract_frame_from_source` — visual frame access via ffmpeg~~ → DONE v1.2.58 (verify-live PASS 2026-05-24)

**Shipped:** Mode A (project_item_id) + Mode B (clip_id → auto map seq_time → source_time qua `clip.inPoint + (t - clip.start) * speedRatio`). Default jpg @ max_width 1920px, fallback ffmpeg paths `/opt/homebrew/bin` → `/usr/local/bin` → `/opt/local/bin`. Returns `path` (caller dùng Read tool multimodal). Helper hint trong response payload.

**Verify-live result:**
- Mode A: `project_item_id=000f4243` (C7984.MP4) + `time_seconds=10` → 103KB JPEG → Read tool nhận diện đúng (MC, Casper fridge, Fujismart oven, kitchen showroom).
- Mode B: `clip_id=000f4453` (V1) + `time_seconds=2` → source_time computed 7.939s (matches `5.939 + 2*1.0`) → frame correct (cùng shot, sớm 2s).

**Side discovery:** `clip.getSpeed()` trên 26.2.2 trả về **ratio (1.0 = 100%)**, không phải percent. Tool dùng heuristic `(s > 5) ? s/100 : s` để defensive-handle nếu Adobe đổi semantics. Note vào helper khi cần.

---

### B3-2-spec-archive (chi tiết spec đã ship, giữ tham khảo)

**Vấn đề:** Adobe đã rút frame export trên 26.2.2 (`seq.exportFramePNG` undefined; `qeSeq.exportFramePNG` zombie per bug #100). Editor không thể giao MCP cho video không có thoại (TVC, showcase product, hướng dẫn không lời) vì agent không thấy được khung hình → không biết "đang nói gì, làm gì, sản phẩm ở đâu".

**Constraint đã verify:**
- `/opt/homebrew/bin/ffmpeg` v8.0.1 có sẵn (full codec + videotoolbox).
- `list_project_items` đã trả `mediaPath` cho mỗi footage.
- Codebase đã có pattern `execSync` ở [src/index.ts:6](../../src/index.ts#L6).

**Spec:**
```
extract_frame_from_source(
  source_item_id: string         // projectItem nodeId or name
  time_seconds: number           // time in SOURCE media (mode A)
                                  // OR sequence time if clip_id provided (mode B)
  clip_id?: string               // optional — if set, time_seconds = sequence time,
                                  // mapped via clip.inPoint + (t - clip.start) * speed
  output_path?: string           // default ~/Documents/ae-mcp-output/frames/<base>_<t>s.png
  format?: "png" | "jpg"         // default png
) → { path, sourcePath, sourceTime, width, height, sizeKB }
```

**Implementation outline:**
1. Resolve project item via `__findProjectItem` → read `item.getMediaPath()` (ExtendScript layer).
2. Mode B: resolve clip via `__findClip` → compute source_time = `clip.inPoint.seconds + (seq_time - clip.start.seconds) * speed`.
3. Return source_path + source_time to Node-side handler.
4. Node spawns: `ffmpeg -ss <t> -i <src> -frames:v 1 -update 1 -y <out>` (use `-ss` BEFORE `-i` for fast seek).
5. Verify output file exists + non-empty, return metadata.

**Tradeoffs vs alternatives:**
| Path | Tốc độ | Look fidelity | Composite |
|---|---|---|---|
| ffmpeg-from-source (THIS) | ~0.5-2s | source codec only (no LUT/Lumetri/transform/blend) | 1 clip only |
| AME single-frame export | ~5-20s | final Premiere look | full composite |
| Preview cache scan | nhanh nếu có | preview rendered | tùy cache |

**Use case mapping:**
- Content recognition (TVC/showcase: "sản phẩm gì, ở đâu, hành động gì") → ffmpeg-from-source ĐỦ.
- Color grade verify, composite verify → cần AME route (B3-3 follow-up nếu cần).

**Estimated effort:** ~1.5h code + smoke test. Single new tool.

**Verify gate:** live extract 1 frame từ C7984.MP4 ở `time=10s`, Read PNG, confirm Claude multimodal nhận được hình.

---

## B4 — Presenter beautification suite (editor-driven 2026-05-24)

Session sau v1.2.59. Editor hỏi tool "cà da / chỉnh da cho MC" — đối chiếu skill `tglt-style-presenter` (107 project HUY DƯƠNG): mỗi video MC đều có pass beauty (smooth + brighten eyes + whiten teeth + tone-match skin). Hiện trạng: native skin-smoothing chain đã có (`apply_mc_look` v1.2.43 + `apply_skin_tone_smoothing`); phần mask-bound (eye/teeth/face-track) bị BLOCKED bởi B0-2 mask API gone.

### Hiện trạng đã có (KHÔNG cần build lại)
| Tool | File | Ghi chú |
|---|---|---|
| `apply_skin_tone_smoothing` | [effects.ts:1066](../../src/tools/effects.ts#L1066) | Camera Blur wrapper, intensity 0-100 |
| `apply_mc_look` | [effects.ts:2472](../../src/tools/effects.ts#L2472) | TGLT Style B orchestrator: Lumetri Creative + Tint Balance + per-clip Camera Blur. HSL Secondary key range vẫn manual (Adobe gắt) |
| `set_lumetri_hsl_secondary` | [effects.ts](../../src/tools/effects.ts) | Set HSL value nhưng KHÔNG set picker range |
| `apply_unsharp_mask` | [effects.ts:1200](../../src/tools/effects.ts#L1200) | Threshold-based, không đụng skin |
| `apply_track_matte_key` | [effects.ts](../../src/tools/effects.ts) (v1.2.54) | Non-rectangular matte qua track matte — workaround mask khi có matte content sẵn |

### ~~B4-1. `beautify_presenter` v2 — extend `apply_mc_look`~~ → DONE v1.2.63
**Vấn đề:** `apply_mc_look` đã cover skin smoothing + grading nhưng còn thiếu:
- Unsharp pass cho mắt/môi/tóc (giữ chi tiết sau khi blur tone da).
- Vignette nhẹ focus vào MC (gắn vào adjustment layer cùng Lumetri).
- Pre-check: nếu clip đã có Camera Blur (re-apply), update value thay vì stack chồng.

**Solution:** không build tool mới — extend `apply_mc_look` thêm flag:
- `add_detail_pass?: boolean` (default true) — chain Unsharp Mask sau Camera Blur trên cùng clip MC, threshold cao (~20) để skin không bị sharpen ngược lại.
- `add_vignette?: boolean` (default false) — gọi nội bộ `set_lumetri_vignette` với amount=-1.0/midpoint=0.5 trên adjustment layer.
- Re-apply guard: check `clip.components` cho Camera Blur tồn tại → mutate `Percent Blur` instead of `applyEffect`.

**Effort:** ~1.5h code (extend + verify-live trên 1 sequence MC sandbox).

**Verify gate:** clip MC từ project Style B → run `apply_mc_look` 2 lần liên tiếp với intensity khác → confirm không duplicate effect stack; chi tiết mắt/môi vẫn rõ sau khi smoothing.

### B4-2. `apply_eye_brighten` / `apply_teeth_whiten` — preset wrappers ❌ BLOCKED (mask-dependent)
**Vấn đề:** kỹ thuật chuẩn = Lumetri HSL Secondary key vào hue range mắt/răng + mask ellipse follow. Hai bottleneck:
1. **HSL picker range** — Adobe không expose color picker DOM API (đã ghi nhận ở `apply_mc_look` limitations).
2. **Mask ellipse follow** — `comp.addMask` undefined trên 26.2.2 (B0-2 BLOCKED).

**Workaround có thể ship NGAY (không cần build):** editor vẽ matte ellipse trên V2 → dùng `apply_track_matte_key` (v1.2.54) + Lumetri Curves trên adjustment layer phía dưới. Manual nhưng work. Document recipe vào skill `tglt-style-presenter` thay vì build tool.

**Trigger revisit:** Premiere 27 restore mask API HOẶC AME endpoint cho face landmark detection.

### B4-3. `apply_face_tracking_mask` — Face Detection wrap ❌ SPIKE-NEEDED, LIKELY BLOCKED
**Vấn đề:** Premiere có Face Detection internal (dùng cho Auto Reframe) nhưng per-frame mask output chưa biết có expose qua ExtendScript không.

**Spike (15-30 phút trước khi commit code):**
1. `qe.project.activeSequence.faceDetection` typeof?
2. `clip.detectFaces()` / `clip.getFaceData()` / `clip.faceTracker` enumerate trên 26.2.2.
3. Auto Reframe component (`Auto Reframe`) — đọc internal `Face Detected Frames` property nếu tồn tại.

**Dự đoán:** BLOCKED (giống multicam/mask/caption). Nếu BLOCKED → ghi vào [BLOCKED.md](../bugs/BLOCKED.md) §"Face Detection API hidden". Nếu PASS → ship `apply_face_tracking_mask` (track matte auto-generated từ face data).

**Effort:** 30 phút spike + (nếu khả thi) ~3-4h code.

### B4-4. `apply_frequency_separation` — pro retouch ⚪ LOW VALUE
**Vấn đề:** kỹ thuật chuyên nghiệp tách low frequency (color/tone) khỏi high frequency (texture/pore) — cho phép retouch tone không mất chi tiết.

**Solution outline:** dup clip → V2 áp Gaussian Blur high (8-12px) → V1 dùng Calculations (Subtract) + Add 128 grey → blend mode Linear Light. Sandwich pattern.

**Analysis:** TGLT editor (Style B) chưa request. Beauty Box đủ tốt cho production volume. Kỹ thuật này phù hợp retouch tĩnh (photo), với MC video moving thường overkill. Cost ~4-6h code orchestrator + verify; output không justify nếu native skin smoothing đã đủ "phim quảng cáo cao cấp" theo TGLT brand.

**Trigger revisit:** editor explicit request "muốn retouch sâu hơn skin smoothing" HOẶC TVC luxury brand cần close-up beauty shot.

### B4-5. `apply_skin_soften` — thay thế Beauty Box 🟢 ACTIONABLE (~2h)

**Vấn đề:** User đã gỡ Beauty Box plugin (~$199/license). `apply_skin_tone_smoothing` (Camera Blur) + `apply_mc_look` có skin smoothing nhưng không phải full-frame softening layer.

**Solution (pivot đã confirm):** không mask → dùng Gaussian Blur full-frame trên clip duplicate ở V+1, opacity 25–50%. Frequency separation lite: lớp blur làm da mịn, clip gốc V1 giữ chi tiết mắt-môi-tóc.

**File:** `src/tools/effects.ts` — thêm `apply_skin_soften(node_id, intensity?)` sau `apply_skin_tone_smoothing`. Pure orchestration: `duplicate_clip` + `apply_gaussian_blur` + `set_clip_opacity`.

**Effort:** ~2h code + verify. Plan đầy đủ: [`docs/plans/archive/apply-skin-soften-plan.md`](archive/apply-skin-soften-plan.md).

### Ưu tiên build
1. ~~**B4-1** `beautify_presenter` v2~~ → DONE v1.2.63.
2. **B4-3** spike Face Detection — 30 phút, low cost. Confirm BLOCKED hoặc unlock big feature.
3. **B4-5** `apply_skin_soften` — 2h, native, no API risk. Beauty Box replacement.
4. **B4-2** — document workaround vào skill, KHÔNG build tool (chờ mask API).
5. **B4-4** — defer, chờ trigger.

---

## B5 — Non-editor "pro output" roadmap (skill-first, 2026-05-24)

User TGLT là NON-editor muốn dựng video pro qua đối thoại MCP. Plan đầy đủ: [`xem-c-u-tr-c-v-breezy-ocean.md`](/Users/tai.ddtran/.claude/plans/xem-c-u-tr-c-v-breezy-ocean.md). Approach: skill-first, verify tiered.

### ~~B5-A — Skill ecosystem + stock fetch~~ → DONE 2026-05-24 (v1.2.60 → v1.2.61)

✅ **8 skill mới + 3 doc update + 2 MCP tool mới:**

**Skills (symlinked global):**
- `tglt-rescue-footage` (HUB chữa cháy)
- `tglt-exposure-rescue` (Khâu 6b)
- `tglt-stabilization-qc` (Khâu 5b)
- `tglt-offline-proxy-workflow` (Khâu 1b)
- `tglt-shot-matching-advanced` (Khâu 6c)
- `tglt-decision-support` (threshold reference)
- `tglt-quality-gates` (QC checklist pre-render)
- `tglt-stock-fetch` (router Pexels + Freesound, VN→EN auto-translate)
- `tglt-asset-library` UPDATE (non-editor pattern + cross-skill links)

**MCP tools mới (v1.2.60-v1.2.61):**
- `stock_search` ([src/tools/stock.ts](../../src/tools/stock.ts)) — Pexels (video/photo) + Freesound (sfx/music). Pixabay deprecated V1 ([Cloudflare block memo](/Users/tai.ddtran/.claude/projects/-Users-tai-ddtran-premiere-pro-mcp/memory/pixabay-cloudflare-block.md)).
- `stock_download` (v1.2.61) — default save vào `<active-project-dir>/_STOCK/<source>/<type>/`, fallback chain env > /Volumes/Hi > $HOME. Tool count 457 → 459.

**Docs:**
- [`EDITOR_STYLE_BIBLE.md`](/Volumes/Hi/#EDITOR/Premiere%20Pro/Premiere%20MCP%20Video%20Editor/MOGRT%20and%20Library/style-bible/EDITOR_STYLE_BIBLE.md) §16-17 threshold matrix + rescue route
- [`TGLT-SKILL-LIBRARY.md`](../../.claude/skills/TGLT-SKILL-LIBRARY.md) — 21-skill ecosystem map (Hub + 7 rescue/reference/QC)

**Verify-live PASS (2026-05-24):**
- ping v1.2.61 returns mcpServerVersion correctly
- stock_search SFX → 3 Freesound results with CC license labels
- stock_download CC0 sound → 92KB MP3 saved (initial test trước khi đổi default path)
- Pixabay 403 verified-broken (Cloudflare); memory note saved
- Skill triggers tiếng Việt + English đều route đúng `tglt-stock-fetch`

### ~~B5-B — Compose orchestrator tools (Phase B)~~ → DONE v1.2.63
Tool compose từ tool đã verify-live. Tool count delta: +5 new + 1 extend.

| Tool | Compose | File |
|---|---|---|
| `rescue_exposure(clip_id, direction)` | `color_correct` + Lumetri Basic delta | [src/tools/effects.ts](../../src/tools/effects.ts) |
| `smooth_judder(clip_id, level)` | `set_clip_time_interpolation` + `apply_pixel_motion_blur` | [src/tools/effects.ts](../../src/tools/effects.ts) |
| `shot_match_to_reference(target_ids[], ref_id)` | `copy_effect_values` từ ref (Lumetri Creative) | [src/tools/effects.ts](../../src/tools/effects.ts) |
| `batch_relink_media(old_root, new_root, pattern?)` | Loop `find_items_by_media_path` + `relink_media` | [src/tools/media.ts](../../src/tools/media.ts) |
| `auto_create_proxies(bin_id?, preset)` | `manage_proxies` over bin items | [src/tools/export.ts](../../src/tools/export.ts) |
| `beautify_presenter_v2` (extend `apply_mc_look`) | + `apply_unsharp_mask` detail-pass + `set_lumetri_vignette` + re-apply guard | [src/tools/effects.ts:2472](../../src/tools/effects.ts) |

**Effort:** ~1-1.5h/tool code + smoke test. Tổng ~7-9 ngày.

### B5-C — New API surface tools (Phase C — pending, strict verify)
Tool chạm ExtendScript chưa probe → spike trước.

| Tool | Status |
|---|---|
| `apply_face_tracking_mask` (B4-3 BACKLOG) | LIKELY BLOCKED — spike 30 phút trước code |
| `apply_stabilization_qc` orchestrator | Cross-process ffmpeg+Node motion vector — phức tạp |
| AE-MCP `create_kinetic_typography` | Phase 5d, extend `create_text_animator` |
| AE-MCP `apply_expression_motion_preset` | Wrapper expression template (spring drag, inertia) |

**Effort:** ~3-4h spike + 4-6h code + verify-live full mỗi tool.

### B5-D — Maintenance
- Threshold matrix update khi tester phát hiện artifact mới
- Catalog refresh khi /Volumes/Hi thêm asset
- Backlog revisit khi Premiere 27 announce

### B5-E — Stock fetch platform expansion (evaluated 2026-05-24, 30 platform)

User cung cấp 30 platform stock/asset/utility để xem xét tích hợp. Đã đánh
giá theo (a) có API official?, (b) fetch-able không cần API?, (c) license
commercial OK cho TGLT?. **Build-now criteria:** API stable HOẶC URL pattern
predictable + license cho phép automated download.

#### Tier 1 — RECOMMEND BUILD NEXT (official free API, low effort)

| Platform | Asset | API | License | Effort | Status |
|---|---|---|---|---|---|
| ~~Unsplash~~ | Photo (free) | ✅ Official `api.unsplash.com` | Unsplash License (free commercial) | — | ✅ **SHIPPED v1.2.62** — adapter [src/lib/stock/unsplash.ts](../../src/lib/stock/unsplash.ts), auto-route photo: Pexels → Unsplash, `aggregate=true` queries both. Skill triggers updated. |
| ~~**Icons8**~~ ([icons8.com](https://icons8.com)) | Icons + 3D illustrations | ✅ Official `api.icons8.com` | Attribution required free tier | — | ✅ **SHIPPED v1.2.63** — adapter [src/lib/stock/icons8.ts](../../src/lib/stock/icons8.ts), query "3d home"/"ios star" prefixes. ICONS8_API_KEY required. |

#### Tier 2 — DEFER (need paid sub or business deal)

| Platform | Why defer |
|---|---|
| **Envato** ([envato.com](https://envato.com)) | Cần Elements sub hoặc Market account. User confirmed không có. Skip V1. |
| **Freepik** ([freepik.com](https://freepik.com)) | API yêu cầu Premium sub. Resource overlap với Pexels (photo) + Unsplash. |
| **iStockphoto** ([istockphoto.com](https://istockphoto.com)) | Getty enterprise API only. Paid. Skip. |
| **Artgrid** ([artgrid.io](https://artgrid.io)) | Premium sub-based, no public API. |
| ~~**Pixabay**~~ ([pixabay.com](https://pixabay.com/vi/)) | ~~Cloudflare blocked Node fetch~~ → **SHIPPED v1.2.63** — adapter now routes via curl subprocess (curl-impersonate preferred: `brew install curl-impersonate`; falls back to system curl). Re-added to sfx/music auto-route. |
| **Pikbest** ([vn.pikbest.com](https://vn.pikbest.com)) | Asian template platform, paid sub, no public API. |
| **Behance** ([behance.net](https://behance.net)) | Adobe Behance API deprecated 2019. Skip. |
| **Pixcap** ([pixcap.com](https://pixcap.com)) | 3D mockup, paid plans, no public API discovered. |

#### Tier 3 — CAN FETCH WITHOUT API (fragile but possible)

⚠️ **Maintenance warning:** scrape-based fetchers WILL break khi site update HTML/CDN URL pattern. Mỗi platform = 1-2 ngày debug khi vỡ. Cân nhắc kỹ trước build.

| Platform | URL pattern | Stability | Build effort | Verdict |
|---|---|---|---|---|
| **Mixkit** ([mixkit.co](https://mixkit.co)) | `https://assets.mixkit.co/videos/preview/mixkit-{slug}-{id}-large.mp4` — predictable, but listing/search needs HTML scrape | Medium (CDN stable, HTML pages may change) | ~6-8h adapter + brittle test | 🟡 CONSIDER — Mixkit có free SFX + music + video, license commercial OK |
| **Coverr** ([coverr.co](https://coverr.co)) | Direct CDN URLs in HTML, no auth. Free tier | Medium | ~4-6h | 🟡 CONSIDER — chỉ video, license Coverr free commercial |
| **Mockup World** ([mockupworld.co](https://mockupworld.co)) | Direct download links per page, scrape HTML | Low (page structure varies) | ~6-8h fragile | 🟠 SKIP V1 — niche use case (mockup PSD), không phải stock video editor cần |
| **Mockups Design** ([mockups-design.com](https://mockups-design.com)) | Direct download links | Low | ~6-8h | 🟠 SKIP V1 — overlap với Mockup World |
| **Videvo** ([videvo.net](https://videvo.net)) | Free tier có direct URL nhưng login-gated for some | Low-Medium | ~6h | 🟠 SKIP V1 — Pexels đã đủ cho video |
| **Videezy** ([videezy.com](https://videezy.com)) | Login-gated download, anti-scrape | Low | ~8h | ❌ SKIP — hostile to scraping |
| **Vecteezy** ([vecteezy.com](https://vecteezy.com)) | Login-gated, anti-bot | Low | ~8h | ❌ SKIP — same hostile behavior |

#### Tier 4 — SKIP (no value or hostile)

| Platform | Lý do skip |
|---|---|
| **Pinterest** ([pinterest.com](https://pinterest.com)) | Business API hạn chế, ToS chống scrape, user content (license vagueness). |
| **SketchUp CGTips** ([sketchup.cgtips.org](https://sketchup.cgtips.org)) | Blog tutorial, không phải asset library. |
| **Watermark.ws** ([watermark.ws](https://watermark.ws)) | Watermark adder — TGLT không cần. |
| **free-watermark-remover** ([free-videoconverter.net](https://www.free-videoconverter.net/vi/free-watermark-remover/)) | ⚠️ **Legal risk** — remove watermark thường vi phạm copyright. Không nên integrate. |
| **upanh.1doi1.com** | Vietnamese image host, niche, no API. |
| **CompressNow** ([compressnow.com](https://compressnow.com)) | Web compressor, đã có ffmpeg local thay thế. |
| **123apps** ([123apps.com](https://123apps.com)) | Online tools collection, no API. |
| **SlideShare** ([slideshare.net](https://slideshare.net)) | Presentations, không apply video editing. |
| **Tutsplus** ([tutsplus.com](https://tutsplus.com)) | Tutorials — knowledge, không phải asset. |

#### Recommended build order

1. ~~**Unsplash adapter**~~ → ✅ SHIPPED v1.2.62 (~1h actual). Same pattern Pexels, free API.
2. ~~**Next:** Icons8~~ → ✅ SHIPPED v1.2.63.
3. ~~**V2 với Cloudflare bypass:** Pixabay~~ → ✅ SHIPPED v1.2.63 (curl subprocess).
4. **Cân nhắc scrape:** Mixkit OR Coverr — 1 trong 2, không cả 2 (overlap video). Mixkit thắng vì có thêm SFX + music. Effort 6-8h + brittle.
5. **Skip:** mọi platform Tier 4 + Tier 2 paid.

**Effort tổng còn lại (Icons8 + Pixabay bypass + Mixkit):** ~2 ngày.
**Tool count delta:** 0 new tools — extend `stock_search` + `stock_download` qua provider chain (Icons8 + Pixabay curl bypass, v1.2.63).

---

## B6 — Effects palette & skill coverage (từ spreadsheet "Premiere hiệu ứng thông dụng", 2026-05-24)

Đúc kết từ spreadsheet 16-category common effects của TGLT editors. Tất cả tool đã tồn tại — gap hoàn toàn ở tầng SKILL (recipe + use-case). Không có MCP code cần viết. Zombie probe 2026-05-24 confirm 3 effects Obsolete không apply được trên 26.2.2 → BLOCKED.md.

### ~~B6-1. Skill mới `tglt-effects-palette`~~ → DONE v1.2.63

**Vấn đề:** 10+ effects trong spreadsheet (Generate, Stylize, Time, Noise, Image Control, Perspective, Keying, Transform effect group, Transition effects, Video category) hoàn toàn không có skill recipe nào. Non-editor user không biết khi nào gọi `apply_mosaic`, `apply_echo`, `apply_ramp`, `apply_basic_3d`.

**Content cần viết (recipe TGLT cho từng nhóm):**

| Nhóm | Effects | Recipe key |
|---|---|---|
| Generate | Ramp, 4-Color Gradient | Background solid cho text overlay / TVC — áp trên Black Video layer |
| Stylize + Noise | Mosaic, Noise | Mosaic 16×16 che mặt/logo; Noise 5-8% film grain trên adj layer V_top |
| Time | Echo, Posterize Time | Echo ghost trail TVC (echo_time=-0.067s, num=4); Posterize 12fps catwalk/thám tử |
| Perspective | Basic 3D | Nghiêng màn hình sản phẩm (swivel 15°, tilt 10°) cho product mockup |
| Keying | Track Matte Key | V1=clip, V2=matte content → `apply_track_matte_key(matte_track=2)` — recipe đầy đủ |
| Transform effect | Edge Feather, Flip H/V | Mờ biên cạnh 30px; flip ngang B-roll tránh đơn điệu |
| Color quick-grade | Levels, Invert, B&W+Tint | Levels flash (White Input→180); B&W+Tint mono brand; Invert âm bản experimental |
| Transition effects | Gradient Wipe, Linear Wipe | Reveal animation (khác với transition type) — dùng như wipe-in text/product |
| Video | Timecode Burn-in | Áp trên transparent video layer kéo full sequence — workflow QC review |
| Burn-in & Shape | Circle, Clip Name | Circle: overlay shape tròn trên transparent video layer; Clip Name: burn-in tên clip cho QC/review |

**Trigger:** "che mặt", "mosaic", "nền gradient", "ghost trail", "catwalk effect", "âm bản", "lật hình B-roll", "timecode review", "nghiêng màn hình 3D", "film grain texture", "track matte recipe"

**File cần tạo:** `.claude/skills/tglt-effects-palette/SKILL.md` + symlink `~/.claude/skills/`
Thêm 1 dòng vào bảng danh mục `TGLT-SKILL-LIBRARY.md` và nhắc trong `tglt-video-editing` hub.

---

### ~~B6-2. Update `tglt-motion-effects` — Distort group đầy đủ + Warp constraint~~ → DONE v1.2.63

**Vấn đề:** Skill hiện có Corner Pin + Transform + Warp nhưng thiếu Mirror, Spherize, Lens Distortion. Warp Stabilizer constraint "*không dùng chung với hiệu ứng khác, bị lỗi*" (từ spreadsheet) chưa được document.

**Thêm vào section "Distort":**
- `apply_mirror` — gương đối xứng, nhân hình TVC hình học
- `apply_spherize` — gương lồi, distortion bo tròn
- `apply_lens_distortion` — fisheye âm (lõm) hoặc dương (lồi), undo barrel distortion GoPro
- `apply_sharpen` — lấy lại nét footage bị mờ nhẹ (Amount 30-60; không dùng trên footage mờ nặng vì tạo noise)
- **⚠️ Warp Stabilizer constraint:** không stack với effect khác trên cùng clip — phải pre-comp hoặc dùng nested sequence nếu cần cả hai

---

### ~~B6-3. Update `tglt-color-grading` — quick-grade section không dùng Lumetri~~ → DONE v1.2.63

**Vấn đề:** Skill tập trung Lumetri pipeline — không có recipe cho các quick-fix 1-effect dùng khi không cần full Lumetri.

**Thêm section "Quick Grade (non-Lumetri)":**

| Use case | Tool | Params TGLT |
|---|---|---|
| Flash chụp nhanh (nhấn 1 frame) | `apply_levels` | White Input → 180, áp trên 1-2 frame keyframe |
| Tăng sáng/tương phản nhanh | `apply_brightness_contrast` | Brightness +20, Contrast +15; sheet note: thường kết hợp với B&W |
| Trắng đen + tone màu brand | `apply_black_white` → `apply_tint` | B&W mặc định; Tint: Map Black → đen, Map White → màu brand |
| Warm/cool wash nhanh không cần Lumetri | `apply_tint` | Chỉ dùng khi deadline tight; full Lumetri Creative vẫn là standard |
| Midtone lift không chạm highlight | `apply_gamma_correction` | Gamma 1.2–1.4 |

---

### ~~B6-4. Update `tglt-transitions` — Transition effect group + note Obsolete removed~~ → DONE v1.2.63

**Vấn đề:** `tglt-transitions` cover transition *type* (Cross Dissolve, Impact) nhưng không nhắc Gradient Wipe / Linear Wipe — hai effect này dùng như *reveal animation* (khác với transition giữa 2 clip), thường áp khi muốn text/product xuất hiện theo hướng quét.

**Thêm:**
- Section "Reveal effects (effect, không phải transition type)": Gradient Wipe và Linear Wipe với recipe và khi nào dùng
- Note: 3 effects Obsolete (Channel Mixer, Color Balance HLS/RGB) đã xác nhận zombie trên 26.2.2 — xem BLOCKED.md

---

### Ưu tiên build B6

1. **B6-1** `tglt-effects-palette` — skill mới, giá trị cao nhất, không có skill nào cover hiện tại
2. **B6-2** `tglt-motion-effects` update — thêm 3 effects + constraint warning quan trọng
3. **B6-3** `tglt-color-grading` update — quick-grade recipes
4. **B6-4** `tglt-transitions` update — nhỏ nhất, làm cuối

---

## P2 — Verify gate deferred (đã code, chờ live test)

| Item | File | Gate |
|---|---|---|
| `build_intro_sequence` happy-path | [src/tools/project.ts](../../src/tools/project.ts) | Cần sandbox sequence sạch (không phá master); sandbox hiện có clip ở 0s gây conflict |
| `stabilize_with_freeze_fallback` freeze branch | [src/tools/effects.ts](../../src/tools/effects.ts) | `force_freeze=true` path chưa probe live trên 26.2.2 |
| `move_clip_to_track` (v1.2.51) | [src/tools/advanced.ts:106](../../src/tools/advanced.ts#L106) | Verify gate: (a) basic V1→V2 keeps name+start+trim, (b) effects re-applied at defaults, (c) `force_qe_first=true` fallback works |
| `build_rough_cut_from_script` happy-path | [src/tools/timeline.ts](../../src/tools/timeline.ts) | Bin lookup verified; happy-path overwriteClip cần test sequence sạch (production sequence có 21 marker, không thể test) |
| `apply_track_matte_key` (v1.2.54) | [src/tools/effects.ts](../../src/tools/effects.ts) | Sandbox DOM/QE desync sau probe — defer verify. Cần fresh clip: (a) V1 clip + V2 matte content → set `matte_video_track=2`, confirm reveal; (b) re-apply không tạo duplicate; (c) toggle alpha↔luma; (d) error path `matte_video_track > numTracks` |

---

## P3 — Nội dung / external (KHÔNG phải code)

| Item | Status | Action |
|---|---|---|
| MOGRT anatomy library (4 model Sprint 1 + 2 Sprint 2) | Brief delivered | Motion designer build 6-12 ngày — xem [MOGRT_ANATOMY_BRIEF.md](/Volumes/Hi/#EDITOR/Premiere%20Pro/Premiere%20MCP%20Video%20Editor/MOGRT%20and%20Library/skill/tglt-asset-library/MOGRT_ANATOMY_BRIEF.md) |

---

## Khuyến nghị thứ tự build (cập nhật 2026-05-23 sau 4 spike batch)

### Tóm tắt sau spike + verify-live + ship (2026-05-23)
- ❌ B0-6 Time Remapping → BLOCKED (5/5 tool gone trừ Optical Flow đã có)
- ❌ B0-1 Multicam → BLOCKED (4/4 tool gone, không có UI command fallback)
- ❌ B0-4 Audio Mixer → BLOCKED (6/6 tool gone, workaround `finalize_audio_chain` đã có)
- ✅ B0-2 Masking → 5/6 BLOCKED, 1/6 SHIPPED v1.2.54 (`apply_track_matte_key`)
- ✅ B0-3 Chroma Key → 4/5 ALREADY EXISTS, 1/5 BLOCKED (frame export zombie)
- ❌ B0-5 Text-based → BLOCKED v1.2.53 (verify-live phát hiện `seq.captionTracks` undefined trên 26.2.2; v1.2.52 reverted)

### Actionable items thật còn lại (cập nhật 2026-05-24)
1. ~~**B1-1 + B1-2 + B1-3** robustness~~ → DONE v1.2.55 (master in/out save+restore + helpers + fps fallback; verify-live PASS).
2. ~~**B1-4 → B1-6**~~ → N/A architecture mismatch (CVP patterns không port vào file-bridge MCP).
3. **B3-1** Blend Mode enum mapping — small, in-progress.
4. ~~**B4-1** `beautify_presenter` v2 (extend `apply_mc_look`)~~ → DONE v1.2.63.
5. **B4-3 spike** Face Detection API — 30 phút probe, có thể unlock face-track mask hoặc xác nhận BLOCKED.
6. ~~**P2 verify-live sweep**~~ → DONE 2026-05-24, 9/9 gate PASS trên Premiere 26.2.2 (commit 966925a). Checklist archived: [archive/P2_VERIFY_CHECKLIST.md](archive/P2_VERIFY_CHECKLIST.md).
7. **B1-7 RAG local cho skill TGLT** — META, defer indefinite.
8. ~~**Adjacent robustness:** file-bridge `pollForResponse` retry-on-parse-error~~ → DONE v1.2.63 (50ms backoff, single retry on JSON.parse failure).
9. ~~**B6-1** `tglt-effects-palette` skill mới~~ → DONE v1.2.63.
10. ~~**B6-2** `tglt-motion-effects` update~~ → DONE v1.2.63.
11. ~~**B6-3** `tglt-color-grading` update~~ → DONE v1.2.63.
12. ~~**B6-4** `tglt-transitions` update~~ → DONE v1.2.63.

### Bài học (đã ghi nhận sau 4 spike + B0-5 verify-live revert)
- **Adobe ExtendScript surface trên 26.2.2 nhỏ hơn nhiều plan.md gốc assume.** Track-level audio mixer, multicam, time-remap keyframe, custom mask, frame export, **caption track collection** — đều rút.
- **Pattern spike-first đáng đầu tư:** 15-30 phút probe API surface tiết kiệm 1-2 ngày code dead-end.
- **Spike code-existence ≠ verify-live.** B0-5 (v1.2.52 → revert v1.2.53) — spike check "framework có sẵn từ v1.x" nhưng không live-probe trên 26.2.2 → orchestrator ship rồi mới phát hiện framework cũng dead. Verify-live PHẢI là gate trước khi count +tool.
- **Hướng tăng giá trị KHÔNG bị BLOCK:** (a) orchestrator compose từ tool **đã verify-live**, (b) robustness/tooling improvements, (c) effect wrapper mở rộng. Tránh: API surface mới Adobe chưa expose.
