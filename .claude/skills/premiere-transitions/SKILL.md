---
version: 1.0.0
name: premiere-transitions
description: |
  Khâu 4 — Ráp transition chuyển cảnh theo phong cách TGLT: Cross Dissolve mặc
  định, Premiere Composer Impacts (C-Push, Wipe, Stroke FX, Neon Wipe) cho ranh
  giới chương, audio crossfade Constant Power. Dùng khi: "ráp transition",
  "chuyển cảnh", "thêm hiệu ứng chuyển", "cross dissolve", "impact transition",
  "chuyển chương", "audio crossfade". Một phần thư viện dựng video TGLT (hub:
  premiere-video-editing).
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

## Reveal effects (effect, KHÔNG phải transition type)

Dùng khi muốn **text/product/overlay xuất hiện theo hướng quét** — áp trực tiếp
trên clip/layer cần reveal, thêm keyframe `Transition Completion` 100%→0%.
Khác hoàn toàn với transition giữa 2 clip.

### Linear Wipe — reveal theo đường thẳng
```
apply_linear_wipe(clip_id, transition_completion=100, wipe_angle=90, feather=0)
# → add keyframe Transition Completion: 100% tại frame 0 → 0% tại frame 15 (~0.5s)
# wipe_angle: 90 = phải→trái, 270 = trái→phải, 0 = dưới→trên
# feather 20-50 = soft edge; 0 = hard (cắt gọn)
```

### Gradient Wipe — reveal theo shape gradient
```
apply_gradient_wipe(
  clip_id, transition_completion=100,
  transition_softness=50,            # 0 = hard, 50 = soft blend
  gradient_layer=<gradient_source_clip_id>
)
```

> Linear Wipe = đơn giản, dùng nhiều nhất cho text reveal và lower-third slide-in.
> Gradient Wipe = phức tạp hơn, cần layer gradient làm map.
> Cả hai thuộc `premiere-effects-palette` nếu cần recipe chi tiết hơn.

---

## Lưu ý thực thi
- Plugin bên thứ ba (Premiere Composer) có thể không expose hết qua MCP — khi đó
  hướng dẫn kéo preset thủ công, hoặc `execute_extendscript`.
- Mỗi Impact transition rơi đúng beat BGM/SFX; ghép SFX swoosh từ `premiere-asset-library`.
- **Effects Obsolete trên 26.2.2** (zombie — apply trả true nhưng không apply):
  Channel Mixer, Color Balance HLS, Color Balance RGB — xem BLOCKED.md.
