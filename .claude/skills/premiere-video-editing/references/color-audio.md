# Color Grading & Audio

---

# PHẦN 1 — COLOR GRADING

Lumetri Color là effect đứng top mọi project (1907 lần ĐỨC, 4188 lần HUY).
Quy trình grade chuẩn: **grade tổng trên adjustment layer → sửa cục bộ từng cảnh**.

## Quy trình

1. `add_adjustment_layer` phủ toàn bộ timeline (track trên cùng video).
2. Áp Lumetri lên adjustment layer: `apply_lumetri_creative` / `set_lumetri_creative`.
3. Grade theo thứ tự **Basic Correction → Creative → Curves → Vignette**.
4. Cảnh nào lệch sáng/màu so với phần còn lại → thêm Lumetri **riêng cho clip đó**
   để kéo về khớp (shot matching).

## Công thức Basic Correction (điểm xuất phát — tinh chỉnh theo footage)

| Tham số | Hướng | Ghi chú |
|---|---|---|
| White Balance — Temperature | trung tính, hơi ấm nhẹ | Sản phẩm nước/điện giải: tránh ngả vàng quá |
| Tint | bù về trung tính | Khử ám xanh/hồng của đèn showroom |
| Exposure | đưa khuôn mặt/sản phẩm về đủ sáng | |
| Contrast | +nhẹ | Tách chủ thể khỏi nền |
| Highlights | −nhẹ | Giữ chi tiết vùng sáng (vỏ sản phẩm bóng, kính) |
| Shadows | +nhẹ | Mở vùng tối, không bệt |
| Whites / Blacks | đặt điểm trắng/đen, không clip | Xem Lumetri Scope |
| Saturation | +5 đến +15 | Vừa phải — sản phẩm "sạch", không rực |

## Creative Look

- Dùng **Creative Look/LUT** để tạo tông nhận diện thương hiệu (sạch, hiện đại,
  hơi mát ở nền — ấm ở chủ thể). Áp `set_lumetri_creative` (look + intensity).
- Style A (showcase): tông gọn, độ tương phản khá, màu sản phẩm trung thực.
- Style B (presenter): ưu tiên tông da đẹp — đừng đẩy saturation làm da đỏ.
  Kết hợp Beauty Box cho da mịn (xem phần audio/effect).

## Mẹo

- Luôn kiểm tra bằng `apply_effect` Lumetri Scope hoặc mắt trên program monitor.
- Cảnh phông xanh sau khi Ultra Key: grade SAU khi key xong.
- Bản dọc 9:16 dùng lại y nguyên grade của bản ngang (adjustment layer copy theo
  `duplicate_sequence`).

---

# PHẦN 2 — AUDIO

## Style B — Audio post chain cho giọng nói (BẮT BUỘC)

Đây là chữ ký project HUY DUONG. Áp lên track thoại, theo đúng thứ tự
(`apply_audio_effect` cho từng effect):

| Bước | Effect | Mục đích | Lần dùng |
|---|---|---|---|
| 1 | **DeNoise** | Khử ồn nền (điều hoà, quạt, hiss) | 151 |
| 2 | **DeReverb** | Giảm vang phòng — giọng "gần" hơn | 213 |
| 3 | **DeEsser** | Bớt xì âm "s/x/sh" gắt | 146 |
| 4 | **FFT Filter** | Cắt tần số thừa (low rumble, hum) | 146 |
| 5 | **Hard Limiter** | Chặn đỉnh, chuẩn hoá mức to | 213 |

- Mục tiêu mức: thoại trung bình ~ −12 đến −6 dB, đỉnh không quá −3 dB.
- Áp cho cả track → dùng adjustment/track effect thay vì từng clip nếu MCP hỗ trợ,
  hoặc `batch_apply_effect` trên các clip thoại.

## BGM (cả hai style)

- Mức BGM khi có thoại: **−18 đến −22 dB**. Khi không có thoại (intro, b-roll
  thuần hình): có thể nâng lên −12 đến −15 dB.
- **Ducking:** dùng `add_audio_keyframes` hạ BGM mỗi khi có voice/SFX nhấn,
  nâng lại khi hết — làm thủ công bằng keyframe (project gốc làm kiểu này).
- BGM mẫu đã dùng: corporate track (`nikitakondrashev-corporate`,
  `paulyudin-breaking-news`) — tông doanh nghiệp, sạch, không lời.
- Crossfade đầu/cuối BGM: Exponential Fade / Custom Fade.

## SFX — thư viện đã phân loại sẵn (trong `SFX/`)

Đặt SFX đúng beat cut/transition. Các nhóm có sẵn:

| Nhóm | Dùng cho |
|---|---|
| **Pop-up** (`infographic-pop`, `bubble-pop`, `ui-pop-up`, `data-sfx`) | Text/đồ hoạ/số liệu bật ra |
| **Riser** | Tăng tension trước điểm chốt / reveal |
| **Bass Hit** | Nhấn mạnh điểm cut, chốt câu |
| **Bell / ding** (`ding-cartoon`, `toy-drums-and-bell-ding`) | Tick xác nhận, đánh dấu ý |
| **Daily** (`camera`, `doorbell`, `keyboard-typing`, `phone-calling`) | SFX tả thực theo hành động trong hình |
| **1 Note trailer** (`inspiring-trailer`, `cinematic piano hit`) | Mở đầu / chuyển chương kiểu trailer |
| **Transition SFX** (`glass-wipe`, `Swoosh Transition`, `whoosh`) | Đi kèm Impact transition |
| `clock-ticking`, `waves-breaking`, `water-pour` | SFX chủ đề (đếm giờ, nước) |

- Crossfade audio ở mọi điểm cắt thoại/BGM: `apply_audio_crossfade` (Constant Power).
- Cân toàn bộ mix cuối: thoại nổi rõ > BGM > SFX không lấn thoại.

## Thứ tự xử lý audio

1. Làm sạch thoại (Style B) → 2. Đặt BGM & ducking → 3. Rải SFX theo nhịp →
4. Crossfade mọi điểm cắt → 5. Nghe lại full, cân mix cuối → 6. Kiểm tra
loudness trước khi xuất.
