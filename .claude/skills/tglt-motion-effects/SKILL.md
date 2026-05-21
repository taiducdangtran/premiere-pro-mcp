---
version: 1.0.0
name: tglt-motion-effects
description: |
  Khâu 5 — Effect & motion graphics theo phong cách TGLT: Transform/Motion
  (reframe, punch-in, pan/zoom), Mask, Gaussian/Lens Blur, Ultra Key phông xanh,
  Warp Stabilizer, Beauty Box (mịn da), Premiere Composer Impacts, keyframe.
  Dùng khi: "ghép effect", "áp hiệu ứng", "motion graphics", "punch-in",
  "key phông xanh", "ổn định hình", "làm mịn da", "thêm mask", "keyframe
  chuyển động". Một phần thư viện dựng video TGLT (hub: tglt-video-editing).
allowed-tools: Bash, Read, Write, Edit, TodoWrite
---

# Khâu 5 — Effect & motion

Liệt kê trước: `list_available_effects`. Khoá fine cut xong mới làm khâu này.

## Thứ tự ưu tiên (theo tần suất thật, 411 project)

1. **Transform / Motion / Vector Motion** (ĐỨC 15.342 · HUY 25.553 · PVH 22.216)
   — reframe, punch-in, pan/zoom ảnh tĩnh, di chuyển b-roll. `apply_transform`,
   `set_clip_transform`, `apply_vector_motion`.
2. **Mask** (ĐỨC 14.770 · HUY 4.634 · PVH 5.058) — che logo/thông tin, vùng
   nhấn, ghép đồ hoạ. `apply_crop_mask`, mask trong `apply_effect`.
3. **Gaussian / Directional Blur** — nền mờ sau text, che vùng nhạy cảm, blur
   chuyển động. `apply_gaussian_blur`, `apply_directional_blur`.
4. **Ultra Key** (PVH 763 — cao nhất) — tách phông xanh, compositing.
   `apply_ultra_key` + `set_ultra_key_settings`.
5. **Warp Stabilizer** (HUY 1.093) — cảnh quay tay rung. `configure_warp_stabilizer`
   / `stabilize_clip`. Render trước khi xuất.
6. **Corner Pin** — ghép màn hình vào khung nghiêng (TV, điện thoại). `apply_corner_pin`.
7. **Premiere Composer Impacts/FX** — Glitch, Flash, Neon Wipe, Stroke FX, Wonder
   Glow cho điểm nhấn nhịp.

## Đặc thù theo style
- **A (ĐỨC)** — Mask + Shape dày để ghép đồ hoạ giải thích; Copy Machine/Pull.
- **B (HUY)** — **Beauty Box** làm mịn da người dẫn (chữ ký Style B); Camera Lens
  Blur + Light Leaks tạo "lớp không khí"; Pop Motion cho phần tử bật ra.
- **C (PVH)** — Ultra Key compositing; Stroke FX viền chạy; đồ hoạ động chính
  làm ở After Effects, đưa qua Dynamic Link/MOGRT.

## Keyframe
`add_keyframe` + `set_keyframe_interpolation` — dùng **Bezier/Ease**, KHÔNG
Linear. Effect lặp nhiều cảnh → `copy_effects_between_clips` / `batch_apply_effect`.

## Tránh
Quá 1 hiệu ứng mạnh (Glitch/Flash) mỗi 3–5s; keyframe Linear; grade cảnh phông
xanh TRƯỚC khi Ultra Key (phải key xong mới grade).

## Combo Product Callout (Style B — pain #2 của HUY DƯƠNG)

HUY: "1 video lặp nhiều lần thì với anh chắc là mấy dạng thêm hiệu ứng ánh
sáng cho máy, viền máy, khi MC chỉ tay vào máy". Mỗi lần MC chỉ vào sản phẩm
cần 1 combo highlight — lặp 5-15 lần / video. Quy trình hiện tại làm tay:

1. `apply_alpha_glow` viền sản phẩm (intensity cao, brightness 30-50).
2. `apply_magnify` vùng MC đang chỉ (Circle, magnification 130-150,
   feather 30 cho mềm) — hoặc dùng Mask + Lumetri tăng sáng vùng.
3. `add_keyframe` Opacity glow: 0 → 100 (in 0.2s) → 100 (hold) → 0
   (out 0.2s) khi MC bỏ tay.
4. SFX nhẹ (chime/pop) lúc bật.

Wrapper cần: `apply_product_callout(node_id, target_x, target_y, in_seconds,
out_seconds, hold_seconds)` — gói cả 4 bước. Bookmark ở
`docs/plans/editor-feedback-2026-05.md`.

## Combo Stabilize-or-Freeze (Style B — pain #3 của HUY DƯƠNG)

HUY: "tùy source... hỗ trợ tự động, còn không thì làm thủ công, nặng quá thì
chọn 1 góc ổn, đưa về dạng ảnh r làm effect". Decision tree:

1. Thử `configure_warp_stabilizer` / `stabilize_clip` (default settings).
2. Render trước khi xem (warp cần render). Đánh giá residual motion bằng mắt
   hoặc đếm wobble qua frame.
3. Nếu residual chấp nhận được → giữ.
4. Nếu warp gây wobble nặng / mép distortion → `freeze_frame` tại frame ổn →
   `apply_transform` + keyframe Scale (100 → 110) và Position (drift nhẹ)
   để giả cảm giác chuyển động (Ken Burns).

Wrapper cần: `stabilize_with_freeze_fallback(node_id, motion_threshold)`
— tự đo residual sau warp, fallback nếu vượt threshold. Bookmark ở
`docs/plans/editor-feedback-2026-05.md`.
