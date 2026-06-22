---
version: 1.0.0
name: tglt-ae-motion
description: |
  Keyframe, easing, animation và chuyển động trong After Effects MCP. Dùng
  khi người dùng muốn "animate layer", "thêm keyframe", "làm chuyển động",
  "easing", "bounce", "slide vào/ra", "text animation", "speed ramp",
  "animate theo path", "wiggle", "motion recipe". Một phần thư viện AE TGLT
  (hub: tglt-ae-hub). KHÔNG dùng cho: tạo MOGRT từ ý tưởng (→ tglt-ae-from-idea),
  animation trong Premiere (→ tglt-motion-effects).
argument-hint: "[layer name hoặc comp name] [loại animation]"
allowed-tools: Bash, Read, Write, Edit, TodoWrite
---

# tglt-ae-motion — Keyframe & Animation AE MCP

Tất cả chuyển động trong AE đều qua keyframe + easing. Quy trình chuẩn:
**set keyframe đầu → set keyframe cuối → apply_easy_ease → fine-tune**.

## 1. Keyframe cơ bản

### Đặt keyframe
```python
# Đặt Position tại giây 0: ngoài khung bên trái
set_keyframe(compName, layerName, property="Position", time=0.0,
             value={"x": -200, "y": 540})

# Đặt Position tại giây 0.5: vào trung tâm
set_keyframe(compName, layerName, property="Position", time=0.5,
             value={"x": 960, "y": 540})
```

**Properties thường dùng:**

| Property | Value format | Ví dụ |
|---|---|---|
| Position | `{"x": N, "y": N}` | `{"x": 960, "y": 540}` |
| Scale | `[100, 100]` (%) | `[0, 0]` → `[100, 100]` |
| Opacity | số 0–100 | `0` → `100` |
| Rotation | số (độ) | `0` → `45` |
| Anchor Point | `{"x": N, "y": N}` | `{"x": 0, "y": 0}` |

### Xem keyframe hiện có
```python
get_keyframes(compName, layerName, property="Position")
```

### Copy, offset, đảo
```python
# Copy keyframe từ layer này sang layer khác (cùng comp)
copy_keyframes(compName, sourceLayer, targetLayer, property="Position")

# Dịch tất cả keyframe +0.5s (delay entrance)
offset_keyframes(compName, layerName, property="Position", offsetSeconds=0.5)

# Đảo thứ tự keyframe (animation ngược)
reverse_keyframes(compName, layerName, property="Position")

# Scale timing nhân 2× (chậm lại gấp đôi)
scale_keyframe_timing(compName, layerName, scaleFactor=2.0)
```

---

## 2. Easing — làm chuyển động mượt

### Auto Ease (nhanh nhất)
```python
apply_easy_ease(compName, layerName, property="Position")
# Áp Ease In + Ease Out cho TẤT CẢ keyframe của property đó
```

### Fine-tune temporal ease
```python
set_temporal_ease(
  compName, layerName, property="Position",
  keyframeIndex=0,           # index bắt đầu từ 0
  easeType="easeOut",        # "easeIn" | "easeOut" | "easeInOut" | "linear"
  influence=50               # 0-100, mặc định 50
)
```

**Rule of thumb TGLT:**
- Entrance (slide/fade IN): `easeOut` — bắt đầu nhanh, vào chậm lại
- Exit (slide/fade OUT): `easeIn` — bắt đầu chậm, thoát nhanh
- Subtle pop (scale): `easeInOut` cả 2 keyframe
- Impact transition: giữ `linear` để cú đập giữ lực

---

## 3. Motion Recipe — animation 1 lệnh

`apply_motion_recipe` là nhanh nhất cho animation phổ biến. Không cần đặt keyframe thủ công.

```python
apply_motion_recipe(compName, layerName, recipe="bounce_in", duration=0.5)
```

**Danh sách recipe:**

| Recipe | Mô tả | Dùng khi |
|---|---|---|
| `slide_in_left` | Trượt từ trái vào | Lower-third, callout entrance |
| `slide_in_right` | Trượt từ phải vào | Text block, stat |
| `slide_in_bottom` | Trượt từ dưới lên | Title card, CTA |
| `slide_out_left` | Thoát sang trái | Exit animation |
| `slide_out_bottom` | Thoát xuống | Clean exit |
| `fade_in` | Fade opacity 0→100 | Overlay, subtitle |
| `fade_out` | Fade opacity 100→0 | Soft exit |
| `scale_pop` | Scale 0→110→100 (overshoot) | CTA button, badge |
| `bounce_in` | Scale + bounce physics | Playful element |
| `elastic_in` | Elastic overshoot | Fun, brand-forward |
| `spring_in` | Spring physics | Floating element |

```python
# Ví dụ: lower-third slide vào rồi fade ra
apply_motion_recipe(compName, "Lower Third Text", recipe="slide_in_left", duration=0.4)
apply_motion_recipe(compName, "Lower Third Text", recipe="fade_out", duration=0.3,
                    startTime=displayEndTime)
```

---

## 4. Text Animation

### Text Animator (per-character)
Animate từng ký tự riêng (typewriter, stagger, scramble).

```python
# Tạo text animator với Opacity trên layer text
create_text_animator(compName, layerName,
                     animatorName="Fade In Per Char",
                     property="Opacity")

# Đặt range (bao nhiêu % text đã animate)
set_text_animator_range(compName, layerName,
                        animatorName="Fade In Per Char",
                        startTime=0.0, endTime=0.5,
                        startPercent=0, endPercent=100)

# Per-character animation với offset
text_animator_per_character(compName, layerName,
                            property="Opacity",
                            startValue=0, endValue=100,
                            startTime=0.0, duration=0.6,
                            staggerDelay=0.05)   # 50ms stagger giữa các ký tự
```

**Pattern phổ biến TGLT:**
- **Typewriter** — `Opacity` 0→100 per-char với stagger 0.04s, duration 0.03s/char
- **Slide up per char** — `Position Y` -20→0 + `Opacity` 0→100 per-char
- **Scale pop per char** — `Scale` 0→120→100 per-char với stagger 0.05s

---

## 5. Speed Ramp & Time Remap

### Speed Ramp (đơn giản — fast/slow point)
```python
add_speed_ramp(compName, layerName,
               slowdownTime=2.0,      # giây bắt đầu slow-mo
               slowdownDuration=1.0,  # kéo dài 1s
               minSpeed=20)           # tốc độ tối thiểu 20% (slow-mo x5)
```

### Time Remap (toàn quyền kiểm soát)
```python
time_remap_layer(compName, layerName)
# Sau đó đặt keyframe trên property "Time Remap" thủ công
set_keyframe(compName, layerName, property="Time Remap", time=0.0, value=0.0)
set_keyframe(compName, layerName, property="Time Remap", time=2.0, value=1.0)
set_keyframe(compName, layerName, property="Time Remap", time=3.0, value=1.2)
```

### Scale timing toàn bộ animation
```python
# Làm chậm gấp đôi (scaleFactor=2)
scale_keyframe_timing(compName, layerName, scaleFactor=2.0)
# Nhanh hơn 50% (scaleFactor=0.5)
scale_keyframe_timing(compName, layerName, scaleFactor=0.5)
```

---

## 6. Path Animation

### Animate theo path shape
```python
animate_along_path(compName, layerName,
                   pathLayerName="Motion Path Shape",
                   duration=2.0,
                   orientToPath=True)   # layer xoay theo hướng đi
```

### Text trên path
```python
add_text_on_path(compName,
                 text="Thế Giới Lọc Tổng",
                 pathLayerName="Curved Path",
                 fontSize=36)
```

---

## 7. Expression thường dùng

### Wiggle (rung nhẹ, organic feel)
```python
set_expression(compName, layerName, property="Position",
               expression="wiggle(2, 10)")
# wiggle(frequency, amplitude) — 2 lần/s, biên độ 10px
```

### Loop Out (lặp animation)
```python
set_expression(compName, layerName, property="Position",
               expression="loopOut('cycle')")
# Lặp vô hạn keyframe đã có
# "cycle" | "pingpong" | "continue" | "offset"
```

### Link property (parent-child không cần null)
```python
link_properties(
  compName,
  sourceLayer="Control Layer", sourceProperty="Opacity",
  targetLayer="Text Layer", targetProperty="Opacity"
)
# Text Opacity sẽ mirror Control Opacity
```

### Expression template có sẵn
```python
apply_expression_template(compName, layerName, property="Position",
                          template="bounce")  # "bounce" | "spring" | "wiggle" | "pulse"
```

---

## 8. Shape Animation

### Trim Paths (draw-on effect)
```python
add_shape_trim_paths(compName, shapeLayerName)
# Tạo Trim Paths trong shape layer
# Sau đó animate "End" từ 0% → 100% để draw-on
set_keyframe(compName, shapeLayerName, property="Contents.Shape 1.Trim Paths 1.End",
             time=0.0, value=0)
set_keyframe(compName, shapeLayerName, property="Contents.Shape 1.Trim Paths 1.End",
             time=0.8, value=100)
apply_easy_ease(compName, shapeLayerName,
               property="Contents.Shape 1.Trim Paths 1.End")
```

### Shape Repeater
```python
add_shape_repeater(compName, shapeLayerName,
                   copies=5, offset=30)   # 5 bản, mỗi bản lệch 30px
```

---

## 9. Workflow nhanh — pattern theo loại đồ hoạ

### Lower Third entrance + exit
```python
# 1. Tạo layers (hoặc đã có từ create_lower_third_v2)
# 2. Entrance: slide từ trái
apply_motion_recipe(comp, "BG Bar", recipe="slide_in_left", duration=0.3)
apply_motion_recipe(comp, "Name Text", recipe="fade_in", duration=0.4)
# offset name text +0.1s so với bar
offset_keyframes(comp, "Name Text", property="Opacity", offsetSeconds=0.1)
# 3. Exit: fade out đồng thời
apply_motion_recipe(comp, "BG Bar", recipe="fade_out", duration=0.25)
apply_motion_recipe(comp, "Name Text", recipe="fade_out", duration=0.25)
```

### CTA button pop
```python
# Scale pop từ 0→100 có overshoot
apply_motion_recipe(comp, "CTA Button", recipe="scale_pop", duration=0.4)
# Thêm wiggle nhẹ sau khi vào
set_expression(comp, "CTA Button", property="Scale",
               expression="""
v = [100,100];
if (time > 0.45) {
  t = time - 0.45;
  v = [100 + Math.sin(t*8)*3 * Math.exp(-t*4),
       100 + Math.sin(t*8)*3 * Math.exp(-t*4)];
}
v
""")
```

### Title card stagger (từng dòng vào lần lượt)
```python
lines = ["Main Title", "Sub Title", "Date"]
for i, layer in enumerate(lines):
    apply_motion_recipe(comp, layer, recipe="slide_in_bottom", duration=0.4)
    offset_keyframes(comp, layer, property="Position", offsetSeconds=i * 0.12)
    offset_keyframes(comp, layer, property="Opacity", offsetSeconds=i * 0.12)
```

---

## 10. Checklist trước khi export

- [ ] Mọi layer entrance xảy ra trong 1–2 giây đầu (không bị cắt)
- [ ] Mọi exit kết thúc trước 1 giây trước hết duration comp
- [ ] `apply_easy_ease` đã áp (không còn linear nào)
- [ ] Kiểm tra comp preview qua `set_work_area` + render preview nếu cần
- [ ] Nếu có text animation → `validate_for_mogrt_export` để check font
