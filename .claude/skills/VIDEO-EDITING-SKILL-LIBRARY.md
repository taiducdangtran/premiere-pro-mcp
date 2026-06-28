# TGLT — Kho skill dựng video Premiere Pro

Thư viện skill phân lớp, đúc kết từ **411 project Premiere Pro thật** của 3
editor (ĐỨC · HUY DƯƠNG · PVH). Mục tiêu: ghép nhiều "mảnh ghép" kỹ năng thành
một bộ năng lực dựng video hoàn chỉnh — và dễ bổ sung mảnh mới về sau.

<!-- TOOL-COUNTS: Premiere=523 | AE=143 --> **Tool inventory (auto-sync):** Premiere **523** tools · AE **143** tools

## Bản đồ thư viện

```
                    ┌──────────────────────────┐
                    │  premiere-video-editing  │  HUB chính — chọn style + khâu
                    └──────────────────────────┘
         ┌──────────────────────┼──────────────────────┐
         ▼                      ▼                      ▼
┌────────────────┐   ┌─────────────────────┐   ┌────────────────┐
│ STYLE PACK     │   │ TECHNIQUE           │   │ ASSET & DATA   │
├────────────────┤   ├─────────────────────┤   ├────────────────┤
│ style-showcase │   │ project-setup       │   │ asset-library  │
│ style-presenter│   │ cut-rhythm          │   │ ae-from-idea   │
│ style-tvc      │   │ transitions         │   └────────────────┘
└────────────────┘   │ motion-effects      │
                     │ color-grading       │
                     │ audio-post          │
                     │ graphics-mogrt      │
                     │ export-delivery     │
                     └─────────────────────┘

                    ┌──────────────────────────┐
                    │  premiere-rescue-footage │  HUB rescue — chữa cháy
                    └──────────────────────────┘
         ┌──────────────────────┼──────────────────────┐
         ▼                      ▼                      ▼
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

## Danh mục skill

### Lớp 1 — Hub + Style + Khâu chính (Premiere Pro)

| Skill | Lớp | Nhiệm vụ |
|---|---|---|
| `premiere-video-editing` | Hub | Router — chọn style, điều hướng khâu |
| `premiere-style-showcase` | Style A | Công thức editor ĐỨC — showcase/unboxing/TVC |
| `premiere-style-presenter` | Style B | Công thức editor HUY DƯƠNG — review có người dẫn |
| `premiere-style-tvc` | Style C | Công thức editor PVH — TVC/branding/podcast |
| `premiere-project-setup` | Khâu 1 | Project, bin, sequence, track, import, đặt tên |
| `premiere-cut-rhythm` | Khâu 2–3 | Dựng thô + cắt tinh theo nhịp / lời nói |
| `premiere-transitions` | Khâu 4 | Cross Dissolve, Impact, audio crossfade |
| `premiere-motion-effects` | Khâu 5 | Transform, Mask, Ultra Key, Stabilizer, Beauty Box |
| `premiere-color-grading` | Khâu 6 | Lumetri, adjustment layer, LUT, shot matching |
| `premiere-audio-post` | Khâu 7 | Voice cleanup, BGM ducking, SFX |
| `premiere-graphics-mogrt` | Khâu 8a | Title, lower-third, callout, infographic, MOGRT |
| `premiere-export-delivery` | Khâu 8b | Render 16:9 + bản dọc 9:16 |
| `premiere-asset-library` | Asset | Tra cứu catalog MOGRT/SFX/LUT/overlay |
| `premiere-effects-palette` | Khâu 5c | 10 nhóm effect (Mosaic, Echo, Posterize, Basic 3D, Track Matte, Flip, Noise, Wipe reveal, Timecode…) |

### Lớp 2 — Rescue + Reference + QC (Premiere Pro)

| Skill | Lớp | Nhiệm vụ |
|---|---|---|
| `premiere-rescue-footage` | Hub rescue | Router chữa cháy — xác định sự cố, điều hướng sub-skill |
| `premiere-exposure-rescue` | Khâu 6b | Cứu footage cháy/tối — Lumetri Basic + LUT khử log |
| `premiere-stabilization-qc` | Khâu 5b | Warp Stabilizer smoothness chọn theo độ rung + QC pre-render |
| `premiere-offline-proxy-workflow` | Khâu 1b | Offline media relink + proxy gen cho 4K nặng |
| `premiere-shot-matching-advanced` | Khâu 6c | Đồng bộ màu cross-camera không cần HSL picker |
| `premiere-decision-support` | Reference | Threshold matrix (warp/lumetri/audio/LUFS/denoise) |
| `premiere-quality-gates` | QC | Checklist 8-gate verify trước render |

### Lớp 3 — After Effects (AE MCP)

> Các skill AE đã **tách sang repo `after-effects-mcp/.claude/skills/`** (không còn nằm trong premiere). Bảng dưới giữ làm catalog tham chiếu.

| Skill | Nhiệm vụ |
|---|---|
| `ae-hub` | Hub điều hướng AE — router cho toàn bộ AE MCP |
| `ae-from-idea` | Build MOGRT mới qua AE-MCP từ ý tưởng tiếng Việt |
| `ae-motion` | Keyframe, easing, animation trong After Effects |
| `ae-onboarding` | Hướng dẫn lần đầu dùng After Effects MCP |
| `ae-troubleshoot` | Xử lý sự cố After Effects MCP |
| `ae-glossary` | Giải thích thuật ngữ AE bằng tiếng Việt đời thường |

### Lớp 4 — Công cụ mở rộng (cross-app)

| Skill | App | Nhiệm vụ |
|---|---|---|
| `speech-to-text` | Premiere + AE | Transcribe sequence, export SRT/captions, cut filler words; AE: import SRT thành text layers |

> `background-removal` (keying/rotobrush — thuần AE) đã chuyển sang `after-effects-mcp/.claude/skills/`.

## Cách hoạt động

- Người dùng nói chung ("dựng video này") → `premiere-video-editing` (hub) chọn
  style + điều hướng.
- Người dùng nói rõ khâu ("color cho clip", "ráp transition") → skill khâu đó
  kích hoạt thẳng nhờ trigger riêng.
- Style pack mô tả phần *khác nhau* giữa 3 editor; technique skill là phần *chung*.

## Vị trí & cài đặt

- Skill Premiere: `premiere-pro-mcp/.claude/skills/premiere-*` (versioned bằng git).
- Skill AE: `after-effects-mcp/.claude/skills/ae-*` + `background-removal` (đã tách khỏi premiere — sống ở repo AE, versioned).
- Skill cross-app (còn ở premiere): `premiere-pro-mcp/.claude/skills/speech-to-text`.
- Symlink global: `~/.claude/skills/premiere-*` + `speech-to-text`.
- Build binary (`scripts/build-binary.sh`) tự copy `.claude/skills/` vào binary → người cài MCP nhận luôn toàn bộ skill.

## Mở rộng — thêm mảnh ghép mới

Tạo skill mới theo cùng khuôn:
1. Tạo thư mục `premiere-pro-mcp/.claude/skills/premiere-<tên>/SKILL.md` với
   frontmatter (`name`, `description` có "Dùng khi…" rõ ràng, `allowed-tools`).
2. `ln -s` thư mục đó vào `~/.claude/skills/`.
3. Thêm 1 dòng vào bảng danh mục phía trên + nhắc tới trong hub nếu cần.

Giữ mỗi skill **một nhiệm vụ rõ**, trigger không đè nhau — đó là điều giúp AI
chọn đúng skill.

## Dữ liệu nền

- Phân tích phong cách: `MOGRT and Library/catalog/project-analysis.json`,
  `style-profile.json`, `style-bible/EDITOR_STYLE_BIBLE.md`.
- Tài liệu gốc đầy đủ: `premiere-video-editing/references/`.
- Đo lại số liệu: `MOGRT and Library/scripts/analyze-projects.mjs`.
