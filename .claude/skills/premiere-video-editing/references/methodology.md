# Phương pháp dựng — chi tiết theo phase

Đúc kết từ **411 project** Premiere Pro của 3 editor (ĐỨC 147 · HUY DƯƠNG 107 ·
PVH 155 — đã gồm cả `#recycle`). Số liệu trong ngoặc là tần suất thật trên
timeline. Đo lại bằng `MOGRT and Library/scripts/analyze-projects.mjs` →
`catalog/project-analysis.json`.

---

## 1. Phân loại video — chọn style trước khi chạm timeline

| Hỏi | → Style A | → Style B | → Style C |
|---|---|---|---|
| Có người nói trước máy suốt video? | | ✔ Presenter Review | |
| Chủ yếu là sản phẩm + đồ hoạ giải thích? | ✔ Showcase/Unboxing | | |
| Là TVC / branding / podcast / phỏng vấn chuyên gia? | | | ✔ TVC/Branding |
| Là hướng dẫn sử dụng / review dài có thoại? | | ✔ Style B | |
| Đồ hoạ động phức tạp, dựng sẵn ở After Effects? | | | ✔ Style C |

Khác biệt cốt lõi:
- **Style A (ĐỨC)** — dựng quanh **hình ảnh & đồ hoạ làm trong Premiere**
  (Mask/Shape/Text dày đặc), cắt dày theo nhịp.
- **Style B (HUY DƯƠNG)** — dựng quanh **giọng nói**: cắt theo câu nói, làm
  mịn da (Beauty Box), làm sạch tiếng, phủ "lớp không khí" (Lens Blur/Light Leak).
- **Style C (PVH)** — dựng quanh **motion graphics làm ở After Effects** + thư
  viện MOGRT; Premiere chủ yếu để ráp + grade nặng (Lumetri ≈90 lần/proj) +
  compositing (Ultra Key). Đồ hoạ *trong* `.prproj` thưa, nhưng tổng motion
  graphics nhiều (1139 file `.aep`).

---

## 2. Setup project

- 1 project = 1 video. Tạo bằng `create_project` (hoặc `open_project` nếu đã có).
- Tạo **bins** chuẩn để không loạn footage (dùng `create_bin`):
  `01_Footage`, `02_BGM`, `03_SFX`, `04_Graphics`, `05_Sequences`, `06_Exports`.
- Sequence chính: 1920×1080, 30fps (hoặc 29.97 nếu footage là 29.97), audio 48kHz stereo.
  Dùng `create_sequence` hoặc `create_sequence_from_preset`.
- Import: `import_folder` cho cả thư mục footage; `import_media` cho asset lẻ.
- Footage 4K nặng → cân nhắc proxy (`manage_proxies`); các project gốc đều có thư mục
  `Proxies/`.

→ Layout track & checklist đầy đủ: `presets-checklist.md`.

### Style C — đặc thù setup PVH

- PVH dựng đồ hoạ/typography **trước trong After Effects**, rồi đưa sang Premiere
  qua **Dynamic Link** hoặc xuất **MOGRT**. Giữ một bin riêng `00_AE_Comps` /
  `04_Graphics` cho comp AE và MOGRT.
- Thư viện MOGRT riêng của PVH: `PROJEC_PVH/PLUGIN PVH (Khong xoa)/Essential
  Typography` (callout, text box, lower-third) — import qua `import_mogrt`,
  **không sửa/xoá** thư mục gốc.
- Lưu ý effect dùng nhiều: Lumetri (≈90 lần/proj — grade rất kỹ), Ultra Key
  (compositing nền), Stroke FX / C-Push (Premiere Composer).

---

## 3. Dựng thô (rough cut)

Mục tiêu: có một mạch kể đúng kịch bản, chưa cần đẹp.

- Style A — sắp footage theo kịch bản đập hộp/explainer: tổng quan → cận cảnh →
  tính năng → demo → kết. Đưa lên V1 bằng `add_to_timeline` / `overwrite_clip`.
- Style B — đưa toàn bộ take người nói lên V1 trước, đó là "xương sống". B-roll
  ghép lên V2 sau. Dùng `transcribe_sequence` để có transcript → cắt theo lời nói
  chính xác.
- Style C — ráp mạch theo kịch bản TVC/branding; chừa sẵn ô trống cho comp AE /
  MOGRT (V3) sẽ thay vào sau. Cảnh podcast/phỏng vấn: dựng theo lời như Style B.
- `scene_edit_detection` giúp tự tách cảnh từ một file footage dài.
- Chừa V2/V3 trống cho b-roll, overlay, đồ hoạ.

---

## 4. Cắt tinh (fine cut) — nhịp là tất cả

Timeline thực tế có **500–1000 clip** → đây là kiểu dựng cắt dày, nhịp nhanh,
**không có khoảng chết**.

- Công cụ: `razor_timeline_at_time`, `split_clip`, `ripple_delete`, `trim_clip`.
- **Style B:** cắt theo câu nói — bỏ "à, ừm", khoảng lặng, câu hỏng. Mỗi câu/ý
  là một cut. Dùng transcript để định vị.
- **Style A:** cắt theo nhịp BGM/SFX — điểm cut rơi vào phách nhạc. Mỗi cảnh
  giữ vừa đủ để người xem nhận thông tin rồi cắt.
- **Style C:** cắt thưa hơn A/B — mỗi cảnh để đồ hoạ AE/MOGRT chạy hết animation
  rồi mới cắt; điểm nhấn nằm ở motion graphics chứ ở mật độ cut.
- Punch-in: cùng một take, nhân đôi clip (`duplicate_clip`) rồi `apply_transform`
  scale ~110–130% để tạo "góc máy thứ 2" giả, giấu điểm cut. Motion/Transform là
  effect đứng top **mọi** editor (ĐỨC 15.342 · HUY DƯƠNG 25.553 · PVH 22.216 lần).
- Sau khi khoá fine cut mới ráp transition & effect — đừng làm ngược.

---

## 5. Ráp transition

→ Catalog đầy đủ: `effects-catalog.md`. Nguyên tắc:

- **Cross Dissolve** là mặc định (ĐỨC 14.920 · HUY DƯƠNG 4.350 · PVH 4.336 lần)
  — chuyển mềm giữa hai cảnh cùng mạch, b-roll, cảnh sản phẩm. ĐỨC dùng dày nhất.
  `add_transition` / `batch_add_transitions`.
- **Premiere Composer Impacts** (C-Push, Wipe, Plateau Wipe, Panel Wipe) — chuyển
  đoạn/chương mạnh, có nhịp. Đi kèm SFX swoosh.
- **Dip to White** (HUY) — ngắt sang chủ đề mới.
- Audio luôn `apply_audio_crossfade` (Constant Power) ở điểm cắt để không "bụp".

---

## 6. Effect & motion graphics

Thứ tự ưu tiên (theo tần suất thật):

1. **Transform / Motion / Vector Motion** — reframe, punch-in, di chuyển b-roll,
   pan/zoom ảnh tĩnh. `apply_transform`.
2. **Mask + Shape** — che logo, làm vùng nhấn, cắt vùng, lồng đồ hoạ (Style A
   dùng cực nhiều: 2895 Mask, 1997 Shape).
3. **Gaussian Blur / Directional Blur** — nền mờ sau text, che thông tin nhạy cảm,
   blur chuyển cảnh. `apply_gaussian_blur`, `apply_directional_blur`.
4. **Ultra Key** — tách phông xanh (footage location-pin, glass-break, frame neon).
   `apply_ultra_key` + `set_ultra_key_settings`.
5. **Warp Stabilizer** — cảnh quay tay bị rung. `configure_warp_stabilizer`
   hoặc `stabilize_clip`. Render trước khi xuất.
6. **Track Matte Key** — text/hình lộ qua mặt nạ chuyển động.
7. **Premiere Composer Impacts/FX** — Glitch, Neon Wipe, Stroke FX, Flash, Wonder
   Glow… cho điểm nhấn nhịp. Dùng có chừng mực, đúng beat.
8. **Style B đặc thù:** Beauty Box (làm mịn da người nói — 5.607 lần trên 107
   project!), BCC Glow Alpha Edges cho viền đồ hoạ.
9. **Style C đặc thù:** đồ hoạ động dựng ở After Effects (1139 file `.aep`) đưa
   qua bằng Dynamic Link / MOGRT; Ultra Key (699 lần) để compositing nền;
   Stroke FX cho viền chạy. Lumetri grade rất kỹ — luôn trên adjustment layer.

Mẹo: hiệu ứng dùng lại nhiều cảnh → `copy_effects_between_clips` hoặc
`batch_apply_effect` thay vì làm từng clip.

---

## 7. Color grading

→ Công thức: `color-audio.md`. Tóm tắt: grade trên **adjustment layer** phủ
toàn timeline (Lumetri Basic Correction → Creative Look), rồi sửa cục bộ các
cảnh lệch sáng/màu. Lumetri là effect top (1907 ĐỨC, 4188 HUY).

---

## 8. Audio

→ Chi tiết: `color-audio.md`.

- **Style B (bắt buộc):** chain làm sạch giọng nói — DeNoise → DeReverb → DeEsser
  → FFT Filter → Hard Limiter. Đây là dấu hiệu nhận diện project HUY DUONG.
- **Style A:** không nhiều thoại → tập trung BGM + SFX. BGM ~ −18 đến −22 dB,
  hạ xuống khi có voice/điểm nhấn (`add_audio_keyframes`). SFX theo nhịp cut.
- **Style C:** TVC/branding → BGM + SFX như Style A; nhưng đoạn podcast / phỏng
  vấn chuyên gia có thoại → áp chain làm sạch giọng như Style B cho track thoại.

---

## 9. Đồ hoạ, intro/outro & xuất

- Intro/Outro lấy sẵn từ `TGDG SOURCE/` (INTRO.mp4, TGLT_OUTRO.mp4…). Không dựng lại.
- Text/lower-third: `add_text_overlay` hoặc `import_mogrt` (Motion Graphics Template).
- Khung overlay "Khung 9-16" áp cho bản dọc.
- Logo TGLT/TGDG góc khung suốt video.
- Xuất 16:9: `add_to_render_queue` → `get_render_queue_status`, hoặc `export_sequence`.

### Bản dọc 9:16 (luôn phải làm)

1. `duplicate_sequence` bản ngang → đổi tên hậu tố `_(Dọc)`.
2. `auto_reframe_sequence` đưa nội dung về 1080×1920, motion theo chủ thể.
3. Sửa tay: text/lower-third/đồ hoạ bị crop hoặc lệch → reposition bằng
   `apply_transform`. Áp khung overlay dọc.
4. Xuất riêng với hậu tố `_(Dọc)`.
