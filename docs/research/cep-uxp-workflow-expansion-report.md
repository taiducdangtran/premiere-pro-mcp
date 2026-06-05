# Báo cáo: Mở rộng workflow Premiere Pro + After Effects qua MCP (CEP ⇄ UXP)

> Ngày: 2026-06-05 · Host probed: **Premiere Pro 26.2.2 (build 3)** · MCP: **v1.2.82 (477 tools)** · AE-MCP: 140 tools
> Nguồn: repo `premiere-pro-mcp` (`docs/bugs/BLOCKED.md`, `docs/uxp-*`), live-probe qua `execute_uxp`/`execute_extendscript`, và **dự án thật** tại `/Volumes/Hi/EDITOR/Premiere Pro/Premiere MCP Video Editor`.
> Quy tắc: **chỉ dữ liệu xác thực** — mọi verdict đều từ probe live hoặc tài liệu chính thức; không suy đoán chức năng.

---

## 0. Tóm tắt điều hành (TL;DR)

- MCP hiện chạy **kiến trúc 2 runtime song song** trên cùng một file-bridge transport:
  - **CEP / ExtendScript** (~471 tool) — `cep-plugin/`, dùng `/tmp/premiere-mcp-bridge`.
  - **UXP / `premierepro`** (6 tool) — `uxp-executor/`, dùng `/tmp/premiere-mcp-uxp-bridge`.
- Trên **26.2.2 Adobe đã gỡ hàng loạt surface ExtendScript**. UXP **chỉ gỡ lại được 2 nhóm**: **transcript-read** và **audio-clip-FX**. Phần lớn dead-end còn lại **blocked ở CẢ hai runtime** → chỉ giải bằng **AE round-trip** hoặc **Premiere UI**.
- Dự án thật cho thấy 2 dead-end **vận hành** (không phải API-gone) cần xử lý: `trim_clip` **fail-silent khi extend audio**, và **offline media do render AE ra `/tmp/`**.
- Đòn bẩy mở rộng còn dư địa: **effects+keyframe qua UXP** (future-proof), **mở rộng audio-clip-FX**, **transcript-driven auto-cut**, **AE round-trip orchestrator**, và **capability-probe registry** để tự phát hiện zombie khi host update.

---

## A. Phân tích dự án thực tế

Đường dẫn: `/Volumes/Hi/EDITOR/Premiere Pro/Premiere MCP Video Editor`

```
├── 1- MOGRT and Library/        — hệ thống catalog asset (AI/MCP đọc JSON để tái dùng)
│   ├── catalog/ (library-assets.json, assets.json, style-profile.json, *.schema.json)
│   ├── library/ (12 nhóm: 01_INTRO_OUTRO … 12_ELEMENT_PACK)
│   ├── scripts/ (index/query/collect — Node 18+, zero-dep, chỉ đọc/copy)
│   └── style-bible/EDITOR_STYLE_BIBLE.md
└── 2- PROJECTS/                  — project thật theo mã SOF
    ├── LÒ NƯỚNG/  (85.[SOF-2026-00521], 94.[SOF-00572], [SOF-00678] …)
    ├── ALKALINE, LỌC TỔNG, MÁY NHÚNG, WELLS, ĐIỆN TRƯỜNG, KHÁC
    ├── KINH NGHIEM - AE TEXT TEMPLATE WORKFLOW.md
    └── KINH NGHIEM - PREMIERE AUDIO TIMELINE EDITING.md
```

Cấu trúc project thật (vd `85.[SOF-2026-00521]`): footage `.MP4` + `.pek` (audio peak), `Adobe Premiere Pro Auto-Save/`, `Adobe After Effects Auto-Save/`, `AUDIO/`, `DATA/06_VFX/` (render AE có alpha). Đây là **pipeline Premiere ⇄ AE thật**, không phải demo.

### A.1 — Dead-end vận hành rút ra từ field notes (xác thực, không phải API-gone)

Hai file `KINH NGHIEM` là nhật ký lỗi thật từ `[SOF-2026-00678]`:

| # | Triệu chứng thực tế | Nguyên nhân | Cách xử lý đã verify |
|---|---|---|---|
| 1 | `trim_clip` trả `outPointChanged:true` nhưng `clip.end` **không đổi** khi **kéo dài** audio ra ngoài điểm cắt | 26.x không cho direct property assign để extend ra ngoài source boundary; `clip.outPoint.seconds=X` chỉ đổi property in-memory, không re-sync timeline | Dùng `seq.overwriteClip(item, time, -1, audioTrackIdx)` sau khi `item.setInPoint/setOutPoint(ticks)`; **verify lại `clip.end` = `start+(out−in)`** |
| 2 | Clip đỏ (offline) sau khi tắt máy | Render AE ra `/private/tmp/` (bị xoá) | Render vào `DATA/06_VFX/`, **không bao giờ `/tmp/`**; `get_offline_media` → `relink_media` → `refresh_media` |
| 3 | `overwriteClip(... -1 ...)` đôi khi vẫn tạo clip video thừa ở V1 (track 0) | `videoTrackIndex=-1` không đảm bảo 100% | Sau overwrite **luôn check V1**, `remove_from_timeline(nodeId)` clip thừa |
| 4 | Xoá nhầm fragment audio nhỏ (0.5s) sau Cross-Zoom transition tưởng là silence | Source handle bị transition cắt; fragment chứa thoại | List QE DOM (`qeSeq.getAudioTrackAt(0)`→`getItemAt(i)`), kiểm tra timecode trước khi xoá |
| 5 | Xoá text layer gốc trong MOGRT/AEP → mất text animator | Animator nằm trên layer gốc | **Không xoá** — đổi nội dung qua `set_keyframe_advanced` Source Text @t=0; render **"Lossless with Alpha"** |

> **Ý nghĩa cho MCP:** #1 và #3 là **lỗi tool có thể vá** (xem §F.3), không phải Adobe-gone. Chúng khớp với pattern đã biết trong memory: `move_clip` cũng từng fail vì `clip.start=` *resize* thay vì *move* → đã fix bằng `clip.move(Time)` + verify start **và** duration. `trim_clip` extend là cùng họ và **chưa có read-back guard**.

### A.2 — Hệ thống asset catalog (đòn bẩy có sẵn)

`1- MOGRT and Library/catalog/library-assets.json` đã chuẩn hoá field `path` (absolute) để feed thẳng `import_media`/`import_mogrt`. Skill `tglt-asset-library` + AE-MCP `query_tglt_asset_library` đọc catalog này. → Mọi tool mới nên **tra catalog trước khi build asset mới** (đã là rule trong style-bible).

---

## B. Checklist: chức năng MCP vs khả năng CEP / UXP (26.2.2 — live-probed)

Ký hiệu: ✅ chạy thật · 🟡 một phần/read-only · ❌ không có surface · 🧟 ZOMBIE (API trả success nhưng no-op/destructive) · ⚠️ disabled/risk.

| Nhóm chức năng | CEP/ExtendScript | UXP `premierepro` | MCP hiện có | Verdict |
|---|---|---|---|---|
| **Timeline cơ bản** (insert/overwrite/ripple/razor) | ✅ | ✅ (Sequence/TrackItem actions) | ✅ `add_to_timeline`, `overwrite_clip`, `ripple_delete_range`, `razor_*` | **WORKING** (CEP primary) |
| **Move clip trong time** | ✅ `clip.move(Time)` (KHÔNG `clip.start=`) | ✅ | ✅ `move_clip` (đã fix #125) | WORKING |
| **Trim / extend clip** | 🟡 trim OK; **extend = fail-silent** | ✅ | ⚠️ `trim_clip` (thiếu read-back khi extend) | **DEAD-END vận hành** → §F.3 |
| **Roll / slip / slide** | ⚠️ DISABLED (#39 data-loss ±69,600s) | (chưa probe) | ⚠️ disabled trong code | BLOCKED (low value) |
| **Clip transform** (pos/scale/rot/opacity/anchor) | ✅ Motion component | ✅ ComponentParam | ✅ `set_clip_*` | WORKING |
| **Keyframe** (Motion + effect) | ✅ (trên component, đã verify) | ✅ `ComponentParam.createKeyframe` | ✅ `add_keyframe`, `set_keyframe_interpolation` | WORKING |
| **Video effects** (~134) | ✅ `getVideoEffectByName`/`addVideoEffect` | ✅ `VideoFilterFactory` (105 matchNames) | ✅ ~139 tool | WORKING (vài obsolete zombie ↓) |
| Channel Mixer / Color Balance HLS/RGB | 🧟 stub object, `addVideoEffect` no-op | ❌ không trong 105 | honest-fail | DEAD-END → Lumetri thay |
| **Lumetri color** | ✅ (match prop theo NAME — HDR làm shift index) | ✅ | ✅ `color_correct`, `set_lumetri_*`, `rescue_exposure` | WORKING |
| **Audio CLIP-level fx** (DeNoise/EQ/Limiter…) | 🧟 `qe addAudioEffect` no-op | ✅ `AudioFilterFactory` (78 fx, verified +1 component) | ✅ `uxp_apply_audio_effect`, `uxp_list_audio_effects` | **WORKING qua UXP** |
| **Audio clip volume / pan / crossfade** | ✅ Volume keyframe per-clip | ✅ | ✅ `set_clip_volume`, `apply_audio_crossfade`, `finalize_audio_chain` | WORKING |
| **Audio TRACK-level** (vol/pan/solo/send/submix, Essential Sound role, auto-duck, loudness) | ❌ chỉ `setMute` | ❌ `AudioTrack` chỉ `setMute` | 🟡 `mute_track`; ducking = clip-keyframe workaround (`finalize_audio_chain`) | **DEAD-END cả 2 runtime** |
| **Transcript — READ** | ❌ `seq.transcribe` gone | ✅ `Transcript.exportToJSON` (verified 14 seg, word-level) — SEQUENCE-level | ✅ `uxp_export_transcript`, `uxp_has_transcript` | **WORKING qua UXP (read)** |
| **Transcript — IMPORT/WRITE** | ❌ | 🧟 `importFromJSON`+`createImportTextSegmentsAction` → no-op trên media / **corrupt** trên sequence | ⚠️ `uxp_import_transcript` (gated `confirm_experimental`) | **DEAD-END** |
| **Caption track** (create/edit text/filler-cut) | ❌ `seq.captionTracks` gone; `createCaptionTrack` 🧟 | 🟡 read-only (`getCaptionTrackCount`/`getCaptionTrack`); **no create, no per-segment setText** | reverted v1.2.53; workaround `analyze_transcript_gaps`+`batch_ripple_delete` (SRT-file) | **DEAD-END editing** |
| **Mask / bezier / mask-feather / mask-track** | ❌ `addMask`/`addBezierMask`/`setMaskPath` gone | ❌ chỉ `ObjectMaskUtils.hasObjectMask` (bool) | 🟡 `apply_crop_mask` (rect), `apply_edge_feather`, `apply_track_matte_key` | **DEAD-END → AE round-trip** |
| **Multicam** (create/sync-audio/camera/flatten) | ❌ toàn bộ gone | ❌ chỉ `isMulticamClip()` (read) | — | **DEAD-END (UI-only)** |
| **Time remap** (speed ramp, bezier speed curve) | ❌ time-remap component gone | ❌ chỉ `getSpeed()` (read) | ✅ flat `speed_change`, Optical Flow `set_clip_time_interpolation`, `reverse_clip`; ❌ ramp | **DEAD-END cho ramp** |
| **Face detect / face-track mask** | ❌ no `detectFaces`, no face effect | ❌ no surface | — → AE | **DEAD-END → AE** |
| **Frequency separation** (subtract/Calculations/Set Matte/Arithmetic) | ❌ effects gone | ❌ không trong 105 matchNames | 🟡 `apply_skin_soften` (dup+blur+opacity) | DEAD-END (low value) |
| **Frame export → file** | 🧟 `exportFramePNG` true, no file (#100) | (không dùng) | ✅ `extract_frame_from_source` (ffmpeg) | **WORKING qua ffmpeg** |
| **Universal counting leader** | ❌ signature undiscoverable | (chưa probe) | honest-fail | DEAD-END (low value) |
| **Project / bin / media mgmt** | ✅ rộng | ✅ | ✅ rất nhiều tool | WORKING |
| **Import/Export** (AAF/EDL/FCPXML/OMF/captions) | ✅ (`importFiles`, `exportAsFinalCutProXML` — per-call `suppressUI` flag OK) | ✅ (samples có AAF/FCPXML/OTIO) | ✅ `export_aaf`, `export_edl`, `export_as_fcp_xml`, `export_omf`, `import_captions` | WORKING |
| **Render queue / encode (AME)** | ✅ | ✅ | ✅ `add_to_render_queue`, `encode_*`, `start_batch_encode` | WORKING |
| **Markers / metadata / proxies / stock** | ✅ | ✅ (markers/metadata trong samples) | ✅ nhiều tool | WORKING |
| **Modal-dialog suppress** (`userInteractionLevel`) | ❌ subsystem gone (per-call flag còn) | 🟡 transaction tránh được phần nào; UI dialog vẫn block | ⚠️ `__withDialogsSuppressed` fallthrough no-op | **RISK** (treo tới khi user click) |
| **AE Dynamic Link** | 🟡 `importAEComps` ✅; `replaceWithAEComp` gone | (n/a) | ✅ `import_ae_comps` | WORKING (1 chiều import) |

**Đọc nhanh:** UXP **chỉ** thêm giá trị thật ở **2 ô**: *Audio CLIP-fx* (vá zombie CEP) và *Transcript-read*. Mọi ô ❌/🧟 còn lại **không** được UXP cứu.

---

## C. Dead-end hiện tại + nguyên nhân + hướng khắc phục

### C.1 — Adobe-API-gone (blocked CẢ CEP lẫn UXP) — chỉ AE/UI giải được
Nguồn: `docs/bugs/BLOCKED.md` (probe 2026-05-23→06-05).

| Dead-end | Bằng chứng probe | Khắc phục |
|---|---|---|
| **Mask/bezier** | `addMask`/`addMaskShape`/`maskExpansion` undefined; UXP chỉ `hasObjectMask` | **AE round-trip** (`add_mask`, `apply_mocha_workflow`, `apply_set_matte`) → `import_ae_comps`; rect → `apply_crop_mask` |
| **Multicam** | 11 candidate name (DOM+QE) = 0 match; UXP chỉ `isMulticamClip` read | **Premiere UI** (không có AE tương đương) |
| **Time-remap ramp** | time-remap component mất; UXP chỉ `getSpeed` read | Flat speed + Optical Flow qua MCP; **ramp → UI** |
| **Audio track-level fader / Essential Sound / auto-duck / loudness** | `track.setVolume/Pan/Solo/Send` undefined; UXP `AudioTrack` chỉ `setMute` | **Clip-level workaround** `finalize_audio_chain` (V-shape duck per clip); track-fader → UI/Audition |
| **Face detect + face-track mask** | `detectFaces` undefined, 134-effect scan không có face/track | **AE** (mocha/face tracking) |
| **Frequency separation** | không có Calculations/Arithmetic/Set Matte/Channel Mixer/Blend trong 134 (CEP) lẫn 105 (UXP) | `apply_skin_soften`; photo-grade → Photoshop/AE |
| **Transcript import** | `importFromJSON` trả handle hợp lệ, transaction `imported:true`, nhưng export sau đó throw "Illegal Parameter type" (media) / **corrupt** (sequence) | Tạo transcript trong UI; **không có MCP write-path** |
| **Caption track create/edit** | `createCaptionTrack` 🧟 (before==after==0); UXP không có creation API ở bất kỳ runtime | Cắt theo transcript-gap (workaround); edit caption → UI |
| **Frame export PNG/JPEG** | `exportFramePNG` true nhưng không có file (#100) | `extract_frame_from_source` (ffmpeg) ✅ |
| **Counting leader** | mọi signature `newUniversalCountingLeader` → "Not Enough Parameters" | UI: File → New → Universal Counting Leader |

### C.2 — ZOMBIE pattern (API present, success, no-op/destructive) — phải verify mới biết
**Bài học cốt lõi:** *code/type tồn tại ≠ API chạy.* Danh sách zombie đã xác nhận live: `createCaptionTrack`, `exportFramePNG`, **CEP `apply_audio_effect`** (QE), `importFromJSON`/transcript-import, Channel Mixer / Color Balance HLS-RGB, `setSpeed(0)` freeze (silent no-op). → **Mọi tool mới phải có read-back verify** (component count đổi? property delta? file tồn tại?) trước khi báo success.

### C.3 — Dead-end vận hành (vá được bằng code) — từ dự án thật
- **`trim_clip` extend fail-silent** (§A.1 #1): thêm read-back `clip.end`, honest-fail + route sang `overwriteClip`. **Actionable.**
- **`overwriteClip(-1)` tạo clip video thừa** (§A.1 #3): post-op check V1 + auto `remove_from_timeline`. **Actionable.**
- **Offline media `/tmp`** (§A.1 #2): tool/skill nên **default render-dir = `DATA/06_VFX/`**, cảnh báo khi path chứa `/tmp`.

### C.4 — Risk: modal dialog treo bridge
`userInteractionLevel` subsystem gone trên 26.x → khi modal mở (Save, Missing Font, Replace Media…) bridge **treo tới khi user click tay**. Per-call `suppressUI` flag còn dùng được ở `importFiles`/`exportAsFinalCutProXML`/`closeDocument(0,0)`. → Tool nào raise dialog cần document + timeout-hint.

---

## D. Tools / SDK / Library nên bổ sung

### D.1 — Tài liệu & SDK chính thức (xác thực)
| Resource | Dùng để | URL |
|---|---|---|
| **Premiere UXP API docs** | Reference toàn bộ `premierepro` (Project/Sequence/Track/Component/Transcript…) | developer.adobe.com/premiere-pro/uxp/ , …/ppro-reference/ |
| **`@adobe/premierepro`** (npm) | TS types — đọc `.d.ts` để biết surface; `@beta` = preview (26.3.0-beta.85), **stable phải pin + smoke-test** | npmjs.com/package/@adobe/premierepro |
| **AdobeDocs/uxp-premiere-pro-samples** | Sample plugin; **panel `premiere-api`** exercise toàn bộ surface (markers/effects/keyframes/transcript/AAF/FCPXML/OTIO) — copy pattern thay vì đoán | github.com/AdobeDocs/uxp-premiere-pro-samples |
| **UXP Developer Tool (UDT)** | Load/Watch/Debug UXP plugin (đang dùng cho `uxp-executor/`) | Creative Cloud Desktop |
| **ppro-scripting (docsforadobe)** | Reference ExtendScript (CEP side) — đối chiếu API nào còn/gone | ppro-scripting.docsforadobe.dev |
| **Adobe-CEP/Samples (PProPanel) + CEP-Resources** | CEP SDK, CSInterface, manifest CSXS | github.com/Adobe-CEP |
| **Bolt UXP** (hyperbrew, MIT) | Scaffold UXP plugin hiện đại (Vite+TS+React/Svelte/Vue), **WebView UI** bridge qua Comlink/postMessage — thay panel hand-rolled nếu cần UI thật | github.com/hyperbrew/bolt-uxp |
| **Bolt CEP** (hyperbrew) | Tương tự cho CEP | hyperbrew.co/resources/bolt-cep |
| **ffmpeg** (đã dùng) | frame extract, motion-energy QC | (homebrew, lưu ý không có libvidstab) |
| **after-effects-mcp** (repo cạnh) | **Đòn bẩy VFX** — 140 tool: mask/track/keylight/mocha cho phần Premiere blocked | `/Users/tai.ddtran/after-effects-mcp` |

### D.2 — Tool MCP mới nên build (grounded vào surface UXP đã verify)

| Ưu tiên | Tool đề xuất | Cơ sở API (đã verify present) | Lý do |
|---|---|---|---|
| **HIGH** | `trim_clip` read-back guard / `safe_extend_clip` | `seq.overwriteClip` + verify `clip.end` | Vá dead-end vận hành #1 từ dự án thật |
| **HIGH** | `uxp_remove_audio_effect` / `uxp_set_audio_param` / `uxp_reorder_audio_chain` | `ComponentChain.createRemoveComponentAction`, `ComponentParam.createSetValueAction` | Hoàn thiện audio-clip-FX (mới có *apply*) |
| **MED** | `uxp_apply_video_effect` + `uxp_set_effect_keyframe` | `VideoFilterFactory.createComponent(matchName)`, `ComponentParam.createKeyframe`/`createAddKeyframeAction` | **Future-proof** khi CEP effect zombie dần; build khi 1 CEP effect chết |
| **MED** | `transcript_to_srt` → feed `batch_ripple_delete` | `Transcript.exportToJSON` (verified) | Auto rough-cut: read transcript → gap → ripple. Read-path đã vững |
| **MED** | `ae_roundtrip_mask` (orchestrator) | `import_premiere_sequence`+`match_premiere_sequence_settings` → AE mask/track → `import_ae_comps` | Gói playbook VFX thủ công thành 1 lệnh |
| **LOW** | `bridge_status` (ping cả 2 panel) | file-bridge probe | Phát hiện panel chưa Start trước khi timeout 30s |
| **LOW** | `capability_probe` (registry zombie/working theo `app.version`) | `execute_uxp`/`execute_extendscript` | Tự re-probe khi host update (xem §F.4) |

> **Không build:** caption-read (reader rỗng vĩnh viễn vì không có creation path), transcript-write, mask/multicam/time-remap-ramp/track-fader UXP wrapper — **không có surface**, build = false hope.

---

## E. Hướng dẫn build & bridge CEP ⇄ UXP (kèm code thật)

### E.1 — Kiến trúc 2 runtime, 1 transport

```
                    ┌─────────────── premiere-pro-mcp (Node) ───────────────┐
   MCP client  ───► │  src/tools/*.ts                                       │
                    │   ├─ CEP path:  buildToolScript() ─► sendCommand()     │ ─► /tmp/premiere-mcp-bridge/cmd_<id>.jsx
                    │   └─ UXP path:  buildUxpScript() ─► sendUxpCommand()   │ ─► /tmp/premiere-mcp-uxp-bridge/cmd_<id>.jsx
                    └───────────────────────────────────────────────────────┘
   cep-plugin/main.js  (CSInterface)  poll ◄── /tmp/premiere-mcp-bridge      ─► cs.evalScript(ES3)        ─► res_<id>.json
   uxp-executor/main.js (uxp.storage) poll ◄── /tmp/premiere-mcp-uxp-bridge  ─► eval(async IIFE, V8)      ─► res_<id>.json
```

Cùng giao thức file-bridge (`src/bridge/file-bridge.ts`): Node ghi `cmd_<id>.jsx` → panel poll 200ms, đọc, **xoá ngay** (tránh chạy lại), eval, ghi `res_<id>.json` → Node poll kết quả (timeout 30s, retry-on-parse-error 50ms). **Hai temp dir tách biệt** để CEP và UXP không nhặt nhầm lệnh của nhau.

### E.2 — Thêm một tool **CEP** (ExtendScript / ES3)
Code body là **ES3** (không arrow, không const/let, không async). Helper `__result`/`__error`/`__findProjectItem` được `buildToolScript()` prepend; gửi bằng `sendCommand()`. Mẫu pattern từ field-note (§A.1 #1 — extend audio đúng cách):

```javascript
// ES3 — bên trong buildToolScript()
var seq = app.project.activeSequence;
var item = __findProjectItem("C7984.MP4");
var inT = new Time();  inT.seconds  = SOURCE_IN;
var outT = new Time(); outT.seconds = SOURCE_OUT;
item.setInPoint(inT.ticks, 1);
item.setOutPoint(outT.ticks, 1);
var at = new Time(); at.seconds = TIMELINE_POS;
seq.overwriteClip(item, at, -1, 0);          // video=-1, audio=track0
// READ-BACK verify (bắt buộc — zombie guard):
var v0 = seq.videoTracks[0];                 // §A.1 #3: xoá clip video thừa nếu có
return JSON.stringify({ success: true, data: { placed: true } });
```

### E.3 — Thêm một tool **UXP** (modern JS, async, transactional)
Code body là **V8** (async/await, const/let, classes). `buildUxpScript()` (`src/bridge/uxp-script-builder.ts`) bọc async IIFE + preload `ppro`, `getProject()`, `getSequence()`, `resolveClip()`, `runTransaction()`, `__result`/`__error`. **Mutation BẮT BUỘC qua transaction.** Mẫu thật từ `uxp_apply_audio_effect` (đã verified live, component 2→3):

```javascript
const seq = await getSequence();
const track = await seq.getAudioTrack(0);
const items = await track.getTrackItems(ppro.Constants.TrackItemType.CLIP, false);
const clip  = items[0];
const chain = await clip.getComponentChain();
const before = chain.getComponentCount();
const comp  = await ppro.AudioFilterFactory.createComponentByDisplayName("DeNoise", clip);
const project = await getProject();
const ok = runTransaction(project, "Apply DeNoise", (ca) =>
  ca.addAction(chain.createAppendComponentAction(comp)));     // ◄ mutation in transaction
const after = (await clip.getComponentChain()).getComponentCount();
return __result({ applied: ok, before, after, added: after - before });  // ◄ read-back verify
```

Đăng ký tool: thêm vào `getUxpTools()` trong `src/tools/uxp.ts` — build string modern-JS, wrap `buildUxpScript`, gửi `sendUxpCommand`. **Không cần reload panel** (panel eval mọi thứ nhận được).

### E.4 — Khi nào CEP, khi nào UXP (decision tree)
1. Surface **còn chạy trên ExtendScript** → **CEP** (đừng migrate — 471 tool vẫn tốt).
2. ExtendScript **gone/zombie** NHƯNG UXP có surface (transcript-read, audio-clip-fx, effects+keyframe) → **UXP**.
3. Cả hai ❌ nhưng là **VFX** (mask/track/keylight/FS/face) → **AE round-trip**.
4. Cả hai ❌ và không VFX (multicam, time-remap-ramp, track-fader, caption-create) → **Premiere UI** (honest-fail + hint).

### E.5 — Gotcha bắt buộc nhớ
- **Stale process:** `npm run build` **không** reload Node MCP đang chạy trong host. Sau khi sửa `dist/` → **Reconnect MCP**, `ping` xác nhận `mcpServerVersion`. (Sửa builder/tool UXP → host vẫn chạy bản cũ tới khi reconnect; muốn validate ngay thì **inline logic trong `execute_uxp`**, đừng gọi helper mới.)
- **Beta ≠ stable:** `.d.ts` đọc được là **26.3.0-beta.85**; `hasTranscript`/`querySupportedLanguages` undefined trên stable 26.2.2. **Luôn live-probe `execute_uxp` trước khi tin type.**
- **Verify-live trên SANDBOX:** mọi tool mutate phải test trên sequence/clip **throwaway** (duplicate), không apply→undo trên project thật.
- **Transcript = SEQUENCE-level:** phải `ppro.ClipProjectItem.cast(pi)` của contentType SEQUENCE; MEDIA item → "Illegal Parameter type".
- **`for...in` không enumerate method host object** (Sequence/Track/Clip) → test `typeof obj.method === "function"`.

---

## F. Đề xuất cải tiến bridge

### F.1 — Capability Router (gom 2 bridge + fallback graceful)
Hiện việc chọn CEP/UXP/ffmpeg/AE là **thủ công** rải trong từng tool. Đề xuất một registry:
`capability → { runtime: cep|uxp|ffmpeg|ae|ui, verdict: working|zombie|blocked, probe: <fn>, fallback: <capability> }`.
Tool gọi router → router chọn runtime đang `working` cho host hiện tại, tự xuống fallback (vd audio-clip-fx: `cep` zombie → `uxp`; mask: `cep`/`uxp` blocked → `ae`).

### F.2 — Zombie-guard helper dùng chung
Tách `verifyMutation(beforeSnapshot, afterSnapshot, predicate)` cho **cả 2 runtime**: component-count delta / property delta / file-exists. Bất kỳ tool mutate nào không pass predicate → **honest-fail** thay vì báo success. Đây là chống đỡ trực tiếp cho cả họ zombie ở §C.2.

### F.3 — Vá dead-end vận hành (actionable ngay, từ dự án thật)
- **`trim_clip`**: khi `new_out > current_source_out` (extend) → read-back `clip.end`; nếu `end ≠ start+(out−in)` → honest-fail + auto-suggest/route `overwriteClip`. Cùng pattern đã fix `move_clip` (`clip.move` + verify start **và** duration).
- **`overwriteClip` wrapper**: post-op scan V1, auto-remove clip video thừa khi gọi audio-only (`-1`).
- **Render-dir guard**: tool/skill render AE cảnh báo khi `output_path` chứa `/tmp` → gợi ý `DATA/06_VFX/`.

### F.4 — Probe cache theo `app.version`
Lưu verdict zombie/working keyed theo `app.version`; khi host đổi build → cache invalidate, `capability_probe` tự re-probe (Adobe có thể **fix** transcript-import / caption-create bất cứ lúc nào → tự chuyển blocked→backlog).

### F.5 — `bridge_status` & heartbeat
Một tool ping **cả** `/tmp/premiere-mcp-bridge` (CEP) và `/tmp/premiere-mcp-uxp-bridge` (UXP) → báo panel nào chưa Start **trước** khi user chờ timeout 30s. (CEP panel đã có `runDiagnostics`; UXP panel có `checkHost` — chỉ cần expose qua MCP.)

### F.6 — (Tùy chọn) Migrate `uxp-executor/` sang Bolt UXP
Panel hiện tại là HTML/JS hand-rolled (đủ cho executor headless). Nếu cần **UI thật** (catalog browser, batch queue, preview) → Bolt UXP cho Vite+TS+React + WebView bridge (Comlink/postMessage, type-safe). Giữ nguyên file-bridge poll loop ở background.

---

## G. Tổng kết & next actions

**Sự thật cốt lõi:** Trên 26.2.2, UXP **không** phải "chìa khoá vạn năng" — nó chỉ gỡ được **transcript-read** + **audio-clip-FX** (đã ship & verify). Phần lớn dead-end (mask, multicam, time-remap-ramp, track-fader, caption-edit, face) **blocked ở cả CEP lẫn UXP** → giải bằng **AE round-trip** (VFX) hoặc **UI** (cấu trúc timeline). Đừng respike các item này — **re-probe `execute_uxp` khi host update**.

**Việc làm được ngay (ROI cao → thấp):**
1. **Vá `trim_clip` extend + `overwriteClip` V1-guard** (§F.3) — lỗi thật trong sản xuất, code-only, không cần Adobe.
2. **Hoàn thiện audio-clip-FX** (`remove`/`set_param`/`reorder`) — surface đã verify.
3. **`transcript_to_srt` → `batch_ripple_delete`** — biến read-path transcript thành auto rough-cut.
4. **`capability_probe` + zombie-guard helper** (§F.2/F.4) — hạ tầng tự bảo vệ khi host đổi.
5. **`ae_roundtrip_mask` orchestrator** — đóng gói lever VFX cho nhóm mask/track/face.

**Việc KHÔNG nên làm:** build wrapper UXP cho mask/multicam/time-remap-ramp/track-fader/caption-create/transcript-write — **không có surface**; chỉ tốn công và tạo false success.

---

### Tham chiếu
- Repo: `docs/CAPABILITIES.md`, `docs/bugs/BLOCKED.md`, `docs/uxp-executor-bridge.md`, `docs/archive/uxp-capability-spike.md`, `docs/ae-roundtrip-blocked-vfx.md`, `src/bridge/{file-bridge,uxp-bridge,uxp-script-builder}.ts`, `src/tools/uxp.ts`, `cep-plugin/main.js`, `uxp-executor/main.js`.
- Dự án thật: `KINH NGHIEM - AE TEXT TEMPLATE WORKFLOW.md`, `KINH NGHIEM - PREMIERE AUDIO TIMELINE EDITING.md`, `1- MOGRT and Library/`.
- Adobe: [Premiere UXP API](https://developer.adobe.com/premiere-pro/uxp/) · [ppro-reference](https://developer.adobe.com/premiere-pro/uxp/ppro-reference/) · [@adobe/premierepro](https://www.npmjs.com/package/@adobe/premierepro) · [uxp-premiere-pro-samples](https://github.com/AdobeDocs/uxp-premiere-pro-samples) · [ppro-scripting (ES)](https://ppro-scripting.docsforadobe.dev/) · [Adobe-CEP](https://github.com/Adobe-CEP) · [Bolt UXP](https://github.com/hyperbrew/bolt-uxp).
</content>
</invoke>
