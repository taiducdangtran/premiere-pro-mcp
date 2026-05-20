---
version: 1.0.0
name: tglt-transitions
description: |
  Khâu 4 — Ráp transition chuyển cảnh theo phong cách TGLT: Cross Dissolve mặc
  định, Premiere Composer Impacts (C-Push, Wipe, Stroke FX, Neon Wipe) cho ranh
  giới chương, audio crossfade Constant Power. Dùng khi: "ráp transition",
  "chuyển cảnh", "thêm hiệu ứng chuyển", "cross dissolve", "impact transition",
  "chuyển chương", "audio crossfade". Một phần thư viện dựng video TGLT (hub:
  tglt-video-editing).
allowed-tools: Bash, Read, Write, Edit, TodoWrite
---

# Khâu 4 — Transition

Số liệu đo từ 411 project. Liệt kê trước khi áp: `list_available_transitions`,
`list_available_audio_transitions`.

## Quy tắc vàng
≈**90% điểm cắt** là cut thẳng hoặc Cross Dissolve. Impact transition **chỉ**
dùng ở ranh giới chương/đoạn lớn và **luôn kèm SFX swoosh**. Đừng lạm dụng.

## Transition video

| Transition | Dùng khi | MCP tool |
|---|---|---|
| **Cross Dissolve** (ĐỨC 14.920 · HUY 4.350 · PVH 4.336) | Mặc định — chuyển mềm cảnh cùng mạch, b-roll, cảnh sản phẩm | `add_transition` ("Cross Dissolve"), `batch_add_transitions` |
| **Dip to White / Black** | Ngắt sang chủ đề mới | `add_transition` |
| **Impact C-Push** (PVH 529) | Đẩy cảnh có hướng, chuyển đoạn nhịp | `apply_effect` / Premiere Composer |
| **Impact Wipe / Plateau / Panel Wipe** | Quét chuyển chương | `apply_effect` |
| **Stroke FX** (PVH 830) | Viền nét chạy quanh chủ thể khi chuyển | `apply_effect` |
| **Neon Wipe Impacts** | Quét sáng neon — hợp tông sản phẩm nước/điện giải | `apply_effect` |
| **Glitch 2.0 Impacts** | Chuyển mạnh, nhấn công nghệ/IoT | `apply_effect` |

## Audio transition — BẮT BUỘC ở mọi điểm cắt
`apply_audio_crossfade` **Constant Power** ở mọi điểm cắt thoại/BGM — chống
tiếng "bụp". Fade đầu/cuối đoạn: Exponential Fade / Custom Fade.

## Theo style
- **A** — Cross Dissolve dày; Impact (Copy Machine/Pull/Glitch) ở chương.
- **B** — Cross Dissolve + Dip to White ngắt chủ đề.
- **C** — Cross Dissolve + C-Push + Stroke FX.

## Lưu ý thực thi
- Plugin bên thứ ba (Premiere Composer) có thể không expose hết qua MCP — khi đó
  hướng dẫn kéo preset thủ công, hoặc `execute_extendscript`.
- Mỗi Impact transition rơi đúng beat BGM/SFX; ghép SFX swoosh từ `tglt-asset-library`.
