# Kế hoạch: Premiere MCP → kiến trúc **HYBRID PLUGIN** (roadmap v1.3.0+)

> Ngày: 2026-06-05 · Baseline: v1.2.82 (~477 tools) · Host: Premiere 26.2.2
> Cơ sở bằng chứng: [báo cáo CEP⇄UXP](../research/cep-uxp-workflow-expansion-report.md) + **10 repo tham chiếu** clone tại `/Users/tai.ddtran/Documents/uxp-mcp-reference/` + nhiều phân tích agent (UXP API surface · tool gap 1,061-audit · OpenCut sidecar · transport/build · 4 alt-method feasibility).
> **Định hướng version mới = "Hybrid Plugin"** (xem §0.5): hợp nhất CEP + UXP + Engine Sidecar (+ tùy chọn headless/native) dưới một MCP server duy nhất. Đây là kiến trúc hội tụ của các project tốt nhất (adb-mcp, OpenCut).
> **Trạng thái: ĐANG THỰC THI.** S1 (WS-0+WS-2 audio-cut) ✅ DONE v1.2.85 · S2 sidecar (transcribe+filler) ✅ DONE v1.2.86 · S2 WS-1 audio-chain ✅ DONE v1.2.87 · S2 WS-1 video-fx+keyframe+markers ✅ DONE v1.2.88 (verified live 7/7). **→ WS-1 KHÉP SỔ.** · **WS-3 ✅ KHÉP SỔ v1.2.97 (20 tool verified live):** Analytics/report (8) + marker-CSV (3) + effects/grade (3) + timeline version/diff (2) + footage-interp (2) + assembly (2). SKIP: XMP editorial / app-lifecycle / export_audio_only / execute_menu_item (no-data / dup / API-dead). Còn tùy chọn: media-file-ops (⚠️ file thật). **WS-5 headless ✅ FEATURE-COMPLETE (v1.2.98 `headless_concat_music` + v1.2.99 `headless_normalize_loudness` + v1.2.100 `batch_autosub_export` libass-free burn-in + v1.2.102 `render_templated_clip`/`list_remotion_compositions` Remotion, all e2e verified; sidecar v0.5.0).** Kế tiếp epic: WS-4 packaging / mở rộng sidecar (silero-VAD/demucs) / optional media-file-ops / author Remotion prop-template (ngoài repo). Mọi item có verify-gate SANDBOX live trước khi tính "done" — tiến độ chi tiết ở [STATUS.md](../STATUS.md).
> **Quy ước ROADMAP ↔ STATUS:** *ROADMAP = epics & thứ tự (đổi mỗi phiên plan). [STATUS.md](../STATUS.md) = con trỏ "đang làm gì" (đổi mỗi lần ship).* KHÔNG list việc-pending ở 2 nơi — tiến độ hiện tại đọc ở STATUS.

---

## 0. Quyết định chiến lược (đã chốt, kèm lý do)

| # | Quyết định | Lý do (từ bằng chứng) |
|---|---|---|
| D1 | **Giữ file-bridge**, KHÔNG chuyển WS-proxy | adb-mcp/matrayu phải thêm Node proxy + mở port 3001 **chỉ vì** "UXP không làm socket server". File-bridge né hẳn — 0 process thừa, 0 port, đã chạy live trên 26.2.2 |
| D2 | **Không adopt bolt-uxp toàn bộ** | `uxp-executor` cố tình tối giản; chỉ tham chiếu bolt-uxp cho *đóng gói CCX/UPIA* + *manifestVersion 6* nếu sau này cần UI cho user non-dev |
| D3 | **Bỏ qua leancoderkavy; mót có chọn lọc từ ayushozha** | leancoderkavy = snapshot cũ của chính repo này (v1.1.1, 265/266 tool đã có). ayushozha 1,058 tool nhưng ~45 NO-JSX + nhiều cái nhắm surface BLOCKED → chỉ ~15 tool *thật* đáng lấy |
| D4 | **Phá dead-end bằng "compute-ngoài-Premiere"** (sidecar), KHÔNG chờ Adobe mở API | OpenCut + jumpcut đều làm vậy: transcript/silence/audio-analysis tính bằng Whisper/FFmpeg/Demucs rồi ghi *kết quả* về timeline qua tool sẵn có |
| D5 | **Transcript-import = ĐÓNG (zombie)**, không respike | v1.2.81 đã mirror sample Adobe + spec field-for-field + test cả media lẫn sequence → vẫn no-op/corrupt. Sidecar lo phần ghi sub dịch (SRT/burn-in) thay thế |
| D6 | **Mọi tool mutate phải có read-back zombie-guard** | Pattern lặp toàn ngành: API trả success, no-op. Bài học `apply_audio_effect`/`createCaptionTrack`/`exportFramePNG` |
| **D7** | **Sidecar = Python (FastAPI + faster-whisper)** | User chốt 2026-06-05. Theo đúng mô hình OpenCut/jumpcut đã kiểm chứng; Whisper trong Node yếu/nặng hơn nhiều |
| **D8** | **Triển khai SONG SONG WS-0 + khung sidecar** | User chốt. WS-0 (code-only TS) độc lập hoàn toàn với khung sidecar (Python) → không đụng nhau |
| **D9** | **WS-3 port 36 tool new-real** (đã audit 1,061 tool ayushozha) | Audit chặt: 1,061 tool → chỉ 36 (3.4%) new-real chạy thật. Danh sách verify ở §WS-3 |
| **D10** | **Version mới = kiến trúc HYBRID PLUGIN** (§0.5) | Hội tụ ngành (adb-mcp, OpenCut đều hybrid); project ta đã chạy CEP+UXP hybrid → chính thức hoá thành stack 4 lớp |
| **D11** | **Native C++ SDK = SKIP (trừ khi cần 1 effect native riêng)** | C++ SDK là SDK *mở rộng media-engine* (effect/codec/IO), **KHÔNG có API automation timeline** → không gỡ được dead-end nào của ta. Chỉ build nếu muốn ship 1 GPU-effect thật (vd frequency-separation). Effort very-high, narrow |
| **D12** | **Headless (FFmpeg/Remotion) = ADOPT như nhánh SONG SONG** (WS-5) | Bổ sung chứ không thay editor workflow: hợp content templated/data-driven/hàng loạt; Remotion có thể thay AE cho graphics templated. Mở rộng tự nhiên của sidecar D4 |
| **D13** | **Motion panel (Mister Horse/Motion Bro) = KHÔNG phải MCP** | "MCP=Motion Control Panel" ≠ "MCP=Model Context Protocol". Chúng là panel kéo-thả preset (asset library), cần click tay → KHÔNG phải automation. Chỉ coi là *nguồn asset* (như `tglt-asset-library`) |

---

## 0.5. Kiến trúc HYBRID PLUGIN (target — version mới)

> "Hybrid" = một MCP server điều phối **nhiều runtime/engine**, mỗi lớp làm đúng việc nó mạnh nhất, fallback graceful khi một lớp bị Adobe khoá. Không phải chọn-một; là xếp-tầng.

```
                         ┌───────────────── MCP SERVER (Node, src/) ─────────────────┐
   Claude / AI client ──►│  Capability Router (§F.1) → chọn lớp theo verdict 26.2.2  │
                         └───┬───────────┬────────────┬──────────────┬──────────────┘
                             │           │            │              │
                 ┌───────────▼──┐ ┌──────▼──────┐ ┌───▼──────────┐ ┌─▼───────────────┐
   LỚP 1 (chính) │ CEP /        │ │ UXP /       │ │ Engine        │ │ Headless (tùy)  │  LỚP 4
                 │ ExtendScript │ │ premierepro │ │ Sidecar       │ │ FFmpeg/MoviePy/ │
                 │ ~471 tool    │ │ (transcript,│ │ (Python:      │ │ Remotion        │
                 │ file-bridge  │ │ audio-fx,   │ │ Whisper/FFmpeg│ │ → render video  │
   LỚP 1         │              │ │ fx+keyframe)│ │ compute-ngoài)│ │ KHÔNG mở Premiere│
                 └──────┬───────┘ └──────┬──────┘ └───────┬───────┘ └────────┬────────┘
                  /tmp/...-bridge  /tmp/...-uxp-bridge   HTTP :5679        server render
                        └───────────────┴─► PREMIERE PRO ◄┘ (ghi kết quả về timeline)

   LỚP 0 (tùy chọn, narrow): Native C++ SDK — CHỈ khi cần 1 effect/codec native riêng (D11). Không nằm trong automation path.
```

| Lớp | Runtime | Sở hữu việc gì | Trạng thái |
|---|---|---|---|
| **1. CEP** | ExtendScript (file-bridge) | Phần lớn automation còn chạy (~471 tool): timeline/transform/effect/color/clip-audio/project/export | ✅ đang chạy |
| **1. UXP** | `premierepro` (file-bridge) | Surface ExtendScript đã mất: transcript-read, audio-clip-fx, effects+keyframe, clip-marker | ✅ đang chạy (6 tool), mở rộng WS-1 |
| **2. Engine Sidecar** | Python FastAPI (:5679) | Compute ngoài Premiere: Whisper transcribe, FFmpeg silence/loudness, ghi kết quả về timeline qua tool sẵn có | 🔨 WS-2 (Sprint 1) |
| **3. AE round-trip** | ae-mcp (140 tool) | VFX Premiere không làm được: mask/track/keylight/mocha → `import_ae_comps` | ✅ có sẵn (lever) |
| **4. Headless** | FFmpeg/MoviePy/**Remotion** | Render video templated/data-driven/hàng loạt KHÔNG cần mở Premiere | 🆕 WS-5 (mới) |
| **0. Native C++** | Premiere C++ SDK | (tùy chọn) 1 effect/codec native riêng — KHÔNG phải automation | ⛔ SKIP trừ khi cần |

**Đánh giá 4 phương pháp user research (đã grounded; workflow web-verify đang chạy bổ sung citation):**

| Phương pháp | Verdict | Lý do cốt lõi |
|---|---|---|
| **Native C++ SDK** | 🟡 **niche / skip** | SDK media-engine (effect/codec/IO), **không có API edit-timeline** → 0 dead-end được gỡ. Chỉ đáng cho 1 effect native. Build very-high |
| **Headless FFmpeg/MoviePy/Remotion** | 🟢 **ADOPT (nhánh song song, WS-5)** | Thật + mạnh cho templated/mass; **bổ sung** chứ không thay editor workflow. Remotine có thể thay AE cho graphics templated |
| **Motion panel (Mister Horse/Motion Bro/Motion Array)** | ⚪ **skip làm tool / dùng làm asset source** | Là panel preset kéo-thả (cần người), KHÔNG phải Model Context Protocol, KHÔNG phải automation |
| **Hybrid Plugin** | 🟢 **ADOPT = kiến trúc chính** | Hội tụ ngành; ta đã chạy; chính thức hoá thành 4 lớp ở trên |

---

## 1. Workstream (phân pha theo ROI & độ rủi ro)

### WS-0 — Hygiene & vá dead-end vận hành (CODE-ONLY, không phụ thuộc Adobe) · ƯU TIÊN 1
Lỗi thật từ dự án `[SOF-2026-00678]` + reinforced bởi agent (official sample có sẵn math frame-accurate để mượn).

| Item | Mô tả | Pattern mượn | Verify-gate |
|---|---|---|---|
| **`trim_clip` extend guard** | Khi `new_out > source_out` (extend): read-back `clip.end`; nếu `end ≠ start+(out−in)` → honest-fail + auto-route `overwriteClip` | `addHandlesToTrackItem` (timebase-ratio math, `uxp-premiere-samples/.../sequence.ts:318`); cùng họ fix `move_clip #125` | SANDBOX: extend audio clip, đọc lại `end` |
| **`overwriteClip(-1)` V1-guard** | Sau overwrite audio-only, scan V1 (track 0) → auto `remove_from_timeline` clip video thừa | field-note #3 | SANDBOX: overwrite -1, đếm V1 |
| **Render-dir guard** | Cảnh báo khi `output_path` AE chứa `/tmp` → gợi ý `DATA/06_VFX/` | field-note #2 | unit |
| **`bridge_status` tool** | Ping cả `/tmp/premiere-mcp-bridge` (CEP) + `/tmp/premiere-mcp-uxp-bridge` (UXP) → báo panel nào chưa Start trước khi timeout 30s | CEP `runDiagnostics` + UXP `checkHost` | live |
| **Zombie-guard helper** | `verifyMutation(before, after, predicate)` dùng chung 2 runtime (component-count / property-delta / file-exists) | D6 | unit + áp dần |

### WS-1 — Mở rộng UXP surface (CHỈ API official sample chứng minh present) · ƯU TIÊN 2
Nguồn chuẩn: `uxp-premiere-samples/sample-panels/premiere-api` (Adobe official). Mọi tool live-probe `execute_uxp` trước.

| Item | API (đã thấy trong official sample) | Giá trị |
|---|---|---|
| **`uxp_remove_audio_effect`** | `ComponentChain.createRemoveComponentAction` | Hoàn thiện audio-clip-FX (mới có *apply*) |
| **`uxp_set_audio_param`** | `ComponentParam.createSetValueAction` + match-by-`getMatchName` | Chỉnh tham số DeNoise/EQ |
| **`uxp_reorder_audio_chain`** | remove+insert theo index | Thứ tự xử lý audio |
| **`uxp_apply_video_effect` + `uxp_set_effect_keyframe`** | `VideoFilterFactory.createComponent` + **two-phase keyframe** (`createSetTimeVaryingAction(true)` *trước*, rồi `createAddKeyframeAction`) | **Future-proof** khi CEP effect zombie dần; build khi 1 CEP effect chết |
| **`uxp_list_markers` / `uxp_add_marker` (clip-level)** | `Markers.getMarkers(seq\|projectItem)` — chạy trên **CẢ** sequence lẫn clip; `createAddMarkerAction(name, MARKER_TYPE_*, TickTime, dur, comment)` | CEP marker phần lớn chỉ sequence-level; UXP cho **marker trên project item** |
| Helper: **`execute(getActions, project)`** | Gom lockedAccess/executeTransaction (adb-mcp `utils.js:418`) | Đưa vào `uxp-script-builder.ts` |

> **KHÔNG build (xác nhận ABSENT ở mọi repo, kể cả official):** mask creation, multicam, time-remap keyframe/ramp, track-fader (volume/pan/solo/send), caption-track create/edit, transcript-import. EDL/OMF export + AAF/OTIO *import* không có UXP surface → giữ CEP.

### WS-2 — Engine Sidecar (PHÁ DEAD-END — giá trị chiến lược cao nhất) · ƯU TIÊN 1–2
Mô hình OpenCut: tính ngoài Premiere, ghi *kết quả* về qua tool MCP sẵn có. Sidecar **không bao giờ chạm timeline trực tiếp**.

**Kiến trúc tối thiểu:**
```
MCP tool ──HTTP/JSON──► Sidecar 127.0.0.1:5679 (FastAPI, autodiscover 5679–89)
                          ├─ @async_job + SQLite queue (copy OpenCut)
                          ├─ SSE GET /stream/<job_id> cho progress job dài
                          └─ engines: FFmpeg · faster-whisper
MCP ◄── segment list / SRT / word-timestamps (frame-accurate ticks)
   └─► ghi về timeline bằng TOOL SẴN CÓ: ripple_delete_range · import_captions · batch_ripple_delete
```

| Engine (build trước) | Đóng dead-end | Tool MCP mới | Ghi-về qua |
|---|---|---|---|
| **Audio-cut** (FFmpeg `silencedetect` → threshold+padding+merge → JSON segment) | "API Premiere không đọc được waveform" (jumpcut xác nhận) | `remove_silence_local`, `cut_filler_words_local` | `ripple_delete_range` (reverse-sort, đã có) |
| **Transcript** (faster-whisper → word-timestamp JSON) | transcript/caption ZOMBIE trên 26.2.2 | `transcribe_local` → SRT | `import_captions` + `analyze_transcript_gaps` + `batch_ripple_delete` |

**Gotcha (từ jumpcut + OpenCut macOS notes):**
- Per-clip trên **source file**, KHÔNG cả timeline (jumpcut phải nest từng clip).
- **dB pydub ≠ dB meter Premiere** → expose threshold thực nghiệm, đừng gọi là "real dB".
- Reverse-sort ripple để cut sớm không dịch timecode cut sau (đã đúng trong `ripple_delete_range`).
- Sidecar cần **quyền đọc media path gốc** → resolve `projItem` media path → file thật.
- macOS: UXP first-fetch/WS stall → port autodiscovery + `fetchWithTimeout` + reconnect.
- **Lifecycle:** MCP server spawn sidecar (health-check), tắt khi exit. Không để daemon mồ côi.

### WS-3 — Mót tool gap THẬT từ ayushozha (chỉ real, đã loại zombie) · ƯU TIÊN 3
> **AUDIT ĐẦY ĐỦ (2026-06-05, 2 workflow · 45 agent · 1,061/1,061 tool · phản biện refute):**
> Tổng 1,061 tool ayushozha → **433 duplicate (41%) · 295 blocked/zombie (28%) · 291 low-value (27%) · CHỈ 36 new-real chạy thật (3.4%)**. 6 ứng viên bị refute (gồm `assemble_from_edl` corrupt clip, `select_all_on_track` dup, `apply_effect_preset` spike-QE). → con số "1,027 tool" là inventory độn (26 file đúng 30 tool); năng lực thật < của ta. Chi tiết: kết quả workflow `ayushozha-tool-audit` + `ayushozha-audit-part2`.

Mỗi tool live-probe + SANDBOX verify (chuẩn repo). **36 tool new-real đã verify**, port theo nhóm:

| Nhóm | Tool (đã verify body + surface 26.2.2) | Ưu tiên |
|---|---|---|
| **Analytics/report** (read-only, 0 rủi ro) — ✅ **DONE v1.2.89, verified live 8/8** ([analytics.ts](../../src/tools/analytics.ts); 3 bug 26.2.2 found+fixed: seq.end-string · projectItemType lowercase · File CR→Unix) | `get_pacing_report` · `get_track_utilization_report` · `get_transitions_usage_report` · `get_clip_usage_in_sequences` · `compare_sequences` · `export_project_report` · `export_timeline_as_text` · `export_clip_list` | ⭐ Cao |
| **XMP editorial** — ⏸️ **SKIP/DEFER** (live-probe v1.2.91: 263 footage → chỉ 4 có camera XMP (stock jpg), 0 GPS/scene/shot/tape; project media transcoded mất EXIF → build được nhưng 0 data verify. Để dành project quay-từ-camera) | `get_clip_camera_info` · `get_clip_gps_info` · `match_camera_settings` · `find_clips_from_same_camera` · `group_clips_by_camera` · `create_shot_list` · `import_shot_list` · `organize_by_scenes_and_takes` | ⭐ Cao (nhưng data-gated) |
| **Marker CSV / chapter** — ✅ **DONE v1.2.91, verified live 3/3** ([markers.ts](../../src/tools/markers.ts); round-trip 25→25, RFC-4180 quote, 25 chapters) | `export_markers_as_csv` · `import_markers_from_csv` · `generate_chapters_from_markers` | Cao |
| **Effects / grade** — ✅ **DONE v1.2.93, verified live 3/3** ([effects-grade.ts](../../src/tools/effects-grade.ts); finding: keyframe time = CLIP-LOCAL, setTimeVarying auto-creates 1 kf) | `animate_effect_parameter` (bulk keyframe từ JSON array) · `compare_effect_settings` · `apply_color_grade_to_all` | Cao |
| **Timeline version/diff** — ✅ **DONE v1.2.95, verified live 2/2** ([analytics.ts](../../src/tools/analytics.ts); snapshot=ES read-only, compare=pure-TS diff by nodeId; bug fix: fingerprint object compare via JSON.stringify) | `snapshot_timeline` · `compare_timeline_snapshots` | TB |
| **Media file ops** | `move_media_file` · `rename_media_file` · `reveal_in_finder` | TB |
| **Footage interp** — ✅ **DONE v1.2.96, verified live 2/2** ([metadata.ts](../../src/tools/metadata.ts); fieldType 0/1/2/-1, alphaUsage 0/1/2/3; read-back guard; snapshot+restore verify) | `set_footage_field_order` · `set_footage_alpha_channel` | TB |
| **App lifecycle** — ⏸️ **SKIP = DUP** (v1.2.96: `open`/`close`/`is_running`/`health_monitor` đã có ở `open_project`/`close_project`/`ping`/`bridge_status`/`run_diagnostics`) | `open` · `close` · `is_running` · `health_monitor` | Thấp–TB |
| **Assembly / export** — ✅ **DONE v1.2.97, verified live 2/2** ([advanced.ts](../../src/tools/advanced.ts); importFiles+createNewSequenceFromClips). `export_audio_only` SKIP (near-dup export_sequence+audio .epr; #120 no auto-preset). Transition param dropped (QE menu path dead) | `assemble_from_folder_order` · `assemble_from_csv` · ~~`export_audio_only`~~ | TB (caveat) |

> **SPIKE `execute_menu_item`/`apply_effect_preset` — ✅ PROBED v1.2.97 = DEAD.** `app.executeCommand`/`qe.executeCommand`/`qe.executeMenuCommand`/`qe.app` đều undefined; `qe` có 0 menu/command fn. Không có automation surface → KHÔNG build. Chi tiết: [bugs/BLOCKED.md](../bugs/BLOCKED.md).
> **TRÁNH (blocked/zombie/no-backend):** true-multicam, `set_time_remapping`, caption-authoring, `set_audio_track_volume`, `search_stock`/`browse_media_files`, toàn bộ AI module (smart_cut/generate_trailer/find_similar_clips).

### WS-4 — UI & đóng gói (TÙY CHỌN, hoãn) · ƯU TIÊN 4
Nếu cần phát hành plugin cho user non-dev (không qua UDT): bolt-uxp `manifestVersion: 6` + `vite-uxp-plugin` + `yarn ccx`/UPIA. Giữ nguyên file-bridge logic. Defer tới khi có nhu cầu thật.

### WS-5 — Headless render (nhánh SONG SONG, KHÔNG mở Premiere) · ƯU TIÊN 3 — D12
> Lớp 4 của Hybrid. Cho deliverable **templated/data-driven/hàng loạt** mà mở Premiere là lãng phí. KHÔNG thay editor workflow — chạy song song.

| Item | Engine | Use-case TGLT | Ghi chú |
|---|---|---|---|
| **`render_templated_clip`** + **`list_remotion_compositions`** — ✅ **DONE v1.2.102, verified live e2e** ([remotion.ts](../../src/tools/remotion.ts)) | **Remotion** (React→headless Chromium→FFmpeg) | Thay AE cho graphics **templated** lặp lại (lower-third theo data, hàng loạt biến thể) | Shell ra local `node_modules/.bin/remotion render`, cwd = project (default `/Volumes/Hi/AI Studio/Remotion`, override `$REMOTION_PROJECT_DIR`); props JSON→temp `--props=`; Remotion bundle ffmpeg riêng. **Data-driven cần composition đọc inputProps** (author template trong project — ngoài repo). Verified: list + render 1080×1920 h264 + props plumbing + honest error |
| **`batch_autosub_export`** — ✅ **DONE v1.2.100, verified live e2e** ([subtitle_burn.py](../../sidecar/engines/subtitle_burn.py) + sidecar.ts; sidecar v0.5.0) | FFmpeg + faster-whisper + **Pillow** (tái dùng sidecar WS-2) | Auto-transcribe (hoặc SRT có sẵn) + burn sub + xuất hàng loạt clip ads ngắn, KHÔNG cần editor | **Libass-free**: dev ffmpeg thiếu libass/drawtext → render cue ra PNG (Pillow, font VN) rồi ffmpeg `overlay` time-gated `enable='between(t,s,e)'`. [[ffmpeg-libass-absent]] đã né được |
| **`headless_concat_music`** — ✅ **DONE v1.2.98, verified live e2e** ([concat.py](../../src/../sidecar/engines/concat.py) + sidecar.ts; sidecar v0.3.0) | FFmpeg | Ghép clip end-to-end (normalise WxH/fps) + nhạc nền (loop) | Cho mass-production; clip audio dropped, music là audio track |

**Ranh giới rõ:** Headless = templated/scale. **Editor-driven (CEP/UXP/AE)** = content thủ công (review/unboxing/TVC, B-roll thật, brand judgment). Router (§F.1) hoặc skill chọn nhánh theo loại deliverable.
**Chung hạ tầng với WS-2:** Remotion/MoviePy là engine trong cùng sidecar Python (D7) → không thêm process mới, chỉ thêm route render-out.

---

## 2. Tools / SDK / Library cần thêm

### 2a. Dev dependency (Node, repo hiện tại)
| Lib | Dùng để |
|---|---|
| `@adobe/premierepro` (devDep, pin **stable** + `@beta` để đối chiếu) | TS types đọc surface UXP; đã verify drift beta≠stable |
| (không thêm runtime dep nào cho file-bridge — giữ zero-dep) | |

### 2b. Sidecar stack (Python — WS-2)
| Lib | Vai trò |
|---|---|
| **FastAPI + uvicorn** | HTTP/JSON server `127.0.0.1:5679` + SSE |
| **faster-whisper** (hoặc whisperX) | Transcription word-level (local, no cloud) |
| **ffmpeg** (đã có, homebrew) | `silencedetect`, waveform PCM, loudnorm, burn-in |
| **pydub** | Wrap silence detection (jumpcut pattern) |
| *(tùy chọn sau)* silero-vad (ONNX) · demucs · noisereduce/DeepFilterNet | VAD neural · tách stem · khử ồn |

### 2c. Tài liệu & SDK tham chiếu (xác thực)
[Premiere UXP API](https://developer.adobe.com/premiere-pro/uxp/) · [ppro-reference](https://developer.adobe.com/premiere-pro/uxp/ppro-reference/) · [@adobe/premierepro npm](https://www.npmjs.com/package/@adobe/premierepro) · [uxp-premiere-pro-samples](https://github.com/AdobeDocs/uxp-premiere-pro-samples) (panel `premiere-api` = surface chuẩn) · [ppro-scripting ES](https://ppro-scripting.docsforadobe.dev/) · [Adobe-CEP](https://github.com/Adobe-CEP) · [Bolt UXP](https://github.com/hyperbrew/bolt-uxp).

### 2d. Repo tham chiếu đã clone (study, read-only — `/Users/tai.ddtran/Documents/uxp-mcp-reference/`)
`adb-mcp` (UXP+proxy ref) · `matrayu-adobe-mcp` · `uxp-premiere-samples` (official surface) · `bolt-uxp` (build/packaging) · `OpenCut` (sidecar blueprint) · `jumpcut` (FFmpeg silence pattern) · `ayushozha-ppro-mcp` (mót tool) · `hetpatel`/`jordanl61`/`leancoderkavy` (đối chiếu, ít giá trị mới).

---

## 3. Sequencing, effort, rủi ro

| Pha | Item | Effort | Phụ thuộc | Rủi ro |
|---|---|---|---|---|
| **P1** | WS-0 toàn bộ (trim_clip, V1-guard, bridge_status, zombie-guard, render-dir) | ~1 ngày | — | Thấp (code-only, lỗi thật) |
| **P1** | WS-2 sidecar khung + Engine Audio-cut (`remove_silence_local`) | ~1.5 ngày | ffmpeg | TB (spawn lifecycle, media-path) |
| **P2** | WS-2 Engine Transcript (`transcribe_local` → SRT) | ~1 ngày | faster-whisper | TB (model size, macOS WS) |
| **P2** | WS-1 audio-fx hoàn thiện + `execute(getActions)` helper | ~0.5 ngày | UXP panel | Thấp |
| **P2** | WS-3a SPIKE `execute_menu_item` (qe path) | ~30 phút | — | Cao (có thể dead) |
| **P3** | WS-1 effects+keyframe UXP + markers | ~1 ngày | UXP panel | TB |
| **P3** | WS-3b/c/d gap-fills (batch theo nhóm) | ~2 ngày | live-probe từng cái | TB (vài cái zombie ẩn) |
| **P4** | WS-4 bolt-uxp packaging | hoãn | nhu cầu thật | — |

---

## 4. Guardrails (bắt buộc — từ memory + convention repo)
- **SANDBOX-only** cho mọi mutation (duplicate seq/clip throwaway, không apply→undo trên project thật).
- **Reconnect MCP** sau mỗi build `dist/` (Node MCP không hot-reload); `ping` confirm `mcpServerVersion`. Validate UXP ngay → inline trong `execute_uxp`, đừng gọi helper mới.
- **Live-probe trước khi tính "actionable"** — code/type tồn tại ≠ API chạy.
- **Honest-fail + read-back verify** mọi tool mutate (zombie-guard D6). Không fake success.
- **Scope:** chỉ modify trong `/Users/tai.ddtran/premiere-pro-mcp/`. Repo tham chiếu = read-only.
- **Temp dir literal cố định** (`/tmp/premiere-mcp-*-bridge`), KHÔNG derive từ `os.tmpdir()` ($TMPDIR override của Claude Code).

---

## 5. Quyết định user đã chốt (2026-06-05) ✅
1. ✅ **Sidecar = Python** (FastAPI + faster-whisper + ffmpeg) — D7.
2. ✅ **Triển khai song song** WS-0 + khung sidecar — D8.
3. ✅ **WS-3 đầy đủ ~15 tool** — D9.

---

## 6. Sprint 1 — kế hoạch chi tiết cấp file (song song A + B)

> Mục tiêu Sprint 1 (~2.5 ngày): xong WS-0 + dựng KHUNG sidecar chạy được 1 engine (audio-cut) end-to-end. Verify-gate SANDBOX cho mọi item mutate.
>
> **✅ DONE (v1.2.85, 2026-06-06): 5/5 verify-gate PASS live trên SANDBOX 26.2.2.** A1–A4 + B1–B5 ship + verify. 2 fix tìm ra trong lúc verify (đều live-verified lại):
> - **Gate 2 (trim extend-guard)** — `setOutPoint` đã gone ở 26.2.2 → guard cũ verify property ẢO ([[dom-mutators-removed-26-2-2]]). Fix (v1.2.84, timeline.ts): phán theo **timeline-geometry** (`clip.end`/`duration`), không theo source in/out property. Extend → `extendApplied:false` honest error; shorten → `appliedToTimeline:false` + warning (trim_clip TRUNG THỰC nhưng chưa resize được — task riêng).
> - **Gate 4 (remove_silence_local)** — root cause thật: QE razor của `ripple_delete_range` hạ dao theo **CLIP frame-grid**, lệch tick yêu cầu 1–2 frame (nặng khi clip fps ≠ seq fps), PHASE-A phân loại theo tick yêu cầu → straddle GIẢ → abort. Fix (v1.2.84 pre-snap seq grid + v1.2.85 advanced.ts): **re-anchor về đúng razor cut** + ripple theo span thực `effDelta` (đồng nhất cross-track → V/A sync). Verified 2/2 trên cả clip 30fps-on-59.94-seq lẫn clip 59.94fps.
>
> Deferred khỏi §6 (vẫn chưa làm): render-dir guard (WS-0 table). Sprint 2 → mục dưới + [STATUS.md](../STATUS.md).

### Track A — WS-0 hygiene (TypeScript, `src/`, code-only)
| ID | File | Việc | Verify |
|---|---|---|---|
| A1 | `src/tools/timeline.ts` (`trim_clip`) | Phát hiện extend (`new_out > source_out`) → read-back `clip.end`; nếu `end ≠ start+(out−in)` → honest-fail + hint `overwrite_clip`. Mượn math handle từ official sample | SANDBOX: extend audio, đọc lại `end` |
| A2 | `src/bridge/script-builder.ts` (helper) | `__guardOverwriteAudioOnly`: sau overwrite `videoTrackIndex=-1`, scan V1 → remove clip video thừa | SANDBOX: overwrite -1, đếm V1 |
| A3 | `src/tools/diagnostics.ts` (tool mới `bridge_status`) | Gửi ping ngắn (timeout 3s) tới CẢ `/tmp/premiere-mcp-bridge` + `/tmp/premiere-mcp-uxp-bridge` → báo panel nào sống | live: tắt 1 panel, gọi tool |
| A4 | `src/bridge/{script-builder,uxp-script-builder}.ts` | `verifyMutation(before, after, predicate)` dùng chung; migrate dần các tool apply-effect | unit |

### Track B — WS-2 khung sidecar (Python, `sidecar/` — trong repo, scope-safe)
| ID | File | Việc | Verify |
|---|---|---|---|
| B1 | `sidecar/app.py` | FastAPI `127.0.0.1:5679` (autodiscover 5679–89), `/health`, `/jobs` POST, SSE `/stream/<job_id>`, SQLite job queue (copy pattern OpenCut) | `curl /health` |
| B2 | `sidecar/engines/audio_cut.py` | ffmpeg `silencedetect` → threshold+padding+min-merge → JSON segment (giây, per-clip) | unit trên file .mp4 test |
| B3 | `sidecar/requirements.txt` + `sidecar/README.md` | `fastapi uvicorn` (whisper thêm ở Sprint 2); hướng dẫn `python -m venv` | — |
| B4 | `src/bridge/sidecar-bridge.ts` | HTTP client → spawn sidecar (health-check, kill-on-exit), submit job, poll/SSE | live |
| B5 | `src/tools/sidecar.ts` (tool `remove_silence_local`) | resolve media path từ `clip_id` → POST audio_cut → nhận ticks → gọi `ripple_delete_range` (reverse-sort sẵn có) | SANDBOX end-to-end |

### Sprint 2 (sau khi Sprint 1 xanh)
- B (sidecar): `transcribe_local` (faster-whisper word-level → SRT) + `cut_filler_words_local`. **✅ DONE v1.2.86 — 5/5 verify-gate PASS live trên SANDBOX 26.2.2** (commit `c8106c0`). Engine `transcribe` chạy trên Python 3.14.
- WS-1 audio-chain: `uxp_list_clip_audio_effects` · `uxp_remove_audio_effect` · `uxp_set_audio_param` · `uxp_reorder_audio_chain`. **✅ DONE v1.2.87 — RE-VERIFIED LIVE** (SANDBOX 26.2.2, 2026-06-06): name + index path đều chạy; #150 (name=`[object Promise]`) + #151 (error `[object Object]`) fixed; `set_audio_param` honest `verified:false` (platform limit — ComponentParam không có value-read). Còn lại WS-1: `uxp_apply_video_effect`+keyframe, clip-markers.
- WS-1 còn lại: `execute(getActions)` helper + `uxp_apply_video_effect`+`uxp_set_effect_keyframe` (two-phase) + clip-level markers. **✅ DONE v1.2.88 (2026-06-07), VERIFIED LIVE 7/7 gate trên SANDBOX 26.2.2** — +6 tool (list/apply video-fx, list-clip video-fx, set-effect-keyframe, list/add markers) + `execute()` helper. Keyframe **VERIFIABLE** (count+value read-back qua `getKeyframeListAsTickTimes`/`getKeyframePtr`), khác set_audio_param. Marker chạy trên project-item (UXP-only win). 1 bug found+fixed trong gate (`list_clip_video_effects.value` `[object Keyframe]` → `__kfScalar` unwrap `kf.value.value`; cùng họ #150). matchName 26.2.2 = `AE.*`. **→ WS-1 KHÉP SỔ** — hết item Adobe-surface ở WS-1.
- WS-3a: SPIKE `execute_menu_item` (`qe.executeCommand` — probe; có thể dead per BLOCKED.md). *(chưa làm)*

### Sprint 3
- WS-3 đầy đủ (b/c/d theo nhóm) + WS-1 clip-level markers.

### Verify-gate Sprint 1 (định nghĩa "done") — ✅ TẤT CẢ PASS (v1.2.85, 2026-06-06)
1. ✅ A1–A4 build clean + 338 test xanh + SANDBOX live PASS từng cái (Gate 2 fixed v1.2.84).
2. ✅ Sidecar `/health` OK; `remove_silence_local` cắt đúng, V/A sync giữ — verified 2/2 trên 30fps + 59.94fps clip (Gate 4 fixed v1.2.85).
3. ✅ `bridge_status` báo đúng 3 bridge (both-LIVE / all-DOWN ~4s / partial-down).
4. ✅ Reconnect MCP → `ping` confirm `mcpServerVersion` (1.2.83→84→85) trước mỗi tool-level PASS.

> Forensics đầy đủ: memory `sprint1-verify-gate-results` + CHANGELOG v1.2.84/85. Commit: `0454faa`.
</content>
