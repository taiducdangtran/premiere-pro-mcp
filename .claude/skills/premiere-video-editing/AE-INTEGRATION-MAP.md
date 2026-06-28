# Bản đồ AE ↔ Premiere ↔ Library — Pipeline TGLT

> **File này dành cho ai?** Editor TGLT khi cần làm video có đồ hoạ phức tạp (Style C — TVC/branding) và muốn biết: đồ hoạ build ở After Effects, MOGRT ở đâu, ai làm gì với cái gì.
>
> **Last updated:** 2026-05-25

---

## 🎯 Bức tranh tổng (3 hệ thống)

```
┌──────────────────┐      ┌──────────────────┐      ┌──────────────────┐
│ After Effects    │      │ Premiere Pro     │      │ Library          │
│ (build đồ hoạ)   │ ───→ │ (ráp video)      │ ←─── │ (asset có sẵn)   │
│                  │ .mogrt│                  │      │                  │
│ MCP: ae-mcp      │      │ MCP: premiere    │      │ /Volumes/Hi/     │
│ 132 tool         │      │ 443+ tool        │      │ #EDITOR/         │
└──────────────────┘      └──────────────────┘      └──────────────────┘
```

**Luồng làm việc TGLT:**
1. **Library trước**: tìm MOGRT có sẵn trong `/Volumes/Hi/` → nếu có, dùng luôn (đỡ build).
2. **Nếu chưa có**: lên After Effects build mới → export ra file `.mogrt`.
3. **Đem .mogrt sang Premiere**: drag vào sequence như clip thường.

---

## 🛠 Skill nào lo gì? (Theo workflow)

| Bước | Việc cụ thể | Skill phụ trách | Hệ thống đụng vào |
|---|---|---|---|
| **1. Tra cứu** | "Có MOGRT lower-third nào không?" | `tglt-asset-library` | Library |
| **2. Build mới** | "Làm cái lower-third giới thiệu chuyên gia" | `tglt-ae-from-idea` | After Effects |
| **3. Đặt MOGRT vào timeline** | "Drag MOGRT lên V3, đặt 10s đến 13s" | `tglt-graphics-mogrt` | Premiere Pro |
| **4. Workflow Style C** | "Dựng TVC branding theo PVH" | `tglt-style-tvc` | Premiere + AE (link sang skill 2) |
| **5. Hub điều hướng** | "Dựng giúp video này" — chưa rõ làm gì | `tglt-video-editing` (file SKILL.md cùng folder) | — |

---

## 📍 Path quan trọng

### 🔧 AE-MCP repo (code MCP server)

> ⚠️ Path machine-specific — hỏi user hoặc kiểm tra `which ae-mcp` để xác định.

`~/MCP/adobe-mcp/after-effects-mcp/`

Chi tiết structure: xem `<ae-mcp-root>/MAP.md`.

Tool MCP gọi từ Claude tên: `mcp__ae-mcp__*` (vd: `mcp__ae-mcp__create_composition`, `mcp__ae-mcp__export_as_mogrt`).

### 📚 Library asset (file `.mogrt` + AE template thật)

| Path | Nội dung | Đếm thực tế |
|---|---|---:|
| `/Volumes/Hi/#EDITOR/After Effects/01_PROJECTS/` | AE project (.aep) đang làm dở | 65 file |
| `/Volumes/Hi/#EDITOR/After Effects/02_TEMPLATES/` | AE template tái dùng | 7 danh mục |
| └─ `ELEMENT-PACK/` `GRAPHIC/` `LOGO-ANIMATION/` `SLIDE-SHOW/` `TEXT-3D/` `TEXT-ANIMATION/` `TITLE/` | | |
| `/Volumes/Hi/#EDITOR/After Effects/04_ASSETS/GRAPHS/` | Đồ hoạ raw (PNG/SVG) | — |
| `/Volumes/Hi/#EDITOR/Premiere Pro/Premiere MCP Video Editor/1- MOGRT and Library/library/` | **MOGRT catalog chính** | **393 .mogrt** |

**13 danh mục MOGRT** (đánh số trong library):
```
00_TGLT          — MOGRT brand TGLT (logo, intro chuẩn)
01_INTRO_OUTRO   — Mở đầu / kết thúc video
02_TITLE         — Title card (Subtitle 1/3/7…)
03_LOWER_THIRD   — Lower third (giới thiệu chuyên gia)
04_CALLOUT_POPUP — Mũi tên chỉ, hộp pop-up
07_SFX           — MOGRT có sẵn nhạc (Music.mogrt)
08_LUT_COLOR     — MOGRT áp LUT màu
09_LOGO_REVEAL   — Logo reveal animation
10_INFOGRAPHIC   — Đồ hoạ infographic
11_MOGRT         — MOGRT generic
12_ELEMENT_PACK  — Element bổ trợ
_wishlist        — Danh sách MOGRT muốn build thêm
00_README.md     — Index ghi chú thủ công
```

---

## 🚦 Decision tree: Khi nào dùng skill nào?

```
User nói "Cần đồ hoạ X cho video"
│
├─ X là loại MOGRT phổ biến (lower-third, callout, title)?
│  │
│  ├─ Có → tglt-asset-library tra cứu library
│  │    │
│  │    ├─ Có sẵn → tglt-graphics-mogrt (đặt vào timeline)
│  │    └─ Chưa có → tglt-ae-from-idea (build mới ở AE)
│  │
│  └─ Không phải MOGRT phổ biến (đồ hoạ custom)
│     → tglt-ae-from-idea trực tiếp
│
└─ X là workflow tổng (TVC/branding hoàn chỉnh)?
   → tglt-style-tvc (workflow Style C, sẽ chỉ sang ae-from-idea khi cần)
```

---

## 🔄 Pipeline build MOGRT mới (Style C → AE → Premiere)

Khi editor cần MOGRT chưa có trong library:

| Bước | Việc | Tool / Skill |
|---|---|---|
| 1 | Editor mô tả: "làm cái lower-third giới thiệu Anh Tài, có animation slide từ trái sang" | — (user input) |
| 2 | Hỏi 5 câu structured: nội dung, kích thước, brand, animation, render | `tglt-ae-from-idea` |
| 3 | Build comp trong AE: `create_composition` → `add_text_layer` → `set_keyframe` → `apply_easy_ease` | `mcp__ae-mcp__*` (AE-MCP tool) |
| 4 | Áp brand kit TGLT (màu, font Việt safe) | `mcp__ae-mcp__apply_brand_kit_tglt` |
| 5 | Expose property ra Essential Graphics panel (để editor sửa text trong Premiere) | `mcp__ae-mcp__add_property_to_essential_graphics` |
| 6 | Validate MOGRT (font đầy đủ, không thiếu effect) | `mcp__ae-mcp__validate_for_mogrt_export` |
| 7 | Export `.mogrt` ra folder library hoặc Desktop | `mcp__ae-mcp__export_as_mogrt` |
| 8 | Import `.mogrt` vào Premiere → drag vào timeline → sửa text | `mcp__premiere-pro__import_mogrt` (từ skill `tglt-graphics-mogrt`) |

**Thời gian thực tế:** Bước 2–7 mất ~5–15 phút tuỳ độ phức tạp comp.

---

## ⚠️ Bug / hạn chế đáng chú ý

| Bug | Khâu | Workaround |
|---|---|---|
| MOGRT sau export bị thiếu font Việt → text vỡ | AE export | `set_default_font_tglt` + dùng `set_vietnamese_font_safe` trước khi export (Phase 6.16) |
| `apply_lut` từ MCP không load được file `.cube` | AE color | AE ExtendScript limit. Workaround: apply LUT thủ công trong AE UI sau khi export comp xong |
| MOGRT trim/duration trong Premiere bị no-op | Premiere import | Bug `trim_clip` #38 — fix tạm bằng `set_clip_speed_qe` |
| Comp 4K render lâu hơn timeline test | AE render | Dùng `render_queue_batch` cho batch nhiều output, tránh render lần lượt |
| 3D Camera Tracker MCP không solve được (chỉ enumerate) | AE Phase 7 | Bug AE: solve UI-only. Workaround: solve thủ công, MCP chỉ apply track sau khi solved |

Full bug log: `<ae-mcp-root>/bugs.md`.

---

## 🔗 Tài nguyên liên quan

- **Repo AE-MCP**: `<ae-mcp-root>/` — code MCP server (path machine-specific)
  - `MAP.md` — bản đồ kỹ thuật
  - `README.md` — usage cho dev
  - `plans.md` — roadmap + phase dashboard
- **Memory pipeline**: `~/.claude/projects/<ae-mcp-encoded-path>/memory/`
  - `ae-mcp-pipeline-status.md` — phase nào đã xong
  - `ae-mcp-reload-workflow.md` — workflow rebuild sau khi sửa
- **Workflow brand**: `~/tglt-brand-kit.json` — file JSON định nghĩa màu, font, logo path TGLT (load qua AE-MCP `get_brand_kit`)

---

## 📝 Khi nào file này lỗi thời?

Cập nhật khi:
- Library đổi cấu trúc folder (vd: thêm `13_VIDEO_OVERLAY/`)
- Có skill TGLT mới chạm AE (vd: `tglt-ae-render-preset`)
- AE-MCP ship phase mới đáng chú ý (vd: Phase 8 roto/CA fill)
- Số liệu thay đổi nhiều (vd: thêm 500 MOGRT mới)
