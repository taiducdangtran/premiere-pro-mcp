# Plan — Workflow wrapper cho `apply_transform` + `apply_magnify`

> Tạo ngày: 2026-05-20
> Trạng thái: **✅ SHIPPED + VERIFIED LIVE v1.2.45 (2026-05-23, Premiere 26.2.2)**. Cả 2 wrapper + bonus `apply_product_callout` (P1 #4 editor-feedback) đã code, ship, verify live trên clip 000f44bc — keyframe round-trip + interpolation PASS đầy đủ. Chi tiết verify: [editor-feedback-2026-05.md §Batch A](editor-feedback-2026-05.md).
> Liên quan skill: [tglt-motion-effects](../../.claude/skills/tglt-motion-effects)

## Bối cảnh

Hai tool đã có trong codebase nhưng mới chỉ ở mức "add effect + set giá trị tĩnh". Workflow editor thực tế (TGLT style A/B/C) cần animation có ý đồ — phải gọi tay `add_keyframe` lên từng property của effect component, nhiều bước, dễ sai tên property.

| Tool | Vị trí | Hiện tại làm | Còn thiếu |
|---|---|---|---|
| `apply_transform` | [src/tools/effects.ts:5225](../../src/tools/effects.ts#L5225) | Add effect Transform + set Scale/Skew/Shutter Angle/Opacity tĩnh | Wrapper animation (punch-in / whip-zoom có motion blur) |
| `apply_magnify` | [src/tools/effects.ts:8354](../../src/tools/effects.ts#L8354) | Add effect Magnify + set Center/Magnification/Size/Feather tĩnh | Wrapper animation (callout highlight / lăn kính lúp) |

## TODO — session tiếp theo

### Pre-work — smoke test ✅ PASS (2026-05-22, Premiere 26.2.2 / MCP 1.2.42)

- [x] Verify `add_keyframe` nhắm trúng property của **component effect**. **PASS** trên cả 2:
  - Transform (`AE.ADBE Geometry`) / `Scale Width`: add_keyframe t=0→100, t=0.2→130 → `get_keyframes` trả `isTimeVarying:true` + đúng 2 key.
  - Magnify (`AE.ADBE Magnify`) / `Magnification`: add_keyframe t=0→100, t=0.3→180 → đọc ngược đúng 2 key.
- [x] `set_keyframe_interpolation` bezier trên key component: PASS (`set:true`).
- **⚠️ Lưu ý build wrapper:** tham chiếu effect qua **matchName** (`AE.ADBE Geometry` / `AE.ADBE Magnify`), KHÔNG dùng displayName — Magnify giờ là "Magnify (Legacy)" sau rename sweep #39a; gọi `add_keyframe(effect_name="Magnify")` → "Effect not found". `add_keyframe` match cả displayName lẫn matchName ⇒ truyền matchName an toàn nhất.
- **Lưu ý Transform:** `Uniform Scale` mặc định `false` trên Transform (khác Motion) → khi punch-in cần keyframe cả `Scale Width` lẫn `Scale Height`, hoặc set Uniform Scale=true trước. Shutter Angle bị gate bởi `Use Composition's Shutter Angle`=true → muốn custom shutter phải set field đó = false.

### Wrapper 1 — `apply_punch_in_with_blur`

Encapsulate flow:
1. `apply_transform` set scale + shutter_angle (vd 180–360°)
2. `add_keyframe` Scale Width + Scale Height tại t=start (giá trị `from_scale`)
3. `add_keyframe` Scale Width + Scale Height tại t=start+duration (giá trị `to_scale`)
4. `set_keyframe_interpolation` ease-out hoặc bezier

Params đề xuất:
- `node_id`, `from_scale` (default 100), `to_scale` (default 130),
  `duration_seconds` (default 0.2 = whip), `anchor_x/y` (default 0.5),
  `shutter_angle` (default 180), `ease` (`linear` | `ease_out` | `ease_in_out`)

Use case: Style A unboxing — whip-zoom vào tem hãng / cổng kết nối có nhoè chuyển động.

### Wrapper 2 — `apply_magnify_callout`

Encapsulate flow:
1. `apply_magnify` set shape + center + magnification + size + feather
2. `add_keyframe` Magnification: 100 (t=start) → target (t=start+ramp_in) → target (giữ hold) → 100 (t=end)
3. `set_keyframe_interpolation` ease in/out cho mượt
4. Optional: `add_keyframe` Center để lăn kính lúp

Params đề xuất:
- `node_id`, `target_x`, `target_y`, `magnification` (default 180),
  `size_px` (default 200), `feather_px` (default 20),
  `start_seconds`, `ramp_in_seconds` (default 0.3),
  `hold_seconds`, `ramp_out_seconds` (default 0.3),
  `shape` (`circle` | `square`)

Use case: Style B presenter tutorial — soi vào button trên UI / nhãn sản phẩm rồi thả ra.

### Documentation

- [ ] Cập nhật skill [tglt-motion-effects](../../.claude/skills/tglt-motion-effects) — thêm 2 wrapper vào catalog "punch-in / Ken Burns" và "callout highlight".
- [ ] CHANGELOG entry khi release: nhóm wrapper convenience (không phải bug fix).

## Lưu ý kiến trúc

- Đây là **wrapper convenience** quanh tools sẵn có (pattern đã ghi trong [plan.md §9](plan.md)). Không thêm primitive mới.
- Cả 2 tool gốc đều **video-only** → wrapper inherit constraint.
- `apply_transform` không phụ thuộc QE để set keyframe (dùng DOM `components[].properties[].addKey`), nhưng tool gốc dùng QE để **add effect**. Wrapper cần handle case effect đã tồn tại (re-run idempotent).
