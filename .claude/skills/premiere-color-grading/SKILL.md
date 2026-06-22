---
version: 1.0.0
name: premiere-color-grading
description: |
  Khâu 6 — Color grading theo phong cách TGLT: Lumetri trên adjustment layer
  (Basic Correction → Creative Look → Curves → Vignette), shot-matching cảnh
  lệch, LUT S-Log3→Rec.709, tông thương hiệu sạch-hiện đại. Dùng khi: "color
  cho clip", "grade màu", "chỉnh màu", "cân màu", "áp LUT", "shot matching",
  "lumetri", "tông màu thương hiệu". Một phần thư viện dựng video TGLT (hub:
  premiere-video-editing).
allowed-tools: Bash, Read, Write, Edit, TodoWrite
---

# Khâu 6 — Color grading

Lumetri là effect đứng top mọi editor (ĐỨC 11.108 · HUY 10.394 · **PVH 13.437**).
Quy trình: **grade tổng trên adjustment layer → sửa cục bộ từng cảnh**.

## Quy trình
1. `add_adjustment_layer` phủ toàn timeline (track V4).
2. Áp Lumetri: `apply_lumetri_creative` / `set_lumetri_creative`.
3. Grade theo thứ tự **Basic Correction → Creative → Curves → Vignette**.
4. Cảnh lệch sáng/màu → thêm Lumetri **riêng cho clip đó** để kéo về khớp
   (shot-matching).

## Công thức Basic Correction (điểm xuất phát)

| Tham số | Hướng | Ghi chú |
|---|---|---|
| Temperature | trung tính, hơi ấm nhẹ | Sản phẩm nước/điện giải: tránh ngả vàng |
| Tint | bù về trung tính | Khử ám xanh/hồng đèn showroom |
| Exposure | đưa chủ thể về đủ sáng | |
| Contrast | + nhẹ | Tách chủ thể khỏi nền |
| Highlights | − nhẹ | Giữ chi tiết vỏ sản phẩm bóng, kính |
| Shadows | + nhẹ | Mở vùng tối, không bệt |
| Whites/Blacks | đặt điểm trắng/đen, không clip | Xem Lumetri Scope |
| Saturation | +5…+15 | Vừa phải — sản phẩm "sạch", không rực |

## Creative Look & LUT
- Tông thương hiệu: sạch, hiện đại — nền hơi mát, chủ thể hơi ấm.
- LUT footage Sony S-Log3: `U-SONY-S-LOG3-V1-LTR.cube` (tra qua `premiere-asset-library`).
- `set_lumetri_creative` (look + intensity).

## Theo style
- **A** — tông gọn, tương phản khá, màu sản phẩm trung thực.
- **B** — ưu tiên tông da đẹp; đừng đẩy saturation làm da đỏ.
- **C (PVH)** — khâu nặng nhất: grade rất kỹ, nhất quán tông thương hiệu cả video.

## Mẹo
- Kiểm tra bằng Lumetri Scope / mắt trên program monitor.
- Cảnh phông xanh: grade **SAU** khi Ultra Key xong.
- Bản dọc 9:16 dùng lại y nguyên grade bản ngang (copy theo `duplicate_sequence`).

## MC skin pipeline (Style B — pain #1 của HUY DƯƠNG, 8/10 video cần)

Quy trình cố định cho mọi cảnh có mặt người dẫn — đây là khâu lặp đi lặp lại
nhất Style B. Đặt trên **adjustment layer riêng** phủ các cảnh có MC, KHÔNG
đánh lên clip để dễ tắt/so sánh.

1. **Lumetri Basic Correction** trên adjustment layer — đưa da về đủ sáng:
   `set_lumetri_creative` (look intensity thấp 10-20%); Exposure +0.2…+0.5,
   Shadows + nhẹ để mở vùng da tối, Highlights − nhẹ tránh cháy trán/má.
2. **Lumetri HSL Secondary** giới hạn vùng skin — `set_lumetri_hsl_secondary`
   với key Hue ~ 0-35°, Saturation 20-80%, Luminance 30-90%. Bên trong vùng
   skin đó kéo Temperature ấm nhẹ + Saturation −5 để khử đỏ.
3. **`apply_skin_tone_smoothing`** trên clip MC (không phải trên adjustment
   layer) — làm mịn da nhẹ. Style B chữ ký là Beauty Box mạnh tay hơn
   (→ `premiere-motion-effects`); skin tone smoothing là bước nền.
4. **Saturation tổng cuối cùng** — sau khi HSL Secondary đã xử lý vùng skin
   thì có thể đẩy Vibrance +10…+15 cho phần còn lại của khung mà không làm
   da đỏ.

Tránh: đẩy Saturation tổng trước khi xử lý HSL Secondary skin → da rực.
Tránh: áp Beauty Box trước Lumetri → Beauty Box smooth lên dải màu sai.

**✅ Dùng wrapper `apply_mc_look` (shipped v1.2.43)** — gói Lumetri Creative
preset (Faded Film + Vibrance + Saturation) + Tint Balance giữ ấm da + per-MC-
clip Camera Blur skin smoothing trong 1 ExtendScript atomic.

```
apply_mc_look(
  adjustment_layer_id = "<adj layer nodeId>",  # phủ các cảnh MC
  mc_clip_ids = ["<MC clip 1>", "<MC clip 2>", ...],
  intensity = "normal",          # "subtle" | "normal" | "strong"
  preserve_warmth = true,         # Tint Balance -10 giữ ấm da
  skin_smoothing_intensity = 20   # Camera Blur Percent Blur, 0-100
)
```

**Intensity preset values (verified Style B output):**
- `subtle`: Faded Film 10, Vibrance 10, Saturation 105
- `normal` (default): Faded Film 20, Vibrance 20, Saturation 110
- `strong`: Faded Film 35, Vibrance 30, Saturation 115

**⚠️ Limitation đã document:** HSL Secondary key range (hue/sat/lum picker) KHÔNG
có DOM API. Editor vẫn phải pick skin hue range thủ công trong Lumetri UI
TRƯỚC khi gọi tool — wrapper chỉ lo Creative + Tint Balance + Camera Blur,
không tự khoá vùng skin.

---

## Quick Grade (non-Lumetri) — khi deadline tight hoặc fix nhanh

Dành cho các trường hợp không cần full Lumetri pipeline — 1 effect, 1 clip.

| Use case | Tool | Params TGLT |
|---|---|---|
| Flash 1-frame (nhấn mạnh cao trào) | `apply_levels` | White Input → 180, áp trên 1-2 frame bằng keyframe |
| Tăng sáng + tương phản nhanh | `apply_brightness_contrast` | Brightness +20, Contrast +15 |
| Trắng đen + tone màu brand | `apply_black_white` → `apply_tint` | B&W default; Tint Map White → màu brand TGLT |
| Warm/cool wash nhanh | `apply_tint` | Map White → warm [255,220,180] hoặc cool [180,210,255] |
| Midtone lift không chạm highlight | `apply_gamma_correction` | Gamma 1.2–1.4 |

> Full Lumetri Creative vẫn là standard — Quick Grade chỉ dùng khi deadline gấp
> hoặc cần fix 1 clip đơn lẻ mà không muốn thêm adjustment layer.
