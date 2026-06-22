---
version: 1.0.0
name: premiere-style-showcase
description: |
  Công thức dựng Style A — Showcase / Unboxing / Explainer / TVC sản phẩm, theo
  phong cách editor ĐỨC (147 project Premiere Pro). Dùng khi dựng: đập hộp, giải
  thích công nghệ/tính năng, trưng bày sản phẩm, TVC ngắn, before & after, so
  sánh model — video xoay quanh HÌNH ẢNH + đồ hoạ làm trong Premiere, không có
  người dẫn nói suốt. Triggers: "dựng video đập hộp", "làm explainer", "TVC sản
  phẩm", "video showcase", "style A". Phần thao tác chung → các skill premiere-* khâu.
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

1. **Setup** → `premiere-project-setup`. Sequence 1920×1080/30fps.
2. **Rough cut** — sắp footage theo kịch bản: tổng quan → cận cảnh → tính năng →
   demo → kết. Đưa lên V1. Chừa V2 (b-roll), V3 (đồ hoạ).
3. **Fine cut** — cắt theo **nhịp BGM/SFX**, điểm cut rơi vào phách. Mỗi cảnh giữ
   vừa đủ truyền tin rồi cắt. Punch-in giả (Transform 110–130%). → `premiere-cut-rhythm`.
4. **Transition** — Cross Dissolve mặc định; Impact (Copy Machine, Pull, Glitch,
   Neon Wipe) ở ranh giới chương + SFX swoosh. → `premiere-transitions`.
5. **Đồ hoạ là linh hồn Style A** — Mask che/nhấn, Shape làm khung, Text giải
   thích, Graphic Group. Dày đặc, đúng beat. → `premiere-graphics-mogrt`, `premiere-motion-effects`.
6. **Color** — Lumetri trên adjustment layer, tông sản phẩm trung thực, sạch. → `premiere-color-grading`.
7. **Audio** — ít thoại → BGM −18…−22dB + SFX theo nhịp cut. → `premiere-audio-post`.
8. **Xuất** 16:9 + 9:16. → `premiere-export-delivery`.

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
   b-roll/cảnh hiệu ứng thì lâu hơn nữa em"). **✅ Dùng wrapper
   `build_rough_cut_from_script` (shipped v1.2.47)** — auto pair marker kịch
   bản với clip trong bin theo thứ tự, `auto_duration=true` (next-marker gap,
   matches VO sentence pacing). Chi tiết signature + side effect → `premiere-cut-rhythm`
   §"Rough cut từ bin b-roll".
2. **Chèn text + SFX — lặp lại nhiều nhất** (ĐỨC: "Chắc là khâu chèn text với
   sfx đó Tài. Chèn text thì lặp lại khá nhiều"). **✅ Dùng wrapper
   `add_text_with_sfx` (shipped v1.2.43)** — MOGRT-based (Adobe gỡ Title
   Designer API): `seq.importMGT` đặt title MOGRT + write text slot + optional
   import + place SFX trên audio track trong 1 ExtendScript atomic.
   ```
   add_text_with_sfx(
     text = "Tiết kiệm 30% điện",
     mogrt_path = "/path/to/PopText.mogrt",   # từ premiere-asset-library
     start_seconds = 12.5,
     video_track = 2,
     text_slot = "Source Text",                # default; tuỳ MOGRT
     sfx_path = "/path/to/whoosh-pop.wav",     # optional
     audio_track = 2
   )
   ```
   Reveal animation baked vào MOGRT chọn (Pop / Fade / Slide). SFX library →
   `premiere-asset-library` (`--category sfx --tag premiere-composer`).
3. **Cắt chuyển cảnh khớp beat nhạc — lâu hơn nhưng đáng** (ĐỨC: "Mấy video
   nào mà anh cắt chuyển cảnh cho khớp với beat nhạc luôn thì sẽ lâu hơn chút,
   bù lại thì video coi sẽ có nhịp độ hơn, đỡ đều đều"). **✅ Đầy đủ 2 wrapper:**
   `add_markers_from_beat_list` (v1.2.46) đặt marker từ beat-detection ngoài
   + `cut_to_markers` (v1.2.43) razor đồng loạt. Chi tiết workflow → `premiere-cut-rhythm`
   §"Cut-to-beat workflow".

### Bonus: punch-in whip-zoom cho cảnh tem hãng / cổng kết nối

**✅ Dùng wrapper `apply_punch_in_with_blur` (shipped v1.2.45)** — Transform
Scale W/H keyframed from→to với motion-blur shutter, ease-out bezier mặc định.
Style A unboxing đặc trưng.
```
apply_punch_in_with_blur(
  node_id = "<clip nodeId>",
  start_seconds = 2.3,
  duration_seconds = 0.2,     # 0.2s = whip-zoom snap; 0.5s = slower push-in
  from_scale = 100, to_scale = 130,
  anchor_x = 0.5, anchor_y = 0.5,
  shutter_angle = 180,         # filmic blur; 0 = no blur
  ease = "bezier"
)
```
