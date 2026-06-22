---
version: 1.0.0
name: premiere-speed-ramp
description: |
  Speed ramp, slow motion và time remapping trong Premiere Pro. Dùng khi:
  "làm slow motion", "speed ramp", "đổi tốc độ clip", "time remapping",
  "freeze frame", "đoạn chậm lại", "chạy nhanh hồi ký", "reverse clip",
  "đảo ngược clip", "optical flow", "clip giật khung". Một phần thư viện
  dựng video TGLT (hub: premiere-video-editing).
allowed-tools: Bash, Read, Write, Edit, TodoWrite
---

# premiere-speed-ramp — Speed & Time Remapping

## Chọn kỹ thuật

| Mục tiêu | Kỹ thuật | Tool |
|---|---|---|
| Đổi tốc độ cố định toàn clip | Speed change | `set_clip_speed_qe` |
| Speed ramp (nhanh→chậm→nhanh) | Time remapping + keyframe | `speed_change` mode=timemap |
| Chuyển động mượt giả slow-mo | Optical Flow | `set_time_interpolation` |
| Đóng băng 1 frame | Freeze frame | `freeze_frame` |
| Chạy ngược clip | Reverse | `reverse_clip` |

---

## 1. Speed Change cố định

```
set_clip_speed_qe(
  sequenceName, clipName,
  speed=50,              # % — 50 = slow-mo ×2, 200 = nhanh ×2
  ripple=True,           # True = dịch các clip sau; False = giữ nguyên
  maintainAudioPitch=True
)
```

**Giá trị TGLT hay dùng:**
- `25` — slow-mo ×4 (hero shot, dramatic reveal)
- `50` — slow-mo ×2 (transition vào cảnh, reaction shot)
- `200–400` — time-lapse giả (setup shot, crowd, b-roll)

---

## 2. Speed Ramp — Keyframe tốc độ

```
speed_change(
  sequenceName, clipName,
  mode="timemap",
  keyframes=[
    {"time": 0.0,  "speed": 100},
    {"time": 1.5,  "speed": 20},
    {"time": 3.0,  "speed": 20},
    {"time": 3.5,  "speed": 100}
  ]
)
```

**Pattern TGLT:**

| Pattern | Dùng khi | Speed |
|---|---|---|
| Hero reveal | Bình thường → chậm dừng | 100 → 20 |
| Action ramp | Chậm → nhanh đột ngột | 20 → 200 |
| Sandwich | Nhanh → chậm → nhanh | 200 → 20 → 200 |
| Climax freeze | Chậm dần → đóng băng | 100 → 10 → freeze |

---

## 3. Frame Interpolation

```
set_time_interpolation(sequenceName, clipName, method="OpticalFlow")
# "FrameSampling" | "FrameBlending" | "OpticalFlow"
```

| Method | Chất lượng | Khi dùng |
|---|---|---|
| FrameSampling | Thấp — giật | Preview khi dựng thô |
| FrameBlending | Trung — hơi mờ | Deadline gấp |
| OpticalFlow | Cao — AI tạo frame mới | Chỉ bật khi export |

---

## 4. Freeze Frame

```
freeze_frame(sequenceName, clipName, time=2.5, duration=1.0)
```

## 5. Reverse Clip

```
reverse_clip(sequenceName, clipName)
```

---

## 6. Workflow: Slow-mo Hero Shot

```
clip = get_clip_at_position(sequenceName, trackIndex=1, time=5.0)

speed_change(sequenceName, clip.name, mode="timemap", keyframes=[
  {"time": 0.0, "speed": 100},
  {"time": 2.0, "speed": 25},
  {"time": 5.0, "speed": 25},
  {"time": 5.5, "speed": 100}
])

set_time_interpolation(sequenceName, clip.name, method="OpticalFlow")
```

## Lưu ý

- Clip 24fps làm ×4 cần nguồn 96fps+ để mượt nếu không dùng Optical Flow.
- Optical Flow kém với footage grain cao hoặc nhiều layer chuyển động chồng nhau.
- Audio cũng stretch theo — tắt track audio trước nếu không cần.
