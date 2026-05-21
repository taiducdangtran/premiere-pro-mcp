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

## Pain points thực tế (phỏng vấn ĐỨC 2026-05)

3 pain ngốn thời gian nhất khi dựng Style A:

1. **Dựng khung sườn (rough cut) — mất thời gian NHẤT** (ĐỨC: "Khâu dựng khung
   sườn clip (dựng thô) đó Tài. Tuỳ theo yêu cầu kịch bản cần chèn nhiều cảnh
   b-roll/cảnh hiệu ứng thì lâu hơn nữa em"). Pain xuất phát từ việc lội qua
   bin b-roll và xếp đúng thứ tự kịch bản. Wrapper cần: `build_rough_cut_from_script`
   — đọc marker kịch bản trên A1 → đệm b-roll từ bin theo thứ tự → trả về
   sequence khung sườn. Bookmark ở `docs/plans/editor-feedback-2026-05.md`.
2. **Chèn text + SFX — lặp lại nhiều nhất** (ĐỨC: "Chắc là khâu chèn text với
   sfx đó Tài. Chèn text thì lặp lại khá nhiều"). Mỗi text reveal cần 1 SFX
   pop đi kèm — hiện đang gọi `add_text_overlay` + `apply_audio_effect` tách
   rời. Wrapper cần: `add_text_with_sfx(text, start, duration, sfx_id)` — gói
   1 lệnh, auto-duration theo độ dài text + reveal animation chuẩn Style A.
   Chi tiết SFX library → `tglt-asset-library`.
3. **Cắt chuyển cảnh khớp beat nhạc — lâu hơn nhưng đáng** (ĐỨC: "Mấy video
   nào mà anh cắt chuyển cảnh cho khớp với beat nhạc luôn thì sẽ lâu hơn chút,
   bù lại thì video coi sẽ có nhịp độ hơn, đỡ đều đều"). ĐỨC chấp nhận trade-off
   thời gian vì nhịp độ. Quy trình hiện tại: đánh marker tay tại beat → razor.
   Wrapper cần: `cut_to_markers(marker_type)` — razor all tracks tại mọi
   marker loại chỉ định. Chi tiết → `tglt-cut-rhythm` cut-to-beat workflow.
