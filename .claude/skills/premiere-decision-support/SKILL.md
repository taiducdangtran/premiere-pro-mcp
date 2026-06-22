---
version: 1.0.0
name: premiere-decision-support
description: |
  Skill THAM CHIẾU — tập hợp threshold matrix + decision tree cho mọi
  tool dựng video TGLT: Warp Stabilizer smoothness theo độ rung, Lumetri
  Basic Correction baseline theo loại footage, audio ducking dB target,
  Optical Flow vs Frame Blend vs Frame Sampling, proxy yes/no, cut
  rhythm BGM vs voice, LUFS target per platform, denoise intensity.
  Dùng khi: Claude cần quyết định param cụ thể mà skill khâu không
  embed sẵn, hoặc khi user hỏi "nên set bao nhiêu", "threshold gì",
  "khi nào dùng cái nào". KHÔNG có recipe đầy đủ — chỉ giá trị tham
  chiếu. Skill khâu chính có recipe + workflow.
allowed-tools: Bash, Read
---

# TGLT — Decision support reference

Skill này KHÔNG có workflow. Chỉ là **bảng tra threshold** mà các skill
khâu có thể link tới khi cần giá trị baseline.

## 1. Warp Stabilizer

| Footage | Smoothness | Method | Framing | RS Ripple |
|---|---|---|---|---|
| Gimbal Pro (RS3, Ronin) | 20-30 | Subspace Warp | Auto-scale | None |
| Gimbal nhẹ (OM, smartphone) | 40-50 | Subspace Warp | Auto-scale | Automatic |
| Handheld giữ cẩn thận | 50-60 | Position, Scale, Rotation | Crop | Automatic |
| Handheld walk-and-talk | 60-70 | Subspace Warp | Auto-scale | Enhanced |
| Drone (gió/whip pan) | 60-80 | Position, Scale, Rotation | Auto-scale | Enhanced |
| Run-and-gun action | 80 | Position, Scale, Rotation | Auto-scale | Enhanced |

Chi tiết → [premiere-stabilization-qc](../premiere-stabilization-qc/SKILL.md).

## 2. Lumetri Basic Correction — baseline starting point

| Footage | Exp | Contr | Highlight | Shadow | Whites | Blacks | Sat |
|---|---|---|---|---|---|---|---|
| Sony A7S Rec.709 native | 0 | +5 | -10 | +10 | +5 | 0 | +10 |
| Sony S-Log3 (sau LUT) | 0 | +10 | -5 | +5 | +5 | 0 | +5 |
| iPhone 4K HDR | -0.2 | -5 | -15 | +15 | 0 | +5 | -10 |
| iPhone 4K Standard | 0 | 0 | -10 | +10 | 0 | 0 | -5 |
| Canon R5 Cinema Gamut | 0 | +5 | -10 | +10 | 0 | 0 | +5 |
| GoPro Hero 4K | -0.3 | -10 | -15 | +5 | 0 | +5 | -10 |
| DJI Mini 4K (drone) | 0 | +5 | -5 | +10 | +5 | 0 | -5 |

Underexposed footage rescue → [premiere-exposure-rescue](../premiere-exposure-rescue/SKILL.md).

## 3. Audio levels — TGLT baseline

| Source | Target dB peak | Khi nào |
|---|---|---|
| Dialog (MC, VO) | -6 to -3 dB | sau finalize_audio_chain + limiter |
| BGM (background music) | -18 to -14 dB | khi không có thoại |
| BGM khi có thoại | -28 to -22 dB | duck từ -14 xuống |
| SFX impact (Stroke FX, whoosh) | -3 to -1 dB | nhấn nhịp |
| SFX ambient (room tone) | -28 to -24 dB | layer dưới |
| Mute / silence | -∞ | đoạn không cần |

**Ducking delta:** -10 đến -14 dB từ BGM target xuống khi có thoại.

Chi tiết chain → [premiere-audio-post](../premiere-audio-post/SKILL.md).

## 4. LUFS target per platform

| Platform | Integrated LUFS | True Peak (dBTP) |
|---|---|---|
| YouTube | -14 | -1 |
| Facebook / Instagram | -14 | -1 |
| TikTok | -13 to -10 | -1 |
| Spotify | -14 | -1 |
| Apple Podcasts | -16 | -1 |
| Broadcast TV (R128) | -23 | -1 |

TGLT mặc định: **-14 LUFS** (đa nền tảng social). Check qua Premiere
Audio Workspace > Loudness Radar.

## 5. Time interpolation — slow-mo / speed change

| Tình huống | Method | Lý do |
|---|---|---|
| 60fps footage → 30fps timeline (slow 50%) | Frame Sampling | đủ frame, không cần interpolate |
| 30fps → speed 50% (giả slow-mo) | Optical Flow | tạo frame trung gian |
| 30fps → speed 200% (fast) | Frame Sampling | bỏ frame, không cần blend |
| Footage drop frame (storage chậm) | Optical Flow + Pixel Motion Blur | bù frame thiếu |
| 24fps cinema → 30fps timeline | Frame Sampling | tránh judder |
| Subject di chuyển nhanh + slow-mo | Optical Flow + threshold 50% | tránh artifact mèo 2 đuôi |

Tool: `set_clip_time_interpolation(clip_id, mode)`. Modes:
`"Frame Sampling"` | `"Frame Blend"` | `"Optical Flow"`.

## 6. Proxy decision

| Footage | Tạo proxy? | Preset |
|---|---|---|
| 1080p H.264 | ❌ | — |
| 4K 30fps H.264 | ⚠️ (nếu máy yếu) | H.264 1080p Proxy |
| 4K 60fps H.264/H.265 | ✅ | H.264 1080p Proxy |
| 4K S-Log3 XAVC | ✅ | H.264 1080p Proxy |
| 6K+ ProRes/RAW | ✅ bắt buộc | ProRes Proxy 720p |

Chi tiết → [premiere-offline-proxy-workflow](../premiere-offline-proxy-workflow/SKILL.md).

## 7. Cut rhythm — BGM vs voice

| Style | Cut theo | Tool ưu tiên |
|---|---|---|
| A — Showcase/Đập hộp | BGM beat + SFX | `add_markers_from_beat_list` + `cut_to_markers` |
| B — Presenter Review | Câu nói transcript | `build_rough_cut_from_script` |
| C — TVC/Podcast | BGM beat (TVC) hoặc dialog (podcast) | mix tuỳ subtype |

Chi tiết → [premiere-cut-rhythm](../premiere-cut-rhythm/SKILL.md).

## 8. Denoise intensity (audio)

| Loại noise | Reduction % | Khi nào |
|---|---|---|
| Tiếng AC nhẹ phòng | 20-30% | studio TGLT |
| Đường phố nhẹ | 40-50% | quay outdoor có xe |
| Quạt máy lạnh | 30-40% | showroom đặt cam gần AC |
| Wind noise gió | 50-70% | drone, outdoor mic |
| Echo phòng trống | DeReverb 30-40% | phòng chưa acoustic |

Quá tay → giọng MC nghe "ngợp" (artifact watery). Test 30%, nghe, tăng
10% nếu cần.

Chi tiết chain → [premiere-audio-post](../premiere-audio-post/SKILL.md).

## 9. Lumetri Creative intensity (look style)

| Style | Faded Film | Vibrance | Saturation |
|---|---|---|---|
| Subtle (sản phẩm trung tính) | 10 | 10 | 105 |
| Normal (default TGLT) | 20 | 20 | 110 |
| Strong (TVC drama) | 35 | 30 | 115 |
| Cinematic teal-orange | 15 | 25 | 108 |

Tool: `set_lumetri_creative` hoặc `apply_mc_look` (cho Style B).

## 10. Transition duration

| Loại | Duration | Khi nào |
|---|---|---|
| Cross Dissolve mặc định | 0.5s (15 frame @ 30fps) | chuyển cảnh thường |
| Cross Dissolve fade in/out | 1.0s | đầu/cuối video |
| Impact (C-Push, Wipe) | 0.3-0.5s | ranh giới chương |
| Audio crossfade Constant Power | 0.3-0.5s | mọi cut audio |
| Quick cut hard (no transition) | 0s | nhịp cao Style A |

Chi tiết → [premiere-transitions](../premiere-transitions/SKILL.md).

## 11. Punch-in scale (giả zoom)

| Mức độ | Scale | Khi nào |
|---|---|---|
| Subtle (focus subject) | 105-110% | giữ feel tự nhiên |
| Medium (emphasis) | 115-125% | highlight chi tiết |
| Strong (close-up giả) | 130-150% | crop chặt vào sản phẩm |

Tool: `apply_punch_in_with_blur` hoặc `set_clip_scale`.

## 12. Vertical 9:16 reframe

| Loại nội dung | auto_reframe mode |
|---|---|
| MC talking head | "Default" (face track) |
| Sản phẩm B-roll | "Default" hoặc manual scale |
| Action / nhiều subject | "Slower Motion" |
| Sport / fast pan | "Faster Motion" |

Chi tiết → [premiere-export-delivery](../premiere-export-delivery/SKILL.md).

## Khi nào CẬP NHẬT skill này

Threshold trong skill này là **baseline TGLT** đúc kết từ 411 project +
verify-live thực tế. Khi tester phát hiện:
- Threshold gây artifact (vd: Smoothness 80 vẫn wobble).
- Threshold đè không khớp brand (vd: Saturation +15 quá rực cho lò nướng).

→ Update bảng + commit. Skill khác link tới skill này nên thay đổi
propagate tự động.
