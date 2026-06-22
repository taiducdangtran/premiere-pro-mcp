---
version: 1.0.0
name: premiere-sound-design
description: |
  Sound design nâng cao trong Premiere Pro: loudness normalization (LUFS),
  multi-track mixing, layering SFX, stereo field, audio crossfade. Khác với
  premiere-audio-post (voice cleanup + BGM ducking), skill này xử lý MIX
  tổng và THIẾT KẾ âm thanh. Dùng khi: "normalize âm lượng", "cân LUFS",
  "mix audio", "stereo field", "layering SFX", "foley", "ambient sound",
  "Essential Sound", "master audio", "cân âm lượng xuất bản".
  Hub: premiere-video-editing.
allowed-tools: Bash, Read, Write, Edit, TodoWrite
---

# premiere-sound-design — Sound Design & Audio Mix

## LUFS Target per Platform

| Platform | Target LUFS | Peak dBTP |
|---|---|---|
| YouTube | -14 LUFS | -1 dBTP |
| TikTok | -14 LUFS | -1 dBTP |
| Facebook | -14 LUFS | -1 dBTP |
| Instagram | -14 LUFS | -1 dBTP |
| TV / Broadcast | -23 LUFS | -3 dBTP |
| Podcast | -16 LUFS | -1 dBTP |

**Quy tắc TGLT:** Mix target **-14 LUFS** cho mọi output digital. TV/broadcast thì submit riêng.

---

## 1. Normalize Loudness — Batch Toàn Sequence

```
headless_normalize_loudness(
  sequenceName="Main Sequence",
  targetLUFS=-14.0,
  truePeakLimit=-1.0
)
```

Chạy **sau cùng**, sau khi đã mix xong tất cả track. Normalize sẽ adjust master gain.

---

## 2. Multi-Track Mix Level

**Cấu trúc track TGLT chuẩn:**

| Track | Vai trò | Level mục tiêu |
|---|---|---|
| A1 | Dialogue / VO chính | 0 dB (reference) |
| A2 | BGM nhạc nền | -18 đến -12 dB (dưới dialogue 6-12 dB) |
| A3 | SFX accent | -10 đến -6 dB |
| A4 | Ambient / Room tone | -24 đến -18 dB |

```
# Đặt level cho từng track
adjust_audio_levels(sequenceName, trackIndex=1, level=0.0)    # Dialogue
adjust_audio_levels(sequenceName, trackIndex=2, level=-15.0)  # BGM
adjust_audio_levels(sequenceName, trackIndex=3, level=-8.0)   # SFX
adjust_audio_levels(sequenceName, trackIndex=4, level=-20.0)  # Ambient
```

---

## 3. Pan — Stereo Field

```
set_clip_pan(sequenceName, clipName,
  pan=0.0     # -1.0 = full left, 0 = center, 1.0 = full right
)
```

**Pattern SFX có không gian:**
- Tiếng bước chân trái → `pan=-0.4`
- Tiếng bước chân phải → `pan=0.4`
- Tiếng chuông xa → `pan=0.6`, level thấp hơn `-6 dB`
- Dialogue: luôn center `pan=0`

---

## 4. Layering SFX

Xây dựng "bức tranh âm thanh" từ nhiều lớp:

```
# Impact hit = 3 lớp
add_to_timeline(sequenceName, "impact_low.wav", trackIndex=3, startTime=t)    # punch nặng
add_to_timeline(sequenceName, "impact_mid.wav", trackIndex=3, startTime=t+0.02) # snap
add_to_timeline(sequenceName, "impact_whoosh.wav", trackIndex=3, startTime=t-0.1) # wind-up

# Ambient = room tone + subtle noise
add_to_timeline(sequenceName, "room_tone.wav", trackIndex=4, startTime=0)
add_to_timeline(sequenceName, "ambient_hum.wav", trackIndex=4, startTime=0)
set_clip_volume(sequenceName, "ambient_hum.wav", volume=-6.0)  # thấp hơn room tone
```

---

## 5. Keyframe Volume (automation)

```
# BGM fade out cuối video
add_audio_keyframes(
  sequenceName, clipName="bgm.mp3",
  keyframes=[
    {"time": 45.0, "value": -15.0},   # bắt đầu fade
    {"time": 50.0, "value": -60.0}    # silence
  ]
)

# SFX accent tại timestamp cụ thể
set_audio_levels_keyframes(
  sequenceName, clipName="sfx_pop.wav",
  keyframes=[
    {"time": 0.0,  "value": -inf},
    {"time": 0.05, "value": -3.0},
    {"time": 0.3,  "value": -inf}
  ]
)
```

---

## 6. Audio Crossfade

```
apply_audio_crossfade(
  sequenceName,
  clip1Name="dialogue_part1.mp4",
  clip2Name="dialogue_part2.mp4",
  duration=0.05,           # 50ms — đủ để tránh click, không nghe thấy fade
  type="ConstantPower"     # "ConstantPower" | "ConstantGain" | "Exponential"
)
```

| Type | Khi dùng |
|---|---|
| ConstantPower | Crossfade âm nhạc — mượt nhất |
| ConstantGain | Dialogue cut — linear, tự nhiên hơn |
| Exponential | Dramatic fade — cong mạnh |

---

## 7. Workflow: Master Mix Trước Export

```
# B1: Mix từng track về level chuẩn
adjust_audio_levels("Main Sequence", trackIndex=1, level=0.0)   # Dialogue ref
adjust_audio_levels("Main Sequence", trackIndex=2, level=-15.0) # BGM
adjust_audio_levels("Main Sequence", trackIndex=3, level=-8.0)  # SFX

# B2: Crossfade tất cả điểm cut dialogue
# (thường đã làm trong premiere-audio-post)

# B3: Keyframe BGM fade out cuối
add_audio_keyframes("Main Sequence", "bgm_track",
  keyframes=[{"time": end-5, "value": -15}, {"time": end, "value": -60}])

# B4: Normalize toàn sequence về -14 LUFS
headless_normalize_loudness("Main Sequence", targetLUFS=-14.0, truePeakLimit=-1.0)

# B5: Preview và verify (tai nghe)
play_timeline("Main Sequence")
```

## Lưu ý

- Normalize là bước cuối cùng — làm trước thì khi thêm clip sau bị lệch lại.
- Đừng push BGM quá -10 dB khi có dialogue — não người ưu tiên nghe tiếng người, BGM át = khó chịu.
- Ambient sound quan trọng hơn người nghĩ: thiếu room tone → video nghe "chết", không có không gian.
