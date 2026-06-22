# Preset & Checklist — Template tái sử dụng cho dự án mới

Phần này thay cho file `.prproj` template: dựng lại layout chuẩn trong vài bước
bằng Premiere Pro MCP, cho cả project ngang lẫn dọc.

---

## 1. Preset Sequence

### Bản ngang 16:9 (sequence chính)
- Frame: **1920 × 1080**
- Frame rate: **30 fps** (hoặc **29.97** nếu footage gốc là 29.97 — phải khớp)
- Pixel Aspect Ratio: Square Pixels (1.0)
- Fields: No Fields (Progressive)
- Audio: **48000 Hz**, Stereo
- Tạo: `create_sequence` (hoặc `create_sequence_from_preset`).

### Bản dọc 9:16
- Frame: **1080 × 1920**, các thông số khác giữ nguyên.
- Không dựng từ đầu — `duplicate_sequence` bản ngang → `auto_reframe_sequence`.

---

## 2. Layout Bin (Project panel)

Tạo bằng `create_bin`:

```
01_Footage      — clip quay gốc (+ Proxies nếu footage 4K nặng)
02_BGM          — nhạc nền
03_SFX          — hiệu ứng âm thanh (Pop-up / Riser / Bass Hit / Daily / Transition)
04_Graphics     — logo, MOGRT, text, ảnh, overlay
05_Sequences    — sequence ngang, sequence dọc
06_Exports      — (tham chiếu) file đã render
```

---

## 3. Layout Timeline chuẩn

Track gán vai trò cố định để mọi project nhất quán:

| Track | Vai trò |
|---|---|
| **V5** | Overlay (Light Leak / Film Burn — blend Screen), khung 9-16 |
| **V4** | Adjustment Layer — Lumetri color grading tổng |
| **V3** | Text / Lower-third / MOGRT / đồ hoạ giải thích |
| **V2** | B-roll, cảnh chèn, picture-in-picture, Impact graphics |
| **V1** | Mạch chính — footage chính / người nói (Style B) |
| **A1** | Thoại / tiếng hiện trường (Style B: áp audio post chain) |
| **A2** | BGM (−18…−22 dB, ducking bằng keyframe) |
| **A3** | SFX |
| **A4** | SFX phụ / transition swoosh |

Tạo track: `add_tracks` / `add_track`. Đặt tên: `rename_track`.

---

## 4. Asset có sẵn — import từ `TGDG SOURCE/` (đừng dựng lại)

| Asset | File | Dùng cho |
|---|---|---|
| Intro | `INTRO.mp4` / các bản `INTRO_S1/S2` | Mở đầu video |
| Outro | `TGLT_OUTRO.mp4`, `TGDG_NEW OUTTRO`, `Fuji Smart OUTTRO.mp4` | Kết video (CTA, logo) |
| Khung dọc | `TGLT Khung 9-16.mp4`, `TGDG Khung 9-16.mp4` | Overlay viền cho bản 9:16 |
| Light Leak | `Professional Light Leaks Pack…mp4` | Overlay rò sáng (blend Screen) |
| Film Burn | `Film Burn Transitions 50 Pack…mp4` | Overlay/transition cháy phim |
| Logo | `Logo-The-Gioi-Loc-Tong-chuan-scaled.png`, favicon vuông | Logo góc khung suốt video |
| Mascot | thư mục `MASCOT_ĐÃ CHỈNH` | Nhân vật minh hoạ |

Import: `import_media` từng file hoặc `import_folder` cả thư mục. Effect/preset
Premiere Composer nằm trong thư mục `Premiere Composer Files/` của mỗi project.

---

## 5. Preset effect tái dùng (xem `effects-catalog.md` để biết tham số)

| Tên preset | Gồm | Áp khi |
|---|---|---|
| **Punch-in giả** | Duplicate clip + Transform scale 110–130% | Giấu cut trong cùng 1 take |
| **B-roll bo góc** | Rounded Crop FX + Drop Shadow + Transform | Chèn b-roll/ảnh kiểu PiP |
| **Text reveal** | Text Animator / Pop Motion + Drop Shadow + SFX Pop-up | Hiện số liệu, lower-third |
| **Chuyển chương** | Impact Wipe/C-Push + SFX swoosh + Dip to White | Ranh giới đoạn lớn |
| **Nhấn công nghệ** | Glitch 2.0 + Flash + SFX Bass Hit | Câu chốt, nhấn IoT/điện giải |
| **Overlay không khí** | Light Leak/Film Burn track trên + blend Screen + Opacity 30–60% | Phủ toàn cảnh cho ấm khung |
| **Grade tổng** | Adjustment Layer + Lumetri (Basic → Creative) | Phủ toàn timeline |
| **Voice clean** (Style B) | DeNoise→DeReverb→DeEsser→FFT→Hard Limiter | Track thoại A1 |

---

## 6. Checklist dựng project mới

### Setup
- [ ] Tạo/mở project, đặt tên `<STT>. <Tên> [SOF-xxxx]`
- [ ] Tạo 6 bin chuẩn
- [ ] `import_folder` footage; import asset từ `TGDG SOURCE/`
- [ ] Tạo sequence ngang 1920×1080 / 30fps / 48kHz
- [ ] Tạo track theo layout V1–V5 / A1–A4, đặt tên track
- [ ] Xác định **Style A hay B**

### Dựng
- [ ] Rough cut V1 theo kịch bản (Style B: `transcribe_sequence` trước)
- [ ] Fine cut — cắt sạch khoảng chết, theo nhịp nói/nhạc
- [ ] B-roll lên V2; text/đồ hoạ lên V3
- [ ] Transition: Cross Dissolve mặc định; Impact ở ranh giới chương
- [ ] Effect & motion: Transform punch-in, Ultra Key, Warp Stabilizer khi cần
- [ ] Intro (đầu) + Outro (cuối) + logo góc khung

### Hoàn thiện
- [ ] Adjustment Layer V4 + Lumetri grade tổng → shot matching cảnh lệch
- [ ] Audio: voice clean (Style B), BGM −18…−22dB + ducking, SFX theo nhịp
- [ ] Crossfade audio mọi điểm cắt
- [ ] Nghe + xem full 1 lượt, sửa lỗi
- [ ] `save_project`

### Xuất
- [ ] Render preview, kiểm tra Warp Stabilizer đã phân tích xong
- [ ] Xuất bản ngang 16:9 — `add_to_render_queue` / `export_sequence`
- [ ] `duplicate_sequence` → `auto_reframe_sequence` tạo bản dọc 9:16
- [ ] Sửa tay text/đồ hoạ lệch trên bản dọc; áp khung 9-16
- [ ] Xuất bản dọc, file hậu tố `_(Dọc)`
- [ ] `save_project` lần cuối

---

## 7. Lệnh MCP hay dùng (tra nhanh)

| Việc | Tool |
|---|---|
| Kiểm tra kết nối | `ping` |
| Toàn cảnh project / sequence | `get_full_project_overview`, `get_full_sequence_info` |
| Tạo / mở project | `create_project`, `open_project` |
| Tạo sequence | `create_sequence`, `create_sequence_from_preset` |
| Import | `import_media`, `import_folder` |
| Đưa lên timeline | `add_to_timeline`, `three_point_edit`, `overwrite_clip` |
| Cắt | `razor_timeline_at_time`, `split_clip`, `ripple_delete`, `trim_clip` |
| Transition | `add_transition`, `batch_add_transitions`, `apply_audio_crossfade` |
| Effect | `apply_effect`, `apply_effect_with_properties`, `batch_apply_effect` |
| Transform / keyframe | `apply_transform`, `add_keyframe`, `set_keyframe_interpolation` |
| Color | `apply_lumetri_creative`, `set_lumetri_creative`, `add_adjustment_layer` |
| Key phông xanh | `apply_ultra_key`, `set_ultra_key_settings` |
| Ổn định | `configure_warp_stabilizer`, `stabilize_clip` |
| Audio | `adjust_audio_levels`, `apply_audio_effect`, `add_audio_keyframes` |
| Text / đồ hoạ | `add_text_overlay`, `import_mogrt` |
| Bản dọc | `duplicate_sequence`, `auto_reframe_sequence` |
| Xuất | `add_to_render_queue`, `export_sequence`, `get_render_queue_status` |
| Lưu | `save_project`, `save_project_as` |
