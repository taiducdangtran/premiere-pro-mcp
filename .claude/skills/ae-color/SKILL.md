---
version: 1.0.0
name: ae-color
description: |
  Color grading trong After Effects MCP: Lumetri, LUT, Color Finesse, ASC CDL,
  auto color match. Dùng khi: "color trong AE", "grade màu After Effects",
  "áp LUT trong AE", "color finesse", "CDL grade", "match màu AE", "color
  scopes AE", "suggest grade". Hub: ae-hub.
  Quy tắc TGLT: grade chính luôn ở Premiere. Grade trong AE chỉ khi cần
  match footage với đồ hoạ trong cùng 1 comp, hoặc pipeline yêu cầu.
allowed-tools: Bash, Read, Write, Edit, TodoWrite
---

# ae-color — Color Grading AE MCP

## Khi nào grade trong AE vs Premiere

| Tình huống | Grade ở đâu |
|---|---|
| Grade tổng cho timeline | **Premiere** (premiere-color-grading) |
| Footage trong AE comp cần match đồ hoạ | **AE** |
| Pipeline CDL từ DIT/colorist | **AE** (ASC CDL) |
| LUT creative cho MOGRT preview | **AE** |
| Match màu giữa các layer trong comp | **AE** |

---

## 1. Lumetri trong AE

```python
apply_lumetri(
  compName="Main Comp",
  layerName="Footage Layer",
  # Basic Correction
  temperature=10,      # ấm nhẹ
  tint=0,
  exposure=0.3,
  contrast=20,
  highlights=-20,
  shadows=15,
  whites=5,
  blacks=-5,
  saturation=110,
  # Creative
  look="",             # tên Look preset nếu có
  fadeFilm=0,
  vibrance=10
)
```

Đặt trên **Adjustment Layer** nếu muốn grade nhiều layer:
```python
add_adjustment_layer(compName, "Color Grade ADJ")
apply_lumetri(compName, "Color Grade ADJ",
  temperature=10, exposure=0.2, saturation=108)
```

---

## 2. apply_lut — LUT Creative

```python
apply_lut(
  compName, layerName="Footage",
  lutPath="/Volumes/Hi/LUTs/U-SONY-S-LOG3-V1-LTR.cube",
  intensity=100         # 0-100%
)
```

**LUT workflow TGLT:**
1. `apply_lut` với LUT kỹ thuật (S-Log3 → Rec.709) ở intensity 100%
2. `apply_lumetri` thêm grade creative lên trên

```python
# S-Log3 footage trong AE comp
apply_lut(comp, "Sony Footage", "/LUTs/U-SONY-S-LOG3-V1-LTR.cube", intensity=100)
apply_lumetri(comp, "Sony Footage", temperature=5, contrast=15, saturation=105)
```

---

## 3. suggest_color_grade — AI Suggest

```python
result = suggest_color_grade(
  compName, layerName="Footage",
  style="cinematic"    # "cinematic" | "vibrant" | "clean" | "warm" | "cool"
)
# Trả về params Lumetri gợi ý → apply thủ công hoặc tự động
apply_lumetri(comp, "Footage", **result.params)
```

---

## 4. apply_asc_cdl — CDL từ Colorist

ASC CDL (Slope/Offset/Power) là chuẩn trao đổi màu giữa DIT, colorist và editor:

```python
apply_asc_cdl(
  compName, layerName="Footage",
  slope=[1.05, 1.02, 0.98],     # R, G, B gain
  offset=[0.02, 0.0, -0.01],    # R, G, B lift
  power=[0.95, 0.98, 1.02],     # R, G, B gamma
  saturation=1.1
)
```

Nhận file `.cdl` từ colorist → parse và apply. CDL apply trước LUT creative.

---

## 5. auto_color_match — Match Giữa Layers

```python
auto_color_match(
  compName,
  sourceLayer="Reference Footage",   # layer màu chuẩn
  targetLayer="B-cam Footage"        # layer cần match về màu source
)
# AE tự phân tích histogram và apply correction
```

Dùng khi: multi-camera trong cùng 1 AE comp, footage iPhone + máy chính.

---

## 6. apply_color_scopes_check

```python
apply_color_scopes_check(
  compName, layerName="Final Grade",
  checkLegal=True,      # cảnh báo nếu vượt legal range (broadcast)
  checkPeak=True        # cảnh báo nếu peak > 235 (luma)
)
```

Chạy trước khi export để đảm bảo không clip.

---

## 7. apply_color_finesse_workflow — Grading Chuyên Sâu

```python
apply_color_finesse_workflow(
  compName, layerName="Footage",
  workflow="basic"      # "basic" | "advanced" | "log"
)
```

Color Finesse 3 mạnh hơn Lumetri — dùng khi cần:
- Secondary color correction chính xác hơn
- Multiple color wheels (lift/gamma/gain riêng biệt)
- Vectorscope / Waveform nội bộ AE

---

## 8. Workflow: Grade Footage trong AE Comp

```python
# B1: Setup
add_adjustment_layer(comp, "Master Grade")

# B2: Nếu có LUT kỹ thuật
apply_lut(comp, "Master Grade",
  lutPath="/LUTs/log_to_rec709.cube", intensity=100)

# B3: Grade creative (Lumetri)
apply_lumetri(comp, "Master Grade",
  temperature=8, contrast=18, highlights=-15,
  shadows=12, saturation=108, vibrance=8)

# B4: Nếu có CDL từ colorist
# apply_asc_cdl(comp, "Master Grade", slope=[...], offset=[...], power=[...])

# B5: Kiểm tra scopes
apply_color_scopes_check(comp, "Master Grade", checkLegal=True)

# B6: Render
render_prores(comp, "/Renders/graded.mov", codec="ProRes422HQ")
```

## Lưu ý

- Grade trong AE không thay thế grade trong Premiere — đây là correction cục bộ trong comp.
- Adjustment layer là non-destructive — tắt/bật để so sánh before/after.
- CDL apply TRƯỚC LUT creative (Slope/Offset/Power rồi mới Look LUT).
- `auto_color_match` là điểm bắt đầu tốt nhưng không chính xác 100% — cần manual fine-tune sau.
