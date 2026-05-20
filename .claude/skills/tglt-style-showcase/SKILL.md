---
version: 1.0.0
name: tglt-style-showcase
description: |
  Công thức dựng Style A — Showcase / Unboxing / Explainer / TVC sản phẩm, theo
  phong cách editor ĐỨC (147 project Premiere Pro). Dùng khi dựng: đập hộp, giải
  thích công nghệ/tính năng, trưng bày sản phẩm, TVC ngắn, before & after, so
  sánh model — video xoay quanh HÌNH ẢNH + đồ hoạ làm trong Premiere, không có
  người dẫn nói suốt. Triggers: "dựng video đập hộp", "làm explainer", "TVC sản
  phẩm", "video showcase", "style A". Phần thao tác chung → các skill tglt-* khâu.
allowed-tools: Bash, Read, Write, Edit, TodoWrite
---

# Style A — Showcase / Unboxing (editor ĐỨC)

Công thức của editor ĐỨC, đo từ **147 project**. Style A **dựng quanh hình ảnh
và đồ hoạ làm trực tiếp trong Premiere** — Mask/Shape/Text dày đặc, cắt nhanh.

## Dấu hiệu nhận Style A
Sản phẩm + đồ hoạ giải thích là chính; không có MC nói suốt; nhịp nhanh; thiên
TVC/explainer. Effect đặc trưng (đo thật): Cross Dissolve 14.920 · Mask 14.770 ·
Shape 8.665 · Text 9.268 — cao nhất trong 3 editor.

## Công thức dựng

1. **Setup** → `tglt-project-setup`. Sequence 1920×1080/30fps.
2. **Rough cut** — sắp footage theo kịch bản: tổng quan → cận cảnh → tính năng →
   demo → kết. Đưa lên V1. Chừa V2 (b-roll), V3 (đồ hoạ).
3. **Fine cut** — cắt theo **nhịp BGM/SFX**, điểm cut rơi vào phách. Mỗi cảnh giữ
   vừa đủ truyền tin rồi cắt. Punch-in giả (Transform 110–130%). → `tglt-cut-rhythm`.
4. **Transition** — Cross Dissolve mặc định; Impact (Copy Machine, Pull, Glitch,
   Neon Wipe) ở ranh giới chương + SFX swoosh. → `tglt-transitions`.
5. **Đồ hoạ là linh hồn Style A** — Mask che/nhấn, Shape làm khung, Text giải
   thích, Graphic Group. Dày đặc, đúng beat. → `tglt-graphics-mogrt`, `tglt-motion-effects`.
6. **Color** — Lumetri trên adjustment layer, tông sản phẩm trung thực, sạch. → `tglt-color-grading`.
7. **Audio** — ít thoại → BGM −18…−22dB + SFX theo nhịp cut. → `tglt-audio-post`.
8. **Xuất** 16:9 + 9:16. → `tglt-export-delivery`.

## Đặc trưng cần giữ để "giống ĐỨC"
- Mật độ cut cao (500–980 clip/timeline), không khoảng chết.
- Đồ hoạ giải thích nhiều lớp, dựng trong Premiere (Mask + Shape + Text).
- Premiere Composer Impacts (Copy Machine/Pull/Glitch) cho điểm nhấn nhịp.
- Cross Dissolve dùng dày — chuyển mềm liên tục giữa cảnh sản phẩm.

## Tránh
Để cảnh tĩnh quá lâu; thiếu đồ hoạ giải thích; transition mạnh tràn lan;
quên punch-in khiến cảnh đơn điệu.
