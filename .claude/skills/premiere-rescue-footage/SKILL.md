---
version: 1.0.0
name: premiere-rescue-footage
description: |
  HUB chữa cháy footage hỏng cho dựng video Premiere Pro TGLT. Dùng khi
  footage thô bị: rung gimbal/wobble sau Warp, cháy sáng/tối quá (clipped
  highlights / crushed shadows), màu lệch giữa cảnh (white balance / color
  cast), giật khung hình (judder/stutter), nhiễu video / scratch / dust,
  audio ồn-echo-pop, footage offline mất link, 4K nặng cần proxy.
  Skill này XÁC ĐỊNH loại sự cố rồi chỉ sang sub-skill rescue chuyên biệt
  (premiere-exposure-rescue, premiere-stabilization-qc, premiere-offline-proxy-workflow,
  premiere-shot-matching-advanced) hoặc khâu skill hiện có (premiere-audio-post,
  premiere-color-grading, premiere-motion-effects) với recipe rescue cụ thể.
  Triggers: "video bị rung", "footage cháy", "cảnh tối quá", "màu lệch
  cảnh A vs B", "tiếng ồn nền", "file mất link", "footage 4K nặng", "fix
  giúp", "chữa cháy", "cứu video". Một phần thư viện dựng video TGLT
  (hub: premiere-video-editing).
allowed-tools: Bash, Read, Write, Edit, TodoWrite
---

# TGLT — Hub chữa cháy footage

Đây là **bộ điều hướng rescue** cho footage hỏng. Tách khỏi pipeline 8
bước dựng vì rescue thường xảy ra **xen kẽ** — phát hiện ở khâu cắt
tinh hay color, không có thứ tự cố định.

> **Nguyên tắc vàng:** chữa cháy ở khâu sớm nhất. Footage cháy đem grade
> không cứu được; rung không stabilize đem cắt sẽ phải dựng lại. Phát
> hiện sớm = tiết kiệm 80% effort.

## Bước 0 — Xác định loại sự cố

Hỏi user (hoặc nhìn footage qua [extract_frame_from_source](../../src/tools/extraction.ts)) để route:

| User nói gì | Loại sự cố | Sub-skill |
|---|---|---|
| "rung", "wobble", "Warp xong còn rung", "không ổn định" | Camera shake / over-stabilization | `premiere-stabilization-qc` |
| "tối quá", "cháy sáng", "không thấy chi tiết bóng tối", "blown highlights" | Exposure baked | `premiere-exposure-rescue` |
| "cảnh A xanh cảnh B vàng", "không đồng bộ màu", "WB lệch" | Cross-camera color mismatch | `premiere-shot-matching-advanced` |
| "giật khung hình", "stutter", "slow-mo không mượt" | Judder / time interpolation | `premiere-motion-effects` (recipe smooth-judder) |
| "tiếng ồn", "echo", "vọng phòng", "tiếng giấy sột soạt", "p-pop" | Audio noise/reverb/plosive | `premiere-audio-post` (finalize_audio_chain) |
| "footage offline", "mất link", "media offline", "không thấy file" | Offline media | `premiere-offline-proxy-workflow` |
| "4K nặng", "lag khi scrub", "preview chậm" | Heavy footage → cần proxy | `premiere-offline-proxy-workflow` |
| "noise video", "grain quá nhiều", "nhiễu hạt" | Video noise reduction | (recipe trong skill này §Video noise) |
| "dust", "scratch", "vết bẩn lens" | Spot fix | (recipe trong skill này §Dust/scratch) |

## Bước 1 — Verify visual trước khi fix

Trước mọi rescue, **xem khung hình thực** qua `extract_frame_from_source`
(v1.2.59) để confirm chẩn đoán:

```
extract_frame_from_source(
  source_item_id = "<projectItem nodeId or name>",
  time_seconds = <thời điểm sự cố trên SOURCE>,
  format = "jpg"
)
→ Read tool đọc image, mô tả lại cho user.
```

Nếu user mô tả "tối quá" nhưng frame trích ra OK → có thể là vấn đề
exposure cảm nhận (tỉ lệ adjustment layer chưa khớp), không phải footage
baked. Đỡ tốn công Lumetri Basic.

## Bước 2 — Route sang sub-skill

Mỗi sub-skill có recipe step-by-step + parameter threshold cụ thể.
Hub này KHÔNG chứa recipe chi tiết — tránh trùng lặp.

## Recipe rescue đơn giản (không cần sub-skill riêng)

### Video noise reduction

Tool: `apply_dust_and_scratches` (xử lý hạt nhỏ + chấm bụi)
| Param | Light noise | Medium | Heavy |
|---|---|---|---|
| `radius` | 1 | 2 | 3 |
| `threshold` | 0.2 | 0.1 | 0.05 |

Footage 4K nhiễu nặng: cân nhắc generate proxy trước rồi giảm noise ở
proxy edit, không stack effect heavy lên 4K.

### Dust / scratch spot fix

Tool: `apply_dust_and_scratches` cho vết nhỏ rải rác (radius 2-4,
threshold 0.1).
Vết lớn / scratch dài → **không có tool MCP** (Premiere Spot Removal
qua UI). Nếu nhiều cảnh hỏng cùng vị trí → cân nhắc crop/zoom che hoặc
re-quay.

### Rolling shutter (jello / skew khi pan nhanh)

Tool độc lập: `apply_rolling_shutter_repair`. Tích hợp trong Warp
Stabilizer (`configure_warp_stabilizer` với `rolling_shutter_ripple`)
— nếu đang stabilize thì bật luôn, không cần effect riêng.

### Frame stutter / judder smoothing

Tool sequence:
1. `set_clip_time_interpolation(clip_id, "Optical Flow")` — re-interpolate frame.
2. `apply_pixel_motion_blur(clip_id, shutter_angle=180)` — soften motion edges.

Khi nào dùng:
- Slow-mo từ 30fps → 60fps timeline: cần Optical Flow.
- Drop frame do storage chậm khi quay: Optical Flow + frame blend `set_frame_blend`.
- Footage 60fps interpret 30fps để slow-mo: `set_time_interpolation` rồi
  `speed_change(50%)`.

## Quy ước (mọi rescue)

1. **Render preview trước-sau** để verify: `extract_frame_from_source`
   cùng 1 thời điểm, trước fix vs sau fix, Read tool so sánh.
2. **Không stack rescue:** áp 1 tool rescue, verify, mới áp tool tiếp.
   Stack đè lên footage chưa cứu được sẽ làm rối debug.
3. **Document vào project marker:** sau khi fix, `add_marker` ở clip với
   comment "rescued <type> <date>" để truy ngược nếu re-import.
4. **Nếu rescue không cứu được** (footage cháy 100%, rung quá Warp): cân
   nhắc cut-around (xoá cảnh hỏng + adjust timing) thay vì dồn effect.

## Skill liên quan

- `premiere-stabilization-qc` — chuyên rung gimbal + Warp confidence
- `premiere-exposure-rescue` — chuyên cháy/tối Lumetri Basic
- `premiere-offline-proxy-workflow` — chuyên offline media + proxy gen
- `premiere-shot-matching-advanced` — chuyên cross-camera color sync
- `premiere-audio-post` — audio cleanup chain (đã có)
- `premiere-motion-effects` — stabilizer + time interpolation (đã có)
- `premiere-decision-support` — threshold matrix các tool rescue
- `premiere-quality-gates` — verify trước render
