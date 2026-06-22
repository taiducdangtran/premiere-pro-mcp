---
version: 1.0.0
name: ae-render
description: |
  Render và xuất file từ After Effects MCP: Render Queue, AME, ProRes,
  H.264, PNG sequence alpha, DPX/EXR. Dùng khi: "render AE", "xuất từ
  After Effects", "render composition", "output module", "render queue",
  "gửi sang AME", "xuất ProRes", "xuất alpha", "render MOGRT", "xuất
  PNG sequence", "render nhiều comp". Hub: ae-hub.
allowed-tools: Bash, Read, Write, Edit, TodoWrite
---

# ae-render — Render & Output AE MCP

## Chọn format

| Output | Tool | Khi dùng |
|---|---|---|
| ProRes 422 / 4444 | `render_prores` | MOGRT cho Premiere, master archive |
| H.264 MP4 | `render_h264_advanced` | Preview nhanh, client review |
| PNG sequence + alpha | `render_png_sequence_alpha` | Đồ hoạ overlay cần alpha |
| DPX / EXR | `render_dpx_exr` | VFX handoff, CGI pipeline |
| Batch nhiều comp | `render_queue_batch` | Render tất cả comp trong project |
| Background (AME) | `send_to_ame` | Render nền trong khi vẫn làm việc |

---

## 1. render_prores — Master Output

```python
render_prores(
  compName="Lower Third v2",
  outputPath="/Volumes/Hi/Renders/lower_third_v2.mov",
  codec="ProRes422",    # "ProRes422" | "ProRes422HQ" | "ProRes4444"
  includeAlpha=False    # True khi cần alpha channel (dùng ProRes4444)
)
```

**TGLT convention:**
- MOGRT candidate → `ProRes4444` + `includeAlpha=True`
- Master review → `ProRes422HQ`
- Archive thường → `ProRes422`

---

## 2. render_h264_advanced — Preview

```python
render_h264_advanced(
  compName="Title Card",
  outputPath="/tmp/preview_title.mp4",
  quality=85,          # 0-100
  maxBitrate=20,       # Mbps
  audioBitrate=320     # kbps
)
```

Chỉ dùng H.264 cho preview hoặc client review. Không dùng làm nguồn để import lại AE.

---

## 3. render_png_sequence_alpha — Overlay có Alpha

```python
render_png_sequence_alpha(
  compName="Particle Burst",
  outputFolder="/Renders/particle_burst/",
  startFrame=0,
  endFrame=90   # 3s × 30fps
)
# Output: particle_burst_0000.png, 0001.png, ... 0090.png
```

Import vào Premiere: `import_image_sequence` với folder trên.

---

## 4. render_dpx_exr — VFX Handoff

```python
# EXR cho CGI composite (32-bit float, multiple passes)
render_dpx_exr(
  compName="VFX Comp",
  outputFolder="/Renders/vfx_exr/",
  format="EXR",        # "DPX" | "EXR"
  bitDepth=32
)
```

---

## 5. send_to_ame — Render Nền

```python
# Gửi sang Adobe Media Encoder để render trong khi tiếp tục làm AE
send_to_ame(
  compName="Final Comp",
  preset="H.264 Match Source High Bitrate",
  outputPath="/Renders/final.mp4"
)
```

AME chạy nền — AE vẫn responsive. Kiểm tra tiến trình trong AME Queue.

---

## 6. render_queue_batch — Render Nhiều Comp

```python
# Render tất cả comp được đánh dấu trong project
render_queue_batch(
  comps=[
    {"name": "Lower Third v1", "output": "/Renders/lt_v1.mov", "preset": "ProRes422"},
    {"name": "Lower Third v2", "output": "/Renders/lt_v2.mov", "preset": "ProRes422"},
    {"name": "Title Card",     "output": "/Renders/title.mov", "preset": "ProRes4444"}
  ]
)
```

---

## 7. Trước khi Render

```python
# Luôn save trước
save_project()

# Kiểm tra output folder
folder = get_output_folder()
print(folder)   # xác nhận path đúng

# Xem preset có sẵn
presets = list_render_presets()
```

---

## 8. Workflow: Render MOGRT cho Premiere

```python
# B1: Save project
save_project()

# B2: Validate comp trước khi render
validate_for_mogrt_export(compName="Lower Third MOGRT")
# Fix lỗi nếu có (font missing, unsupported effect)

# B3: Render ProRes4444 với alpha
render_prores(
  compName="Lower Third MOGRT",
  outputPath="/Volumes/Hi/MOGRTs/lower_third.mov",
  codec="ProRes4444",
  includeAlpha=True
)

# B4: Import vào Premiere
# → dùng import_footage trong Premiere MCP
```

## Lưu ý

- AE mặc định render từ **RAM preview** nếu comp đã được preview — nhanh hơn render từ đầu.
- `reduce_project()` trước khi archive: loại bỏ footage không dùng, giảm project size.
- EXR 32-bit float rất nặng — chỉ dùng khi pipeline CGI yêu cầu.
- ProRes4444 có alpha nhưng file lớn hơn ProRes422 khoảng 2×.
