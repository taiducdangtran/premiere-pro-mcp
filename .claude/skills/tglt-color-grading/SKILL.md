---
version: 1.0.0
name: tglt-color-grading
description: |
  Khâu 6 — Color grading theo phong cách TGLT: Lumetri trên adjustment layer
  (Basic Correction → Creative Look → Curves → Vignette), shot-matching cảnh
  lệch, LUT S-Log3→Rec.709, tông thương hiệu sạch-hiện đại. Dùng khi: "color
  cho clip", "grade màu", "chỉnh màu", "cân màu", "áp LUT", "shot matching",
  "lumetri", "tông màu thương hiệu". Một phần thư viện dựng video TGLT (hub:
  tglt-video-editing).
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
- LUT footage Sony S-Log3: `U-SONY-S-LOG3-V1-LTR.cube` (tra qua `tglt-asset-library`).
- `set_lumetri_creative` (look + intensity).

## Theo style
- **A** — tông gọn, tương phản khá, màu sản phẩm trung thực.
- **B** — ưu tiên tông da đẹp; đừng đẩy saturation làm da đỏ.
- **C (PVH)** — khâu nặng nhất: grade rất kỹ, nhất quán tông thương hiệu cả video.

## Mẹo
- Kiểm tra bằng Lumetri Scope / mắt trên program monitor.
- Cảnh phông xanh: grade **SAU** khi Ultra Key xong.
- Bản dọc 9:16 dùng lại y nguyên grade bản ngang (copy theo `duplicate_sequence`).
