# TGLT — Kho skill dựng video Premiere Pro

Thư viện skill phân lớp, đúc kết từ **411 project Premiere Pro thật** của 3
editor (ĐỨC · HUY DƯƠNG · PVH). Mục tiêu: ghép nhiều "mảnh ghép" kỹ năng thành
một bộ năng lực dựng video hoàn chỉnh — và dễ bổ sung mảnh mới về sau.

## Bản đồ thư viện

```
                       ┌─────────────────────┐
                       │  tglt-video-editing │  HUB chính — chọn style + khâu
                       └──────────┬──────────┘
            ┌─────────────────────┼─────────────────────┐
            ▼                     ▼                     ▼
   ┌────────────────┐   ┌────────────────┐   ┌────────────────┐
   │ STYLE PACK     │   │ TECHNIQUE      │   │ ASSET & DATA   │
   ├────────────────┤   ├────────────────┤   ├────────────────┤
   │ style-showcase │   │ project-setup  │   │ asset-library  │
   │ style-presenter│   │ cut-rhythm     │   │ ae-from-idea   │
   │ style-tvc      │   │ transitions    │   └────────────────┘
   └────────────────┘   │ motion-effects │
                        │ color-grading  │
                        │ audio-post     │
                        │ graphics-mogrt │
                        │ export-delivery│
                        └────────────────┘

                       ┌─────────────────────┐
                       │ tglt-rescue-footage │  HUB rescue — chữa cháy
                       └──────────┬──────────┘
            ┌─────────────────────┼─────────────────────┐
            ▼                     ▼                     ▼
   ┌────────────────┐   ┌────────────────┐   ┌────────────────┐
   │ RESCUE         │   │ META REFERENCE │   │ QC             │
   ├────────────────┤   ├────────────────┤   ├────────────────┤
   │ exposure-rescue│   │ decision-      │   │ quality-gates  │
   │ stabilization- │   │ support        │   └────────────────┘
   │   qc           │   └────────────────┘
   │ offline-proxy- │
   │   workflow     │
   │ shot-matching- │
   │   advanced     │
   └────────────────┘
```

## Danh mục skill (24)

### Lớp 1 — Hub + Style + Khâu chính (15 skill)

| Skill | Lớp | Nhiệm vụ |
|---|---|---|
| `tglt-video-editing` | Hub | Router — chọn style, điều hướng khâu |
| `tglt-style-showcase` | Style A | Công thức editor ĐỨC — showcase/unboxing/TVC |
| `tglt-style-presenter` | Style B | Công thức editor HUY DƯƠNG — review có người dẫn |
| `tglt-style-tvc` | Style C | Công thức editor PVH — TVC/branding/podcast |
| `tglt-project-setup` | Khâu 1 | Project, bin, sequence, track, import, đặt tên |
| `tglt-cut-rhythm` | Khâu 2–3 | Dựng thô + cắt tinh theo nhịp / lời nói |
| `tglt-transitions` | Khâu 4 | Cross Dissolve, Impact, audio crossfade |
| `tglt-motion-effects` | Khâu 5 | Transform, Mask, Ultra Key, Stabilizer, Beauty Box |
| `tglt-color-grading` | Khâu 6 | Lumetri, adjustment layer, LUT, shot matching |
| `tglt-audio-post` | Khâu 7 | Voice cleanup, BGM ducking, SFX |
| `tglt-graphics-mogrt` | Khâu 8a | Title, lower-third, callout, infographic, MOGRT |
| `tglt-export-delivery` | Khâu 8b | Render 16:9 + bản dọc 9:16 |
| `tglt-asset-library` | Asset | Tra cứu catalog MOGRT/SFX/LUT/overlay |
| `tglt-ae-from-idea` | Asset | Build MOGRT mới qua AE-MCP từ ý tưởng tiếng Việt |
| `tglt-effects-palette` | Khâu 5c | 10 nhóm effect (Mosaic, Echo, Posterize, Basic 3D, Track Matte, Flip, Noise, Wipe reveal, Timecode…) |

### Lớp 2 — Rescue + Reference + QC (7 skill, ship 2026-05-24 Phase A của B5 roadmap)

| Skill | Lớp | Nhiệm vụ |
|---|---|---|
| `tglt-rescue-footage` | Hub rescue | Router chữa cháy — xác định sự cố, điều hướng sub-skill |
| `tglt-exposure-rescue` | Khâu 6b | Cứu footage cháy/tối — Lumetri Basic + LUT khử log |
| `tglt-stabilization-qc` | Khâu 5b | Warp Stabilizer smoothness chọn theo độ rung + QC pre-render |
| `tglt-offline-proxy-workflow` | Khâu 1b | Offline media relink + proxy gen cho 4K nặng |
| `tglt-shot-matching-advanced` | Khâu 6c | Đồng bộ màu cross-camera không cần HSL picker |
| `tglt-decision-support` | Reference | Threshold matrix (warp/lumetri/audio/LUFS/denoise) |
| `tglt-quality-gates` | QC | Checklist 8-gate verify trước render |

### Lớp 3 — Công cụ mở rộng (2 skill, ship 2026-06-21)

| Skill | App | Nhiệm vụ |
|---|---|---|
| `speech-to-text` | Premiere + AE | Transcribe sequence, export SRT/captions, cut filler words; AE: import SRT thành text layers |
| `background-removal` | After Effects | Tách nền: Keylight (green/blue screen), Rotobrush mask, Content-Aware Fill, Mocha Pro, Set Matte |

## Cách hoạt động

- Người dùng nói chung ("dựng video này") → `tglt-video-editing` (hub) chọn
  style + điều hướng.
- Người dùng nói rõ khâu ("color cho clip", "ráp transition") → skill khâu đó
  kích hoạt thẳng nhờ trigger riêng.
- Style pack mô tả phần *khác nhau* giữa 3 editor; technique skill là phần *chung*.

## Vị trí & cài đặt

- Skill thật: `premiere-pro-mcp/.claude/skills/tglt-*` + `speech-to-text` + `background-removal` (versioned bằng git).
- Symlink global: `~/.claude/skills/tglt-*` + `speech-to-text` + `background-removal` → dùng được ở mọi workspace.
- Build binary (`scripts/build-binary.sh`) tự copy `.claude/skills/` vào binary → người cài MCP nhận luôn toàn bộ skill.

## Mở rộng — thêm mảnh ghép mới

Tạo skill mới theo cùng khuôn:
1. Tạo thư mục `premiere-pro-mcp/.claude/skills/tglt-<tên>/SKILL.md` với
   frontmatter (`name`, `description` có "Dùng khi…" rõ ràng, `allowed-tools`).
2. `ln -s` thư mục đó vào `~/.claude/skills/`.
3. Thêm 1 dòng vào bảng danh mục phía trên + nhắc tới trong hub nếu cần.

Giữ mỗi skill **một nhiệm vụ rõ**, trigger không đè nhau — đó là điều giúp AI
chọn đúng skill.

## Dữ liệu nền

- Phân tích phong cách: `MOGRT and Library/catalog/project-analysis.json`,
  `style-profile.json`, `style-bible/EDITOR_STYLE_BIBLE.md`.
- Tài liệu gốc đầy đủ: `tglt-video-editing/references/`.
- Đo lại số liệu: `MOGRT and Library/scripts/analyze-projects.mjs`.
