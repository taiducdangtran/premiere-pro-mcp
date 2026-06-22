---
version: 1.0.0
name: ae-3d
description: |
  3D layers, camera và đèn trong After Effects MCP. Dùng khi: "3D trong AE",
  "camera AE", "tạo camera After Effects", "đèn AE", "depth of field",
  "3D layer", "parallax", "logo reveal 3D", "camera bay vào", "null 3D rig",
  "camera tracker", "attach đồ hoạ vào cảnh thật". Hub: ae-hub.
allowed-tools: Bash, Read, Write, Edit, TodoWrite
---

# ae-3d — 3D Layers, Camera & Đèn

## Bật 3D cho Layer

Tất cả mọi thứ bắt đầu từ đây — layer phải là 3D mới có Z-depth và chịu tác động camera/đèn:

```python
set_3d_layer(compName, layerName="Logo", enable=True)
# Sau khi bật: layer có thêm axis Z — Position thành [x, y, z]
```

---

## 1. Camera

### One-node vs Two-node

| Loại | Đặc điểm | Khi dùng |
|---|---|---|
| One-node | Chỉ có Position + Rotation — bay tự do | Fly-through, orbit phức tạp |
| Two-node | Có Position + Point of Interest — luôn nhìn vào 1 điểm | Logo reveal, product shot |

```python
add_camera_layer(
  compName="Main Comp",
  layerName="Main Camera",
  preset="50mm",           # "15mm" | "24mm" | "35mm" | "50mm" | "85mm" | "135mm"
  cameraType="TwoNode"     # "OneNode" | "TwoNode"
)
```

**Focal length TGLT:**
- `35mm` — góc rộng vừa, perspective tự nhiên (phổ biến nhất)
- `50mm` — gần mắt người — clean, formal
- `85mm` — telephoto nhẹ — nén không gian, product shot đẹp

### Animate Camera

```python
# Camera bay vào (Z move)
set_keyframe(comp, "Main Camera", "Position",
  time=0.0, value=[960, 540, -2000])   # xa
set_keyframe(comp, "Main Camera", "Position",
  time=1.5, value=[960, 540, -500])    # gần
apply_easy_ease(comp, "Main Camera", "Position")

# Camera orbit quanh subject (angle)
set_keyframe(comp, "Main Camera", "Y Rotation", time=0.0, value=-45)
set_keyframe(comp, "Main Camera", "Y Rotation", time=2.0, value=45)
apply_easy_ease(comp, "Main Camera", "Y Rotation")
```

---

## 2. Depth of Field

```python
set_camera_depth_of_field(
  compName, cameraName="Main Camera",
  enabled=True,
  focusDistance=500,    # pixel — khoảng cách từ camera đến vùng focus
  aperture=50,          # f-stop nhỏ = bokeh mạnh; lớn = sâu trường ảnh
  blurLevel=100         # % blur intensity
)
```

**Focus Pull (rack focus):**
```python
# Focus từ background vào foreground
set_keyframe(comp, "Main Camera", "Focus Distance", time=0.0, value=1000)
set_keyframe(comp, "Main Camera", "Focus Distance", time=1.0, value=300)
apply_easy_ease(comp, "Main Camera", "Focus Distance")
```

---

## 3. Lights

```python
add_light_layer(
  compName,
  layerName="Key Light",
  lightType="Spot",     # "Ambient" | "Point" | "Spot" | "Parallel"
  color=[255, 245, 220],  # ấm, key light
  intensity=100
)
```

| Light Type | Dùng khi |
|---|---|
| `Ambient` | Sáng toàn cảnh đều, không shadow |
| `Point` | Bóng đèn, tỏa ra mọi hướng |
| `Spot` | Chiếu hướng có góc — stage lighting, dramatic |
| `Parallel` | Ánh sáng mặt trời — parallel rays |

**3-Point Lighting cơ bản:**
```python
add_light_layer(comp, "Key Light",   "Spot",  color=[255,245,220], intensity=100)
add_light_layer(comp, "Fill Light",  "Point", color=[220,230,255], intensity=40)
add_light_layer(comp, "Back Light",  "Spot",  color=[255,255,255], intensity=60)
```

---

## 4. Null Layer làm 3D Rig

Null layer = invisible controller — parent camera hoặc nhiều layer vào null để animate cùng lúc:

```python
add_null_layer(compName, layerName="Camera Rig", is3D=True)
set_3d_layer(comp, "Camera Rig", enable=True)

# Parent camera vào null
modify_layer(comp, "Main Camera", parentLayer="Camera Rig")

# Animate null → camera theo
set_keyframe(comp, "Camera Rig", "Y Rotation", time=0.0, value=0)
set_keyframe(comp, "Camera Rig", "Y Rotation", time=3.0, value=360)
# Camera orbit 360° quanh null mà không cần chỉnh Point of Interest thủ công
```

---

## 5. Z-Depth Parallax

Sắp xếp layer theo Z để tạo hiệu ứng parallax khi camera di chuyển:

```python
# Background xa nhất
set_3d_layer(comp, "BG Sky", enable=True)
set_keyframe(comp, "BG Sky", "Position", time=0, value=[960, 540, 2000])

# Midground
set_3d_layer(comp, "MG Buildings", enable=True)
set_keyframe(comp, "MG Buildings", "Position", time=0, value=[960, 540, 500])

# Foreground (gần camera nhất)
set_3d_layer(comp, "FG Logo", enable=True)
set_keyframe(comp, "FG Logo", "Position", time=0, value=[960, 540, 0])

# Camera di chuyển sang phải → các layer parallax với nhau
set_keyframe(comp, "Main Camera", "Position", time=0.0, value=[0, 540, -500])
set_keyframe(comp, "Main Camera", "Position", time=3.0, value=[400, 540, -500])
```

---

## 6. 3D Camera Tracker — Attach vào Cảnh Thật

```python
# B1: Add Camera Tracker effect lên footage
add_3d_camera_tracker_effect(compName, layerName="Footage")

# B2: Analyze (AE tự track)
analyze_motion_track(compName, "Footage", trackType="3DCameraTracker")

# B3: Attach đồ hoạ vào track point
apply_tracker_to_layer(
  compName,
  trackerLayer="Footage",
  targetLayer="Logo 3D",
  trackPoint={"x": 960, "y": 540}   # pick point trên screen
)
```

---

## 7. Workflow: Logo Reveal 3D

```python
# B1: Setup comp 10s
create_composition("Logo Reveal 3D", 1920, 1080, 30, 10.0)

# B2: Import logo (PNG với alpha)
import_footage("/assets/logo_white.png")
add_av_layer("Logo Reveal 3D", "logo_white.png", startTime=0)
set_3d_layer("Logo Reveal 3D", "logo_white.png", enable=True)

# B3: Camera 35mm, Two-node
add_camera_layer("Logo Reveal 3D", "Reveal Cam", preset="35mm", cameraType="TwoNode")

# B4: Camera bay vào từ xa
set_keyframe("Logo Reveal 3D", "Reveal Cam", "Position",
  time=0.0, value=[960, 540, -3000])
set_keyframe("Logo Reveal 3D", "Reveal Cam", "Position",
  time=2.0, value=[960, 540, -600])
apply_easy_ease("Logo Reveal 3D", "Reveal Cam", "Position")

# B5: Depth of field — focus pull vào
set_camera_depth_of_field("Logo Reveal 3D", "Reveal Cam",
  enabled=True, focusDistance=600, aperture=80, blurLevel=100)
set_keyframe("Logo Reveal 3D", "Reveal Cam", "Focus Distance",
  time=0.0, value=3000)
set_keyframe("Logo Reveal 3D", "Reveal Cam", "Focus Distance",
  time=2.0, value=600)

# B6: Light
add_light_layer("Logo Reveal 3D", "Key", "Spot", intensity=100)

# B7: Render ProRes4444 với alpha
render_prores("Logo Reveal 3D", "/Renders/logo_reveal.mov",
  codec="ProRes4444", includeAlpha=True)
```

## Lưu ý

- Layer phải bật 3D (`set_3d_layer`) trước khi đặt Z keyframe — không thì Z bị ignore.
- Camera chỉ ảnh hưởng layer 3D — layer 2D luôn fill screen (như HUD overlay).
- Depth of Field nặng render — bật sau khi animation xong, tắt khi preview.
- Null rig là pattern bắt buộc khi orbit phức tạp (gimbal lock với one-node camera thẳng).
