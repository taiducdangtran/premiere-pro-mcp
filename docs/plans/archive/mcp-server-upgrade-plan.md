# Kế hoạch nâng cấp MCP Server lên bản cao cấp nhất cho Premiere Pro + After Effects

## Context

Repo `/Users/tai.ddtran/Desktop/Premiere Pro MCP Server` hiện là MCP server v2.0.0 chỉ hỗ trợ Adobe Premiere Pro qua kiến trúc 3 tầng: **MCP server (Node/TS) ↔ WebSocket ↔ CEP panel ↔ ExtendScript ↔ Premiere**. Codebase đang ở giữa "Phase 1 & 2 upgrade" dở dang:

- **8 module TypeScript mới** đã được tạo ([src/tools/discovery.ts](src/tools/discovery.ts), [health.ts](src/tools/health.ts), [advanced.ts](src/tools/advanced.ts), [clipboard.ts](src/tools/clipboard.ts), [source-monitor.ts](src/tools/source-monitor.ts), [track-targeting.ts](src/tools/track-targeting.ts), [selection.ts](src/tools/selection.ts), [workspace.ts](src/tools/workspace.ts)) **nhưng chưa có file JSX tương ứng** trong [cep/jsx/](cep/jsx/) → gọi các tool này sẽ timeout/lỗi.
- Có thêm SSE transport ([src/server-sse.ts](src/server-sse.ts)) + 2 file resources ([src/resources/](src/resources/)) đã được wire vào [src/server.ts](src/server.ts).
- README liệt kê 170+ tool nhưng số thực tế đã ~220+; chưa có test, chưa có macOS installer, chưa có After Effects.

**Mục tiêu:** Đưa MCP server thành phiên bản "premium nhất" — production-ready cho Premiere, mở rộng sang After Effects (CEP + ExtendScript, cùng 1 panel 2 host), thêm AI nâng cao (auto-edit, Whisper, AI keyframes cho AE, auto color grading), hỗ trợ macOS. Quyết định scope với user (xác nhận):

- **Phase A** (Premiere production-ready) → **Phase B** (After Effects parity) → **Phase C** (AI premium + cross-platform).
- AE qua CEP+ExtendScript (manifest 2 host PPRO+AEFT). Hỗ trợ AE 2022–2024; cảnh báo user AE 2025+ Windows đã bỏ CEP.
- Thêm macOS installer.
- 4 AI features: auto-edit thông minh, Whisper transcription, AI keyframe generator cho AE, auto color grading/LUT suggestion.

---

## Phase A — Hoàn thiện Premiere (ưu tiên cao nhất)

Mục tiêu: 8 module TS dở dang chạy được, code quality tăng, không phá vỡ phần đang chạy.

### A1. Viết JSX backend cho 8 module mới

Mỗi tool TypeScript đang gọi `callPremiere("functionName", args)` qua [src/bridge.ts:66](src/bridge.ts#L66). [cep/js/main.js](cep/js/main.js) load các JSX file qua `$.evalFile()` rồi `cs.evalScript()`. Hiện 8 module mới gọi các function chưa tồn tại trong JSX. Phải thêm:

- **`cep/jsx/discovery.jsx`** — `getFullProjectOverview`, `getFullSequenceInfo`, `getFullClipInfo`, `getTimelineSummary`, `searchProjectItems`, `getPremiereState`, `inspectDomObject`, `getAppVersion`. Dùng walker đệ quy theo pattern `_walkBin()` đã có trong [cep/jsx/utils.jsx](cep/jsx/utils.jsx).
- **`cep/jsx/health.jsx`** — `ping`, `getSystemInfo`, `runDiagnostics` (kiểm tra `app.project`, sequence, QE DOM khả dụng).
- **`cep/jsx/workspace.jsx`** — wrap `app.setWorkspace()`, `app.getWorkspaces()` (Premiere CC 2019+).
- **`cep/jsx/selection.jsx`** — `selectClipsByName`, `selectClipsInRange`, `selectAllClips`, `invertSelection`, `getSelection` qua `sequence.setSelection()`.
- **`cep/jsx/clipboard.jsx`** — `copyEffectsBetweenClips`, `batchApplyEffect`, `batchSetClipProperty`, `setBlendMode` (lặp `applyEffect` đã có trong [cep/jsx/effects.jsx](cep/jsx/effects.jsx)).
- **`cep/jsx/source-monitor.jsx`** — `closeSourceMonitor`, `insertFromSource`, `playSourceMonitor` (bổ sung phần thiếu so với [cep/jsx/playback.jsx](cep/jsx/playback.jsx)).
- **`cep/jsx/track-targeting.jsx`** — wrap `track.isTargeted`, `setTargeted()`, `clip.components` cho motion props.
- **`cep/jsx/advanced.jsx`** — QE DOM ops: `rippleEdit`, `rollEdit`, `reverseClip`, `removeAllEffectsQE`, `nestClips`/`unnestSequence`, `colorCorrect`, `applyLut`, `stabilizeClip`, `sceneEditDetection`. Reuse `app.enableQE()` + `qe.project.getActiveSequence()` pattern từ [cep/jsx/effects.jsx:7](cep/jsx/effects.jsx#L7).

**Đăng ký load:** sửa [cep/js/main.js](cep/js/main.js) (vùng load JSX, khoảng L109-154) thêm 8 path mới vào array.

**Convention bắt buộc:** ES3, dùng `var`, không arrow function, không template literal, return `_ok({...})` / `_err(msg)` từ [cep/jsx/utils.jsx](cep/jsx/utils.jsx). Reuse `_requireSequence()`, `_requireProject()`.

### A2. Chuẩn hoá lỗi & telemetry

- [src/bridge.ts](src/bridge.ts): bọc `callPremiere` trong `withRetry` (1 lần retry với backoff 500ms khi lỗi không phải timeout — disconnect tạm thời). Đưa `TIMEOUT_MS` vào config sẵn có ([src/config.ts](src/config.ts)).
- Thêm structured log: prefix `[Bridge]`, `[Tool:<name>]`, `[CEP]` ra stderr với JSON một dòng (id, function, durationMs, status). Không thêm lib mới — viết helper nội bộ.
- [cep/js/main.js](cep/js/main.js): catch lỗi `evalScript` (kết quả `EvalScript error.` của CEP) và trả về `{error: "ExtendScript error", detail: ...}` thay vì để `JSON.parse` crash silent.

### A3. Test integration tối thiểu

Thêm folder `tests/` + script `npm test` (dùng node test runner built-in, không thêm dep):
- `tests/bridge.test.ts` — mock WebSocket, kiểm tra timeout, retry, disconnect cleanup.
- `tests/tools/contract.test.ts` — load tất cả 22 module, assert mỗi tool đăng ký schema hợp lệ.
- `tests/cep/jsx-load.test.ts` — kiểm tra mỗi function trong `src/tools/*.ts` có file JSX và function tương ứng (regex grep). Đây là cái sẽ bắt được tình trạng "TS có, JSX không có" hiện tại.

### A4. Đồng bộ tài liệu

- [README.md](README.md): cập nhật số tool thực tế (~220+), thêm bảng module mới, ghi chú Phase A→B→C.
- Thêm `docs/TOOL_INDEX.md` auto-generated bằng script đọc `server.tool(...)` ra Markdown. Chạy lúc build.

**Files cần sửa/tạo (Phase A):**
- Tạo: [cep/jsx/discovery.jsx](cep/jsx/discovery.jsx), [cep/jsx/health.jsx](cep/jsx/health.jsx), [cep/jsx/workspace.jsx](cep/jsx/workspace.jsx), [cep/jsx/selection.jsx](cep/jsx/selection.jsx), [cep/jsx/clipboard.jsx](cep/jsx/clipboard.jsx), [cep/jsx/source-monitor.jsx](cep/jsx/source-monitor.jsx), [cep/jsx/track-targeting.jsx](cep/jsx/track-targeting.jsx), [cep/jsx/advanced.jsx](cep/jsx/advanced.jsx)
- Sửa: [cep/js/main.js](cep/js/main.js) (load list), [src/bridge.ts](src/bridge.ts) (retry + log), [README.md](README.md)
- Tạo: `tests/`, `scripts/gen-tool-index.ts`

---

## Phase B — Mở rộng sang After Effects (parity)

Mục tiêu: cùng 1 CEP panel hỗ trợ cả PPRO + AEFT, ~120 tool AE.

### B1. Refactor manifest + bridge thành multi-host

- [cep/CSXS/manifest.xml](cep/CSXS/manifest.xml#L13-L15): thêm `<Host Name="AEFT" Version="[22.0,24.9]" />`. Giữ bound 24.9 vì AE 2025 (v25) bỏ CEP trên Windows.
- [cep/index.html](cep/index.html): khi panel mount, đọc `csInterface.hostEnvironment.appId` (`PPRO` hay `AEFT`), load JSX subset tương ứng.
- [cep/js/main.js](cep/js/main.js): refactor `loadJsxFiles()` — split thành `JSX_SHARED`, `JSX_PPRO`, `JSX_AEFT`. Hiện tại load tuần tự 12+ file; sau refactor load đúng nhánh.
- [src/bridge.ts](src/bridge.ts): export `callHost(host: "ppro" | "aeft", fn, args)`. CEP gửi handshake đầu khi connect: `{type: "hello", appId}`. Bridge route theo socket. Backward-compat: giữ `callPremiere()` như alias `callHost("ppro", …)`.
- [src/server.ts](src/server.ts): rename product name `name: "premiere-pro"` → `"adobe-creative-suite"` (giữ alias trong package.json để không vỡ Claude Desktop config cũ — thêm `start:premiere`, `start:ae`, `start:all`).

### B2. Tool modules After Effects (~120 tool, 11 nhóm)

Tạo namespace `ae_*` để tránh collision (vd: `ae_create_comp` vs `create_sequence`). Mỗi module song song với Premiere counterpart:

| Module | Tool count | Tool tiêu biểu |
|---|---|---|
| `ae-project.ts` | 12 | `ae_open_project`, `ae_save`, `ae_import_footage`, `ae_create_folder`, `ae_get_project_items`, `ae_replace_footage`, `ae_set_interpretation` |
| `ae-comp.ts` | 14 | `ae_create_comp`, `ae_duplicate_comp`, `ae_set_comp_settings`, `ae_open_comp_in_viewer`, `ae_get_comp_info`, `ae_nest_comp` |
| `ae-layer.ts` | 18 | `ae_create_layer`, `ae_delete_layer`, `ae_reorder_layer`, `ae_set_layer_props`, `ae_parent_layer`, `ae_set_layer_timing`, `ae_set_blend_mode`, `ae_3d_layer` |
| `ae-property.ts` | 14 | `ae_set_property`, `ae_get_property`, `ae_add_keyframe`, `ae_remove_keyframe`, `ae_set_keyframe_ease`, `ae_set_keyframe_interpolation` |
| `ae-text.ts` | 10 | `ae_create_text`, `ae_set_source_text`, `ae_set_font`, `ae_set_text_color`, `ae_add_text_animator` |
| `ae-shape.ts` | 8 | `ae_create_rectangle`, `ae_create_ellipse`, `ae_create_polygon`, `ae_set_stroke`, `ae_set_fill`, `ae_set_path` |
| `ae-mask.ts` | 8 | `ae_add_mask`, `ae_set_mask_path`, `ae_set_mask_feather`, `ae_set_mask_mode` |
| `ae-effect.ts` | 12 | `ae_apply_effect`, `ae_remove_effect`, `ae_set_effect_property`, `ae_get_effect_list`, `ae_apply_adjustment_layer` |
| `ae-expression.ts` | 8 | `ae_set_expression`, `ae_get_expression`, `ae_validate_expression`, `ae_convert_expression_to_keyframes` |
| `ae-render.ts` | 10 | `ae_add_to_render_queue`, `ae_set_render_settings`, `ae_set_output_module`, `ae_start_render`, `ae_stop_render`, `ae_get_render_status`, `ae_send_to_media_encoder` |
| `ae-camera-light.ts` | 6 | `ae_create_camera`, `ae_create_light`, `ae_set_camera_props`, `ae_set_light_props` |

**JSX counterparts:** [cep/jsx/ae-project.jsx](cep/jsx/ae-project.jsx), `ae-comp.jsx`, `ae-layer.jsx`, `ae-property.jsx`, `ae-text.jsx`, `ae-shape.jsx`, `ae-mask.jsx`, `ae-effect.jsx`, `ae-expression.jsx`, `ae-render.jsx`, `ae-camera-light.jsx`. Dùng [AE Scripting Guide](https://ae-scripting.docsforadobe.dev) — top-level `app.project.activeItem` (CompItem), layer collection, `property.setValueAtTime()`.

**Resources mới:** [src/resources/ae-extendscript-reference.ts](src/resources/ae-extendscript-reference.ts) (đối ứng [src/resources/extendscript-reference.ts](src/resources/extendscript-reference.ts)), [src/resources/ae-instructions.ts](src/resources/ae-instructions.ts). Đăng ký 2 resource mới trong [src/server.ts:17-33](src/server.ts#L17-L33).

### B3. Cross-app workflows

- `dynamic_link_status` — query trạng thái Dynamic Link giữa PPRO ↔ AE (require cả hai socket connect).
- `ae_export_comp_preset` + `create_sequence_from_ae_preset` — round-trip JSON setting.
- `sync_markers_ppro_to_ae` — chuyển marker giữa 2 app (đã có `add_marker` ở Premiere; thêm AE counterpart).

**Files cần sửa/tạo (Phase B):** manifest, [cep/js/main.js](cep/js/main.js), [src/bridge.ts](src/bridge.ts), [src/server.ts](src/server.ts), [src/tools/index.ts](src/tools/index.ts), 11 file `src/tools/ae-*.ts`, 11 file `cep/jsx/ae-*.jsx`, 2 file resources AE.

---

## Phase C — Premium AI + Cross-platform

### C1. AI tool modules (4 module)

- **`src/tools/ai-autoedit.ts`** — `auto_edit_silence_removal` (input: sequence, threshold dB, padding). Workflow: extract audio → analyze waveform với `node-ffmpeg` (đã có ffmpeg trong Adobe Media Encoder, gọi qua process spawn) → tạo razor + ripple delete sequence ở các đoạn lặng. Reuse `razor_clip` + `ripple_delete` đã có.
- **`src/tools/ai-whisper.ts`** — `whisper_transcribe_sequence` (model: local whisper.cpp hoặc OpenAI API tuỳ config). Output: caption rồi feed vào `add_caption_track` + `add_caption` đã có. Thêm vào [config.json](config.json): `whisper.mode: "local"|"openai"`, `whisper.api_key`, `whisper.model_path`.
- **`src/tools/ai-ae-keyframes.ts`** — `ae_generate_keyframes_from_prompt` (input: layer, property path, mô tả). Dùng Anthropic API (Claude Haiku) sinh ra mảng `[time, value, ease]` hợp lệ → gọi `ae_add_keyframe` lặp. Cũng có `ae_generate_expression_from_prompt`.
- **`src/tools/ai-color.ts`** — `analyze_clip_color` (export 1 frame qua `export_frame` đã có → analyze histogram → suggest LUT). `apply_suggested_lut` reuse `apply_lut` ở `advanced.jsx`.

Thêm config: [config.example.json](config.example.json) bổ sung `anthropic.api_key`, `openai.api_key`, `whisper.*`.

### C2. Cross-platform (macOS)

- Tạo `install.sh` — đối ứng [install.bat](install.bat). CEP path khác:
  - Windows: `%APPDATA%/Adobe/CEP/extensions/`
  - macOS: `~/Library/Application Support/Adobe/CEP/extensions/`
- Dùng symlink (`ln -s`) thay junction.
- Enable PlayerDebugMode: macOS dùng `defaults write com.adobe.CSXS.12 PlayerDebugMode 1` thay vì registry.
- Claude Desktop config trên Mac: `~/Library/Application Support/Claude/claude_desktop_config.json` (đường khác Windows).
- Cập nhật README phần "Requirements": bỏ "Windows" only, thêm bảng install riêng cho 2 OS.

### C3. CEP Panel UX

- [cep/index.html](cep/index.html): hiện chỉ 1 đèn status. Nâng cấp:
  - Hiển thị app đang host (PPRO/AEFT).
  - Counter số tool calls đã xử lý (live).
  - List 5 tool gần nhất + duration.
  - Nút "Reconnect" thủ công.
- Vẫn vanilla JS, không thêm framework.

**Files cần sửa/tạo (Phase C):** 4 file `src/tools/ai-*.ts` (+ JSX/external service helpers nếu cần), `install.sh`, sửa [README.md](README.md), [config.example.json](config.example.json), [cep/index.html](cep/index.html), [cep/js/main.js](cep/js/main.js).

---

## Critical files to modify (tóm tắt)

**Architecture core (sửa ở Phase A & B):**
- [src/bridge.ts](src/bridge.ts) — multi-host routing, retry, structured log
- [src/server.ts](src/server.ts) — đăng ký AE resources, rename
- [src/tools/index.ts](src/tools/index.ts) — register AE modules
- [cep/CSXS/manifest.xml](cep/CSXS/manifest.xml#L13-L15) — thêm AEFT host
- [cep/js/main.js](cep/js/main.js) — split JSX load theo host, handshake
- [src/config.ts](src/config.ts) — config AI keys, whisper, retry

**Tool patterns reuse:**
- [src/tools/effects.ts:11-22](src/tools/effects.ts#L11-L22) — pattern `server.tool(name, desc, schema, handler)` chuẩn
- [cep/jsx/effects.jsx:3-32](cep/jsx/effects.jsx#L3-L32) — pattern JSX với QE DOM + `_ok`/`_err`
- [cep/jsx/utils.jsx](cep/jsx/utils.jsx) — `_ok`, `_err`, `_requireSequence`, `_walkBin`

**Reuse existing tools (không viết lại):**
- AI auto-edit reuse `razor_clip`, `ripple_delete` ở [src/tools/timeline.ts](src/tools/timeline.ts)
- Whisper reuse `add_caption_track`, `add_caption` ở [src/tools/captions.ts](src/tools/captions.ts)
- Color AI reuse `export_frame` ở [src/tools/export.ts](src/tools/export.ts), `apply_lut` ở `advanced.ts`

---

## Verification (end-to-end)

**Sau mỗi phase chạy:**

1. **Build sạch:** `npm run build` — không TS error.
2. **Test:** `npm test` — pass all (đặc biệt `tests/cep/jsx-load.test.ts` chặn được tình trạng TS-có-JSX-không).
3. **Smoke test Phase A (Premiere):**
   - Mở Premiere, panel "Connected".
   - Qua Claude Code: gọi `ping` → trả `{ok: true}`.
   - `get_full_project_overview` (tool mới ở `discovery.ts`) → trả JSON đầy đủ.
   - `batch_apply_effect` lên 3 clip → kiểm tra trong Effect Controls.
   - `nest_clips` → kiểm tra timeline có nested sequence.
4. **Smoke test Phase B (AE):**
   - Mở After Effects 2024, cùng panel, status hiện "AEFT".
   - `ae_create_comp` (1920x1080, 30fps, 10s) → thấy comp mới trong Project panel.
   - `ae_create_text` + `ae_set_source_text` → thấy text layer.
   - `ae_add_keyframe` cho `position` ở 0s và 5s → scrub timeline thấy animation.
   - `ae_add_to_render_queue` + `ae_start_render` → file output xuất hiện.
5. **Smoke test Phase C (AI):**
   - `whisper_transcribe_sequence` cho clip test → caption track xuất hiện đúng timing.
   - `auto_edit_silence_removal` cho clip 30s có 5s im lặng → còn ~25s.
   - `ae_generate_keyframes_from_prompt` ("bounce in từ trái") → keyframes hợp lệ trên Position.
   - `analyze_clip_color` → trả về LUT name đề xuất, `apply_suggested_lut` áp được.
6. **Cross-platform:** chạy `install.sh` trên macOS → CEP panel xuất hiện trong PPRO menu. Chạy `install.bat` trên Windows → vẫn hoạt động (regression).
7. **README count:** đếm số `server.tool(` trong codebase = số ghi trong README.

**Acceptance:** mỗi phase merge khi (a) tất cả test pass, (b) smoke test phase đó pass đủ, (c) README + TOOL_INDEX.md sync với code, (d) không có TS function gọi JSX function không tồn tại (kiểm tra qua `tests/cep/jsx-load.test.ts`).
