---
version: 2.0.0
name: premiere-video-editing
description: |
  HUB điều hướng cho thư viện kỹ năng dựng video Premiere Pro của Thế Giới Lọc
  Tổng / Thế Giới Điện Giải — đúc kết từ 411 project thật của 3 editor
  (ĐỨC, HUY DƯƠNG, PVH). Dùng khi người dùng muốn "dựng video", "edit video",
  "làm video review/đập hộp/TVC/hướng dẫn", "setup project Premiere", hoặc
  chưa rõ cần khâu nào. Skill này XÁC ĐỊNH style + khâu rồi chỉ sang skill con
  chuyên biệt (premiere-style-*, premiere-project-setup, premiere-cut-rhythm, premiere-transitions,
  premiere-motion-effects, premiere-effects-palette, premiere-color-grading, premiere-audio-post, premiere-graphics-mogrt,
  premiere-export-delivery, premiere-asset-library). Tự động hoá qua Premiere Pro MCP.
  KHÔNG dùng cho: tạo ảnh/video AI, chỉnh sửa code MCP server.
argument-hint: "[tác-vụ hoặc loại video] [đường-dẫn-project]"
allowed-tools: Bash, Read, Write, Edit, TodoWrite
---

# TGLT — Hub dựng video Premiere Pro

Đây là **bộ điều hướng** cho thư viện skill dựng video. Bản thân hub không chứa
chi tiết thao tác — nó giúp chọn **đúng style** và **đúng skill con** cho việc
đang làm. Mọi kỹ thuật đúc kết từ **411 project Premiere Pro thật** (ĐỨC 147 ·
HUY DƯƠNG 107 · PVH 155, gồm cả `#recycle`).

## Bước 0 — Luôn làm trước

1. Kiểm tra kết nối Premiere Pro MCP: `mcp__premiere-pro__ping`.
2. Xác định **style** (xem bảng) — quyết định công thức dựng.
3. Xác định **đang ở khâu nào** → mở skill con tương ứng.

## Chọn style (xác định 1 lần, trước khi chạm timeline)

| Video là gì? | Style | Skill style pack |
|---|---|---|
| Đập hộp / explainer / showcase / TVC sản phẩm, đồ hoạ làm trong Premiere | **A** | `premiere-style-showcase` |
| Review/hướng dẫn có người nói trước máy suốt video | **B** | `premiere-style-presenter` |
| TVC / branding / podcast / phỏng vấn, motion graphics làm ở After Effects | **C** | `premiere-style-tvc` |

Style pack mô tả công thức *riêng* của từng editor. Các khâu *chung* nằm ở
technique skills bên dưới.

## Pipeline 8 bước → skill phụ trách

| Bước | Việc | Skill con |
|---|---|---|
| 1 | Setup project, bin, sequence, track, đặt tên | `premiere-project-setup` |
| 1b | Offline media relink + proxy 4K | `premiere-offline-proxy-workflow` |
| 2–3 | Dựng thô + cắt tinh theo nhịp / lời nói | `premiere-cut-rhythm` |
| 4 | Ráp transition (Cross Dissolve, Impact, audio xfade) | `premiere-transitions` |
| 5 | Effect & motion (Transform, Mask, Ultra Key, Stabilizer) | `premiere-motion-effects` |
| 5c | Effect palette (Mosaic, Echo, Posterize, Basic 3D, Wipe, Noise…) | `premiere-effects-palette` |
| 5b | Stabilization QC (rung gimbal, Warp confidence) | `premiere-stabilization-qc` |
| 6 | Color grading (Lumetri, adjustment layer, shot match) | `premiere-color-grading` |
| 6b | Exposure rescue (cháy/tối/log footage) | `premiere-exposure-rescue` |
| 6c | Shot matching cross-camera | `premiere-shot-matching-advanced` |
| 7 | Audio (voice cleanup, BGM ducking, SFX) | `premiere-audio-post` |
| 8 | Đồ hoạ + xuất (text/MOGRT, intro/outro, render 16:9 + 9:16) | `premiere-graphics-mogrt` + `premiere-export-delivery` |
| QC | Verify trước render (8 gate checklist) | `premiere-quality-gates` |
| — | Tìm & dùng asset (MOGRT/SFX/LUT/overlay) | `premiere-asset-library` |
| — | Build MOGRT mới từ ý tưởng | `ae-from-idea` |
| — | Chữa cháy footage (HUB rescue) | `premiere-rescue-footage` |
| — | Threshold matrix tham chiếu (warp/lumetri/audio) | `premiere-decision-support` |

## Cách dùng hub

1. Nếu người dùng nói chung chung ("dựng giúp video này") → hỏi style + khâu,
   rồi điều hướng. Nếu nói rõ khâu ("color cho clip này") → mở thẳng skill khâu đó.
2. Một project trọn vẹn: đi tuần tự bước 1→8, mỗi bước gọi skill con tương ứng.
3. Sau mỗi nhóm thay đổi lớn: `save_project`.
4. Cần asset (MOGRT, SFX, transition preset, LUT, overlay) ở bất kỳ bước nào →
   `premiere-asset-library`.

## Quy ước bất biến (mọi style)

- 1 project = 1 video. Sequence 1920×1080, 30fps (29.97 nếu footage 29.97), 48kHz.
- **Mọi project xuất 2 tỉ lệ:** 16:9 và 9:16 (hậu tố `_(Dọc)`).
- Đặt tên: `<STT>. <Tên> [SOF-xxxx]`.
- Tái dùng intro/outro/khung/logo từ `SOURCE` — không dựng lại.
- Cắt dày, không khoảng chết; keyframe Bezier/Ease, không Linear.

## Tài liệu gốc (đầy đủ, sâu)

`references/` của skill này giữ bản phân tích chi tiết gốc: `methodology.md`,
`effects-catalog.md`, `color-audio.md`, `presets-checklist.md`, `script-to-cut.md`.
Số liệu đo lại: `MOGRT and Library/catalog/project-analysis.json`.
