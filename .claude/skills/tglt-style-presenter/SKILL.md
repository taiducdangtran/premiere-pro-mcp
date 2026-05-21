---
version: 1.0.0
name: tglt-style-presenter
description: |
  Công thức dựng Style B — Presenter Review / Hướng dẫn sử dụng, theo phong cách
  editor HUY DƯƠNG (107 project Premiere Pro). Dùng khi dựng video có MC/người
  nói trước máy SUỐT video: review sản phẩm có người dẫn, hướng dẫn sử dụng chi
  tiết, tutorial, showroom tour. Triggers: "dựng video review có người nói",
  "làm video hướng dẫn sử dụng", "video talking-head", "style B", "cắt theo lời
  nói". Phần thao tác chung → các skill tglt-* khâu.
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

1. **Setup** → `tglt-project-setup`.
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
   → `tglt-cut-rhythm`.
4. **Làm đẹp người dẫn** — Beauty Box làm mịn da (chữ ký Style B); Camera Lens
   Blur / Light Leaks tạo "lớp không khí" cho talking-head. → `tglt-motion-effects`.
5. **Đồ hoạ** — Pop Motion bật text/lower-third có độ nảy; Drop Shadow cho nổi.
   → `tglt-graphics-mogrt`.
6. **Color** — ưu tiên tông da đẹp, đừng đẩy saturation làm da đỏ. → `tglt-color-grading`.
7. **Audio post — BẮT BUỘC** — chain làm sạch giọng: DeNoise → DeReverb →
   DeEsser → FFT Filter → Hard Limiter. Đây là dấu hiệu nhận diện Style B.
   → `tglt-audio-post`.
8. **Xuất** 16:9 + 9:16. → `tglt-export-delivery`.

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
   được đầu 1-2 video ánh sáng đủ, đẹp, can thiệp ít hơn"). Đây là pain lớn
   nhất, lặp lại mọi project. Quy trình MC look: Lumetri Basic Correction (đưa
   da về đủ sáng) → Lumetri HSL Secondary giới hạn vùng skin → `apply_skin_tone_smoothing`
   → Beauty Box. Chi tiết → `tglt-color-grading` section MC skin pipeline.
2. **Hiệu ứng ánh sáng/viền sản phẩm khi MC chỉ tay vào máy** (HUY: "1 video
   lặp nhiều lần thì với anh chắc là mấy dạng thêm hiệu ứng ánh sáng cho máy,
   viền máy, khi MC chỉ tay vào máy"). Combo: `apply_alpha_glow` viền sản phẩm
   + `apply_magnify` highlight vùng MC chỉ + animate in/out. Bookmark wrapper
   `apply_product_callout` ở `docs/plans/editor-feedback-2026-05.md`.
3. **Cảnh b-roll rung lắc — flow stabilize-or-freeze** (HUY: "tùy source...
   hỗ trợ tự động, còn không thì làm thủ công, nặng quá thì chọn 1 góc ổn,
   đưa về dạng ảnh r làm effect"). Quy trình:
   - Trước hết thử `configure_warp_stabilizer` / `stabilize_clip`.
   - Nếu residual motion vẫn cao hoặc warp gây wobble nặng → `freeze_frame`
     tại 1 frame ổn → áp `apply_transform` + keyframe Scale/Position kiểu
     Ken Burns để vẫn có cảm giác chuyển động.
   - Bookmark wrapper `stabilize_with_freeze_fallback` ở plan editor-feedback.
