---
version: 1.0.0
name: ae-expressions
description: |
  Expressions trong After Effects MCP: wiggle, loopOut, time, index, link
  properties. Dùng khi: "thêm expression", "wiggle", "lặp animation",
  "loopOut", "link giá trị", "expression AE", "property tự động",
  "pulse button", "progress bar", "countdown", "bounce expression",
  "rung camera", "organic motion". Hub: ae-hub.
argument-hint: "[layer name] [property] [loại expression]"
allowed-tools: Bash, Read, Write, Edit, TodoWrite
---

# ae-expressions — Expressions AE MCP

## Quy trình

```python
# 1. Set expression
set_expression(compName, layerName, property="Position",
               expression="wiggle(2, 10)")

# 2. Kiểm tra expression hiện có
get_expression(compName, layerName, property="Position")

# 3. Bật/tắt để so sánh
enable_expression(compName, layerName, property="Position", enabled=False)

# 4. Xoá nếu không cần
remove_expression(compName, layerName, property="Position")
```

---

## 1. Wiggle — Chuyển động Organic

```javascript
// Rung nhẹ, organic feel
wiggle(2, 10)
// wiggle(frequency, amplitude): 2 lần/s, biên độ 10px

// Camera shake nhẹ
wiggle(5, 3)

// Floating element (nhẹ hơn)
wiggle(0.8, 8)
```

```python
set_expression(comp, "Camera", "Position", "wiggle(5, 3)")
set_expression(comp, "Floating Icon", "Position", "wiggle(0.8, 8)")
```

---

## 2. loopOut / loopIn — Lặp Vô Hạn

```javascript
// Lặp liên tục từ đầu đến cuối
loopOut("cycle")

// Lặp đảo chiều (đi rồi về)
loopOut("pingpong")

// Giữ tốc độ và tiếp tục
loopOut("continue")

// Lặp nhưng mỗi lần lệch thêm
loopOut("offset")
```

```python
# Ví dụ: progress bar loop
set_expression(comp, "Progress Bar", "Scale",
  'loopOut("pingpong")')

# Loading spinner quay mãi
set_expression(comp, "Spinner", "Rotation",
  'loopOut("cycle")')
```

---

## 3. time — Biểu Thức Theo Thời Gian

```javascript
// Quay tự động 360°/s
time * 360

// Quay 1 vòng mỗi 2 giây
time * 180

// Scroll text vô hạn (di chuyển lên -50px/s)
[value[0], value[1] - time * 50]
```

```python
# Loading spinner tự quay
set_expression(comp, "Spinner", "Rotation", "time * 180")

# Progress bar tự chạy (0→100% trong 5s)
set_expression(comp, "Progress Fill", "Scale",
  "[Math.min(time / 5 * 100, 100), 100]")
```

---

## 4. index — Stagger Tự Động

```javascript
// Delay mỗi layer theo thứ tự (stagger 0.1s)
delay = (index - 1) * 0.1;
loopOut("cycle").valueAtTime(time - delay)
```

```python
# 5 dot loading indicator — mỗi dot bounce lệch 0.1s
for i in range(5):
    set_expression(comp, f"Dot {i+1}", "Position",
      f"delay = {i} * 0.1; [value[0], value[1] + Math.sin((time - delay) * 6) * 15]")
```

---

## 5. Link Properties — Không Cần Expression

Dùng `link_properties` thay vì viết expression thủ công:

```python
link_properties(
  compName,
  sourceLayer="Control Null", sourceProperty="Opacity",
  targetLayer="Text Layer",   targetProperty="Opacity"
)
# Text Opacity tự động mirror Control Null Opacity
```

Dùng khi: nhiều layer cần follow 1 giá trị chung (brightness control, scale master).

---

## 6. Template Có Sẵn

```python
apply_expression_template(comp, layerName, property="Position",
  template="bounce")
# template: "bounce" | "spring" | "wiggle" | "pulse"
```

| Template | Effect |
|---|---|
| `bounce` | Nảy lên xuống có friction |
| `spring` | Spring physics, overshoot |
| `wiggle` | Random organic movement |
| `pulse` | Scale lên xuống nhịp nhàng (CTA button) |

---

## 7. Expressions Thực Tế TGLT

### CTA Button Pulse

```python
set_expression(comp, "CTA Button", "Scale", """
freq = 1.5;
amp = 5;
v = 100 + Math.sin(time * freq * Math.PI * 2) * amp;
[v, v]
""")
```

### Countdown Timer

```python
set_expression(comp, "Timer Text", "Source Text", """
t = Math.max(0, Math.ceil(10 - time));
t.toString()
""")
```

### Progress Bar từ Null Controller

```python
# Null có slider "Progress" (0-100)
set_expression(comp, "Fill Bar", "Scale", """
ctrl = thisComp.layer("Controller Null");
pct = ctrl.effect("Progress")("Slider");
[pct, 100]
""")
```

---

## Lưu ý

- Expression lỗi → layer text đỏ; dùng `get_expression` để debug.
- `enable_expression(..., enabled=False)` để tắt tạm mà không mất expression.
- `link_properties` nhanh hơn viết expression cho simple 1-to-1 link.
- Expression chạy mỗi frame — tránh heavy computation trong loop lớn.
