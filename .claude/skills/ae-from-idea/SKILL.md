---
version: 1.0.0
name: ae-from-idea
description: |
  Biến ý tưởng tiếng Việt thành blueprint AE MCP → ra .mogrt sẵn import Premiere.
  Dùng khi user mô tả nhu cầu đồ hoạ bằng lời thường (vd: "làm cái lower-third
  giới thiệu chuyên gia", "title intro cho video TVC", "callout chỉ vào nút bấm",
  "outro CTA subscribe") và CHƯA có MOGRT/template phù hợp trong library TGLT.
  Triggers: "làm cái …", "dựng cái …", "tạo MOGRT cho …", "ý tưởng dựng",
  "blueprint AE", "thiết kế đồ hoạ mới". Một phần thư viện dựng video TGLT
  (hub: premiere-video-editing). Skill này hỏi 5 câu structured rồi build pipeline
  AE-MCP cụ thể; KHÔNG dùng khi: library đã có MOGRT match (dùng premiere-graphics-mogrt
  thẳng), hoặc khi chỉ cần edit text trên MOGRT có sẵn.
allowed-tools: Bash, Read, Write, Edit, AskUserQuestion
---

# ae-from-idea — Ý tưởng tiếng Việt → MOGRT TGLT

Skill này biến mô tả lời nói thành blueprint cụ thể cho AE-MCP pipeline (Phase
0–3, đã verified live). Output cuối: file `.mogrt` ở
`~/Documents/ae-mcp-output/mogrt/` sẵn cho `import_mogrt` của premiere-pro-mcp.

## Khi nào KHÔNG dùng skill này

- Library đã có MOGRT match: `query_tglt_asset_library(category=X, type=mogrt)`
  trả ≥1 online match → dùng `premiere-graphics-mogrt` workflow thẳng.
- Chỉ cần edit text/color của MOGRT đang import: dùng `set_mogrt_property`.
- Render trực tiếp `.mp4` không cần MOGRT slot: gọi `render_composition` trực tiếp.

## 5 câu hỏi structured (BẮT BUỘC hỏi đủ trước build)

Dùng `AskUserQuestion` (4 option mỗi câu, multiSelect tuỳ ngữ cảnh). Mục
đích: quy đổi mô tả mơ hồ thành tham số AE-MCP cụ thể.

### Q1 — Loại đồ hoạ?
Header: "Loại"
Options:
- **lower_third** — chyron tên + chức danh dưới khung (chuyên gia, MC, khách mời)
- **callout** — mũi tên + box text chỉ vào điểm cụ thể (nút, chi tiết sản phẩm)
- **title_card** — tiêu đề toàn khung (intro chương, headline lớn)
- **end_card** — outro CTA (subscribe, like, sản phẩm tiếp theo)

→ map sang `category` trong catalog + comp template scaffold.

### Q2 — Tỷ lệ + độ phân giải đầu ra?
Header: "Format"
Options:
- **HD 16:9 (1920×1080 / 30fps)** — chuẩn YouTube/website
- **4K 16:9 (3840×2160 / 59.94fps)** — sequence chính TGLT production
- **9:16 vertical (1080×1920 / 30fps)** — Reels/TikTok/Shorts
- **Match Premiere active sequence** — gọi `premiere-pro-mcp.get_sequence_settings()` lấy số thật

→ map sang `match_premiere_sequence_settings` params.

### Q3 — Tông màu + style?
Header: "Style"
Options:
- **TGLT brand chuẩn** — primary red #C81030 + SVN-Gilroy heading + BeVietnamPro body
- **TGLT tối giản** — đen/trắng dominant, accent đỏ minimal
- **Sub-brand Fuji Smart** — logo Fuji + accent vàng `#FFCC33`
- **Custom** — user provide hex color + font name

→ map sang `apply_brand_kit_tglt` params (hoặc override colors/fonts).

### Q4 — Duration on-screen?
Header: "Duration"
Options:
- **Ngắn 2-3s** — flash callout, end_card pop-in (low-attention moment)
- **Vừa 4-6s** — lower-third introduce, title reveal (medium-attention)
- **Dài 7-10s** — title card chương, end_card CTA dài (high-attention)
- **Tuỳ Premiere clip** — MOGRT sẽ fill duration của clip Premiere (default behavior)

→ comp duration; cũng dùng để check L5 (audio sync warning từ validator).

### Q5 — Deliverable cuối?
Header: "Deliverable"
Options:
- **MOGRT only** — chỉ ra file `.mogrt` để editor tự import sau
- **MOGRT + auto-import** — `export_as_mogrt` + Premiere `import_mogrt` thẳng vào sequence (cần biết track_index + start_seconds)
- **MOGRT + render Lossless `.mov`** — cho archiving / final mix
- **MOGRT + render H.264 `.mp4`** — cho preview / quick share

→ branching pipeline ở step cuối.

## Pipeline build từ blueprint (Q1-Q5 đã thu được)

```
# Step 0: validate prerequisites
- AE đang chạy với 1 project clean (đã save) → bridge ping OK
- Brand kit ở ~/premiere-brand-kit.json (hoặc TGLT_BRAND_KIT_PATH)
- Output folder ~/Documents/ae-mcp-output/mogrt/ tồn tại

# Step 1: match dimensions
if Q2 == "Match Premiere":
    seq = premiere-pro-mcp: get_sequence_settings()
    w, h, fps = seq.frameSizeHorizontal, seq.frameSizeVertical, 1/seq.videoFrameRate.seconds
else:
    w, h, fps = MAP_Q2[Q2]   # HD/4K/vertical preset

# Step 2: create comp
ae-mcp: create_composition(name=f"TGLT_{Q1}_{timestamp}", w, h, fps, duration=MAP_Q4[Q4])
ae-mcp: match_premiere_sequence_settings(compName, w, h, fps, pixelAspectRatio=1.0, duration=MAP_Q4[Q4])

# Step 3: scaffold layers theo Q1
if Q1 == "lower_third":
    add_text_layer("Tên người")        # heading
    add_text_layer("Chức danh")        # subtitle
    add_shape_layer(type="rect", size=[2000, 200], fill=[0.1,0.8,0.3])   # bar
elif Q1 == "callout":
    add_text_layer("Nội dung callout")
    add_shape_layer(type="rect", size=[800, 150])   # box
    # TODO: arrow shape from path point
elif Q1 == "title_card":
    add_text_layer("Tiêu đề")
    add_solid_layer([0,0,0], opacity=0.6)            # dim background
elif Q1 == "end_card":
    add_text_layer("Subscribe")
    add_text_layer("Tên kênh")
    add_shape_layer(type="rect", size=[600, 120])   # CTA button

# Step 4: brand kit
if Q3 == "TGLT brand":
    headingMinSize = 36 if h<=1080 else 72        # raise cho 4K (lesson #11)
    ae-mcp: apply_brand_kit_tglt(compName, scope="all", headingMinSize=headingMinSize)
elif Q3 == "TGLT tối giản":
    apply_brand_kit_tglt(scope="fonts")             # chỉ fonts
    # colors set manually đen/trắng
elif Q3 == "Fuji Smart":
    apply_brand_kit_tglt(scope="fonts")
    # accent vàng từ brand-kit.subBrands.FujiSmart
elif Q3 == "Custom":
    # AskUserQuestion lấy hex + font; skip apply_brand_kit, set manual

# Step 5: validate
ae-mcp: validate_for_mogrt_export(compName)
# Nếu errors → fix (3rd-party effects, font missing) trước khi tiếp
# Nếu chỉ info L4 (font local) hoặc L6 (version) → OK proceed

# Step 6: expose properties (auto theo Q1)
expose_map = {
  "lower_third": [("Name", "Source Text"), ("Subtitle", "Source Text"), ("BG Bar", "Fill Color")],
  "callout":     [("Text", "Source Text"), ("Box", "Fill Color")],
  "title_card":  [("Title", "Source Text")],
  "end_card":    [("CTA", "Source Text"), ("Channel", "Source Text"), ("Button", "Fill Color")]
}
for layer, prop in expose_map[Q1]:
    ae-mcp: add_property_to_essential_graphics(compName, layer=layer, property=prop, displayName=layer)

# Step 7: export
ae-mcp: export_as_mogrt(
  compName,
  templateName=f"TGLT {Q1.replace('_',' ').title()} — {short_label}",
  overwrite=true
)
mogrt_path = result.filePath

# Step 8: branching theo Q5
if Q5 == "MOGRT only":
    return mogrt_path
elif Q5 == "auto-import":
    premiere-pro-mcp: set_active_sequence(seq.name)
    premiere-pro-mcp: import_mogrt(mogrt_path, track_index=..., start_seconds=..., duration_seconds=MAP_Q4[Q4])
elif Q5 == "render Lossless":
    ae-mcp: render_composition(compName, outputModule="Lossless", renderSettings="Best Settings")
elif Q5 == "render H.264":
    ae-mcp: render_composition(compName, outputModule="H.264 - Match Render Settings - 15 Mbps")
```

## Validation checklist trước khi return

- [ ] `validate_for_mogrt_export` `valid: true` (0 errors)
- [ ] `apply_brand_kit_tglt` changeCount > 0 (đã thực sự apply, không silent skip)
- [ ] `export_as_mogrt` `success: true` + `egWarning: null`
- [ ] File `.mogrt` thực sự trên disk + size > 5KB (KB)
- [ ] (Nếu auto-import Q5) Premiere clip xuất hiện đúng track + start_seconds

## Cleanup sau khi xong

- KHÔNG save AE project (giữ workspace user clean) — comp test sẽ revive
  nếu họ save sau đó. Tốt nhất `delete_composition(compId)` trước khi end.
- KHÔNG save Premiere project mà không hỏi (in-memory only).

## Reference pipeline depth

Skill này chỉ là orchestration layer. Tool implementation chi tiết ở
`~/after-effects-mcp/`:
- Phase 0 (validator + EG): `validationGenerators.ts`
- Phase 1 (export pipeline): `exportGenerators.ts`
- Phase 2 (catalog + mogrtify): `catalogQuery.ts` + `libraryGenerators.ts`
- Phase 3 (brand kit + Premiere-aware): `brandGenerators.ts` + `brandKit.ts`

Tổng cộng 14 tool mới: `mcp__ae-mcp__validate_for_mogrt_export`,
`inspect_essential_graphics_panel`, `add_property_to_essential_graphics`,
`export_as_mogrt`, `render_composition`, `list_render_presets`,
`get_output_folder`, `query_tglt_asset_library`, `audit_library_coverage`,
`mogrtify_existing_aep`, `get_brand_kit`, `set_default_font_tglt`,
`apply_brand_kit_tglt`, `match_premiere_sequence_settings`.

Plus 65 tool gốc của `ishu86/after-effects-mcp` — tổng 79 tool AE-MCP.

## Lessons learned (đã verified live)

1. Comp 4K phải `apply_brand_kit_tglt(headingMinSize=72)` — default 36 fit HD,
   body 4K thường ≥48pt sẽ misclassify thành heading.
2. `motionGraphicsTemplateName` = filename trên disk → set TRƯỚC export để
   tên file dự đoán được (default "Untitled").
3. `exportAsMotionGraphicsTemplate` INVALIDATE `comp` reference sau call —
   capture `comp.name` vào biến scalar trước, không touch `comp.*` sau export.
4. Render 4K 59.94 ~real-time (2s comp → 2.7s wall). Comp dài hoặc 1000+
   layers cần raise client timeout (>300s).
5. `mogrtify_existing_aep` trên file 28MB / 1000+ items mất ~4 phút —
   client timeout 90s default không đủ, pass 300000ms+.
6. `match_premiere_sequence_settings` `allMatch` epsilon-tolerant cho float32
   fps + frame-boundary duration snap (lesson #10 plans.md).
