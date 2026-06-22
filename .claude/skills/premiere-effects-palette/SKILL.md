---
version: 1.0.0
name: premiere-effects-palette
description: |
  Bảng recipe cho 10 nhóm effect thông dụng của TGLT — từ spreadsheet 411
  project thật. Dùng khi cần hiệu ứng cụ thể không có trong skill khác: che mặt
  (Mosaic), nền gradient (Ramp/4-Color), ghost trail (Echo), hiệu ứng thời gian
  (Posterize Time), nghiêng màn hình 3D (Basic 3D), track matte recipe đầy đủ,
  lật hình B-roll (Flip), film grain (Noise), timecode burn-in QC, wipe reveal.
  Triggers: "che mặt", "mosaic", "nền gradient", "4 màu", "ghost trail",
  "catwalk effect", "âm bản", "lật hình B-roll", "timecode review", "QC review",
  "nghiêng 3D màn hình", "film grain texture", "track matte recipe",
  "posterize time", "echo trail", "linear wipe", "gradient wipe", "flip ngang".
  Một phần thư viện dựng video TGLT (hub: premiere-video-editing). KHÔNG dùng cho:
  chỉnh màu chuyên sâu (premiere-color-grading), warp stabilizer (premiere-stabilization-qc),
  hiệu ứng chuyển cảnh (premiere-transitions), đồ hoạ MOGRT (premiere-graphics-mogrt).
allowed-tools: Bash, mcp__premiere-pro__apply_mosaic, mcp__premiere-pro__apply_noise, mcp__premiere-pro__apply_ramp, mcp__premiere-pro__apply_4color_gradient, mcp__premiere-pro__apply_echo, mcp__premiere-pro__apply_posterize_time, mcp__premiere-pro__apply_basic_3d, mcp__premiere-pro__apply_track_matte_key, mcp__premiere-pro__apply_edge_feather, mcp__premiere-pro__apply_horizontal_flip, mcp__premiere-pro__apply_vertical_flip, mcp__premiere-pro__apply_levels, mcp__premiere-pro__apply_invert, mcp__premiere-pro__apply_black_white, mcp__premiere-pro__apply_tint, mcp__premiere-pro__apply_gradient_wipe, mcp__premiere-pro__apply_linear_wipe, mcp__premiere-pro__apply_timecode_burn_in, mcp__premiere-pro__apply_clip_name_burn_in, mcp__premiere-pro__apply_circle, mcp__premiere-pro__add_adjustment_layer, mcp__premiere-pro__add_black_video, mcp__premiere-pro__get_clip_at_position, mcp__premiere-pro__get_active_sequence
---

# premiere-effects-palette — Bảng recipe effect TGLT

Đây là catalog recipe cho các effect không thuộc Lumetri/warp/transition.
Mỗi nhóm có **tình huống**, **tool**, **params TGLT chuẩn** và **ghi chú**.

---

## 1. Che mặt / logo — Mosaic

**Tình huống:** cần ẩn khuôn mặt, logo đối thủ, biển số xe, thông tin nhạy cảm.

```
apply_mosaic(
  clip_id: <id>,
  horizontal_blocks: 16,   // TGLT default: 16×16 (che vừa đủ)
  vertical_blocks: 16,
  sharp_colors: false
)
```

> Giới hạn: Mosaic áp toàn clip, không track theo đối tượng. Nếu cần track:
> precomp clip → áp Mosaic trên V2, dùng Track Matte Key từ mask V3 (manual).

---

## 2. Nền solid gradient — Ramp / 4-Color Gradient

**Tình huống:** nền cho title text overlay, lower third background, TVC color wash.
Áp trên **Black Video** layer (add_black_video) thay vì clip footage.

### Ramp (2 màu, linear hoặc radial)
```
add_black_video(sequence_id, start_seconds, duration_seconds, video_track=3)
apply_ramp(
  clip_id: <black_video_id>,
  start_color: [R, G, B],   // vd [28, 28, 28] = dark charcoal
  end_color: [R, G, B],     // vd [255, 120, 0] = TGLT orange
  ramp_shape: "linear",     // "linear" | "radial"
  ramp_scatter: 0           // 0 = clean gradient
)
```

### 4-Color Gradient (góc độc lập)
```
apply_4color_gradient(
  clip_id: <black_video_id>,
  color1: [R, G, B],  // top-left
  color2: [R, G, B],  // top-right
  color3: [R, G, B],  // bottom-left
  color4: [R, G, B],  // bottom-right
  blend: 100          // 100 = full blend
)
```

---

## 3. Ghost trail / Echo — Echo

**Tình huống:** TVC sản phẩm cần hiệu ứng blur trail khi sản phẩm lướt nhanh;
catwalk thời trang; open title dramatic.

```
apply_echo(
  clip_id: <id>,
  echo_time: -0.067,   // TGLT default: -1/15s ≈ trailing ghost ở 30fps
  number_of_echoes: 4, // 3-5 echo đủ mà không quá nặng
  starting_intensity: 1.0,
  decay: 0.5,          // 0.3-0.6; cao hơn = ghost đậm hơn
  echo_operator: "Maximum"  // "Add" | "Maximum" | "Screen"
)
```

> **⚠️ Performance:** Echo rất nặng render — áp cuối cùng sau khi đã lock cut.
> Render preview trước khi export.

---

## 4. Catwalk / stuttered effect — Posterize Time

**Tình huống:** clip người đi catwalk, thám tử dramatic step-in, retro film look,
stop-motion feel.

```
apply_posterize_time(
  clip_id: <id>,
  frame_rate: 12    // TGLT default: 12fps = 2.5× stuttered trên 30fps timeline
                    // 8fps = cực stuttered (nhạc nặng); 6fps = stop motion
)
```

> Posterize Time không thay đổi playback speed — chỉ giảm số frame hiển thị.
> Kết hợp tốt với speed ramp: đoạn slow motion → Posterize Time 8fps rất cinematic.

---

## 5. Nghiêng màn hình 3D — Basic 3D

**Tình huống:** product mockup screen tilt, text panel bay vào, UI/app presentation
nghiêng như đang cầm máy.

```
apply_basic_3d(
  clip_id: <id>,
  swivel: 15,    // độ nghiêng ngang (°); TGLT: 10-20° cho product
  tilt: 10,      // độ nghiêng dọc (°); TGLT: 5-15°
  distance: 0,   // distance to image — 0 = không thay đổi size
  specular_highlight: true,   // ánh sáng phản chiếu góc nghiêng
  preview: "None"             // "None" | "Wireframe Alpha"
)
```

---

## 6. Track Matte Key — recipe đầy đủ

**Tình huống:** reveal hình ảnh theo shape tùy chỉnh (không có mask API trực tiếp);
hiệu ứng text reveal qua video; product shape cutout.

```
# Cấu trúc track (BẮCT BUỘC đúng thứ tự):
# V2 = clip nguồn (footage cần reveal)
# V3 = matte content (solid/shape/text sẽ làm mask)

apply_track_matte_key(
  clip_id: <v2_clip_id>,          // clip cần áp matte
  matte_video_track: 2,           // track index của V3 (0-indexed)
  matte: "Video Alpha",           // "Video Alpha" (dùng alpha channel) |
                                  // "Luma" (dùng brightness làm mask)
  composite_using_matte_alpha: true
)
```

> V3 (matte) sẽ bị ẩn khỏi render sau khi áp — chỉ dùng làm mask.
> Dùng add_color_matte (solid color) hoặc add_text_overlay cho V3 matte đơn giản.

---

## 7. Lật hình B-roll — Flip

**Tình huống:** B-roll trùng nhau quá → flip ngang tạo cảm giác khác góc;
mirror effect cho TVC.

```
apply_horizontal_flip(clip_id: <id>)   // lật ngang (phổ biến hơn)
apply_vertical_flip(clip_id: <id>)     // lật dọc (ít dùng)
```

> **⚠️ Chú ý:** flip clip có chữ/logo sẽ làm ngược text. Check kỹ trước khi áp.
> Không áp trên footage MC (người dẫn) — tay sẽ bị đổi.

---

## 8. Film grain texture — Noise

**Tình huống:** tạo texture film analog cho TVC vintage; giảm banding trên gradient;
warmth cho footage quá digital.

Áp trên **Adjustment Layer** (V_top) để ảnh hưởng toàn bộ bên dưới.

```
add_adjustment_layer(sequence_id, start_seconds=0, duration=<full_seq>, video_track=4)
apply_noise(
  clip_id: <adj_layer_id>,
  amount_of_noise: 5,          // TGLT: 3-8%; >10% = quá nhiều
  noise_type: "Gaussian",      // "Gaussian" | "Uniform"
  use_color_noise: false,      // false = monochrome grain (tự nhiên hơn)
  clipping: false
)
```

---

## 9. Timecode burn-in — QC Review

**Tình huống:** xuất bản xem QC/review cho client hoặc team; draft không muốn
client dùng footage gốc.

Áp trên **Transparent Video** layer kéo full sequence.

```
add_black_video(sequence_id, start_seconds=0, duration=<full_seq>, video_track=5)
# Đổi opacity = 0 (transparent) bằng cách set blend mode nếu cần
apply_timecode_burn_in(
  clip_id: <transparent_video_id>,
  size: 15,              // % of frame height; TGLT: 12-18%
  opacity: 100,          // 75-100% cho dễ đọc
  field_symbol: "None",  // "None" | "Progressive" | "Upper/Lower"
  label: "TGLT DRAFT",   // watermark text kèm timecode
  offset: 0              // frame offset từ 00:00:00:00
)
```

---

## 10. Reveal wipe effects (effect, KHÔNG phải transition type)

**Tình huống:** text/product xuất hiện theo hướng quét từ trái/phải/trên/dưới;
khác hoàn toàn với transition giữa 2 clip.

Áp trực tiếp trên clip cần reveal — thêm keyframe `Transition Completion` 100%→0%.

### Linear Wipe
```
apply_linear_wipe(
  clip_id: <id>,
  transition_completion: 100,  // bắt đầu ở 100% (hoàn toàn bị wipe)
  wipe_angle: 90,              // 90° = quét từ phải sang trái
                               // 270° = từ trái sang phải
                               // 0° = từ dưới lên
  feather: 0                   // 0 = hard edge; 20-50 = soft feather
)
# Sau đó add keyframe: Transition Completion 100% → 0% trong 0.5-1s
```

### Gradient Wipe
```
apply_gradient_wipe(
  clip_id: <id>,
  transition_completion: 100,  // tương tự Linear Wipe
  transition_softness: 50,     // 0 = hard; 50 = soft gradient edge
  gradient_layer: <gradient_source_clip_id>,  // clip làm gradient map
  gradient_placement: "Tile Gradient"
)
```

> **Linear Wipe** = clean hướng thẳng, đơn giản, dùng nhiều nhất cho text reveal.
> **Gradient Wipe** = reveal theo shape của gradient — phức tạp hơn, cần gradient source.

---

## 11. Circle shape overlay — Circle

**Tình huống:** spotlight effect trên product; vignette shape tròn; circle highlight
cho tutorial "nhìn vào đây".

Áp trên **Black Video** hoặc **Transparent Video** layer.

```
apply_circle(
  clip_id: <id>,
  radius: 200,           // pixel; TGLT: 150-300 tùy size highlight
  edge: "None",          // "None" | "Edge Only" | "Edge Only (Gradient)"
  feather_outer_edge: 30,// mờ biên ngoài
  color: [255, 255, 0],  // màu fill; transparent = [0,0,0] + blend mode Screen
  opacity: 80,
  blend_mode: "Normal"   // "Screen" = trong suốt trên footage
)
```

---

## Tổng hợp trigger → tool mapping

| Trigger | Tool |
|---|---|
| "che mặt", "mosaic", "blur mặt" | `apply_mosaic` |
| "nền gradient", "nền 2 màu" | `apply_ramp` |
| "nền 4 màu" | `apply_4color_gradient` |
| "ghost trail", "echo trail", "catwalk" (trailng) | `apply_echo` |
| "catwalk effect", "stuttered", "stop motion", "posterize" | `apply_posterize_time` |
| "nghiêng 3D", "tilt màn hình", "product mockup angle" | `apply_basic_3d` |
| "track matte", "reveal theo shape", "text reveal" | `apply_track_matte_key` |
| "lật B-roll", "flip ngang", "mirror" | `apply_horizontal_flip` |
| "film grain", "grain texture", "analog look" | `apply_noise` |
| "timecode", "QC review", "burn-in draft" | `apply_timecode_burn_in` |
| "linear wipe", "quét ngang", "reveal từ phải" | `apply_linear_wipe` |
| "gradient wipe", "shape reveal" | `apply_gradient_wipe` |
| "circle overlay", "spotlight" | `apply_circle` |
| "tên clip trên timeline", "burn-in clip name" | `apply_clip_name_burn_in` |
| "edge feather", "mờ biên" | `apply_edge_feather` |
| "âm bản", "invert" | `apply_invert` |
| "trắng đen" | `apply_black_white` |
