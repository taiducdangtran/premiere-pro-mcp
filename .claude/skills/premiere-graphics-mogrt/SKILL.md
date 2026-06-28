---
version: 1.0.0
name: premiere-graphics-mogrt
description: |
  Khâu 8a — Đồ hoạ & MOGRT theo phong cách TGLT: title, lower-third, callout/
  popup, infographic, intro/outro, logo, áp MOGRT, text overlay, đồ hoạ giải
  thích. Dùng khi: "dựng title", "thêm lower third", "làm callout", "popup",
  "infographic", "áp MOGRT", "text overlay", "intro outro", "logo reveal",
  "đồ hoạ giải thích". Một phần thư viện dựng video TGLT (hub: premiere-video-editing).
allowed-tools: Bash, Read, Write, Edit, TodoWrite
---

# Khâu 8a — Đồ hoạ & MOGRT

Đặt đồ hoạ trên track **V3**. Tìm asset có sẵn qua skill `premiere-asset-library`
(MOGRT/callout/lower-third/infographic/logo) — đừng dựng lại cái đã có.

## Title
`add_text_overlay` hoặc `import_mogrt` (MOGRT title). Reveal có animation
(Text Animator / Pop Motion) + **1 SFX pop** đúng beat. Font sans-serif đậm,
to, dễ đọc trên mobile.

## Lower-third
Track V3; Pop Motion bật ra + **Drop Shadow** cho nổi (đặc biệt Style B).
Đặt tên/chức danh người nói.

## Callout / popup / notification
MOGRT callout (bộ "Essential Typography" của PVH có sẵn nhiều). Bật ra theo
nhịp + SFX pop-up; nền mờ (Gaussian Blur) phía sau cho dễ đọc.

## Infographic / timeline động
Trực quan hoá thông số kỹ thuật, quy trình lọc nước (tầng lọc, pH). Số liệu bật
ra theo nhịp + SFX `infographic-pop`/`data-sfx`. Asset: AE GRAPHIC, Dynamic
liquid elements MOGRT.

## Intro / Outro / Logo
- Intro & Outro **dựng sẵn** trong `SOURCE` (`INTRO.mp4`, `TGLT_OUTRO`,
  `TGDG_NEW OUTTRO`, `Fuji Smart OUTTRO`) — `import_media`, KHÔNG dựng lại.
- Logo TGLT/TGDG góc khung suốt video.
- Logo reveal ở intro/outro: MOGRT logo sting + SFX.

## Áp MOGRT — lưu ý
- `import_mogrt`; chỉnh text qua các slot có sẵn (`get_mogrt_properties`,
  `set_mogrt_property`).
- Ưu tiên MOGRT có slot text chỉnh được; tránh MOGRT khoá cứng nội dung.
- Mỗi MOGRT/đồ hoạ reveal → ghép **1 SFX** đúng beat.

## Combo Text + SFX (pain #2 của ĐỨC, lặp nhiều nhất Style A)

ĐỨC: "Chèn text thì lặp lại khá nhiều". Mỗi text reveal đều cần 1 SFX pop
đi kèm — lặp 5-30 lần / video.

**✅ Dùng wrapper `add_text_with_sfx` (shipped v1.2.43)** — MOGRT-based pivot
(Adobe gỡ Title Designer API năm 2024+, `add_text_overlay` chỉ trả instruction).
Wrapper gói `seq.importMGT` + write text slot + optional import + place SFX
trên audio track trong 1 ExtendScript atomic.

```
add_text_with_sfx(
  text = "Tiết kiệm 30% điện",
  mogrt_path = "/Volumes/Hi/.../Title 01.mogrt",  # path từ premiere-asset-library
  start_seconds = 12.5,
  video_track = 2,                  # V3 mặc định Style A
  text_slot = "Source Text",        # default; nhiều MOGRT dùng "Text 01"
  sfx_path = "/path/to/whoosh-pop.wav",  # optional — SFX cùng start_seconds
  audio_track = 2                   # A3
)
# → {textApplied, sfxImported, sfxPlaced, sfxItemNodeId, sfxClipNodeId, ...}
```

Reveal animation baked vào .mogrt được chọn (Pop / Fade / Slide tuỳ template).
SFX search: `node query-assets.mjs --category sfx --tag premiere-composer`.

## Theo style
- **A (ĐỨC)** — đồ hoạ giải thích nhiều lớp, dựng Mask/Shape/Text trong Premiere.
- **B (HUY)** — lower-third + Pop Motion + Drop Shadow.
- **C (PVH)** — đồ hoạ động chính làm ở After Effects, đưa qua MOGRT/Dynamic
  Link; dùng thư viện "Essential Typography".

---

## RECIPE: Batch Text Title MOGRT (đã verify 2026-05-21, project SOF-2026-00678)

### Tóm tắt path đã hoạt động
> ⚠️ Paths bên dưới là path thực tế trên drive TGLT `/Volumes/Hi` — kiểm tra `ls /Volumes/` nếu drive mount tên khác.
- MOGRT mẫu Style A 2-line title: `/Volumes/Hi/#EDITOR/Premiere Pro/TÀI NGUYÊN/VFX FOR STUDENT/PRE-TEM/MOGRT/text-animations-premiere-pro-2023-12-28-17-32-52-utc/Text Animations - Premiere Pro/Master Files/Title 01.mogrt`
- Property `Text 01` (large) + `Text 02` (small) — chấp nhận **string thẳng** (MCP wrapper tự gói JSON nội bộ).
- Bộ Essential Typography PVH "(3) Text Box - Fill Rounded" = đúng style Capsule pill bo tròn của ĐỨC — nhưng đường dẫn `/Volumes/TGDG/PROJEC_PVH/...` trong catalog hiện không mount (drive đổi sang `TGDG 7TB`). Cần re-index trước khi dùng.

### Pseudo-recipe (per scene)
```
# 1. Switch sequence by NAME (set_active_sequence by ID có thể no-op)
set_active_sequence("SEQUENCE 02 - MASTER (Nested)")
verify_with(get_premiere_state)

# 2. SEQUENTIAL import — KHÔNG parallel (race condition mất clip)
for each scene in scenes:
    import_mogrt(
        mogrt_path="…/Title 01.mogrt",
        start_seconds=scene.start + 2,    # text vào sau 2s khi voice setup
        duration_seconds=3,               # ⚠️ BỊ IGNORE bởi Premiere
        track_index=1                     # V2
    )
    # Đợi MCP response trước khi import tiếp

# 3. Set text qua clip_index (V2 sort tự động theo start time)
for clip_index, scene in enumerate(scenes):
    set_mogrt_property(track=1, clip_index, "Text 01", scene.text_main)
    set_mogrt_property(track=1, clip_index, "Text 02", scene.text_sub)
```

### 3 BUG KHÔNG NÉ ĐƯỢC qua MCP (Premiere 26.2.2, build 3)

1. **`add_text_overlay` đã removed legacy Title Designer** từ Premiere 2024+ — Adobe không có DOM API tạo text graphic trực tiếp. **BẮT BUỘC** dùng `import_mogrt` + `set_mogrt_property`. Wrapper add_text_overlay trả về instruction để dùng MOGRT thay vì thật sự tạo.

2. **`duration_seconds` của `import_mogrt` bị Premiere IGNORE** — MOGRT fill toàn bộ duration cho tới clip kế tiếp trên track. Workaround:
   - **A. Import REVERSE order** (từ cuối timeline về đầu): mỗi MOGRT mới sẽ bị giới hạn bởi MOGRT đã thêm trước đó ở sau nó.
   - **B. Add placeholder clip** (black video 0.1s) right sau mỗi MOGRT để limit duration. Phức tạp hơn nhưng cho phép chèn không cần reverse.
   - **C. Accept long duration** — MOGRT animation thường complete trong 2-4s đầu, sau đó có thể hiện text static (tuỳ template). Test visual trong Premiere để xác nhận.

3. **`trim_clip` direct-assignment NO-OP trên 25.4+** — outPoint read-back đúng nhưng durationSeconds không đổi. Memory entry: `premiere_25_4_transition_limits`. Workaround: dùng ExtendScript bypass `clip.setOutPoint(ticks, mediaType)` với mediaType theo track type.

4. **Project context switch** giữa session — nếu user mở file `.prproj` khác giữa chừng (vd reference project), active sequence flip → tất cả clip_index calls dùng node ID cũ sẽ fail "out of range" hoặc apply sai sequence. Verify với `get_project_info` + `get_premiere_state` trước mỗi loạt set_property.

### Visual test → nếu duration ignore không sửa được
MOGRT "Title 01.mogrt" có animation ~2-3s reveal + sustain text. Text vẫn show xuyên suốt clip cho tới khi clip end. Nếu MOGRT dài 30s (do Premiere extend), text sẽ hiện 30s. Có thể OK hoặc không tuỳ design intent.

### Asset alternative (test khi cần)
- `Subtitle 1-7.mogrt` — subtitle style (small text bottom). Tốt cho talking-head Style B.
- `Text Animation 01-09.mogrt` — animated text reveal, không có box background.
- Bộ "Essential Typography (3) Text Box - Fill Rounded" — đúng Capsule pill style ĐỨC dùng (cần re-index catalog vì path đổi).

### Combo Text + SFX — đã có wrapper

**✅ `add_text_with_sfx` (v1.2.43)** thay thế chain 5 bước thủ công bên dưới
bằng 1 call atomic. Signature đầy đủ + ví dụ → §"Combo Text + SFX (pain #2
ĐỨC)" ở đầu file. Nếu cần debug từng bước, manual chain vẫn dùng được:
1. `import_mogrt` (text)
2. `premiere-asset-library` query SFX pop/swoosh → lấy path (`node query-assets.mjs --category sfx --tag premiere-composer`)
3. `import_media([sfx_path])` → bin
4. `add_to_timeline(item_id=sfx_clip_name, start_seconds=text_start, track_index=2)` (A3)
5. Lặp cho mỗi capsule

### Liên kết
- 3 pitfall MCP Premiere (set_active by-ID bug, node-ID sequence-scoped, add_adjustment_layer removed) → memory `mcp_premiere_pitfalls.md`
- Transition workaround ExtendScript → memory `premiere_25_4_transition_limits.md`

---

## ⚠️ HARD LIMIT: Premiere Composer MOGRT — KHÔNG access được qua MCP

**Phát hiện 2026-05-21** trên project SOF-2026-00678:

Brand "Capsule pill bo tròn" mà editor ĐỨC dùng ở project 85 (25 lần) là từ
**Premiere Composer plugin** (Mister Horse). Asset name: `Rectangles 2-Color
- Left (1fc8a4c9)_3840x2160.aegraphic` — chỉ tồn tại dưới dạng `.aegraphic`
trong "Motion Graphics Template Media" cache khi PROJECT đã được mở trong
Premiere với Composer plugin active.

- **KHÔNG có file `.mogrt` standalone** để `import_mogrt(path)` gọi.
- Plugin Mister Horse quản lý MOGRT nội bộ, deliver qua Composer panel trong
  UI (drag-drop manual).
- `.aegraphic` file là derived cache, không phải import source.

### Workaround duy nhất hiện tại
Manual UI: mở Premiere Composer panel → kéo asset "Rectangles 2-Color - Left"
vào timeline → edit text trong Essential Graphics panel.

### MCP-accessible MOGRT alternatives đã test (ĐỀU không pass user feedback)
| MOGRT | Test result | Pain point |
|---|---|---|
| **Title 01.mogrt** (`text-animations-...`) | ❌ Che giữa khung hình + box 1 màu uniform | Center position, fill box, không transparent |
| **Subtitle 1.mogrt** (Subtitles and Captions PR) | ❌ Box opacity 60% gần top-center | Position vẫn ở center area, không phải lower-third |
| **Text Animation 02.mogrt** | ❌ Text + stroke không có box | Khó đọc trên nền sáng |

### Pitfall: `add_tracks` inserts NEW EMPTY tại idx 0 (V1=bottom)
- Khi cần V_top empty để đặt MOGRT trên top of stack → KHÔNG đạt được
  vì add_tracks chèn ở đáy, các track cũ shift lên giữ b-roll trên top.
- Hệ quả: nếu import_mogrt vào track_index N-1 (top, was b-roll sau shift)
  → OVERWRITE b-roll. **Đã xảy ra trên SOF-2026-00678: 26 b-roll trám mất.**
- Phải restore từ auto-save. Memory entry: `mcp_premiere_pitfalls.md` mục 4-6.

### Pitfall: `delete_track` cũng removed 25.4+
- Không xóa được V1 empty thừa sau add_tracks.
- Workaround: chấp nhận track empty harmless hoặc right-click UI > Delete.

### Recommend cho project tương lai
1. **Nếu cần brand Capsule**: Editor manual UI qua Composer panel.
2. **Nếu chấp nhận generic MOGRT**: dùng MCP với Title/Subtitle/Text Animation
   nhưng customize qua `set_mogrt_property` (BG Color, Position, Opacity)
   để compensate. Cần test trước khi scale.
3. **Track placement**: nếu sequence đã có 3+ track (spine + b-roll + multi),
   add_tracks sẽ chèn empty ở dưới — MOGRT bottom track sẽ invisible.
   Best là dùng V (multicam) tracks có gap, hoặc làm manual UI.

---

## 🛠️ FALLBACK: Tự dựng MOGRT bằng AE-MCP khi library không có

Khi `premiere-asset-library` query trả 0 match online (kịch bản phổ biến: TGDG
drive chưa mount, hoặc category thiếu MOGRT như `end_card` / `logo_reveal`
— audit Phase 2 đã chứng minh), pipeline AE-MCP (`~/after-effects-mcp/`)
tự dựng MOGRT fresh từ blueprint. **Verified end-to-end 2026-05-23** trên
AE 26.2.1x2 + Premiere 26.2.2.

> 💡 **Nếu user mô tả ý tưởng tiếng Việt đời thường** ("làm cái lower-third
> giới thiệu chuyên gia") thay vì spec kỹ thuật → dùng skill chuyên dụng
> **`ae-from-idea`** trước (5 câu hỏi structured → blueprint AE-MCP).
> Skill này wrap workflow dưới đây + bổ sung UX hỏi-đáp. Map AE↔Premiere↔Library
> đầy đủ: xem `premiere-video-editing/AE-INTEGRATION-MAP.md`.

### Decision tree
```
"Cần MOGRT X" → query_tglt_asset_library(category=X, type=mogrt, includeOffline=false)
                ↓
        ┌── online matches ≥1 → import_mogrt → set_mogrt_property (workflow trên)
        │
        ├── only offline matches → mount TGDG drive nếu khả thi → retry
        │
        └── 0 matches anywhere → AE-MCP build fresh (workflow dưới)
```

### AE-MCP build workflow (3-5 phút cho lower-third / callout / title)

```
# 1. Premiere-aware: lấy sequence settings → comp AE match đúng spec
premiere-pro-mcp: get_sequence_settings()                        # {width, height, frameRate}
ae-mcp: create_composition(name="X", w=..., h=..., fps=...)
ae-mcp: match_premiere_sequence_settings(compId, width, height, frameRate, pixelAspectRatio)

# 2. Build layers thô (text + shape) — font/màu mặc định, sẽ apply brand sau
ae-mcp: add_text_layer(comp, "Nguyễn Văn A", font="Helvetica", size=96)
ae-mcp: add_text_layer(comp, "Chuyên gia X", font="Helvetica", size=48)
ae-mcp: add_shape_layer(comp, type="rect", size=[2000,200], fill=[0.1,0.8,0.3])

# 3. Brand-aware: snap fonts + colors về brand TGLT
ae-mcp: apply_brand_kit_tglt(compId, scope="all", headingMinSize=72)
  # 4K: raise headingMinSize lên 72 (default 36 calibrated cho HD)
  # → fonts: text size ≥ threshold → SVN-Gilroy (heading); else → BeVietnamPro-Regular
  # → colors: shape first fill → primary red [0.784, 0.063, 0.188]

# 4. Validate trước export (catch 6 MOGRT-breaking conditions)
ae-mcp: validate_for_mogrt_export(compName)
  # L1 plugin 3rd-party, L2 blending mode, L3 cross-comp expr, L4 font local,
  # L5 audio sync, L6 AE/Premiere version compat

# 5. Expose properties → MOGRT có slot editable trong Premiere
ae-mcp: add_property_to_essential_graphics(compName, layer="Name", property="Source Text", displayName="Name")
ae-mcp: add_property_to_essential_graphics(compName, layer="Subtitle", property="Source Text", displayName="Subtitle")
ae-mcp: add_property_to_essential_graphics(compName, layer="BG Bar", property="Fill Color", displayName="Bar Color")

# 6. Export MOGRT
ae-mcp: export_as_mogrt(compName, templateName="TGLT Lower Third — <chuyên gia>", overwrite=true)
  # → ~/Documents/ae-mcp-output/mogrt/<templateName>.mogrt (zip valid Premiere consume)

# 7. Premiere import + place
premiere-pro-mcp: import_mogrt(mogrt_path=..., track_index=2, start_seconds=..., duration_seconds=...)
premiere-pro-mcp: set_mogrt_property(track=2, clip_index, "Source Text", "Tên thật")
```

### Khi nào cần `mogrtify_existing_aep` thay vì build fresh
- Có file `.aep` từ template store (FX For Student, AE-PROJ, etc.) chứa comp
  đẹp hơn dựng tay → convert thẳng thành MOGRT.
- ⚠️ SAFETY: project đang mở phải **clean (đã save)** trước khi gọi —
  tool refuse-on-dirty (force=true để override, discard unsaved changes).
- File `.aep` 28MB / 1000+ items: mogrtify mất ~4 phút, raise client timeout.

```
ae-mcp: mogrtify_existing_aep(
  aepPath="/path/to/template.aep",
  compIndex=1,                       # hoặc compName
  fileName="custom_name",
  templateName="TGLT Custom Title",
  autoExposeProperties=true          # tự expose text Source Text + shape fill
)
# → tự open .aep, autoExpose, export, close source, restore prior project
```

### Render trực tiếp (không qua MOGRT) nếu cần video file
```
ae-mcp: list_render_presets()                              # discover local presets
ae-mcp: render_composition(
  compName, outputModule="Lossless",                       # hoặc "H.264 - Match Render Settings - 15 Mbps"
  renderSettings="Best Settings",
  timeSpan="full"                                          # hoặc "workArea"
)
# Native renderQueue.render() — KHÔNG dùng AME (queueInAME broken macOS AE 2025+).
# Block CEP bridge synchronously trong khi render — comp 5s 1080p ~2.7s,
# 4K 59.94 2s ~2.7s, 4K dài cần raise client timeout (>300s).
```

### Brand kit & fonts — checklist trước khi build
- `get_brand_kit()` để xem brand JSON hiện tại (default `~/premiere-brand-kit.json`)
- `set_default_font_tglt(fonts=[...])` probe fonts available trên máy
  - Status `installed` / `substituted` / `not_installed` — dùng API
    `app.fonts.missingOrSubstitutedFonts` (AE 2024+), KHÔNG dùng roundtrip
    set+read (false positive với random strings)
- TGLT fonts mặc định: heading **SVN-Gilroy**, body **BeVietnamPro-Regular**,
  mono **Menlo-Regular** (PostScript name chuẩn, KHÔNG phải "MenloRegular")
- Primary color: `#C81030` = `[0.784, 0.063, 0.188]`

### Pitfall đã document từ build sessions
1. `exportAsMotionGraphicsTemplate` path là FOLDER không phải file path — AE tự
   tạo `<comp.motionGraphicsTemplateName>.mogrt` trong folder đó.
2. Comp với 0 exposed properties → AE refuse export (return false silently khi
   beginSuppressDialogs) → tool surface `egWarning` + `success:false`.
3. Project mở từ folder không ghi được (vd `/tmp` deleted) → export fail vì AE
   ghi project sidecar tạm cạnh project gốc.
4. `apply_brand_kit_tglt` default `headingMinSize=36` chỉ phù hợp HD — 4K body
   text ≥48pt sẽ misclassify thành heading. **Raise 72 cho 4K**.
5. `render_composition` H.264 preset "Match Render Settings" không hard-set
   bitrate — comp tĩnh nén cực chặt (4K 2s ra 54KB là bình thường).

### Editor-grade polish — mask + lumetri trên MOGRT (Phase 5a-c, verified 2026-05-24)

Sau khi build MOGRT thô (workflow trên), 3 pattern editor-grade bổ sung
hay dùng trong production TGLT:

**Pattern A — Soft-edge lower-third (Style B presenter)**
```
ae-mcp: add_mask(compName, layerName="BG Bar",
  shape="rect", bounds={x:0,y:0,width:1920,height:1080},
  feather=20, mode="ADD")
  # → biên bar mềm đi 20px, không còn hard-cut sắc
```

**Pattern B — Brand-tone color polish (Style C TVC)**
```
ae-mcp: apply_lumetri(compName, layerName="BG Bar",
  basic={exposure:0.2, contrast:15, saturation:110, temperature:8},
  creative={intensity:100, vibrance:15},
  vignette={amount:-0.5, midpoint:50, feather:50})
  # 10 props apply 1 call, range Vignette Amount là -5..+5 stops (KHÔNG -100..+100)
```

**Pattern C — Track matte reveal (Style A showcase)**
```
ae-mcp: set_track_matte(compName, fillLayerName="ProductBeauty",
  matteLayerName="MaskShape", matteType="ALPHA", invert=false)
  # Layer trên làm matte, layer dưới làm fill — pattern reveal product
```

**E2E demo verified 2026-05-24** (đã chạy): `create_lower_third_v2` →
`add_mask(feather:20)` → `apply_lumetri(10 props)` → `export_as_mogrt` →
`mcp__premiere-pro__import_mogrt` trên SANDBOX sequence. MOGRT 67.9KB
ghi đúng disk, clip xuất hiện đúng track Premiere, round-trip valid.

### Shape filter (Phase 5c) — cho infographic / icon animation

**Pattern D — Stroke draw-on (infographic line)**
```
ae-mcp: add_shape_layer(compName, shape="rectangle", size={width:800,height:4},
  strokeColor={r:1,g:1,b:1}, strokeWidth=4)
ae-mcp: add_shape_trim_paths(compName, layerName="<line>",
  animate={startTime:0.2, duration:2, fromEnd:0, toEnd:100})
  # → keyframe End 0→100 over 2s tại t=0.2 → stroke draw-on chuẩn
```

**Pattern E — Radial pattern (8 sao xòe vòng)**
```
ae-mcp: add_shape_layer(compName, shape="ellipse", size={width:30,height:30})
ae-mcp: add_shape_repeater(compName, layerName="<dot>",
  copies=8, transform={position:[60,0], rotation:45,
    startOpacity:100, endOpacity:30})
  # → 8 bản copy xoay 45° + giảm opacity từ 100→30 = vòng tròn fade
```

### Reference đầy đủ
- `~/after-effects-mcp/plans.md` — full pipeline status (Phase 0–5c), lessons,
  production-flow records.
- `~/after-effects-mcp/bugs.md` — bug history (11 bug fix+verified, kể cả
  modal-dialog leaks #1/#10/#11 đã đóng).
- **102 tool MCP** (Phase 0–5c) — discoverable qua `mcp__ae-mcp__*` prefix
  khi MCP server reconnect. Breakdown: 3 P0 validator + 4 P1 export + 6 P2
  asset + 4 P3 brand + 3 P4 skill + 5 P2.5/P2.6 generator v2 + 3 P5a editor
  P0 (mask/matte/lumetri) + 5 P5b editor P1 (keylight/warp/text-anim/audio
  ducking/audio levels) + 4 P5c editor P2 (trim/repeater/batch render/LUT).
