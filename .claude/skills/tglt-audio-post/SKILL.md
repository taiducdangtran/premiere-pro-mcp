---
version: 1.0.0
name: tglt-audio-post
description: |
  Khâu 7 — Xử lý âm thanh theo phong cách TGLT: chain làm sạch giọng nói
  (DeNoise→DeReverb→DeEsser→FFT→Hard Limiter), cân BGM + ducking bằng keyframe,
  rải SFX theo nhịp, crossfade. Dùng khi: "xử lý audio", "làm sạch tiếng",
  "khử ồn", "cân BGM", "ducking nhạc nền", "rải SFX", "mix âm thanh",
  "audio post". Một phần thư viện dựng video TGLT (hub: tglt-video-editing).
allowed-tools: Bash, Read, Write, Edit, TodoWrite
---

# Khâu 7 — Audio

Liệt kê trước: `list_available_audio_effects`.

## Chain làm sạch giọng nói — BẮT BUỘC cho video có thoại (Style B, podcast Style C)

Áp lên track thoại A1, đúng thứ tự (`apply_audio_effect` từng effect):

| Bước | Effect | Mục đích |
|---|---|---|
| 1 | **DeNoise** | Khử ồn nền (điều hoà, quạt, hiss) |
| 2 | **DeReverb** | Giảm vang phòng — giọng "gần" hơn |
| 3 | **DeEsser** | Bớt xì âm "s/x/sh" gắt |
| 4 | **FFT Filter** | Cắt tần số thừa (low rumble, hum) |
| 5 | **Hard Limiter** | Chặn đỉnh, chuẩn hoá mức |

Mức thoại: trung bình −12…−6 dB, đỉnh không quá −3 dB. Áp cả track →
`batch_apply_effect` trên các clip thoại.

## BGM (mọi style)
- Mức khi có thoại: **−18…−22 dB**. Khi không thoại (intro, b-roll): −12…−15 dB.
- **Ducking** — `add_audio_keyframes` hạ BGM mỗi khi có voice/SFX nhấn, nâng lại
  khi hết (làm thủ công bằng keyframe).
- BGM tông doanh nghiệp, sạch, không lời. Crossfade đầu/cuối: Exponential/Custom Fade.

## SFX — đặt đúng beat điểm cut/transition
Nhóm có sẵn (tra `tglt-asset-library`): Pop-up (text/số liệu bật ra) · Riser
(trước reveal) · Bass Hit/Sub Drop (nhấn cut) · Bell (tick xác nhận) · Whoosh
(kèm Impact transition) · Glitch · Daily (camera/doorbell/keyboard tả thực).

## Thứ tự xử lý
1. Làm sạch thoại → 2. Đặt BGM & ducking → 3. Rải SFX theo nhịp →
4. `apply_audio_crossfade` mọi điểm cắt → 5. Nghe full, cân mix:
**thoại nổi rõ > BGM > SFX không lấn thoại** → 6. Kiểm tra loudness trước xuất.

## Theo style
- **A / C** — ít thoại → tập trung BGM + SFX nhịp. C có podcast/phỏng vấn thì
  áp chain làm sạch cho đoạn đó.
- **B** — chain làm sạch giọng là **dấu hiệu nhận diện** — không được bỏ.
