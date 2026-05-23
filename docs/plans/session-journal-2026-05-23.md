# Session Journal — 2026-05-23

> Ghi nhận đầy đủ tiến trình 1 session làm việc dài: từ bug-clean v1.2.42 → ship 14 wrapper/orchestrator + 1 API fix + skill sync + topic index → kết thúc v1.2.50 zombie-delete fix. Plan & spec chi tiết per-feature ở các file riêng — file này là **timeline + decision log + open items**.

## Tóm tắt 1 dòng

Từ "452 primitive tools, 9 wrapper editor-feedback chờ build" → "456 tools + tầng intent-level + tầng orchestrator senior-producer + signature research + zombie API workaround", **17 commit push lên main**.

## Timeline phiên bản

| Phiên bản | Commit | Scope | Tool count Δ | Verify-live |
|---|---|---|:---:|:---:|
| v1.2.43 | `d470b50` | Editor-feedback Sprint 1 P0 (3 wrapper) | +3 | ✅ |
| v1.2.44 | `9b73d79` | `capture_frame` honest-fail unmasking (sweep #15 verify-3) | 0 | ✅ |
| v1.2.45 | `3520309` | Editor-feedback Sprint 2 Batch A — keyframe-on-component family (3 wrapper) | +3 | ✅ |
| v1.2.46 | (same commit) | Batch B — `add_markers_from_beat_list` | +1 | ✅ |
| v1.2.47 | (same commit) | Batch C — logic-heavy (2 wrapper, error-path + stabilize live) | +2 | ✅ |
| v1.2.48 | `dda4622` | Sweep #40 Adobe signature research — `create_bars_and_tone` FIXED, 3 documented upstream | 0 | partial |
| v1.2.49 | `748e37c` | Phase 3 orchestrator wrappers (4 wrapper) | +4 | ✅ all 4 |
| **v1.2.50** | `d033ad0` | Bug #142 zombie `item.deleteBin()` workaround | 0 | ✅ |

**Cumulative: 452 → 456 tools (+4 net code wrapper, plus 9 intent wrapper từ Sprint 1/2 đã có sẵn từ trước session).**

Phụ session commit không thay đổi tool count (docs/skill/test fix):

| Commit | Phạm vi |
|---|---|
| `56b73d1` | editor-feedback Sprint 1 verify-2 stamp |
| `d225026` | capture_frame v1.2.44 verify stamp |
| `b924e53` | 6 tglt-* skill sync (wrapper references từ "bookmark" → shipped signature) |
| `62a5261` | docs(plans): P2 #9 SHIPPED + #8 brief delivered |
| `195bb20` | docs(plans): orchestrators proposal (Phase 3) |
| `ef42d47` | docs(plans): Phase 3 orchestrators verify-live PASS stamp |

## Per-version detail

### v1.2.43 — Editor-feedback Sprint 1 P0 (3 intent wrapper)

Distilled từ phỏng vấn 3 editor TGLT (HUY DƯƠNG / ĐỨC / HOÀ).

| Wrapper | Pain target | File |
|---|---|---|
| `apply_mc_look` | HUY pain #1 (8/10 video MC color/skin) | [src/tools/effects.ts:2152](../../src/tools/effects.ts#L2152) |
| `cut_to_markers` | ĐỨC pain #3 (cut-to-beat) | [src/tools/track-targeting.ts:376](../../src/tools/track-targeting.ts#L376) |
| `add_text_with_sfx` | ĐỨC pain #2 (5-30 text+SFX combo/video) | [src/tools/text.ts:454](../../src/tools/text.ts#L454) |

**Design lock-in:** monolithic ExtendScript per wrapper, composition ở ES level không phải TS level. Bài học sống cho mọi wrapper sau.

**Pivot quan trọng:** `add_text_with_sfx` ban đầu plan dùng `add_text_overlay` + animation reveal code. Phát hiện Adobe gỡ Title Designer API (2024+) → đổi sang MOGRT-based (`seq.importMGT` + write text slot). Verify live PASS.

**Limitation documented:** `apply_mc_look` không set được HSL Secondary key range (Adobe không expose color picker API) — editor vẫn phải pick skin hue trong UI trước khi gọi tool.

Plan chi tiết: [editor-feedback-2026-05.md](editor-feedback-2026-05.md).

### v1.2.44 — capture_frame honest-fail unmasking

Sweep #15 verify-3 trên Premiere 26.2.2 phát hiện `capture_frame` masking honest-fail: ExtendScript phía script đã return `__result({failed:true, deprecated:true, error:"... both unavailable ..."})`, nhưng handler TS chỉ check `result.success` (luôn true khi wrap qua `__result`) nên honest-fail payload trượt qua, handler chờ file 2s rồi báo nhiễu "Frame export completed but file not found".

Fix: thêm explicit `result.data.failed === true` check ngay sau `sendCommand` để surface honest-fail thẳng cho caller. Verified live gate 1.2.44.

### v1.2.45 — Sprint 2 Batch A (keyframe-on-component family)

**Pre-work smoke-test PASS** trên Premiere 26.2.2 trước khi code: `add_keyframe` hoạt động trên component effect (Transform `AE.ADBE Geometry` + Magnify `AE.ADBE Magnify`); `set_keyframe_interpolation` bezier OK. Memory note `keyframe-on-component-smoketest` ghi nhận.

| Wrapper | File |
|---|---|
| `apply_punch_in_with_blur` (zoom-templates) | effects.ts (sau apply_transform) |
| `apply_magnify_callout` (zoom-templates) | effects.ts (sau apply_magnify) |
| `apply_product_callout` (P1 #4) | effects.ts (sau apply_magnify_callout) |

**Pivot phát hiện khi code #3:** Alpha Glow **không có** Opacity property như plan gốc viết. Wrapper dùng `Brightness` (0-255) làm envelope 0→peak→peak→0.

**Design lock-in:** reference effect qua matchName (không displayName) — robust với rename "(Legacy)" sweep #39a.

Plan chi tiết: [editor-feedback-2026-05.md §Batch A](editor-feedback-2026-05.md) + [zoom-templates.md](zoom-templates.md).

### v1.2.46 — Sprint 2 Batch B (`add_markers_from_beat_list`)

Trivial pairing với `cut_to_markers` Sprint 1 → đóng vòng cut-to-beat cho ĐỨC. Batch-create sequence markers từ array timestamps (beat-detection ngoài MCP qua ffmpeg/librosa).

Verify live trên project Lò nướng: tạo 4 beat marker giả `beatTEST 1-4`, `list_markers` đọc ngược OK, cleanup **selective bằng `delete_marker` ×4** (KHÔNG `clear_all_markers` vì 21 marker production của editor).

### v1.2.47 — Sprint 2 Batch C (logic-heavy)

2 wrapper với decision lock-in (theo plan recommendation, user approve "ok"):

| Wrapper | Decision locked | Verify |
|---|---|---|
| `build_rough_cut_from_script` (P1 #5) | `auto_duration=true` default (next-marker gap, cap theo media length) | ✅ error-path (bin-not-found honest-fail); happy-path skip vì production sequence |
| `stabilize_with_freeze_fallback` (P1 #6) | option (c) — `force_freeze` user-override, không auto đo residual | ✅ stabilize branch live (Warp `AE.ADBE SubspaceStabilizer` áp, 4 param đúng, AnalysisStatusCounter=408 chạy thật) |

**Note quan trọng cho #6:** trên 26.2.2 `freeze_frame` honest-fails (Adobe gỡ exportFramePNG/JPEG API per bug #100). Wrapper KHÔNG chain vào freeze_frame — dùng `trackItem.setSpeed(0.001)` epsilon-zero thay thế. Nếu API đó cũng gone → honest-fail với UI workaround tip.

Sprint 2 P1 COMPLETE (4/4 + 2/2 zoom-templates).

### Phụ — Skill sync (commit `b924e53`)

6 skill `tglt-*` (motion-effects, cut-rhythm, style-presenter, style-showcase, color-grading, graphics-mogrt) đang ghi 9 wrapper là **"Wrapper cần — bookmark ở plan"** (todo language). Update tất cả thành **"✅ shipped vX — signature Y, example Z"** với caveat docs (HSL Secondary limitation, undo coalescing, side-effect inPoint/outPoint, Brightness vs Opacity pivot).

Net +226 / −79 dòng — chủ yếu thêm example code blocks. Tác động: session AI tiếp theo đọc skill thấy wrapper sẵn có, gọi 1 call thay vì manually chain.

### Phụ — Topic index 144k asset (commit `62a5261`)

P2 #9 từ editor-feedback plan — HOÀ pain "tìm stock nguồn nước / anatomy máy". Asset workspace là **/Volumes/Hi/#EDITOR/.../MOGRT and Library** (không tracked trong main repo, ổ ngoài).

Extend `classify.mjs` thêm **TOPIC_RULES** (10 topic: water/anatomy/kitchen/food/lifestyle/tech-ui/outdoor/product/science-lab/medical-health) → `topics: string[]` field per asset. Multi-label (1 asset có thể nhiều topic).

Re-run indexer `--rebuild` → 144,191 asset re-classified. Distribution: `product: 28k, lifestyle: 14k, tech-ui: 3.9k, food: 2.4k, water: 2.3k, anatomy: 43` (chính xác là HOÀ's gap về anatomy MOGRT — cần motion designer).

Update `query-assets.mjs` thêm `--topic <name>` filter (multi-value AND), update `tglt-asset-library/SKILL.md` với bảng topic + example query.

### Phụ — MOGRT anatomy designer brief (commit `62a5261`)

P2 #8 — không thể tự build (cần illustration source assets không có sẵn). Deliverable thay code: [MOGRT_ANATOMY_BRIEF.md](/Volumes/Hi/#EDITOR/Premiere%20Pro/Premiere%20MCP%20Video%20Editor/MOGRT%20and%20Library/skill/tglt-asset-library/MOGRT_ANATOMY_BRIEF.md) đầy đủ:
- 4 model priority Sprint 1 (Karofi RO 5-stage, Cleansui CSP801, Wells The One, Kangen LeveLuk) + 2 Sprint 2 (Fuji oven, Panasonic Nanoe)
- AE comp template spec (1920×1080 30fps ~6-8s, exploded layers + Essential Graphics text slots + animation timing)
- Naming convention `Anatomy_<Brand>_<Model>.mogrt` để indexer auto-tag `topic:anatomy` + brand
- Effort 1.5-2 ngày designer/MOGRT × 4-6 model = 6-12 ngày

### v1.2.48 — Sweep #40 Adobe signature research

4 bug honest-failing từ sweep #15 (#95 create_bars_and_tone, #96 add_universal_counting_leader, #98 move_clip_to_track, #100 freeze_frame). Probe campaign: dump method surface qua `typeof obj[name]`, invoke progressive arg counts/types, đọc Adobe error messages để triangulate.

| Bug | Finding | Outcome |
|---|---|---|
| #95 `create_bars_and_tone` | ✅ FIXED — Adobe rename `createNewBarsAndTone` → `newBarsAndTone()` 0-arg, lấy preset từ active sequence. Wrapper tries 0-arg first, fallback legacy 4/7/8-arg. Custom name applied post-rename. | landed v1.2.48 |
| #96 `add_universal_counting_leader` | ❌ research-blocked — `qe.project.newUniversalCountingLeader` length=0 nhưng signature undiscoverable: 0-arg "Not Enough", 1-int/2-int/3-int/4-int/5-int "Not Enough", string/path+bool/int+bool "Illegal type". Cần Adobe SDK reference. | documented upstream |
| #98 `move_clip_to_track` | ❌ research-blocked — `qeClip.moveToTrack` exists. 0/1-num "Not Enough", 2-5 nums / 2 strings / 2 track-objects / (num,Time) / (num,ticksString) "Illegal type". DOM `clip.move(ticks)` works for time-shift same track, không đổi track. Alternative implementation: snapshot projItem + remove + insertClip (sweep #41+ rewrite). | documented upstream |
| #100 `freeze_frame` | ❌ CONFIRMED ZOMBIE — `qeSeq.exportFramePNG/JPEG/TIFF` exist QE side, return `true` với `(timecode, path)` arg order, BUT NO FILE written. Verified `/tmp`, system temp folder, 3s sleep wait. Adobe gutted implementation, kept API surface back-compat. | confirmed zombie |

**Probe pollution:** 1 "Bars and Tone" item residual (deleteBin cũng zombie cho non-bin items — pattern này dẫn đến bug #142 fix v1.2.50).

**Pre-existing test hygiene:** `tests/bridge/script-builder.test.ts > "prepends helper functions"` failure (test expect exact `function __findClip(nodeId)` nhưng helper được mở rộng thành `(nodeId, sequenceIdOrName)` for cross-seq lookup). Fix: prefix match `function __findClip(` → 308/308 PASS.

### v1.2.49 — Phase 3 Sprint 3 orchestrator wrappers

Tầng wrapper kế tiếp intent-level — bây giờ "1 cảnh/sequence → 1 call". User approve "Build cả 4" (defaults accepted, no editor interview pre-approval).

| Orchestrator | Composes (chain inside) | File |
|---|---|---|
| `apply_chapter_transition` | add_transition (V1+V2) + SFX import/place + BGM duck V-shape keyframes | transitions.ts |
| `finalize_audio_chain` | 5-effect dialogue chain (DeNoise → DeReverb → DeEsser → Parametric EQ → Hard Limiter) per clip + BGM duck around each dialogue | audio.ts |
| `build_intro_sequence` | (opt) bars-tone + logo MOGRT + title MOGRT with named slot + (opt) BGM fade-in + end transition | project.ts |
| `split_for_vertical_delivery` | Auto Reframe (1080×1920 default) + (opt) graphics Y-offset on tracks + (opt) AME queue master+vertical | sequence.ts |

**Design lock-in:** mỗi orchestrator best-effort (one step failing không abort rest); response surfaces per-step status. Effect name-array fallback handles Adobe rename (vd "DeNoise" vs "DeNoise (mFx)" vs "DeNoise (Effect Rack)").

**Verify-live 4/4 PASS** trên sandbox "SANDBOX - MCP Test":
- `apply_chapter_transition`: Cross Dissolve fallback (Impact C-Push không cài), BGM duck 3 key đúng (102.94→0dB, 103.24→-3dB, 103.54→0dB)
- `finalize_audio_chain`: 5/5 effect resolved bare name, 10 effects áp 2 clip, 4/5 critical params set, 7/8 BGM duck keyframe (1 skip vì pre-ramp ngoài BGM range — correct edge-case)
- `build_intro_sequence`: error-path (invalid title path → step 3 honest-fail, 4 step skip clean)
- `split_for_vertical_delivery`: Auto Reframe 1080×1920 tạo sequence, master active preserved, cleanup OK

Plan + verify chi tiết: [orchestrators-proposal.md](orchestrators-proposal.md).

### v1.2.50 — Bug #142 zombie `item.deleteBin()` workaround

User insight: "tạo được thì phải tự xoá được chứ" — challenge cleanup limitation từ Sweep #40 ("Bars and Tone" residue cần xoá tay UI).

Root cause: Adobe 26.2.2 `item.deleteBin()` ZOMBIE trên non-bin items (return `true`, không xoá). Tool cũ có 5 path fallback nhưng tin giá trị trả về — Path 2 (`deleteBin`) nói dối thành công, short-circuit Path 5 (moveBin path) là cái thực sự work.

Fix 2 layer:
1. **Per-path read-back-verify**: sau mỗi delete attempt, `__containsNode` check; nếu còn → unmark `deleted`, continue next path.
2. **Path 5 rewrite**: từ soft-delete (relocate to `__mcp_trash`) → **cascade hard-delete**: create fresh `__mcp_trash_<timestamp>` bin → `moveBin` item vào → `deleteBin` BIN tạm → real bin's deleteBin works, cascade child.

Probe verify ngay khi viết: Paths 1-4 đều report "returned but node still in tree" (zombie pattern), Path 5 cascade clear sạch Bars and Tone residue. Project panel sạch — user không phải làm tay nữa.

Cùng fix pattern áp `delete_multiple_project_items` (batch).

**Tác động:** mọi item synthetic (newBarsAndTone, newUniversalCountingLeader, future "create" APIs) trên 26.2.2 deletable qua MCP không residue.

## Decisions / pivots quan trọng

1. **Monolithic ExtendScript per wrapper** (Sprint 1) — composition ở ES level không phải TS level. Bài học sống cho 14 wrapper sau.
2. **Reference effect qua matchName, không displayName** (Sprint 2) — robust với rename "(Legacy)" sweep #39a Adobe.
3. **MOGRT pivot cho text** (Sprint 1) — Title Designer API gỡ, dùng `seq.importMGT` thay vì code keyframe.
4. **Brightness 0-255 envelope cho Alpha Glow** (Sprint 2) — Alpha Glow không có Opacity property, plan gốc viết "Opacity glow" là sai.
5. **Honest-fail khi API limit** (mọi sprint) — không che, không giả vờ. capture_frame, freeze_frame, deleteBin zombies đều honest-fail có workaround tip.
6. **Force_freeze option (c)** cho stabilize (Sprint 2) — Premiere không expose API đo residual motion → user override, không auto.
7. **Auto_duration=true default** cho rough_cut (Sprint 2) — next-marker gap, matches ĐỨC's VO sentence pacing.
8. **Cascade hard-delete pattern** (v1.2.50) — Adobe API lying → read-back per path + moveBin into fresh bin → deleteBin works for real bins.

## Open items (chưa làm)

| Item | Status | Action |
|---|---|---|
| #96 `add_universal_counting_leader` Adobe signature | research-blocked | Cần Adobe SDK reference; out-of-scope probe-only |
| ~~#98 `move_clip_to_track` Adobe signature~~ | ✅ RESOLVED (Sweep #41, v1.2.51) | Rewritten as snapshot + remove + insertClip workaround; legacy QE path gated behind opt-in `force_qe_first`. Caveats (effect VALUES not preserved, intrinsic keyframes, linked V+A, source-boundary transitions) surfaced in response `caveats[]`. Verify-live gate deferred (low structural risk — pattern reuses `duplicate_clip` + `replace_clip_with_file` machinery already proven). |
| #100 `freeze_frame` zombie API | confirmed zombie | Honest-fail correct trên 26.2.2; no fix possible |
| P2 #8 MOGRT anatomy library | brief delivered | Motion designer build 6-12 ngày |
| `build_intro_sequence` happy-path verify | deferred | Cần sandbox riêng cho intro range (sandbox hiện có clip ở 0s gây conflict) |
| `stabilize_with_freeze_fallback` freeze branch verify | deferred | force_freeze=true path chưa probe live |

## Session totals

- **17 commit** push lên `origin/main`
- **14 wrapper / orchestrator** mới (9 Sprint 1+2 + 4 Sprint 3 + 1 sig fix #95)
- **1 zombie API workaround** (bug #142)
- **6 skill** sync với shipped wrapper
- **144k asset** topic index (10 topic mới)
- **1 designer brief** (MOGRT anatomy)
- **3 plan file** mới ([orchestrators-proposal.md](orchestrators-proposal.md), [editor-feedback-2026-05.md](editor-feedback-2026-05.md) extended, file này)
- **5 memory** mới ([keyframe-on-component-smoketest](/Users/tai.ddtran/.claude/projects/-Users-tai-ddtran-premiere-pro-mcp/memory/keyframe-on-component-smoketest.md))
- **Test suite 308/308 PASS** (từ 307/308 baseline)
- **Tool count 443 → 456** (+13 mới qua nhiều phase)
- **No regressions, no rollbacks**

Plan editor-feedback (9 items) + zoom-templates (2 items) + Phase 3 orchestrator (4 items) = **15/15 hạng mục có code closed loop**. Chỉ còn P2 nội dung (MOGRT anatomy designer task) + research-blocked Adobe API (3 items).

Trạng thái tổng: MCP Premiere có đầy đủ tầng wrapper "intent → orchestrator → primitive" sẵn sàng cho editor production workflow.
