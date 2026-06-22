---
version: 1.0.0
name: premiere-stabilization-qc
description: |
  Khâu 5b — Quy trình ổn định hình + QC trước render cho footage rung
  gimbal: chọn smoothing level Warp Stabilizer theo độ rung (30/50/80),
  detect over-stabilization (wobble jelly artifact), pre-render confidence
  check qua extract_frame N điểm, freeze-Ken-Burns fallback khi Warp
  thua. Dùng khi: "video bị rung", "gimbal vẫn rung", "Warp xong còn
  wobble", "stabilize sao cho mượt", "đứng yên Ken Burns thay vì Warp".
  Sub-skill của premiere-rescue-footage. Phần stabilizer pattern chung →
  premiere-motion-effects.
allowed-tools: Bash, Read, Write, Edit, TodoWrite
---

# Khâu 5b — Stabilization QC

Warp Stabilizer giải quyết 80% case nhưng không phải vạn năng. Footage
rung mạnh hoặc subject move + camera move cùng lúc → Warp trả về
"jello wobble" còn tệ hơn rung gốc. Skill này dạy chọn level đúng + QC
trước khi render.

> **Quan trọng:** Warp Stabilizer **chậm** — analyze 1 minute footage
> mất 30-90 giây background. Đừng apply lung tung rồi đợi. Chẩn đoán
> trước, apply 1 lần, QC, mới quyết định.

## Bước 1 — Chẩn đoán độ rung

Xem footage qua `extract_frame_from_source` tại 3-5 thời điểm cách
đều, Read tool đánh giá:

| Triệu chứng | Severity | Recipe |
|---|---|---|
| Rung nhẹ thấy đường viền chủ thể dao động ~1-2px | Light | Smoothness 30, Method "Position" |
| Rung trung bình thấy frame "lắc" 3-5px, người xem cảm nhận khó chịu | Medium | Smoothness 50, Method "Subspace Warp" |
| Rung nặng cận drone shake / handheld run | Heavy | Smoothness 80, Method "Position, Scale, Rotation" + crop |
| Rung + walk-and-talk MC đi quay | Mixed motion | Smoothness 50, fallback freeze nếu wobble |
| Pan whip nhanh + skew (rolling shutter) | RS + shake | `apply_rolling_shutter_repair` TRƯỚC, rồi Warp |

## Bước 2 — Apply theo level

### Tool: `stabilize_with_freeze_fallback` (orchestrator — RECOMMEND)

Wrapper đã có ở [src/tools/effects.ts:1724](../../src/tools/effects.ts#L1724) — gói Warp + lựa chọn freeze fallback khi Warp wobble:

```
stabilize_with_freeze_fallback(
  clip_id = "<clip>",
  smoothness = 50,                    # 30/50/80 theo bảng trên
  method = "Subspace Warp",            # "Position" | "Subspace Warp" | "Position, Scale, Rotation"
  rolling_shutter_ripple = "Enhanced", # bật nếu có pan/whip
  force_freeze = false,                # true = bỏ Warp, freeze + Ken Burns ngay
  ken_burns_zoom_pct = 105,            # zoom-in nhẹ tạo motion artificial khi freeze
  ken_burns_pan_x_pct = 0              # pan ngang
)
```

### Tool: `configure_warp_stabilizer` (manual config)

Khi cần điều chỉnh sâu (8 param):

```
configure_warp_stabilizer(
  clip_id, smoothness, method,
  framing,                    # "Stabilize Only" | "Stabilize, Crop" | "Stabilize, Crop, Auto-scale"
  crop_smooth_balance = 50,    # 0-100 (cao = crop nhiều, giữ smooth)
  maximum_scale = 110,         # zoom tối đa khi auto-scale (>100 = zoom in)
  additional_scale = 100,      # zoom thêm sau analysis
  rolling_shutter_ripple = "Automatic"  # "None" | "Automatic" | "Enhanced"
)
```

**Framing quyết định:**
- `Stabilize Only` — KHÔNG crop, viền đen ở rìa khi shake bị bù.
- `Stabilize, Crop` — crop fix, không zoom. Mất rìa frame.
- `Stabilize, Crop, Auto-scale` (default) — crop + zoom bù. Mất chi tiết rìa.

## Bước 3 — QC sau Warp (detect over-stabilization)

Sau khi Warp analyze xong, **bắt buộc** QC trước khi render:

### QC 1: Visual check via extract_frame

```
# Trước khi Warp (chưa apply): extract 5 frame
extract_frame_from_source(source_item_id, time_seconds=t1, format="jpg")
# Sau Warp: extract cùng 5 thời điểm
extract_frame_from_source(source_item_id, time_seconds=t1, format="jpg")
```

Read tool so sánh, check:
- [ ] Chủ thể có giữ vị trí ổn định không?
- [ ] Có "wobble" (background biến dạng cong cong)?
- [ ] Có "jello" (đường thẳng bẻ cong)?
- [ ] Có viền đen ở rìa (framing = "Stabilize Only")?

### QC 2: Wobble heuristic

Wobble xuất hiện khi Smoothness QUÁ CAO so với độ rung thực:
- Smoothness 80 áp lên rung nhẹ → wobble nặng
- Smoothness 30 áp lên rung nặng → vẫn rung

**Quy tắc:** nếu QC visual phát hiện wobble → **giảm Smoothness 20** rồi
re-apply. Đừng cố tăng (nghĩ "tăng thêm sẽ smooth hơn") — ngược lại.

### QC 3: Crop loss check

Framing = Auto-scale có thể zoom lên 110-130% tuỳ độ rung. Check:
- Subject (mặt MC, sản phẩm) còn trong frame không?
- Composition còn cân không (rule of thirds bị phá)?

Nếu crop quá nhiều → giảm `maximum_scale` hoặc chuyển sang `Stabilize, Crop`
(không zoom, chấp nhận rìa đen mỏng).

## Bước 4 — Fallback khi Warp thua

Khi nào fallback freeze-frame:
- Warp xong vẫn wobble, đã giảm Smoothness 2 lần vẫn không cứu.
- Footage quá ngắn (<2s) — Warp cần analysis window đủ dài.
- Camera xoay vòng tròn (Warp không xử lý rotation tốt).

### Recipe freeze + Ken Burns

```
stabilize_with_freeze_fallback(
  clip_id,
  force_freeze = true,           # bỏ Warp, dùng freeze
  ken_burns_zoom_pct = 110,      # zoom-in từ 100 → 110 trong duration clip
  ken_burns_pan_x_pct = 5        # pan ngang 5% tạo cảm giác camera move
)
```

Output: clip đứng yên + Ken Burns animation giả motion. Mượt 100% nhưng
mất "feel" thật của camera. Dùng cho B-roll product shot, KHÔNG dùng cho
talking-head MC (sẽ rất kỳ).

### Recipe alternative: cut-around

Nếu cảnh không bắt buộc (B-roll filler):
1. Cut cảnh rung ra khỏi timeline.
2. Bù bằng cảnh khác từ source (query bin qua [premiere-asset-library](../premiere-asset-library/SKILL.md)).
3. Adjust audio timing cho khớp lời thoại.

## Threshold matrix tham khảo

| Footage | Smoothness | Method | Framing | RS Ripple |
|---|---|---|---|---|
| Gimbal Pro ổn định (DJI RS3, Ronin) | 20-30 | Subspace Warp | Auto-scale | None |
| Gimbal nhẹ (DJI OM, smartphone gimbal) | 40-50 | Subspace Warp | Auto-scale | Automatic |
| Handheld có cố gắng giữ | 50-60 | Position, Scale, Rotation | Crop | Automatic |
| Handheld walk-and-talk | 60-70 | Subspace Warp | Auto-scale | Enhanced |
| Drone shake (gió) | 70-80 | Position, Scale, Rotation | Auto-scale | None |
| Drone whip pan nhanh | 60 | Subspace Warp | Auto-scale | Enhanced |
| Run-and-gun cận chiến tranh | 80 (max) | Position, Scale, Rotation | Auto-scale | Enhanced |

## Rolling shutter — khi nào dùng tool riêng

Nếu pan/whip mà KHÔNG rung, dùng tool độc lập (không cần Warp full):

```
apply_rolling_shutter_repair(
  clip_id,
  rolling_shutter_rate = 50,    # 0-100, mặc định 50
  scan_direction = "Top -> Bottom",
  method = "Warp",               # "Warp" | "Pixel Motion"
  pixel_motion_detail = 50       # nếu method = Pixel Motion
)
```

Khi nào dùng:
- Subject cố định, camera pan ngang nhanh tạo skew.
- Whip pan vào sản phẩm tạo "wobble jello" mặc dù không rung.

## Khi nào KHÔNG dùng skill này

- Stabilize basic không phức tạp → `premiere-motion-effects` (đã có pattern).
- Footage rung cộng exposure cháy → fix exposure trước (`premiere-exposure-rescue`), rồi stabilize.
- Audio rung do mic gắn camera → `premiere-audio-post` (DeNoise/wind reduction).

## Limitation đã document

- **Warp Stabilizer analysis là async** — gọi xong tool trả `analysis_status` polling. Đợi background analyze xong (banner Premiere báo "Stabilization complete") rồi mới QC.
- **Face tracking mask** — BLOCKED trên 26.2.2 (xem B4-3 BACKLOG). Không thể auto-mask khuôn mặt khi stabilize có panning.
- **Time remapping keyframe** — BLOCKED. Speed ramp variable không khả thi qua MCP; chỉ speed flat qua `speed_change`.
