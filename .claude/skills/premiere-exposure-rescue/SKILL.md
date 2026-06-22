---
version: 1.0.0
name: premiere-exposure-rescue
description: |
  Khâu 6b — Cứu footage exposure baked: cháy sáng (clipped highlights),
  tối quá (crushed shadows), khoảng động hẹp (low dynamic range), LUT
  S-Log3/V-Log/A-Log chưa khử. Recipe Lumetri Basic Correction với
  threshold cụ thể + LUT route. Dùng khi: "video tối quá", "footage
  cháy sáng", "không thấy chi tiết bóng tối", "highlights blown",
  "cảnh trong nhà tối, ngoài trời sáng" (mixed exposure), "footage
  S-Log3 chưa khử log". Sub-skill của premiere-rescue-footage. Phần
  shot-matching đồng bộ nhiều cảnh → premiere-shot-matching-advanced.
allowed-tools: Bash, Read, Write, Edit, TodoWrite
---

# Khâu 6b — Exposure rescue

Cứu footage exposure baked KHÔNG cùng quy trình với color grading thường.
Grade là tinh chỉnh tông; rescue là kéo lại detail bị clipped/crushed —
có giới hạn vật lý: footage cháy 100% (255,255,255) thì KHÔNG cứu được,
chỉ giả chi tiết bằng noise/grain.

> **Diagnose first, fix second:** xem khung hình qua
> `extract_frame_from_source` trước. Lumetri Scope (UI) cho biết white
> level vs black level — nếu chạm 0 hay 255 hoàn toàn thì baked, fix
> chỉ là giảm thiệt hại.

## Bước 1 — Chẩn đoán

| Triệu chứng | Diagnose | Cứu được? |
|---|---|---|
| Trời/đèn trắng bệt, không gradient | Highlights blown | ❌ Cứu được ~10-15% |
| Bóng đen hoàn toàn, không noise | Shadows crushed | ❌ Cứu được ~20% |
| Tổng thể xám đục, không đen-trắng rõ | Low contrast / log footage chưa khử | ✅ Cứu tốt |
| Cảnh trong-nhà tối, ngoài trời sáng cùng frame | Mixed exposure | ⚠️ Cần HSL Secondary + mask (mask UI-only trên 26.2.2) |
| Tone da xám/vàng/xanh | White balance lệch | ✅ Cứu tốt (Temperature/Tint) |
| Footage "phẳng" sau khi import S-Log3/V-Log | Log gamma chưa convert | ✅ Áp LUT |

## Bước 2 — Recipe theo loại

### Recipe A — Underexposed (tối quá)

Tool: `color_correct` (đã verified ở [src/tools/effects.ts:339](../../src/tools/effects.ts#L339))

| Severity | Exposure | Shadows | Whites | Contrast | Saturation |
|---|---|---|---|---|---|
| Light (1 stop dưới) | +0.5 | +20 | +10 | +5 | +5 |
| Medium (1.5 stop) | +1.0 | +35 | +20 | +10 | +10 |
| Heavy (2 stop) | +1.5 | +50 | +30 | +15 | +15 |

**Lưu ý:**
- Đẩy Shadows + > 50 sẽ lộ noise nền — cân nhắc apply_dust_and_scratches sau.
- Tăng Saturation BÙ vì lift exposure làm desaturate.
- Không áp Highlights+ khi đang dưới sáng — sẽ làm bệt phần trung tính.

### Recipe B — Overexposed (cháy sáng)

| Severity | Exposure | Highlights | Whites | Blacks | Contrast |
|---|---|---|---|---|---|
| Light (1 stop trên) | -0.3 | -20 | -10 | +5 | +5 |
| Medium (1.5 stop) | -0.7 | -50 | -25 | +10 | +10 |
| Heavy (2 stop, blown) | -1.0 | -80 | -40 | +15 | +15 |

**Lưu ý:**
- Highlights− kéo lại từ vùng pixel ~180-240; pixel 255 vẫn 255 (không cứu).
- Sau khi giảm exposure, bù lại bằng Blacks+ và Contrast+ để tránh ảnh đục.
- Cháy nặng nhất: cân nhắc xoá cảnh hỏng (cut-around) thay vì fix.

### Recipe C — Low contrast / log footage

Footage Sony S-Log3, Panasonic V-Log, Canon C-Log, Z-Cam Z-Log: import
nhìn rất xám, đó là footage chưa khử log.

**Bước 1: Áp LUT conversion trước**
```
apply_lut(
  node_id = "<clip_id>",
  lut_path = "<path tới LUT>"
)
```
LUT TGLT đã có (qua [premiere-asset-library](../premiere-asset-library/SKILL.md)):
- `U-SONY-S-LOG3-V1-LTR.cube` cho Sony S-Log3
- (query thêm qua catalog nếu thiếu)

**Bước 2: Fine-tune sau LUT**
LUT cho output xấp xỉ Rec.709, nhưng vẫn cần grade nhẹ:
- Contrast +5…+10
- Saturation +5
- Whites/Blacks về điểm anchor (xem Scope)

### Recipe D — White balance lệch (ám xanh/vàng)

| Tình trạng | Temperature | Tint |
|---|---|---|
| Ám xanh (đèn LED lạnh, ngoài trời mây) | +20…+40 (ấm lên) | +5 (bù hồng) |
| Ám vàng (đèn warm tungsten) | -30…-50 (lạnh đi) | -5 |
| Ám hồng (đèn fluorescent) | 0 | -15…-25 (sang xanh) |
| Ám xanh lá (đèn fluorescent cũ) | 0 | +10…+20 (sang hồng) |

Sản phẩm TGLT (lò nướng, máy lọc nước…): tone trung tính, hơi ấm nhẹ
+10/+5 thường ổn (tham khảo [premiere-color-grading](../premiere-color-grading/SKILL.md) §Basic Correction).

### Recipe E — Mixed exposure (frame có vùng cháy + vùng tối)

VÍ DỤ: cảnh phỏng vấn trong nhà, cửa sổ phía sau cháy trắng.

**Tool MCP có giới hạn:** mask custom/bezier BLOCKED trên Premiere 26.2.2
(xem [BLOCKED.md](../../docs/bugs/BLOCKED.md)).

**Workaround:**
1. `apply_track_matte_key` (v1.2.54) + matte content vẽ thủ công ở V2.
2. Dùng `apply_crop_mask` (rectangular) nếu vùng cháy rectangular (vd. cửa sổ).
3. Hoặc cut-around: cắt frames cảnh đó nếu không quan trọng.

## Bước 3 — Verify

```
extract_frame_from_source(source_item_id, time_seconds, format="jpg")
→ Read tool đọc image trước-sau, mô tả diff.
```

Check:
- [ ] Highlights còn detail (không bệt trắng) — nếu cháy không cứu được, ghi nhận.
- [ ] Shadows mở (thấy detail tóc/quần áo tối) — nếu noise lộ, cần denoise.
- [ ] Tone da MC còn ấm (không xanh/xám) — Temperature OK chưa.
- [ ] Saturation tổng không "rực" — TGLT brand "sạch hiện đại".

## Khi nào KHÔNG dùng skill này

- Color grading sáng tạo (look thương hiệu, mood tone) → `premiere-color-grading`.
- Đồng bộ màu giữa nhiều cảnh đã exposure OK → `premiere-shot-matching-advanced`.
- Skin tone tuning cho MC (đã grade exposure rồi) → `premiere-color-grading` §MC skin pipeline hoặc `apply_mc_look` wrapper.

## Limitation đã document

- **Lumetri Auto button** (Adobe có ở UI) — không expose qua DOM API. Manual values bảng trên là baseline; tinh chỉnh thêm bằng eye.
- **Lumetri Match Color** (Adobe có) — chưa expose. Dùng `copy_effect_values` từ clip ref nếu cần (xem `premiere-shot-matching-advanced`).
- **HSL Secondary picker range** — DOM không có color picker. Bảng giá trị HSL Secondary chỉ set value sau khi user/editor đã pick range trên UI.
