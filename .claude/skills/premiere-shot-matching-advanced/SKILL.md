---
version: 1.0.0
name: premiere-shot-matching-advanced
description: |
  Khâu 6c — Đồng bộ màu giữa nhiều cảnh / camera khác nhau khi cùng
  vào 1 video TGLT: cảnh A (camera 1, đèn LED warm) vs cảnh B (camera
  2, ngoài trời), camera Sony FX vs Canon R5 vs iPhone, S-Log3 mix
  với Rec.709. Recipe lift→gamma→gain, copy Lumetri từ clip reference,
  white-balance grey-card không cần HSL picker. Dùng khi: "cảnh A
  xanh cảnh B vàng", "đồng bộ màu nhiều camera", "shot match", "cảnh
  ngoài cảnh trong khác tông", "multi-cam color sync", "iPhone với
  máy chính khác tông". Sub-skill của premiere-rescue-footage và bổ trợ
  premiere-color-grading. Phần exposure rescue (cháy/tối) → premiere-exposure-rescue.
allowed-tools: Bash, Read, Write, Edit, TodoWrite
---

# Khâu 6c — Shot matching nâng cao

Adobe Lumetri Match Color (UI button) chưa expose qua DOM API. Skill
này dạy workflow shot-match thủ công nhưng có hệ thống — pick 1 clip
**reference**, đo Lumetri của nó, copy + delta sang clip target.

> **Quy tắc bất biến:** match SAU khi exposure rescue, không đồng thời.
> Cảnh A cháy + cảnh B tối — không match được. Fix exposure trước
> ([premiere-exposure-rescue](../premiere-exposure-rescue/SKILL.md)), rồi mới match.

## Khi nào dùng skill này

| Tình huống | Approach |
|---|---|
| 2 clip cùng camera, cùng đèn — chỉ lệch nhẹ | Single Lumetri delta, không cần shot-match full |
| 2-3 clip khác camera nhưng cùng location | Lumetri Basic Correction match Temperature/Tint, copy Curves |
| 5+ clip multi-cam phỏng vấn | Reference clip + copy Lumetri, fine-tune per-clip |
| iPhone + máy chính (cinema cam) mix | LUT harmonization + Lumetri match |
| S-Log3 + Rec.709 mix timeline | S-Log3 áp LUT khử log TRƯỚC, rồi match |
| Indoor + outdoor cùng frame interview | Per-clip Lumetri (không match tổng được) |

## Workflow chuẩn — 5 bước

### Bước 1 — Chọn clip reference

Chọn **1 clip** làm chuẩn để toàn bộ clip khác match theo. Tiêu chí:
- Tông da MC đẹp nhất.
- Exposure đúng (không cháy/tối).
- Camera chính (cinema cam) trong video multi-cam.

```
get_clip_at_playhead()  # confirm clip ref đang select
```

### Bước 2 — Grade clip reference trước

Áp Lumetri Basic Correction cho clip reference theo recipe TGLT
([premiere-color-grading](../premiere-color-grading/SKILL.md) §Basic Correction).
Lưu ID clip này — sẽ dùng làm source copy.

### Bước 3 — Đo Lumetri reference

```
get_effect_properties(
  clip_id = "<reference_id>",
  effect_name = "Lumetri Color"
)
```
Lưu output: Temperature, Tint, Exposure, Contrast, Highlights, Shadows,
Whites, Blacks, Saturation values.

### Bước 4 — Copy sang clip target

**Option A — Copy hết effect stack** (recommended cho cùng camera):

```
copy_effects_between_clips(
  source_clip_id = "<reference_id>",
  target_clip_ids = ["<target1>", "<target2>", ...],
  effect_filter = "Lumetri Color"  # chỉ copy Lumetri, không Transform/etc.
)
```

**Option B — Copy chỉ Lumetri Basic values** (recommended cho khác camera):

```
copy_effect_values(
  source_clip_id = "<reference_id>",
  target_clip_id = "<target_id>",
  effect_name = "Lumetri Color",
  property_names = [
    "Lumetri Color.Basic Correction.Temperature",
    "Lumetri Color.Basic Correction.Tint",
    "Lumetri Color.Basic Correction.Saturation"
  ]
)
```
Lý do partial copy: Exposure/Contrast/Highlights/Shadows phụ thuộc
footage gốc, copy 100% có thể làm target cháy/tối.

### Bước 5 — Fine-tune per-clip delta

Sau copy, mỗi target vẫn cần adjust nhẹ vì footage gốc khác:

```
color_correct(
  clip_id = "<target_id>",
  temperature = <copied + delta>,
  tint = <copied + delta>,
  ...
)
```

Delta điển hình:
- Cảnh outdoor sang indoor: Temperature +20…+30 (ấm lên).
- Cảnh indoor warm sang neutral: Temperature -10…-20.
- iPhone sang cinema cam: Saturation -5…-10 (iPhone over-saturate).

### Bước 6 — Verify visual

```
# Reference frame
extract_frame_from_source(reference_id, time_seconds, format="jpg")
# Target frame (sau copy + delta)
extract_frame_from_source(target_id, time_seconds, format="jpg")
```
Read tool so sánh:
- [ ] Tông da MC khớp (không xanh/đỏ rõ giữa 2 cảnh)?
- [ ] Sky / background tone tương đồng?
- [ ] White point (áo trắng, tường) không lệch?

## Recipe theo combo camera

### Sony FX3/A7S + iPhone

| Vấn đề | iPhone clip cần |
|---|---|
| iPhone quá saturate | Saturation -10, Vibrance -5 |
| iPhone hơi xanh lá | Tint +5 |
| iPhone contrast cao hơn cinema | Contrast -5, Shadows +10 |
| Sony S-Log3 phẳng | Áp LUT khử log TRƯỚC khi match |

### Multi-cam phỏng vấn (Style C — podcast)

3 cam cùng setup studio thường lệch nhẹ do white balance preset khác:
1. Cam chính làm reference.
2. Cam B/C copy Lumetri Basic từ cam chính.
3. Per-cam delta Temperature ±10 fine-tune.
4. Curves: nếu cam B đen hơi xanh, dùng Lumetri Curves channel Blue
   kéo điểm shadow xuống.

### Drone + ground cam mix

Drone (DJI Mini, Air…) thường cooler hơn ground cam:
- Drone clip: Temperature +25…+40 ấm lên.
- Ground cam: giữ nguyên hoặc -5 nhẹ.
- Saturation: drone -10 (chân trời rực xanh quá), ground +5.

## White balance không cần HSL picker

HSL Secondary picker (eyedropper UI) DOM không expose. Workaround
đo white-balance qua **grey-card visual** thay vì pick pixel:

1. Xem frame có **vùng trắng/xám trung tính** (áo trắng, tường, giấy A4):
   ```
   extract_frame_from_source(clip_id, time, format="jpg")
   ```
2. Read tool mô tả màu vùng đó ("hơi vàng", "hơi xanh", "đúng trắng").
3. Quy đổi sang Temperature/Tint delta:
   - "Hơi vàng đèn" → Temperature -20 (lạnh)
   - "Hơi xanh trời" → Temperature +20 (ấm)
   - "Hơi hồng đèn fluorescent" → Tint -15 (sang xanh)
   - "Hơi xanh lá tube đèn" → Tint +15 (sang hồng)
4. `color_correct(clip_id, temperature=..., tint=...)`.
5. Re-verify visual.

## LUT harmonization (mix camera profile)

Khi mix Sony S-Log3 + Canon Cinema Gamut + iPhone Rec.709 cùng timeline:

1. Sony S-Log3 clips: áp LUT khử log TRƯỚC (`U-SONY-S-LOG3-V1-LTR.cube`,
   query qua [premiere-asset-library](../premiere-asset-library/SKILL.md)).
2. Canon Cinema Gamut: áp Canon Cinema → Rec.709 LUT (nếu có catalog).
3. iPhone: giữ nguyên, không LUT.
4. Sau LUT, mọi clip giờ ở "common space" Rec.709 → apply shot-match
   recipe phía trên.

## Khi nào KHÔNG dùng skill này

- 1 clip cần grade tổng → `premiere-color-grading`.
- Footage cháy/tối chưa cứu → `premiere-exposure-rescue` trước.
- MC skin tone sync cụ thể → dùng `apply_mc_look` wrapper trong [premiere-color-grading](../premiere-color-grading/SKILL.md).

## Limitation đã document

- **Lumetri Match Color (Auto)** — UI-only, DOM API chưa expose.
- **HSL Secondary picker eyedropper** — DOM gone. Workaround grey-card visual recipe ở phần trên.
- **Lumetri Color Wheels (Shadow/Midtone/Highlight wheel)** — properties expose qua `set_effect_property` nhưng không có wrapper convenient. Manual qua DOM được nhưng phức tạp.
- **Match Color across track-matte composited** — nested sequence/compound clip giới hạn copy_effect cross-level.
