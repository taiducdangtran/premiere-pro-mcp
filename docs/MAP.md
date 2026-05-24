# MAP — Bản đồ chi tiết premiere-pro-mcp (+ ecosystem)

> **Updated 2026-05-25** — HEAD v1.2.63 (commit 46f89e6). Generate bằng tay từ `wc -l` + `grep "    [a-z_]+: {"` trên `src/tools/*.ts`. Tự động hoá: TBD (script `scripts/build-map.ts`).

## Numbers at a glance

| Hệ thống | Đếm | Chi tiết |
|---|---|---|
| **premiere-pro-mcp** tools | **465** | Trải 37 module trong [`src/tools/`](../src/tools/) |
| premiere LOC | 30,351 | TypeScript only, exclude tests/dist |
| **after-effects-mcp** tools | **132** | [`after-effects-mcp/src/stdio-server.ts`](file:///Users/tai.ddtran/after-effects-mcp/src/stdio-server.ts) |
| **Skills** | **27** | 4 higgsfield-* + 23 tglt-* ở [`~/.claude/skills/`](file:///Users/tai.ddtran/.claude/skills/) |
| **Asset catalog** | **14,113** | Generated 2026-05-24, ở `/Volumes/Hi/.../1- MOGRT and Library/catalog/` |

---

## 1. premiere-pro-mcp — module → tool map

Sắp xếp theo tool count. Search ngược: muốn biết `apply_X` ở module nào → Ctrl+F.

### Effects family (8 modules, 139 tools — sau split 2026-05-25)

| Module | Lines | Tools | Theme |
|---|---|---|---|
| [effects.ts](../src/tools/effects.ts) | 22 | 0 | **Merger** — re-export 8 sub-module qua object spread |
| [effects-extended.ts](../src/tools/effects-extended.ts) | 2102 | 26 | color/wipes/magnify/callout/rescue/match · `apply_asc_cdl` → `shot_match_to_reference` |
| [effects-generate.ts](../src/tools/effects-generate.ts) | 1890 | 24 | shapes/patterns/keys/lightning · `apply_arithmetic` → `apply_cell_pattern` |
| [effects-perspective-flip.ts](../src/tools/effects-perspective-flip.ts) | 1532 | 22 | flip/perspective/wipes/transform/punch · `apply_sdr_conform` → `apply_turbulent_displace` |
| [effects-stylize.ts](../src/tools/effects-stylize.ts) | 1266 | 21 | stylize/distort/posterize/noise/echo · `set_effect_enabled` → `apply_reduce_interlace_flicker` |
| [effects-key-stabilize-lumetri.ts](../src/tools/effects-key-stabilize-lumetri.ts) | 1185 | 11 | stabilize/ultra_key/mask/Lumetri/mc_look · `stabilize_clip` → `apply_mc_look` |
| [effects-blur-shadow.ts](../src/tools/effects-blur-shadow.ts) | 1045 | 17 | blur/sharpen/skin/shadow/burn-in/levels/LUT · `apply_lens_distortion_correction` → `apply_lut` |
| [effects-vr.ts](../src/tools/effects-vr.ts) | 798 | 11 | 9 VR effects + 2 phụ trợ |
| [effects-core.ts](../src/tools/effects-core.ts) | 451 | 7 | Registry: `apply_effect`, `apply_effect_with_properties`, `apply_audio_effect`, `remove_effect`, `list_available_*`, `color_correct` |

### Non-effects modules (29 modules, 326 tools)

| Module | Lines | Tools | Vai trò |
|---|---|---|---|
| [track-targeting.ts](../src/tools/track-targeting.ts) | 2115 | 34 | Track target/source patch/sync lock/clip-track moves |
| [advanced.ts](../src/tools/advanced.ts) | 1730 | 30 | Ripple/roll/slide/slip/speed/freeze/scene-detect/extract/lift |
| [utility.ts](../src/tools/utility.ts) | 1773 | 29 | Project utilities — bins, search, render queue, batch ops |
| [project.ts](../src/tools/project.ts) | 1227 | 27 | Project CRUD, item rename/move, build_intro_sequence |
| [sequence.ts](../src/tools/sequence.ts) | 1181 | 20 | Sequence CRUD, settings, in/out, captioning, color space |
| [export.ts](../src/tools/export.ts) | 1205 | 18 | Render queue, AME, file encode, batch encode, presets |
| [media.ts](../src/tools/media.ts) | 667 | 17 | Import, relink, proxies, batch_relink_media, auto_create_proxies |
| [timeline.ts](../src/tools/timeline.ts) | 1460 | 16 | Add/move/split/trim/razor, marker → cut, blend_mode |
| [playback.ts](../src/tools/playback.ts) | 399 | 12 | Play, stop, step, go_to_*, work_area |
| [inspection.ts](../src/tools/inspection.ts) | 1224 | 10 | inspect_dom_object, get_full_*, get_qe_clip_info |
| [discovery.ts](../src/tools/discovery.ts) | 498 | 10 | get_project_state, list_*, get_target_tracks |
| [metadata.ts](../src/tools/metadata.ts) | 284 | 9 | XMP, project panel meta, custom fields |
| [captions.ts](../src/tools/captions.ts) | 448 | 9 | ⚠️ Most BLOCKED on 26.2.2 (see BLOCKED.md) |
| [transitions.ts](../src/tools/transitions.ts) | 632 | 8 | Audio/video transitions, batch_add, remove, default |
| [audio.ts](../src/tools/audio.ts) | 594 | 8 | adjust_levels, ducking, crossfade, finalize_audio_chain |
| [keyframes.ts](../src/tools/keyframes.ts) | 699 | 8 | add/remove/get_keyframes, interpolation |
| [clipboard.ts](../src/tools/clipboard.ts) | 572 | 7 | copy_effects, paste_attributes, copy_keyframes |
| [text.ts](../src/tools/text.ts) | 620 | 7 | Captions text, lower-thirds, title cards |
| [source-monitor.ts](../src/tools/source-monitor.ts) | 186 | 7 | open_in_source, source play/seek, source in/out |
| [selection.ts](../src/tools/selection.ts) | 340 | 7 | select_all, by_color/name/range, deselect |
| [markers.ts](../src/tools/markers.ts) | 400 | 6 | Sequence/clip markers, beat-list cut |
| [playhead.ts](../src/tools/playhead.ts) | 160 | 6 | get/set position, next/prev edit |
| [scripting.ts](../src/tools/scripting.ts) | 546 | 6 | execute_extendscript, evaluate_expression |
| [tracks.ts](../src/tools/tracks.ts) | 212 | 4 | add_track, lock, mute, rename |
| [health.ts](../src/tools/health.ts) | 109 | 3 | ping, version, diagnostics |
| [generators.ts](../src/tools/generators.ts) | 238 | 3 | bars_and_tone, color_matte, black_video |
| [stock.ts](../src/tools/stock.ts) | 383 | 2 | stock_search, stock_download — Pexels/Unsplash/Freesound/Pixabay/Icons8 |
| [workspace.ts](../src/tools/workspace.ts) | 48 | 2 | get_workspaces, set_workspace |
| [project-manager.ts](../src/tools/project-manager.ts) | 110 | 1 | manage_proxies |

---

## 2. Cross-repo flow

```
┌──────────────────────────────────────────────────────────────────────┐
│  USER (Vietnamese conversation)                                      │
└──────────────────────────────────────────────────────────────────────┘
                              ↓ via skill router
        ┌─────────────────────┴─────────────────────┐
        ↓                                            ↓
┌───────────────────────┐                  ┌───────────────────────┐
│  premiere-pro-mcp     │  Dynamic Link    │  after-effects-mcp    │
│  (this repo)          │  ←-MOGRT pipe-→  │  ~/after-effects-mcp/ │
│  465 tools / 37 mod   │                  │  132 tools            │
│  v1.2.63              │                  │                       │
└───────────────────────┘                  └───────────────────────┘
        ↓                                            ↓
   File-bridge ↔ CEP panel ↔ ExtendScript ↔ Premiere 26.2.2 / AE
        ↓                                            ↓
┌──────────────────────────────────────────────────────────────────────┐
│  Shared resources                                                    │
│  • Catalog JSON: /Volumes/Hi/.../1- MOGRT and Library/catalog/       │
│    (14,113 assets, generated 2026-05-24)                             │
│  • Asset library: /Volumes/Hi/#EDITOR/Premiere Pro/.../library/      │
│    (00_TGLT, 01_INTRO_OUTRO, …, 11_MOGRT, 12_ELEMENT_PACK)           │
│  • Style bible: /Volumes/Hi/.../style-bible/EDITOR_STYLE_BIBLE.md    │
└──────────────────────────────────────────────────────────────────────┘
        ↑                                            ↑
        └────────── 27 skills ở ~/.claude/skills/ ───┘
```

---

## 3. Skill ecosystem (27 skills)

### TGLT video editing (23 skills, hub-spoke)

```
tglt-video-editing (HUB)
├── Khâu (10 spoke chính):
│   ├── tglt-project-setup     (1) Setup project + bin + sequence
│   ├── tglt-cut-rhythm        (2-3) Rough/fine cut
│   ├── tglt-transitions       (4) Transition + audio crossfade
│   ├── tglt-motion-effects    (5) Motion/Mask/Blur/Stabilize/Beauty
│   ├── tglt-effects-palette   (5b) 10 nhóm effect recipe (Mosaic, Echo, Posterize…)
│   ├── tglt-color-grading     (6) Lumetri + shot match + LUT
│   ├── tglt-audio-post        (7) Voice chain + BGM ducking + SFX
│   ├── tglt-graphics-mogrt    (8a) Title/lower-third/callout/MOGRT
│   ├── tglt-export-delivery   (8b) Render + auto-reframe vertical
│   └── tglt-asset-library     Query catalog ở /Volumes/Hi
│
├── Style packs (3):
│   ├── tglt-style-showcase    A — Unboxing/Explainer/TVC (editor ĐỨC)
│   ├── tglt-style-presenter   B — Presenter Review (editor HUY DƯƠNG)
│   └── tglt-style-tvc         C — TVC/Branding/Podcast (editor PVH)
│
├── Rescue branch (sub-hub):
│   └── tglt-rescue-footage    HUB chữa cháy
│       ├── tglt-exposure-rescue           (6b) cháy sáng / tối quá
│       ├── tglt-stabilization-qc          (5b) rung quá Warp / wobble
│       ├── tglt-offline-proxy-workflow    (1b) media offline + proxy
│       └── tglt-shot-matching-advanced    (6c) sync màu nhiều camera
│
└── Auxiliary (4):
    ├── tglt-decision-support  Threshold matrix (warp/denoise/optical-flow)
    ├── tglt-quality-gates     QC checklist pre-render
    ├── tglt-stock-fetch       Router stock (Pexels/Unsplash/Freesound/Pixabay/Icons8)
    └── tglt-ae-from-idea      Idea → AE-MCP pipeline → .mogrt
```

### Higgsfield AI (4 skills, không liên quan editor)

- `higgsfield-generate` — image/video gen, Marketing Studio
- `higgsfield-marketplace-cards` — product listing images
- `higgsfield-product-photoshoot` — brand product photography
- `higgsfield-soul-id` — train Soul Character từ face

---

## 4. Asset library structure (/Volumes/Hi)

```
/Volumes/Hi/
├── #1 COBE/             projects: Lọc Tổng, Điện Trường, Wells, Ghế Massage, Migun, Lò nướng…
├── #CAPCUT/             (rời rạc, không catalog)
├── #DESIGN/             Logo + Icon
├── #EDITOR/
│   ├── After Effects/
│   ├── Davinci/
│   ├── Media Encoder/
│   └── Premiere Pro/
│       ├── Format xuất Premiere.jpg
│       ├── Premiere MCP Video Editor/
│       │   ├── 1- MOGRT and Library/
│       │   │   ├── catalog/          ← 8 JSON catalog (assets.json 64MB, summary.json…)
│       │   │   ├── library/          ← 00_TGLT → 12_ELEMENT_PACK (numbered cats)
│       │   │   ├── scripts/          ← index-assets.mjs (generate catalog)
│       │   │   ├── skill/            ← MOGRT_ANATOMY_BRIEF.md
│       │   │   └── style-bible/      ← EDITOR_STYLE_BIBLE.md (3 docs)
│       │   └── 2- PROJECTS/          ← 92+ video project folders
│       ├── TÀI NGUYÊN/
│       └── _CACHE/
└── #Vibes Coding/        (coding side-projects)
```

**Catalog schema**: 22 category enum (intro_outro, title, subtitle, lower_third, callout_popup, transition, overlay_vfx, sfx, music, audio_other, lut_color, logo_reveal, logo, infographic, mogrt_generic, element_pack, thumbnail, footage, image, graphic_source, project_file, font, other). Full schema: `1- MOGRT and Library/catalog/catalog.schema.json`.

**Catalog stats (2026-05-24)**: 14,113 assets · top: overlay_vfx 4464, intro_outro 3693, sfx 2270, logo_reveal 736, transition 663, title 634, footage 581, infographic 400, image 315, callout_popup 135.

---

## 5. Docs reference

| File | Vai trò |
|---|---|
| [README.md](../README.md) | Quick start + tool category TOC (⚠️ tool count stale) |
| [docs/ARCHITECTURE.md](ARCHITECTURE.md) | Architecture, file-bridge protocol, ExtendScript helpers, how-to-add-tool (⚠️ effects line mention stale) |
| [docs/plans/BACKLOG.md](plans/BACKLOG.md) | Active backlog — 73 lines slim version |
| [docs/plans/DONE.md](plans/DONE.md) | Ship history |
| [docs/plans/archive/](plans/archive/) | 13 archived plans + backlog history |
| [docs/bugs/BLOCKED.md](bugs/BLOCKED.md) | Adobe API gone (multicam, mask custom, time-remap, etc.) |
| [docs/bugs/OPEN.md](bugs/OPEN.md) | Active bugs |
| [docs/bugs/RESOLVED.md](bugs/RESOLVED.md) | Fixed bugs |
| [docs/research/RESEARCH.md](research/RESEARCH.md) | Research notes |
| **THIS FILE** ([docs/MAP.md](MAP.md)) | Bản đồ chi tiết module → tool + cross-repo + skill + catalog |

---

## 6. Quick pointers

- **Mới tham gia repo?** Đọc theo thứ tự: [README.md](../README.md) → [docs/ARCHITECTURE.md](ARCHITECTURE.md) → MAP.md (file này) → [docs/plans/BACKLOG.md](plans/BACKLOG.md).
- **Muốn add tool mới?** [docs/ARCHITECTURE.md §6](ARCHITECTURE.md) "Cách thêm một tool mới".
- **Muốn biết tool X ở đâu?** Ctrl+F `apply_X` trong file này, hoặc `grep -rn "    X: {" src/tools/`.
- **Asset không thấy ở Premiere?** Verify mount: `ls "/Volumes/Hi/#EDITOR/Premiere Pro/Premiere MCP Video Editor/1- MOGRT and Library/catalog/"`. Nếu unmount → tool sẽ fallback stock_search.
- **MCP server không pick up code mới?** Reconnect MCP (per memory `mcp-stale-process-pattern` — build clean ≠ host reload).

---

## Maintain

**Khi add tool / module mới:**
1. Update MAP.md §1 (module → tool map) — bắt buộc.
2. Bump tool count trong [README.md](../README.md) intro stat (3 chỗ: hero line, "What is this?", "Tools (N)" header) — nếu lười, để badge auto-gen.
3. ARCHITECTURE.md §3 chỉ cần update khi cấu trúc thư mục đổi (vd thêm folder mới ở root).

**TODO** (deferred — chưa actionable ngay):
- [ ] `scripts/build-map.ts` auto-gen từ filesystem để MAP không stale + replace 3-chỗ-update bằng 1 chỗ.
- [ ] CI gate: fail nếu tool count trong README ≠ runtime count.
