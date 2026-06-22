---
version: 1.0.0
name: premiere-style-presenter
description: |
  Công thức dựng Style B — Presenter Review / Hướng dẫn sử dụng, theo phong cách
  editor HUY DƯƠNG (107 project Premiere Pro). Dùng khi dựng video có MC/người
  nói trước máy SUỐT video: review sản phẩm có người dẫn, hướng dẫn sử dụng chi
  tiết, tutorial, showroom tour. Triggers: "dựng video review có người nói",
  "làm video hướng dẫn sử dụng", "video talking-head", "style B", "cắt theo lời
  nói". Phần thao tác chung → các skill premiere-* khâu.
allowed-tools: Bash, Read, Write, Edit, TodoWrite
---

# Style B — Presenter Review (editor HUY DƯƠNG)

Công thức editor HUY DƯƠNG, đo từ **107 project**. Style B **dựng quanh giọng
nói** — cắt theo câu nói, làm đẹp người dẫn, làm sạch tiếng.

## Dấu hiệu nhận Style B
Có người nói trước máy suốt video; review/hướng dẫn dài. Effect đặc trưng (đo
thật): Beauty Box 5.607 · Pop Motion 7.072 · Lens Blur 5.754 · Warp Stabilizer
1.093 — đều cao nhất trong 3 editor.

## Công thức dựng

1. **Setup** → `premiere-project-setup`.
2. **Rough cut** — đưa **toàn bộ take người nói lên V1** trước (xương sống).
   Lấy transcript bằng **faster-whisper `large-v3` ép `language=vi` với
   `word_timestamps=True`** (`transcribe_sequence` đã removed ở Premiere 25.4 và
   STT Premiere không hỗ trợ tiếng Việt). B-roll ghép V2 sau.
3. **Fine cut — cắt theo câu nói** — bỏ "à, ừm", khoảng lặng, câu hỏng, countdown
   "3-2-1", take reject; mỗi câu/ý một cut; định vị bằng **transcript anchor**
   (word-level), KHÔNG dùng RMS-only. Đầu clip: walk-back đến phụ âm + 20ms
   breath. Đuôi: walk-FORWARD qua phụ âm cuối + 120ms decay (tiếng Việt cần
   150-350ms cho -n, -ng, -m, -t, -c, -p). Quy trình đầy đủ:
   `MOGRT and Library/style-bible/QUY-TRINH-Cat-Tinh-Theo-Loi-Thoai.md`.
   → `premiere-cut-rhythm`.
4. **Làm đẹp người dẫn** — Beauty Box làm mịn da (chữ ký Style B); Camera Lens
   Blur / Light Leaks tạo "lớp không khí" cho talking-head. → `premiere-motion-effects`.
5. **Đồ hoạ** — Pop Motion bật text/lower-third có độ nảy; Drop Shadow cho nổi.
   → `premiere-graphics-mogrt`.
6. **Color** — ưu tiên tông da đẹp, đừng đẩy saturation làm da đỏ. → `premiere-color-grading`.
7. **Audio post — BẮT BUỘC** — chain làm sạch giọng: DeNoise → DeReverb →
   DeEsser → FFT Filter → Hard Limiter. Đây là dấu hiệu nhận diện Style B.
   → `premiere-audio-post`.
8. **Xuất** 16:9 + 9:16. → `premiere-export-delivery`.

## Đặc trưng cần giữ để "giống HUY DƯƠNG"
- Cắt bám lời nói — không một câu thừa, không khoảng lặng.
- Beauty Box trên mọi cảnh có mặt người dẫn.
- "Lớp không khí": Lens Blur, Light Leaks phủ nhẹ.
- Pop Motion cho text bật ra có độ nảy + Drop Shadow.
- Warp Stabilizer cho cảnh quay tay.

## Tránh
Bỏ qua audio post chain; để da người dẫn thô/đỏ; cắt rời rạc không bám lời;
text phẳng không Drop Shadow.

## Pain points thực tế (phỏng vấn HUY DƯƠNG 2026-05)

Khi dựng người dẫn, 3 pain ngốn thời gian nhất:

1. **Chỉnh sáng + vùng da MC — 8/10 video cần can thiệp** (HUY: "10 video thì
   được đầu 1-2 video ánh sáng đủ, đẹp, can thiệp ít hơn"). Pain lớn nhất, lặp
   mọi project. **✅ Dùng wrapper `apply_mc_look` (shipped v1.2.43)** — Lumetri
   Creative preset (Faded Film + Vibrance + Saturation) + Tint Balance giữ ấm
   da + per-MC-clip Camera Blur skin smoothing trong 1 ExtendScript atomic.
   ```
   apply_mc_look(
     adjustment_layer_id = "<adj layer nodeId>",
     mc_clip_ids = ["<MC clip 1>", "<MC clip 2>", ...],
     intensity = "normal",        # "subtle" | "normal" | "strong"
     preserve_warmth = true,       # đẩy Tint Balance -10 giữ ấm da
     skin_smoothing_intensity = 20 # Camera Blur Percent Blur
   )
   ```
   ⚠️ **Limitation:** HSL Secondary key range (hue/sat/lum picker) KHÔNG có
   API — editor vẫn phải pick skin hue range thủ công trong UI Lumetri trước
   khi gọi tool. Chi tiết grading pipeline → `premiere-color-grading`.
2. **Hiệu ứng ánh sáng/viền sản phẩm khi MC chỉ tay vào máy** (HUY: "1 video
   lặp nhiều lần thì với anh chắc là mấy dạng thêm hiệu ứng ánh sáng cho máy,
   viền máy, khi MC chỉ tay vào máy"). **✅ Dùng wrapper `apply_product_callout`
   (shipped v1.2.45)** — chi tiết signature + example xem
   `premiere-motion-effects` §"Combo Product Callout".
3. **Cảnh b-roll rung lắc — flow stabilize-or-freeze** (HUY: "tùy source...
   hỗ trợ tự động, còn không thì làm thủ công, nặng quá thì chọn 1 góc ổn,
   đưa về dạng ảnh r làm effect"). **✅ Dùng wrapper `stabilize_with_freeze_fallback`
   (shipped v1.2.47)** — binary switch `force_freeze` theo option (c): editor
   quyết bằng mắt (Premiere không expose API đo residual). Chi tiết signature
   + example xem `premiere-motion-effects` §"Combo Stabilize-or-Freeze".
