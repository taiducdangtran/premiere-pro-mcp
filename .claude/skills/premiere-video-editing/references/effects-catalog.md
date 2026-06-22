# Catalog Effect & Transition

Trích từ project thật. Cột **Lần dùng** = tổng số lần xuất hiện trên timeline
(ĐỨC = Style A, HUY = Style B). Cột **MCP tool** = tool Premiere Pro MCP để áp.

> **Cập nhật corpus:** số liệu một số bảng phía dưới là từ đợt phân tích 73
> project ban đầu. Đợt đo lại đầy đủ (**411 project của 3 editor, gồm cả
> `#recycle`** — bảng ngay dưới đây) khẳng định thứ hạng effect **không đổi**.
> Đo lại bất cứ lúc nào: `MOGRT and Library/scripts/analyze-projects.mjs`
> → `catalog/project-analysis.json`.

## Top effect — đo lại 3 editor (411 project, gồm #recycle)

| Effect | ĐỨC (147) | HUY DƯƠNG (107) | PVH (155) |
|---|---|---|---|
| Motion / Transform | 15.342 | 25.553 | 22.216 |
| Cross Dissolve | 14.920 | 4.350 | 4.336 |
| Lumetri Color | 11.108 | 10.394 | **13.437** |
| Mask | 14.770 | 4.634 | 5.058 |
| Shape | 8.665 | 508 | 1.504 |
| Text / Graphic | 9.268 | 7.925 | 4.991 |
| PrComposer — Pop Motion | 468 | **7.072** | 2.415 |
| PrComposer — Lens Blur | — | **5.754** | — |
| Beauty Box (mịn da) | 180 | **5.607** | — |
| Gaussian Blur | 2.976 | 897 | 678 |
| Warp Stabilizer | 486 | 1.093 | 219 |
| Ultra Key | 348 | 544 | **763** |
| PrComposer — Stroke FX | 291 | — | **830** |
| PrComposer — C-Push | 176 | 170 | **529** |

**Đọc bảng:** ĐỨC = đồ hoạ + cut dày (Mask/Shape/Cross Dissolve cao nhất);
HUY DƯƠNG = talking-head (Beauty Box, Pop Motion, Lens Blur, Warp Stabilizer);
PVH = grade nặng (Lumetri cao nhất) + compositing (Ultra Key) + Stroke FX/C-Push,
đồ hoạ Premiere thưa vì làm ở After Effects.

---

## A. Transition

| Transition | Lần dùng | Dùng khi | MCP tool |
|---|---|---|---|
| **Cross Dissolve** | 2506 ĐỨC / 2086 HUY | Mặc định — chuyển mềm giữa cảnh cùng mạch, b-roll, cảnh sản phẩm | `add_transition` (name `"Cross Dissolve"`), `batch_add_transitions` |
| **Constant Power** (audio) | 124 / 935 | Crossfade audio ở MỌI điểm cắt — chống "bụp" | `apply_audio_crossfade` |
| **Impact C-Push** | 56 ĐỨC | Đẩy cảnh có hướng, chuyển đoạn nhịp | `apply_effect` / Premiere Composer |
| **Impact Wipe / Soft Wipe** | 54+54 | Quét chuyển chương, gạt sang chủ đề | `apply_effect` |
| **Impact Plateau Wipe** | 46 | Chuyển đoạn mạnh, có bậc | `apply_effect` |
| **Impact Panel Wipe** | 8 | Chuyển kiểu khối/panel | `apply_effect` |
| **Impact Blur Dissolve** | 4 | Hoà tan kèm blur, chuyển mơ | `apply_effect` |
| **Dip to White** | — / 86 | Ngắt sang chủ đề mới (Style B) | `add_transition` (name `"Dip to White"`) |
| **Exponential / Custom Fade** (audio) | — / 301+128 | Fade audio đầu/cuối đoạn | `apply_audio_crossfade` |

**Quy tắc:** ~90% điểm cắt dùng Cross Dissolve hoặc cut thẳng. Impact transition
chỉ dùng ở ranh giới chương/đoạn lớn và **luôn kèm SFX swoosh**. Đừng lạm dụng.

---

## B. Effect nền tảng (mọi project, mọi style)

| Effect | Lần dùng | Dùng khi | MCP tool |
|---|---|---|---|
| **Motion / Transform / Vector Motion** | rất cao | Reframe, punch-in, pan/zoom ảnh tĩnh, di chuyển b-roll | `apply_transform`, `set_clip_transform`, `apply_vector_motion` |
| **Lumetri Color** | 1907 / 4188 | Color grading (xem `color-audio.md`) | `apply_lumetri_creative`, `set_lumetri_creative`, `color_correct` |
| **Mask** | 2895 / 1794 | Che logo/thông tin, vùng nhấn, ghép đồ hoạ | `apply_crop_mask`, mask trong `apply_effect` |
| **Shape / Text / Graphic** | 1997 / 135 | Lower-third, khung chữ, đồ hoạ giải thích | `add_text_overlay`, `import_mogrt` |
| **Opacity** | 1208 / 2475 | Fade in/out clip overlay, ghép lớp | `set_clip_opacity`, `add_keyframe` |
| **Gaussian Blur** | 357 / 189 | Nền mờ sau text, che vùng nhạy cảm | `apply_gaussian_blur` |
| **Drop Shadow** | 113 / 2558 | Đổ bóng text/đồ hoạ cho nổi (HUY dùng rất nhiều) | `apply_drop_shadow` |
| **Crop** | 172 / 86 | Cắt khung, tạo letterbox, ghép split-screen | `apply_crop_mask` |
| **Warp Stabilizer** | 75 / 448 | Ổn định cảnh quay tay rung | `configure_warp_stabilizer`, `stabilize_clip` |
| **Ultra Key** | 54 / 293 | Tách phông xanh (location pin, glass break, frame neon) | `apply_ultra_key`, `set_ultra_key_settings` |
| **Track Matte Key** | 42 | Lộ text/hình qua mặt nạ động | `apply_effect` (Track Matte Key) |
| **Corner Pin** | 147 | Ghép màn hình/ảnh vào khung nghiêng (TV, điện thoại) | `apply_corner_pin` |
| **Directional Blur** | 35 | Blur theo hướng — chuyển động nhanh, motion blur giả | `apply_directional_blur` |
| **Basic 3D / Mirror / Lens Distortion** | 56/110/33 | Lật, xoay 3D nhẹ, soi gương, méo ống kính | `apply_basic_3d`, `apply_mirror`, `apply_lens_distortion` |
| **Lighting Effects** | 54 | Tạo điểm sáng/đèn rọi trong khung | `apply_lighting_effects` |

---

## C. Premiere Composer "Impacts" & "FX" (gói plugin — điểm nhấn nhịp)

Đây là chữ ký phong cách. Tiền tố `FI:` trong project. Áp như effect/preset
Premiere Composer; qua MCP dùng `apply_effect` / `apply_effect_with_properties`
với đúng MatchName, hoặc kéo preset thủ công nếu plugin chưa expose.

| Effect | Lần dùng | Dùng khi |
|---|---|---|
| **Neon Wipe Impacts** | 181 / 100 | Quét sáng neon chuyển cảnh — hợp tông sản phẩm nước/điện giải |
| **Flash Impacts** | 128 | Chớp sáng nhấn beat, giấu cut |
| **Pop Motion Impacts** | 82 / 1886 | Đồ hoạ/text bật ra có độ nảy (HUY dùng cực nhiều) |
| **Pull / Travel / Flip Motion Impacts** | 82/56 / 186+102 | Kéo, trượt, lật phần tử vào khung |
| **Glitch 2.0 Impacts** | 78 / 84 | Nhiễu glitch — nhấn công nghệ/IoT, chuyển mạnh |
| **Stroke FX** | 67 | Vẽ nét viền chạy quanh chủ thể/đồ hoạ |
| **Text Animator** | 62 | Animate chữ vào/ra theo nhịp |
| **Rounded Crop FX** | 54 | Bo góc khung b-roll/ảnh — kiểu picture-in-picture mềm |
| **Wonder Glow / Flare / Phosphor / Flicker** | 32/24/26/16 | Phát sáng, loé sáng, nhấp nháy điểm nhấn |
| **Lens Blur / Light Leak / Stripe / Ray / Light Sweep** (HUY) | 1328/704/328/178/126 | Blur ống kính, rò sáng, sọc sáng, tia, quét sáng — lớp "không khí" cho talking-head |
| **Wiggle FX** | 27 | Rung lắc nhẹ phần tử cho sống động |

**Nguyên tắc dùng:** mỗi Impact rơi đúng beat của BGM/SFX; không quá 1 hiệu ứng
mạnh mỗi 3–5 giây; Glitch/Flash chỉ dùng ở câu chốt hoặc chuyển chương.

---

## D. Overlay (file video phủ lớp, blend mode Screen/Add)

Lấy từ `TGDG SOURCE/` — đặt lên track trên cùng, blend mode **Screen**:

- **Light Leaks Pack** / **Film Burn 50 Pack** — rò sáng điện ảnh, ấm khung hình.
- **Neon frame loop**, **water caustic loop**, **swirling neon** — nền động cho
  cảnh sản phẩm / chuyển đoạn.
- `—Pngtree light flash` — loé sáng PNG cho điểm cut.

MCP: `add_to_timeline` lên track trên + `set_blend_mode` (`"Screen"`) +
`set_clip_opacity`.

---

## E. Cách áp qua MCP — lưu ý thực thi

- Liệt kê effect khả dụng trước: `list_available_effects`, `list_available_transitions`,
  `list_available_audio_effects`.
- Áp 1 effect cơ bản: `apply_effect`. Cần set tham số: `apply_effect_with_properties`
  rồi `set_effect_property`.
- Áp cùng effect cho nhiều clip: chọn clip (`select_clips_by_name` /
  `select_clips_in_range`) → `batch_apply_effect`.
- Sao chép cả bộ effect giữa clip: `copy_effects_between_clips` /
  `copy_effect_values`.
- Keyframe chuyển động: `add_keyframe` + `set_keyframe_interpolation`
  (dùng Bezier/Ease cho mượt, không Linear).
- Plugin bên thứ ba (Premiere Composer, Beauty Box, BCC) có thể không expose
  hết qua MCP — khi đó hướng dẫn người dùng kéo preset thủ công, hoặc dùng
  `execute_extendscript` nếu cần.
