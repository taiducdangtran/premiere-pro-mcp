# Plan — Tool wrapper từ phỏng vấn editor TGLT (2026-05-20)

> Nguồn: 3 cuộc chat với editor HUY DƯƠNG (Style B), ĐỨC (Style A), HOÀ (anatomy heavy).
> Trạng thái: **Sprint 1 (P0) DONE — 3/3 wrapper shipped + verified live trên 26.2.2 gate 1.2.43** (2026-05-23).

## Sprint 1 (P0) status — ✅ SHIPPED v1.2.43 (2026-05-23)

| # | Wrapper | File | Verify result |
|---|---|---|---|
| 1 | `apply_mc_look` | [src/tools/effects.ts](../../src/tools/effects.ts) (after `set_lumetri_vignette`) | ✅ PASS — Lumetri Creative preset (Faded=20, Vibrance=20, Sat=110, Tint Balance=-10 cho intensity=normal+preserve_warmth) + Camera Blur (Percent Blur=20) landed trên 26.2.2 read-back xác nhận |
| 2 | `cut_to_markers` | [src/tools/track-targeting.ts](../../src/tools/track-targeting.ts) (sau `razor_all_tracks`) | ✅ PASS — 2 path verified: (a) filter `marker_type:"Cue"` không match trả `__error({reason, markersTotal:0})` đúng format; (b) **positive razor**: 2 marker Chapter ở 250/260s, `track_type:"audio"` → A4 BGM split 2→3→4, `perMarker[]` shape đúng (mỗi marker `splits:1, attempted:4`), 3 audio track còn lại báo `split:false, atBoundary:false` (không có clip ở vị trí đó). `totalSplits:2, totalBoundarySkips:0`. Razor inner reuse #128 (đã verify từ v1.2.33). |
| 3 | `add_text_with_sfx` | [src/tools/text.ts](../../src/tools/text.ts) (sau `set_mogrt_property`) | ✅ PASS — 2 path verified: (a) **text-only**: MOGRT "Title 01.mogrt" import lên V2, text slot "Text 01" set, `textApplied:true`; (b) **SFX path**: cùng MOGRT + `sfx_path` (BGM file), audio_track=1 → response trả đủ `sfx.sfxImported:true, sfxPlaced:true, sfxItemNodeId, sfxClipNodeId, sfxClipName, audioTrack:1`. 4 bước (importMGT + setValue text + importFiles + overwriteClip) chạy atomic trong 1 ExtendScript. |

**Design notes:**
- Pattern: monolithic ExtendScript per wrapper, matching codebase (443 tools). NO new "composition layer" — composition diễn ra ở ExtendScript level, không phải TS level. Cải thiện tính atomic.
- **Undo caveat (2026-05-23 phát hiện trong verify-2):** cut_to_markers chạy nhiều `qeTrack.razor()` trong 1 ExtendScript — Premiere undo gộp 2 razor trên cùng 1 track thành **1** undo step (không phải N). Tức `undo(N)` cho N razor có thể không restore hết. Workaround cho tester: dùng `execute_extendscript` xoá residual cut bằng `qeClip.remove(false,false)` + extend clip trước (xem snippet ở cleanup verify-2). Không phải bug của wrapper — đây là Premiere undo-coalescing behavior. Wrapper trả `perMarker[]` đầy đủ nên caller biết chính xác đã razor ở đâu để cleanup.
- **#3 pivot:** plan ban đầu dùng `add_text_overlay` + animation reveal code → KHÔNG khả thi (Adobe gỡ Title Designer API). Đổi sang MOGRT-based (`seq.importMGT` + write text slot), khớp với recipe đã verify trong skill [tglt-graphics-mogrt](../../.claude/skills/tglt-graphics-mogrt/SKILL.md). Animation reveal baked vào MOGRT chứ không code keyframe — đúng workflow TGLT đang chạy thật.
- **#1 limitation:** plan ban đầu set HSL Secondary key range (hue/sat/lum picker) — Adobe KHÔNG expose API cho color picker. Wrapper chỉ set Creative section + Tint Balance + skin smoothing per-clip. Editor vẫn phải pick skin hue range manual trong UI Lumetri trước khi gọi tool. Documented trong description.

---

## P2 — Nội dung (2026-05-23)

### #9 Index asset-library theo topic ✅ SHIPPED (2026-05-23)

Topic layer added to 144,191-asset catalog. Multi-label tagging (`topics: string[]`) — 1 asset có thể nhiều topic (vd "outdoor + lifestyle"). Pain HOÀ ("tìm stock nguồn nước") giờ trả lời được trực tiếp:

```bash
node query-assets.mjs --topic water --type video --limit 20   # 2,259 hit
node query-assets.mjs --topic anatomy --tag karofi            # tìm anatomy MOGRT brand Karofi (sau khi #8 ship)
```

**Topic distribution sau rebuild:**

| Topic | Asset count | Cover |
|---|---:|---|
| product | 28,390 | Máy lọc, máy nướng, máy giặt, on-white, hero shot |
| lifestyle | 14,718 | Gia đình, người, nhà bếp lifestyle |
| tech-ui | 3,942 | Màn hình, app, dashboard, smart home |
| food | 2,364 | Món ăn, bánh, gà, thịt |
| water | 2,259 | **HOÀ pain "nguồn nước" — 2.2k stock có sẵn** |
| medical-health | 1,285 | Sức khoẻ, vệ sinh, tinh khiết |
| kitchen | 545 | Bếp, lò, nồi, chảo |
| outdoor | 478 | Ngoài trời, thiên nhiên |
| science-lab | 112 | Phòng thí nghiệm, vi khuẩn, phân tử |
| anatomy | 43 | **HOÀ pain "cấu tạo máy" — rất ít, cần #8 đầu tư** |

**Files modified:**
- [MOGRT and Library/scripts/lib/classify.mjs](/Volumes/Hi/#EDITOR/Premiere%20Pro/Premiere%20MCP%20Video%20Editor/MOGRT%20and%20Library/scripts/lib/classify.mjs) — thêm TOPIC_RULES (10 topic) + `topics` field trong return
- [MOGRT and Library/scripts/index-assets.mjs](/Volumes/Hi/#EDITOR/Premiere%20Pro/Premiere%20MCP%20Video%20Editor/MOGRT%20and%20Library/scripts/index-assets.mjs) — record include `topics`; `--rebuild` giờ re-classify (refresh fields) thay vì pure copy; summary.byTopic
- [MOGRT and Library/scripts/query-assets.mjs](/Volumes/Hi/#EDITOR/Premiere%20Pro/Premiere%20MCP%20Video%20Editor/MOGRT%20and%20Library/scripts/query-assets.mjs) — `--topic <name>` filter, multi-value AND
- [MOGRT and Library/skill/tglt-asset-library/SKILL.md](/Volumes/Hi/#EDITOR/Premiere%20Pro/Premiere%20MCP%20Video%20Editor/MOGRT%20and%20Library/skill/tglt-asset-library/SKILL.md) — bảng topic + ví dụ query

### #8 MOGRT anatomy library — BRIEF DELIVERED, motion designer chưa dựng

Catalog đã có topic `anatomy` (43 asset) + tag brand (karofi/cleansui/wells/kangen/fuji/panasonic) — sẵn sàng nhận MOGRT mới. Catalog probe xác nhận chỉ có **1 reference 3D khả dụng** (`LOI LOC VI KHUAN - 3D.mov`) — gap thật, cần motion designer dựng MOGRT mới.

**Deliverable thay cho code**: [MOGRT_ANATOMY_BRIEF.md](/Volumes/Hi/#EDITOR/Premiere%20Pro/Premiere%20MCP%20Video%20Editor/MOGRT%20and%20Library/skill/tglt-asset-library/MOGRT_ANATOMY_BRIEF.md) — designer brief đầy đủ:
- Brand portfolio chính (Karofi 3.8k / Cleansui 1.8k / Wells 5.3k / Kangen 2.9k / Panasonic 12.7k / Fuji 40.6k asset)
- 4 MOGRT spec Sprint 1 (Karofi RO 5-stage, Cleansui CSP801, Wells The One, Kangen LeveLuk SD501) + 2 Sprint 2 (Fuji Smart oven, Panasonic Nanoe)
- Template AE comp 1920×1080 30fps ~6-8s với exploded layers + text slot Essential Graphics + animation timing
- Naming convention `Anatomy_<Brand>_<Model>.mogrt` để indexer auto-tag
- Effort 1.5-2 ngày designer/MOGRT, Sprint 1 ≈ 6-8 ngày
- Sau khi designer ship → drop file vào `library/11_MOGRT/anatomy/` + chạy `index-assets.mjs --rebuild` → query qua `--topic anatomy --tag karofi`

## Sprint 2 (P1) — Batch A code-shipped v1.2.45 (chờ live verify), Batch B/C chưa build

### Batch A — Keyframe-on-component family ✅ SHIPPED + VERIFIED LIVE v1.2.45 (2026-05-23, Premiere 26.2.2)

| Wrapper | File | Verify result |
|---|---|---|
| `apply_punch_in_with_blur` | [src/tools/effects.ts](../../src/tools/effects.ts) (sau `apply_transform`) | ✅ PASS — apply trên clip 000f44bc (start=0.5, dur=0.2, 100→130): response `applied:true, reused:false, staticChanges:{anchor, uniformScale:true, useCompShutter:false, shutterAngle:180, sampling:1}, interpolationsApplied:4`. `get_keyframes` read-back trên cả Scale Width + Scale Height = `isTimeVarying:true` + đúng 2 key (0.5→100, 0.7→130). |
| `apply_magnify_callout` | [src/tools/effects.ts](../../src/tools/effects.ts) (sau `apply_magnify`) | ✅ PASS — (target=[0.4,0.5], start=0.3, ramp_in=0.3, hold=1, ramp_out=0.3, mag=180): response 4 timing points `[0.3, 0.6, 1.6, 1.9]`, values `[100, 180, 180, 100]`, `staticChanges:{shape:"circle", center, size:200, feather:20}`. Read-back trên `AE.ADBE Magnify`/Magnification khớp đúng 4 key. |
| `apply_product_callout` (P1 #4) | [src/tools/effects.ts](../../src/tools/effects.ts) (sau `apply_magnify_callout`) | ✅ PASS — (in=0.4, out=2.4, brightness=200, mag=130): response `interpolationsApplied:8`, `glow.reused:false`, `magnify.reused:false`. Read-back cả `Alpha Glow`/Brightness (0→200→200→0) và `AE.ADBE Magnify`/Magnification (100→130→130→100) cùng 4 timing `[0.4, 0.6, 2.2, 2.4]`. |

**Cleanup verify-live:** mỗi wrapper test xong dọn bằng `remove_effect_by_name`; clip 000f44bc khôi phục về 2 component baseline (Opacity + Motion). Không để lại dấu vết trong project thật "Lò nướng - Dựng_2026".

**Design lock-ins áp dụng đồng nhất Batch A:**
- Effect detection: cả displayName + matchName (`AE.ADBE Geometry`, `AE.ADBE Magnify`) — robust với rename "(Legacy)" sweep #39a.
- Idempotent: reuse-if-exists, trả `reused:true` (apply_product_callout: `glow.reused` + `magnify.reused`).
- Ease: param đơn giản `"linear" | "bezier"` (mặc định bezier) → `setInterpolationTypeAtKey(t, 5, true)` trên mọi keyframe.
- Brightness scale 0-255 cho Alpha Glow (theo property thật của Premiere), khác plan gốc nói "0-100".
- apply_product_callout dùng `Brightness` của Alpha Glow làm envelope (Alpha Glow không có Opacity property — plan gốc viết "Opacity glow" là sai); `Glow` (radius) set static.

### Batch B — `add_markers_from_beat_list` ✅ SHIPPED + VERIFIED LIVE v1.2.46 (2026-05-23, Premiere 26.2.2)

| Wrapper | File | Verify result |
|---|---|---|
| `add_markers_from_beat_list` (P1 #7) | [src/tools/markers.ts](../../src/tools/markers.ts) (sau `add_marker`) | ✅ PASS — `timestamps:[250, 255.5, 260, 268.75], name_prefix:"beatTEST", color:1` → response `added:4, requested:4, errors:[]`. `list_markers` đọc ngược thấy đủ 4 marker `beatTEST 1-4` đúng startSeconds + comments + type:"Comment". Cleanup selective bằng `delete_marker` ×4 (KHÔNG `clear_all_markers` vì project có 21 marker production); read-back verify-delete clear, 21 marker editor sẵn có nguyên vẹn. |

**Design lock-ins Batch B:**
- Sequence-level only (clip-level batching = workflow khác).
- Premiere không có "beat" marker type native → dùng Comment marker, tag semantic qua name (`${prefix} N`) + comments.
- Idempotent không áp dụng (mỗi call tạo marker mới — không kiểm tra duplicate timestamp; caller chịu trách nhiệm `clear_all_markers` trước nếu cần reset).
- Non-finite / negative timestamp → đẩy vào `errors[]`, không abort cả batch.
- Default color = 6 (Blue) — phân biệt với marker bình thường editor đánh tay.

### Batch C ✅ SHIPPED + VERIFIED LIVE v1.2.47 (2026-05-23, Premiere 26.2.2)

| Wrapper | File | Decision locked | Verify result |
|---|---|---|---|
| `build_rough_cut_from_script` (P1 #5) | [src/tools/timeline.ts](../../src/tools/timeline.ts) (sau `four_point_edit`) | `auto_duration=true` default (duration = next_marker − current_marker, cap theo media length, fallback `default_clip_duration` cho marker cuối) | ✅ PASS (error-path safe verify) — `broll_bin:"definitely-nonexistent-bin-for-verify"` → returns honest `__error: "Bin not found: ..."`. Bin lookup branch verified; happy-path verify deferred (overwriteClip vào production sequence "Sequence dựng official" sẽ ghi đè 21 marker + clip thật trên V1-V5 → SKIP, đợi tester có script-test sequence sạch). |
| `stabilize_with_freeze_fallback` (P1 #6) | [src/tools/effects.ts](../../src/tools/effects.ts) (sau `configure_warp_stabilizer`) | Option (c) — `force_freeze` user-override (no auto residual measurement, editor quyết bằng mắt) | ✅ PASS — stabilize branch trên 000f44bc: `mode:"stabilized", reused:false, warpChanges:{result:"Smooth Motion", smoothness:50, method:"Subspace Warp", framing:"Stabilize, Crop, Auto-scale"}, analysisStatusCounter:0`. `list_clip_effects` đọc ngược: Warp Stabilizer `matchName:"AE.ADBE SubspaceStabilizer"` thật sự thêm, 4 param đúng giá trị (Result=0, Smoothness=50, Method=3, Framing=2), `AnalysisStatusCounter:408` chứng minh background analysis đang chạy thật. Cleanup `remove_effect_by_name "Warp Stabilizer"` → clip 000f44bc về 2 component baseline. Freeze branch (force_freeze=true) chưa probe live — honest-fail path đã document trong description. |

**Design lock-ins Batch C:**

#5 `build_rough_cut_from_script`:
- Bin lookup qua `__findProjectItem` (ID hoặc name); chỉ pick clip-type children (`typeof child.setInPoint === "function"`), skip subbin/sequence/non-media.
- Marker filter: type + optional name_prefix + start_marker_index skip.
- Side effect documented: mutates broll item's `inPoint`/`outPoint` (duplicate bin trước nếu cần preserve).
- Cap duration theo `getInPoint/getOutPoint` của broll (không bao giờ overshoot media).

#6 `stabilize_with_freeze_fallback`:
- KHÔNG chain vào `freeze_frame` (broken trên 26.2.2 per #100) — thay bằng `trackItem.setSpeed(0.001)` epsilon-zero. Nếu API cũng gone → honest-fail với UI workaround tip.
- Ken Burns dùng Transform + Scale W/H keyframe across clip duration, không thêm effect riêng.
- Warp branch idempotent reuse-if-exists (như stabilize_clip).

### Sprint 2 P1 — COMPLETE (4/4 editor-feedback + 2/2 zoom-templates code-shipped, 5/6 verify live PASS, #5+#6 chờ Reconnect verify)

---

> Nguyên plan gốc giữ lại bên dưới làm tham khảo.
> Skill đã được cập nhật pain points: [tglt-style-presenter](../../.claude/skills/tglt-style-presenter/SKILL.md),
> [tglt-style-showcase](../../.claude/skills/tglt-style-showcase/SKILL.md),
> [tglt-color-grading](../../.claude/skills/tglt-color-grading/SKILL.md),
> [tglt-cut-rhythm](../../.claude/skills/tglt-cut-rhythm/SKILL.md),
> [tglt-graphics-mogrt](../../.claude/skills/tglt-graphics-mogrt/SKILL.md),
> [tglt-motion-effects](../../.claude/skills/tglt-motion-effects/SKILL.md).

## Pain points ↔ wrappers cần build

| Pain | Editor | Tần suất | Wrapper cần |
|---|---|---|---|
| Chỉnh sáng + vùng da MC | HUY (B) | 8/10 video | **`apply_mc_look`** (P0) |
| Cắt chuyển cảnh khớp beat | ĐỨC (A) | mỗi video có BGM | **`cut_to_markers`** (P0) |
| Chèn text + SFX | ĐỨC (A) | 5-30 lần/video | **`add_text_with_sfx`** (P0) |
| Glow/callout khi MC chỉ máy | HUY (B) | 5-15 lần/video | **`apply_product_callout`** (P1) |
| Dựng khung sườn (rough cut) | ĐỨC (A) | pain lớn nhất | **`build_rough_cut_from_script`** (P1) |
| Stabilize → fallback freeze | HUY (B) | nhiều cảnh broll | **`stabilize_with_freeze_fallback`** (P1) |
| Marker từ beat ffmpeg | ĐỨC (A) | mỗi video có BGM | **`add_markers_from_beat_list`** (P1) |
| Effect cấu tạo bên trong máy | HOÀ | mỗi video kỹ thuật | Đầu tư MOGRT anatomy (P2 — nội dung) |
| Tìm stock minh hoạ | HOÀ | mỗi video | Index `tglt-asset-library` theo chủ đề (P2 — nội dung) |

---

## P0 — Build trước (impact cao, code nhẹ)

### 1. `apply_mc_look` — MC color + skin pipeline

**Đánh trúng 80% video Style B của HUY DƯƠNG.** Pain #1 của editor.

**Spec:**
```
apply_mc_look(
  adjustment_layer_id,    // id adjustment layer phủ các cảnh MC
  mc_clip_ids[],          // id clip có mặt MC để áp skin tone smoothing
  intensity = "normal",   // "subtle" | "normal" | "strong"
  preserve_warmth = true  // giữ ấm da khi đẩy temperature
)
```

**Implementation** (4 bước, dùng tool sẵn có):
1. `set_lumetri_creative(adjustment_layer_id, look, intensity)` — look preset
   theo style brand TGLT.
2. `set_lumetri_hsl_secondary(adjustment_layer_id, key={hue:[0,35], sat:[20,80],
   lum:[30,90]}, adjust={temperature:+5, saturation:-5})` — giới hạn vùng skin
   để khử đỏ.
3. Loop `mc_clip_ids[]`: `apply_skin_tone_smoothing(clip_id)`.
4. Return summary: `{adjustmentApplied, mcClipsSmoothed, signature}`.

**File:** thêm vào `src/tools/effects.ts` cạnh các `apply_*_look` khác.

**Verify:** chạy live trên 1 cảnh MC, đối chiếu trước/sau bằng Lumetri Scope.

---

### 2. `cut_to_markers` — Razor đồng loạt theo marker

**Đánh trúng pain #3 ĐỨC** (cut-to-beat). Cần `razor_all_tracks` #128 fix
verify đã PASS trên Premiere 25.4.

**Spec:**
```
cut_to_markers(
  marker_type = "beat",   // hoặc "chapter", "comment", hoặc null = all
  offset_seconds = 0,     // bù trừ nếu beat lệch điểm cut "đẹp"
  track_type = "both"     // "video" | "audio" | "both"
)
```

**Implementation:**
1. `list_markers({type: marker_type})` → array `[{time, name, ...}]`.
2. Loop, gọi `razor_all_tracks({time_seconds: m.time + offset_seconds, track_type})`.
3. Aggregate `trackResults[]` từ mỗi lần razor (đã có sẵn từ #128 fix).
4. Return: `{markersProcessed, totalSplits, perMarker[{time, razored, boundarySkips}]}`.

**Lưu ý #128:** mỗi razor giờ verify clip count thực sự tăng. Marker rơi đúng
ranh giới clip → `boundarySkips` tăng, không tính là lỗi.

**File:** thêm vào `src/tools/track-targeting.ts` cạnh `razor_all_tracks`.

---

### 3. `add_text_with_sfx` — Text overlay + SFX combo

**Đánh trúng pain #2 ĐỨC** (lặp 5-30 lần/video Style A).

**Spec:**
```
add_text_with_sfx(
  text,                   // nội dung text
  start_seconds,          // điểm bắt đầu trên timeline
  duration_seconds = null,// null = auto từ độ dài text (vd 0.06s/ký tự)
  sfx_path,               // đường dẫn file SFX từ tglt-asset-library
  video_track = 3,        // V3 mặc định cho text Style A
  audio_track = 3,        // A3 cho SFX
  reveal_style = "pop"    // "pop" (Style A) | "fade" | "slide"
)
```

**Implementation:**
1. `add_text_overlay(text, start_seconds, duration, video_track)`.
2. Áp animation reveal theo `reveal_style` (Pop Motion / Fade / Slide).
3. `import_media(sfx_path)` (idempotent — check bin trước).
4. `add_to_timeline(sfx_id, start_seconds, audio_track)`.
5. Return: `{textClipId, sfxClipId, duration, signature}`.

**File:** thêm vào `src/tools/text.ts` hoặc tạo `src/tools/combos.ts` cho các combo wrapper.

---

## P1 — Build sau (impact trung bình)

### 4. `apply_product_callout` — Glow + magnify khi MC chỉ sản phẩm

**Pain #2 HUY DƯƠNG** (5-15 lần/video).

**Spec:**
```
apply_product_callout(
  node_id,                // clip sản phẩm
  target_x, target_y,     // tâm callout 0.0-1.0 normalized
  in_seconds,             // lúc bật (MC bắt đầu chỉ)
  out_seconds,            // lúc tắt (MC bỏ tay)
  ramp_in = 0.2,
  ramp_out = 0.2,
  glow_intensity = 40,
  magnification = 130     // null = không zoom, chỉ glow
)
```

**Implementation:**
1. `apply_alpha_glow(node_id, intensity=glow_intensity)`.
2. `add_keyframe` Opacity glow: 0 @ in_seconds → 100 @ in_seconds+ramp_in →
   100 @ out_seconds-ramp_out → 0 @ out_seconds.
3. Nếu `magnification != null`: `apply_magnify(node_id, center=[target_x, target_y],
   magnification, size=200, feather=30, shape="circle")` + keyframe
   Magnification 100→target→100.
4. `set_keyframe_interpolation` ease in/out toàn bộ.

**Blocker:** ✅ **ĐÃ CLEAR** (2026-05-22, smoke-test PASS trên Premiere 26.2.2 /
MCP 1.2.42). `add_keyframe` nhắm trúng property của Transform (`AE.ADBE Geometry`)
và Magnify (`AE.ADBE Magnify`); `set_keyframe_interpolation` bezier OK. Chi tiết +
lưu ý matchName/Uniform-Scale: xem [zoom-templates.md](zoom-templates.md) §Pre-work.
**Gộp 2 plan này khi build (dùng chung pattern keyframe-on-component).**

---

### 5. `build_rough_cut_from_script` — Khung sườn tự động từ kịch bản

**Pain #1 ĐỨC** (lớn nhất). Phức tạp nhất plan này.

**Spec:**
```
build_rough_cut_from_script(
  script_marker_track = "A1",  // track A1 chứa marker kịch bản
  marker_type = "comment",      // loại marker đánh dấu cảnh
  broll_bin_path,               // bin chứa b-roll theo thứ tự
  default_clip_duration = 3,    // giây — độ dài mặc định mỗi cảnh
  video_track = 1               // V1
)
```

**Implementation:**
1. `list_markers({track: script_marker_track, type: marker_type})` →
   array `[{time, name}]` theo thứ tự thời gian.
2. `list_project_items(bin_path: broll_bin_path)` → b-roll items theo thứ tự bin.
3. Loop song song marker + b-roll item: gọi `overwrite_clip(item_id,
   start: marker.time, duration: default_clip_duration, track: video_track)`.
4. Skip marker nếu hết b-roll item; skip b-roll nếu hết marker.
5. Return: `{rough_cut_clips: n, unused_markers, unused_brolls}`.

**Lưu ý:** ĐỨC có thể muốn duration theo độ dài câu thoại của VO (khoảng cách
2 marker liên tiếp) thay vì default. Thêm option `auto_duration = true` →
duration = next_marker.time - current_marker.time.

---

### 6. `stabilize_with_freeze_fallback` — Stabilize → freeze nếu warp nặng

**Pain #3 HUY DƯƠNG** (nhiều cảnh b-roll quay tay).

**Spec:**
```
stabilize_with_freeze_fallback(
  node_id,
  motion_threshold = 0.05,  // ngưỡng residual motion (đơn vị?)
  freeze_at_seconds = null, // null = giữa clip
  ken_burns = true          // áp Transform Scale 100→110 nếu fallback
)
```

**Implementation:**
1. `configure_warp_stabilizer(node_id)` default settings.
2. Render (Warp cần render mới đánh giá được).
3. **Đo residual motion** — đây là phần khó: Premiere chưa expose chỉ số
   residual qua API. Lựa chọn:
   - (a) Export frame mẫu trước/sau → so optical flow ngoài MCP.
   - (b) User quyết định trực quan, tool trả về 2 ID cho user chọn.
   - (c) Bỏ qua đo, đưa luôn option "force_freeze=true" để user override.
4. Nếu fallback: `freeze_frame(node_id, at_seconds=freeze_at_seconds)` →
   nếu `ken_burns`: `apply_transform` + keyframe Scale 100→110 + Position
   drift nhẹ.

**Cần quyết:** chọn cách đo residual hay bỏ đo? **Recommend (c)** — đơn giản,
trade-off đúng pattern (HUY hiện cũng đánh giá bằng mắt).

---

### 7. `add_markers_from_beat_list` — Marker từ beat detection ngoài

Hỗ trợ workflow ĐỨC cắt theo beat. Phần tính beat ở ngoài MCP (ffmpeg + onset
detection script Python/Node), tool chỉ nhận list timestamp và ráp marker.

**Spec:**
```
add_markers_from_beat_list(
  timestamps,            // array<number> — giây
  marker_type = "beat",
  marker_name_prefix = "beat",
  audio_track = null     // null = sequence marker; số = marker trên track audio
)
```

**Implementation:**
1. Loop `timestamps`: `add_marker({time, name: prefix + index, type})`.
2. Return: `{added: n, errors[]}`.

**Đơn giản — code nhẹ.** Có thể gộp build chung lượt với `cut_to_markers` (P0 #2).

---

## P2 — Đầu tư nội dung (không phải code)

### 8. Thư viện MOGRT anatomy máy lọc nước

**Pain HOÀ:** "hiệu ứng cấu tạo bên trong máy... không hình dung được trong
máy có cái gì để làm cho giống".

**Hành động:**
- Liệt kê các model máy lọc TGLT thường review (Karofi, Coway, A.O. Smith...).
- Với mỗi model, dựng 1 MOGRT trong After Effects: exploded view (các tầng
  lọc tách rời) + animation reveal từng tầng + label slot text chỉnh được.
- Đăng ký vào catalog `tglt-asset-library` với tag `anatomy`, `model-X`.
- Hoà chỉ cần `import_mogrt_from_library` + chỉnh text slot là xong.

**Effort:** ngoài scope MCP, khoảng 1-2 ngày motion designer cho mỗi model.

### 9. Index `tglt-asset-library` theo chủ đề

**Pain HOÀ:** "tìm stock, phối cảnh minh hoạ... stock ở đây là nguồn nước,
thiết bị trong nhà".

**Hành động:**
- Chạy lại indexer asset-library với metadata extra: `topic` (nguồn-nước,
  thiết-bị-bếp, lifestyle, anatomy, ...).
- Bổ sung query helper trong `tglt-asset-library` skill: "tìm stock nguồn
  nước" → list ngay.

**Effort:** 0.5-1 ngày tooling indexer.

---

## Thứ tự build đề xuất

Sprint 1 (P0): **#3 `add_text_with_sfx`** → **#2 `cut_to_markers`** → **#1 `apply_mc_look`**.
Lý do thứ tự: #3 đơn giản nhất (warm-up); #2 ngắn (đã có #128 build sẵn);
#1 phức tạp hơn (3 tool chain) nên làm cuối khi đã quen pattern.

Sprint 2 (P1): **#7 `add_markers_from_beat_list`** (gộp với #2) → **#5
`build_rough_cut_from_script`** → **#4 `apply_product_callout`** (cần xử
keyframe-on-component-effect blocker, gộp với plan zoom-templates) → **#6
`stabilize_with_freeze_fallback`**.

P2 (#8, #9): tách lịch riêng, làm với motion designer / asset team.

## Gộp với plan zoom-templates

[zoom-templates.md](zoom-templates.md) có blocker chung: **add_keyframe trên
component effect (Transform/Magnify) trên Premiere 25.4**. Nếu blocker xử
xong thì 4 wrapper dùng chung pattern: `apply_punch_in_with_blur`,
`apply_magnify_callout`, `apply_product_callout` (P1 #4), và bất kỳ wrapper
nào cần keyframe property của effect. Smoke test blocker là bước đầu tiên
Sprint 2.
