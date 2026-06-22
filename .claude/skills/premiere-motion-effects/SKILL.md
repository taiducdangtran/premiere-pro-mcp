---
version: 1.0.0
name: premiere-motion-effects
description: |
  Khâu 5 — Effect & motion graphics theo phong cách TGLT: Transform/Motion
  (reframe, punch-in, pan/zoom), Mask, Gaussian/Lens Blur, Ultra Key phông xanh,
  Warp Stabilizer, skin soften (mịn da MC, native — thay Beauty Box), Premiere Composer Impacts, keyframe.
  Dùng khi: "ghép effect", "áp hiệu ứng", "motion graphics", "punch-in",
  "key phông xanh", "ổn định hình", "làm mịn da", "thêm mask", "keyframe
  chuyển động". Một phần thư viện dựng video TGLT (hub: premiere-video-editing).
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
- **B (HUY)** — **`apply_skin_soften`** làm mịn da người dẫn (chữ ký Style B;
  native, thay Beauty Box đã gỡ — xem §Mịn da MC); Camera Lens Blur + Light
  Leaks tạo "lớp không khí"; Pop Motion cho phần tử bật ra.
- **C (PVH)** — Ultra Key compositing; Stroke FX viền chạy; đồ hoạ động chính
  làm ở After Effects, đưa qua Dynamic Link/MOGRT.

## Mịn da MC (skin soften) — KHÔNG cần plugin

`apply_skin_soften(node_id, intensity?, allow_overwrite?)` — native Premiere, 0
đồng, thay Beauty Box ($199) đã gỡ. Cơ chế **frequency-separation lite**: nhân
bản clip lên track V+1, áp Gaussian Blur, blend lại bằng Opacity → da mịn (vùng
tone đồng nhất), mắt-môi-tóc giữ nét qua khe opacity; phông nhận softlight nhẹ
(DOF giả, hợp aesthetic "sạch hiện đại").

- **Preset:** `light` (blur 12 / opacity 25%, MC xuất hiện vài giây) ·
  `normal` (20 / 35%, mặc định — review/explainer) · `heavy` (30 / 50%, closeup
  beauty/cosmetic, đúng gu Style B HUY DƯƠNG).
- **Điều kiện:** cần 1 video track TRỐNG ngay trên clip nguồn; thiếu →
  `add_track` trước. V+1 bị chiếm → tool abort (không phá), trừ khi
  `allow_overwrite=true`.
- **An toàn:** additive thuần — KHÔNG sửa/xoá clip gốc; đặt bản sao bằng
  `overwriteClip` rồi verify mới báo thành công (zero data-loss).
- **KHÔNG mask:** Premiere 26.x đã gỡ mask API; mask cố định không bám mặt MC di
  chuyển → full-frame blur là cố ý. Cần mask bám mặt chính xác → Magic Bullet
  Cosmo II hoặc vẽ mask thủ công trong UI.
- Chạy lại trên cùng clip → xếp thêm 1 bản sao lên track kế tiếp (nhớ xoá bản
  thừa). Scrub / render preview để chỉnh cường độ.

## Keyframe
`add_keyframe` + `set_keyframe_interpolation` — dùng **Bezier/Ease**, KHÔNG
Linear. Effect lặp nhiều cảnh → `copy_effects_between_clips` / `batch_apply_effect`.

## Tránh
Quá 1 hiệu ứng mạnh (Glitch/Flash) mỗi 3–5s; keyframe Linear; grade cảnh phông
xanh TRƯỚC khi Ultra Key (phải key xong mới grade).

## Combo Product Callout (Style B — pain #2 của HUY DƯƠNG)

HUY: "1 video lặp nhiều lần thì với anh chắc là mấy dạng thêm hiệu ứng ánh
sáng cho máy, viền máy, khi MC chỉ tay vào máy". Mỗi lần MC chỉ vào sản phẩm
cần 1 combo highlight — lặp 5-15 lần / video.

**✅ Dùng wrapper `apply_product_callout` (shipped v1.2.45)** — gói nguyên 4
bước trong 1 ExtendScript atomic: Alpha Glow Brightness envelope 0→peak→peak→0
+ optional Magnify envelope 100→target→target→100 sync 4 timing point. Idempotent
(reuse Alpha Glow + Magnify nếu đã có), bezier ease mặc định.

```
apply_product_callout(
  node_id = "<clip nodeId>",
  in_seconds, out_seconds,         # khi MC bắt đầu / kết thúc chỉ
  ramp_in_seconds = 0.2, ramp_out_seconds = 0.2,
  target_x = 0.5, target_y = 0.5,  # tâm callout
  glow_brightness = 200,            # peak Alpha Glow Brightness (0-255)
  glow_radius = 25,                 # static
  magnification = 130,              # 0 = skip magnify (glow-only)
  magnifier_size = 200, magnifier_feather = 30,
  shape = "circle", ease = "bezier"
)
```

SFX nhẹ kèm theo: dùng `add_text_with_sfx` (path sfx-only) hoặc `import_media`
+ `add_to_timeline` cho file SFX riêng. **Lưu ý:** plan gốc viết "Opacity glow"
nhưng Alpha Glow KHÔNG có Opacity property — wrapper dùng `Brightness` (0-255)
làm envelope, fade 0→peak→0 visual giống nhau.

## Combo Stabilize-or-Freeze (Style B — pain #3 của HUY DƯƠNG)

HUY: "tùy source... hỗ trợ tự động, còn không thì làm thủ công, nặng quá thì
chọn 1 góc ổn, đưa về dạng ảnh r làm effect".

**✅ Dùng wrapper `stabilize_with_freeze_fallback` (shipped v1.2.47)** — binary
switch theo option (c): user quyết bằng mắt, không auto đo residual (Premiere
không expose API đo). Idempotent reuse-if-exists.

```
# Default: stabilize branch
stabilize_with_freeze_fallback(
  node_id = "<clip nodeId>",
  force_freeze = false,
  warp_smoothness = 50,
  warp_method = "Subspace Warp",
  warp_result = "Smooth Motion",
  warp_framing = "Stabilize, Crop, Auto-scale"
)
# → trả {mode:"stabilized", analysisStatusCounter:N} — poll list_clip_effects
#   để chờ "Stabilization is complete" trong property "Banner".

# Override: freeze branch (sau khi xem warp không đẹp)
stabilize_with_freeze_fallback(
  node_id = "<clip nodeId>",
  force_freeze = true,
  ken_burns = true,                # Ken Burns drift Scale W/H qua duration
  ken_burns_scale_from = 100,
  ken_burns_scale_to = 110
)
# → setSpeed(0.001) epsilon-zero. Trên 26.2.2 KHÔNG chain freeze_frame (API gỡ
#   bug #100); honest-fail với UI workaround tip nếu setSpeed cũng gone.
```

Workflow editor: gọi default trước, render preview, nếu wobble nặng → undo →
gọi lại với `force_freeze:true`.

---

## Distort group (thêm 2026-05-25, từ spreadsheet TGLT)

| Effect | Tool | Params TGLT | Tình huống |
|---|---|---|---|
| Mirror | `apply_mirror` | reflection_center=960 (giữa frame), reflection_angle=0 | Đối xứng ngang cho TVC hình học, b-roll nghệ thuật |
| Spherize | `apply_spherize` | radius=100, mode="Normal" | Gương lồi / fisheye nhẹ (50-80%) cho product lens effect |
| Lens Distortion | `apply_lens_distortion` | curvature=-20 đến -40 | Undo barrel distortion GoPro/wide-angle; âm = khử bầu, dương = thêm bầu |
| Sharpen | `apply_sharpen` | sharpen_amount=40 | Lấy lại nét footage bị mờ nhẹ (Amount 30-60; KHÔNG dùng trên footage mờ nặng — tạo noise) |

### ⚠️ Constraint Warp Stabilizer

**Warp Stabilizer KHÔNG stack với effect khác trên cùng clip.** Premiere block
và báo lỗi khi có effect nào khác trên clip đang Warp.

**Cách xử lý:**
1. **Pre-comp:** Nest clip vào Sequence mới → áp Warp lên clip gốc trong nested
   seq → về outer seq áp effect trên nested clip
2. **Hoặc:** Render clip đã Warp → Replace footage = file render → áp effect lên
   rendered file (không còn Warp layer)

Ưu tiên cách 1 (non-destructive). Cách 2 khi cần xuất ngay.
