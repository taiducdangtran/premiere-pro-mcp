---
version: 1.0.0
name: ae-compositing
description: |
  Compositing trong After Effects MCP: Track Matte, blend modes, pre-compose,
  Set Matte, alpha channel. Dùng khi: "track matte", "luma matte", "alpha
  matte", "blend mode AE", "pre-comp", "ghép layer AE", "composite text lên
  video", "text reveal", "shape reveal", "adjustment layer AE", "overlay
  đồ hoạ". Hub: ae-hub. Tách nền (green screen, rotobrush) → background-removal.
allowed-tools: Bash, Read, Write, Edit, TodoWrite
---

# ae-compositing — Compositing AE MCP

## Track Matte — Alpha vs Luma

| Loại | Matte source | Khi dùng |
|---|---|---|
| Alpha Matte | Kênh alpha của layer trên | Layer trên có alpha rõ ràng (shape, text) |
| Alpha Inverted | Alpha đảo ngược | Reveal ngược — vùng trong suốt trở thành mờ |
| Luma Matte | Độ sáng (luminance) | Matte từ footage thật, gradient |
| Luma Inverted | Luma đảo ngược | Vùng tối = hiện, vùng sáng = ẩn |

---

## 1. set_track_matte

```python
set_track_matte(
  compName="Main Comp",
  layerName="Video Fill",       # layer bị cắt theo matte
  matteName="Text Shape",       # layer ngay trên = matte
  matteType="Alpha"             # "Alpha" | "AlphaInverted" | "Luma" | "LumaInverted"
)
```

**Text Reveal (chữ hiện từ từ — classic):**
```python
# Stack: Text Shape (matte) ở trên, Video ở dưới
# → video chỉ hiện qua hình dạng chữ
set_track_matte(comp, "Video B-Roll", "Title Text", "Alpha")
# Animate Text Scale 0→100 → video "grow" theo hình chữ
set_keyframe(comp, "Title Text", "Scale", time=0.0, value=[0, 0])
set_keyframe(comp, "Title Text", "Scale", time=0.5, value=[100, 100])
apply_easy_ease(comp, "Title Text", "Scale")
```

**Shape Reveal (wipe qua shape):**
```python
# Solid màu trắng làm matte, animate Position để wipe
set_track_matte(comp, "Video Footage", "White Bar", "Luma")
set_keyframe(comp, "White Bar", "Position", time=0.0, value=[-960, 540])
set_keyframe(comp, "White Bar", "Position", time=0.6, value=[960, 540])
```

---

## 2. apply_set_matte — Matte từ Bất Kỳ Layer

Khi matte layer không nằm ngay trên fill layer:

```python
apply_set_matte(
  compName, layerName="Video Fill",
  matteLayer="Matte Shape",    # tên layer matte (bất kỳ vị trí)
  useForMatte="Alpha Channel", # "Alpha Channel" | "Luma" | "Red/Green/Blue"
  stretchMatteToFit=True,
  invertMatte=False
)
```

---

## 3. Blend Modes

```python
modify_layer(
  compName, layerName="Flare Overlay",
  blendMode="Screen"  # xem bảng bên dưới
)
```

| Blend Mode | Dùng khi |
|---|---|
| `Screen` | Light leak, lens flare, glow, particle |
| `Multiply` | Shadow overlay, grunge texture, vignette |
| `Add` | Light ray, neon glow, fire |
| `Overlay` | Tăng contrast + màu nhẹ |
| `SoftLight` | Color grade nhẹ, warm/cool wash |
| `Luminosity` | Giữ màu gốc, chỉ thay luminance |
| `Color` | Tint màu mà không đổi brightness |

---

## 4. Pre-Compose

```python
precompose_layers(
  compName="Main Comp",
  layerNames=["Lower Third BG", "Name Text", "Title Text"],
  newCompName="Lower Third PRE",
  moveAllAttributes=True    # True = layer attributes vào pre-comp
)
```

**Khi nào cần pre-comp:**
- Muốn apply 1 effect lên nhóm layer (không thể áp effect lên nhiều layer cùng lúc)
- Muốn animate nhóm layer như 1 đơn vị
- Stack effect phức tạp: pre-comp → apply effect lên toàn pre-comp

---

## 5. Adjustment Layer

```python
add_adjustment_layer(compName="Main Comp", layerName="Grade ADJ")
# Adjustment layer ảnh hưởng tất cả layer bên dưới
apply_effect(compName, "Grade ADJ", effectName="Lumetri Color")
# → grade toàn comp không destructive
```

---

## 6. Alpha Channel — Xử Lý

```python
# Giảm opacity tổng
modify_layer(compName, layerName="Overlay", opacity=75)

# Alpha adjust (mở rộng/thu hẹp vùng alpha)
apply_alpha_adjust(compName, layerName="Key Result",
  inputBlackAndWhite=[10, 245],  # clamp alpha range
  invertAlpha=False)

# Remove matte fringing sau khi key
apply_remove_matte(compName, layerName="Key Result",
  matteType="Black")  # "Black" | "White"
```

---

## 7. Workflow: Overlay Đồ Hoạ AE lên Footage Premiere

```python
# Trong AE:
# B1: Import footage Premiere vào AE
import_footage(filePath="/Volumes/Hi/footage/product_shoot.mp4")

# B2: Tạo comp match settings Premiere
create_composition("Overlay Comp", width=1920, height=1080,
  frameRate=30, duration=10.0)

# B3: Add footage làm base
add_av_layer("Overlay Comp", "product_shoot.mp4", startTime=0)

# B4: Build đồ hoạ (lower third, callout, etc.)
# → dùng ae-from-idea hoặc ae-motion

# B5: Pre-comp đồ hoạ
precompose_layers("Overlay Comp",
  layerNames=["Lower Third BG", "Name Text"],
  newCompName="Lower Third PRE")

# B6: Render PNG sequence với alpha
render_png_sequence_alpha("Overlay Comp",
  outputFolder="/Renders/overlay/")

# Trong Premiere:
# B7: Import PNG sequence → add lên track V2
# → Premiere tự nhận alpha, không cần key
```

## Lưu ý

- Track Matte: layer matte phải nằm NGAY TRÊN fill layer trong stack — `set_track_matte` tự xử lý nhưng cần đặt đúng.
- `apply_set_matte` linh hoạt hơn (matte layer bất kỳ vị trí) nhưng không live-link — nếu matte layer đổi tên thì mất link.
- Pre-comp sau khi đã set keyframe → keyframe vẫn giữ trong pre-comp, không mất.
