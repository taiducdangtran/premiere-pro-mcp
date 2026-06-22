---
version: 1.0.0
name: premiere-project-setup
description: |
  Khâu 1 — Setup project Premiere Pro chuẩn TGLT: tạo/mở project, bin, sequence
  (1920×1080/30fps/48kHz), layout track V1–V5 / A1–A4, import footage & asset,
  đặt tên chuẩn, proxy. Dùng khi: "setup project Premiere", "tạo project mới",
  "tạo sequence", "tạo bin", "layout timeline", "import footage", "đặt tên
  project". Một phần của thư viện dựng video TGLT (hub: premiere-video-editing).
allowed-tools: Bash, Read, Write, Edit, TodoWrite
---

# Khâu 1 — Setup project

Dựng lại layout chuẩn trong vài bước bằng Premiere Pro MCP.

## Sequence

| | 16:9 (chính) | 9:16 (dọc) |
|---|---|---|
| Frame | 1920×1080 | 1080×1920 |
| Rate | 30fps (29.97 nếu footage 29.97) | giữ nguyên |
| Pixel AR | Square (1.0) | Square |
| Fields | Progressive | Progressive |
| Audio | 48000 Hz Stereo | 48000 Hz Stereo |

Tạo: `create_sequence` / `create_sequence_from_preset`. Bản dọc KHÔNG dựng từ
đầu — `duplicate_sequence` rồi `auto_reframe_sequence` (xem `premiere-export-delivery`).

## Bin chuẩn (Project panel) — `create_bin`

```
01_Footage   02_BGM   03_SFX   04_Graphics   05_Sequences   06_Exports
```
Style C (PVH) thêm `00_AE_Comps` cho comp After Effects / Dynamic Link.

## Layout track — `add_tracks` / `add_track`, đặt tên `rename_track`

| Track | Vai trò |
|---|---|
| V5 | Overlay (Light Leak/Film Burn blend Screen), khung 9-16 |
| V4 | Adjustment Layer — Lumetri grade tổng |
| V3 | Text / Lower-third / MOGRT / đồ hoạ |
| V2 | B-roll, cảnh chèn, PiP, Impact graphics |
| V1 | Mạch chính — footage / người nói |
| A1 | Thoại / tiếng hiện trường | A2 | BGM | A3 | SFX | A4 | SFX phụ / swoosh |

## Import
- `import_folder` cả thư mục footage; `import_media` asset lẻ.
- Asset tái dùng (intro/outro/khung/logo/light leak) lấy từ `SOURCE` — tra qua
  skill `premiere-asset-library`. Đừng dựng lại.
- Footage 4K nặng → `manage_proxies` tạo proxy.

## Quy ước tên
- Project / file xuất: `<STT>. <Tên> [SOF-xxxx]`; bản dọc thêm hậu tố `_(Dọc)`.
- Layout thư mục project mới: `DATA/01_FOOTAGE … 09_OUTRO`, `CLIP/`, `MUSIC/`,
  `Kịch bản/`, `PROJ/`.

## Checklist
- [ ] Tạo/mở project, đặt tên chuẩn
- [ ] 6 bin (Style C: 7)
- [ ] Sequence 16:9 1920×1080/30fps/48kHz
- [ ] Track V1–V5 / A1–A4, đặt tên
- [ ] Import footage + asset từ SOURCE
- [ ] Xác định Style A / B / C → mở style pack tương ứng
