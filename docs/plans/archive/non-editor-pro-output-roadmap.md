# Plan — MCP Premiere "non-editor → pro output" roadmap

## Context

User là chủ TGLT (Thế Giới Lọc Tổng), KHÔNG có background editor, muốn dùng MCP Premiere Pro + Claude Code như "editor ảo" để dựng video sản phẩm (review, đập hộp, TVC, hướng dẫn, podcast). Yêu cầu trải dài: cắt, chỉnh màu, sửa da MC, hiệu ứng, **chữa cháy footage** (rung gimbal, giật khung, exposure sai, offline media), key xanh, animation, graphics — toàn bộ qua đối thoại tiếng Việt tự nhiên.

**Hiện trạng audit (2026-05-24, sau v1.2.59):**
- **457 tool MCP** coverage rộng 12 workflow category. Strong: cut/color/effects/keying/animation/graphics/audio/export/project/cross-software bridge. Đã có orchestrator quan trọng: `apply_mc_look` (skin+grade), `finalize_audio_chain` (5-effect chain), `stabilize_with_freeze_fallback` (rung + Ken Burns), `split_for_vertical_delivery` (16:9 + 9:16), `build_rough_cut_from_script`, `extract_frame_from_source` (vision via ffmpeg).
- **14 skill TGLT** đầy đủ hub + 3 style pack (A/B/C) + 8 khâu sub-skill + asset-library + ae-from-idea. Triggers tiếng Việt rõ, frequency tables từ 411 project thật, combo wrappers visible.
- **Asset catalog tồn tại** ([catalog/](/Volumes/Hi/#EDITOR/Premiere%20Pro/Premiere%20MCP%20Video%20Editor/MOGRT%20and%20Library/catalog/)): 8 JSON (assets-index, assets, library-assets, project-analysis, style-profile, summary, schema, test-project). Style bible: 3 docs.
- **Adobe API BLOCKED trên 26.2.2:** mask custom/bezier, multicam, time-remap, track-level audio mixer, captionTracks collection, face-picker DOM. Đã document trong [BLOCKED.md](docs/bugs/BLOCKED.md).

**Khoảng trống chính (non-editor lens):**
1. **Skill rescue (chữa cháy):** không có hub guidance cho footage hỏng (rung quá Warp/over-stabilize, cháy/tối/baked, color cast, audio noise, offline media). Mỗi pain point hiện scatter trong nhiều skill.
2. **Decision support:** thiếu thresholds embed (warp smoothing 30/50/80 = light/medium/heavy gimbal? denoise 30%/60% khi nào?). Skill list tool, không guide chọn param.
3. **Quality gates:** chưa có workflow verify trước render (extract_frame N điểm → kiểm visual, check audio peaks, scope read).
4. **Orchestrator compose còn gap:** shot-match-to-reference, batch-relink, exposure-rescue, smooth-judder, auto-proxy chưa wrap (tool đơn lẻ đã có).
5. **AE-MCP bridge:** Phase 5a-c done; kinetic typography preset, expression-driven motion advanced chưa wrap.

User chọn (qua AskUserQuestion):
- **Priority:** cả 4 (chữa cháy + skill + tool wrapper + AE-MCP) → roadmap comprehensive.
- **Approach:** skill-first, tool-second.
- **Verify gate:** tiered (new API strict, compose orchestrator relaxed).

---

## Roadmap — 4 phase, tổng ~4-6 tuần effort thực

### Phase A — Skill + tài liệu (Tuần 1-2, cheap, không tăng tool count)

**File mới (skill markdown ở [/Users/tai.ddtran/premiere-pro-mcp/.claude/skills/](.claude/skills/)):**

| Skill | Mô tả | Triggers tiếng Việt |
|---|---|---|
| `tglt-rescue-footage` (HUB chữa cháy) | Route giữa 5 sub-skill rescue. Đầu vào: "footage bị X". | "video bị rung", "cảnh tối quá", "footage mất link", "tiếng ồn nền", "màu lệch" |
| `tglt-exposure-rescue` | Recipe Lumetri Basic Correction: under (Exp+, Shadow+, White lift) / over (Exp−, Highlight−, mid-tone push). Threshold + LUT route. | "video tối", "cháy sáng", "không thấy chi tiết bóng tối" |
| `tglt-stabilization-qc` | Pre-render confidence: extract_frame 5 điểm + heuristic; over-stabilization detect; freeze-Ken-Burns fallback rule. | "gimbal bị rung", "ổn định bị wobble", "Warp xong còn rung" |
| `tglt-offline-proxy-workflow` | Offline detect → relink → proxy create/toggle → online before export. QC checkpoint. | "footage mất link", "tạo proxy", "footage 4K nặng" |
| `tglt-shot-matching-advanced` | Cross-camera color match, white-balance rescue khi HSL picker UI-only, S-Log mixed timeline. | "cảnh A xanh, cảnh B vàng", "đồng bộ màu nhiều camera" |
| `tglt-decision-support` | Threshold matrix embed: warp 30/50/80, ducking dB target, optical flow vs frame blend, proxy yes-no, BGM vs voice cut. | (meta, reference từ skill khác) |
| `tglt-quality-gates` | Pre-render checklist: extract_frame N điểm visual review, audio peak check (`get_audio_levels`), scope read, loudness target -16 LUFS social. | "kiểm tra trước xuất", "verify trước render" |

**Doc updates:**
- Mở rộng [EDITOR_STYLE_BIBLE.md](/Volumes/Hi/#EDITOR/Premiere%20Pro/Premiere%20MCP%20Video%20Editor/MOGRT%20and%20Library/style-bible/EDITOR_STYLE_BIBLE.md) với threshold table: warp level, denoise intensity, ducking dB, LUFS target per platform.
- Bind [tglt-asset-library](.claude/skills/tglt-asset-library/SKILL.md) → catalog JSON: thêm pattern "khi user hỏi 'có MOGRT X không' → query `assets.json` field `description` + return path + import command".

**Tham chiếu tool đã có (reuse, không build lại):**
- Rescue exposure: `color_correct` (10 param Basic Correction — verified Phase 1).
- Rescue stabilization: `stabilize_with_freeze_fallback`, `configure_warp_stabilizer`.
- Audio rescue: `finalize_audio_chain` (DeNoise→DeReverb→DeEsser→FFT→Hard Limiter).
- Visual verify: `extract_frame_from_source` (v1.2.59).
- Offline relink: `find_items_by_media_path`, `relink_media`, `get_offline_media`.
- Proxy: `manage_proxies`, `has_proxy`, `detach_proxy`.

**Effort:** ~5-7 ngày (chủ yếu viết markdown + verify recipe).
**Verify gate:** sandbox test 1 scenario/skill — confirm Claude routing đúng tool.

---

### Phase B — Compose orchestrators (Tuần 3-4, relaxed verify)

Tool MỚI compose từ tool đã verify-live → relaxed gate (per user choice).

| Tool | Compose từ | Output |
|---|---|---|
| `rescue_exposure(clip_id, direction)` | `color_correct` + Lumetri Basic delta | One-shot exposure fix |
| `smooth_judder(clip_id, level)` | `set_clip_time_interpolation('Optical Flow')` + `apply_pixel_motion_blur` | Frame stutter smoothing |
| `shot_match_to_reference(target_ids[], ref_id)` | `copy_effect_values` từ ref → target (Lumetri Creative section) + delta clamp | Multi-clip color sync |
| `batch_relink_media(old_root, new_root, pattern?)` | Loop `find_items_by_media_path` + `relink_media` | Mass relink khi drive đổi |
| `auto_create_proxies(bin_id?, preset)` | `manage_proxies` qua items bin | Background proxy gen |
| `beautify_presenter_v2` (extend `apply_mc_look`) | + detail-pass `apply_unsharp_mask` + vignette `set_lumetri_vignette` + re-apply guard | B4-1 từ BACKLOG |

**File modify:** [src/tools/effects.ts](src/tools/effects.ts), [src/tools/media.ts](src/tools/media.ts), [src/tools/timeline.ts](src/tools/timeline.ts).
**Tool count delta:** +5 new + 1 extend. Total 457 → 462.
**Effort:** ~1-1.5h/tool code + smoke test sandbox. ~7-9 ngày tổng.
**Verify gate (relaxed):** smoke test 1 sequence/tool, không cần verify-live full.

---

### Phase C — Tool API mới (Tuần 5-6, strict verify)

Tool chạm ExtendScript surface CHƯA probe → strict gate (live-probe trước khi count).

| Tool | API touch | Risk |
|---|---|---|
| `apply_face_tracking_mask` (B4-3 BACKLOG) | `clip.detectFaces` / Auto Reframe face data | LIKELY BLOCKED (giống mask/multicam) — spike 30 phút trước |
| `apply_stabilization_qc` orchestrator | extract_frame N points + heuristic image-diff (motion vector via ffmpeg) | Cross-process (ffmpeg + Node analysis) — phức tạp |
| AE-MCP `create_kinetic_typography` | extend `create_text_animator` AE-MCP với preset (word-by-word reveal + spring + wiggle) | AE-MCP Phase 5d, hơn phase đã ship |
| AE-MCP `apply_expression_motion_preset` | Wrapper expression template: spring drag, inertia bounce, layer connect | AE-MCP existing — verify expression eval |

**Effort:** ~3-4h/tool spike + 4-6h code + verify-live. ~5-7 ngày tổng (nếu spike pass).
**Verify gate (strict):** mỗi tool sandbox sequence sạch + Read tool extract_frame xác nhận visual output đúng.

---

### Phase D — Maintenance ongoing

- Cập nhật `[[decision-support]]` skill khi phát hiện threshold mới qua dựng thực tế.
- Catalog refresh khi user add asset mới vào /Volumes/Hi.
- Backlog hygiene: revisit BLOCKED items khi Premiere 27 announce.

---

## Critical files

| File | Action |
|---|---|
| [.claude/skills/tglt-rescue-footage/SKILL.md](.claude/skills/) | NEW hub |
| [.claude/skills/tglt-exposure-rescue/SKILL.md](.claude/skills/) | NEW |
| [.claude/skills/tglt-stabilization-qc/SKILL.md](.claude/skills/) | NEW |
| [.claude/skills/tglt-offline-proxy-workflow/SKILL.md](.claude/skills/) | NEW |
| [.claude/skills/tglt-shot-matching-advanced/SKILL.md](.claude/skills/) | NEW |
| [.claude/skills/tglt-decision-support/SKILL.md](.claude/skills/) | NEW (reference skill) |
| [.claude/skills/tglt-quality-gates/SKILL.md](.claude/skills/) | NEW |
| [.claude/skills/tglt-asset-library/SKILL.md](.claude/skills/tglt-asset-library/SKILL.md) | UPDATE: bind catalog JSON |
| [/Volumes/Hi/.../EDITOR_STYLE_BIBLE.md](/Volumes/Hi/#EDITOR/Premiere%20Pro/Premiere%20MCP%20Video%20Editor/MOGRT%20and%20Library/style-bible/EDITOR_STYLE_BIBLE.md) | UPDATE: threshold tables |
| [src/tools/effects.ts](src/tools/effects.ts) | ADD: `rescue_exposure`, `smooth_judder`, `shot_match_to_reference`, `beautify_presenter_v2` extend |
| [src/tools/media.ts](src/tools/media.ts) | ADD: `batch_relink_media` |
| [src/tools/export.ts](src/tools/export.ts) | ADD: `auto_create_proxies` |
| [docs/plans/BACKLOG.md](docs/plans/BACKLOG.md) | UPDATE: section B4 → B5 (this roadmap items) |

## Reuse existing (KHÔNG build lại)

- `apply_mc_look` ([effects.ts:2472](src/tools/effects.ts)) — skin+grade orchestrator, base cho beautify_v2.
- `finalize_audio_chain` ([audio.ts:302](src/tools/audio.ts)) — audio rescue chain 5-effect.
- `stabilize_with_freeze_fallback` ([effects.ts:1724](src/tools/effects.ts)) — base cho stabilization-qc.
- `color_correct` ([effects.ts:339](src/tools/effects.ts)) — base cho exposure-rescue.
- `extract_frame_from_source` (v1.2.59) — visual verify cho quality-gates + stabilization-qc.
- `copy_effect_values`, `copy_effects_between_clips` — base cho shot-match.
- Catalog JSON ([catalog/assets.json](/Volumes/Hi/#EDITOR/Premiere%20Pro/Premiere%20MCP%20Video%20Editor/MOGRT%20and%20Library/catalog/assets.json)) — query layer cho asset-library skill.

## Verification (end-to-end)

**Phase A** (skill):
1. Trigger từng skill mới bằng câu tiếng Việt thật: "video tôi tối quá", "footage rung", "có MOGRT lower-third không".
2. Confirm Claude route → đúng skill → tool đúng + param đúng theo recipe.

**Phase B** (compose orchestrators):
1. Sandbox sequence + footage test cho mỗi tool.
2. Smoke test: 1 happy path/tool, capture diff trước-sau qua `extract_frame_from_source`.
3. Read tool nhận diện visual confirm.

**Phase C** (new API):
1. Live spike trên Premiere 26.2.2 trước khi code (B4-3 spike + AE expression eval probe).
2. Nếu spike fail → ghi BLOCKED.md, không code.
3. Pass → code + sandbox verify-live full.

**Final integration:**
- Dựng 1 video TGLT thật (Style B presenter) từ A-Z qua đối thoại với Claude. Đo: số lần user phải intervene/redirect. Target: <3 intervention/video 5 phút.

## Mở để revisit

- B4-3 face_tracking spike output → mở rộng nếu pass.
- Premiere 27 beta → revisit B0 BLOCKED items.
- Editor feedback từ thực tế dùng → bổ sung skill thiếu.
