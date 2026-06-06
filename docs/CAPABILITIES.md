# CAPABILITIES — ma trận năng lực CEP / UXP / MCP (Premiere 26.2.2)

> **File canonical DUY NHẤT** cho câu hỏi "Premiere/MCP làm được X không, qua runtime nào?".
> Mọi nơi khác (BLOCKED.md, DONE.md, ROADMAP, memory) **trỏ về đây** thay vì lặp lại verdict.
> Bằng chứng/diễn giải đầy đủ: [research report §B](research/cep-uxp-workflow-expansion-report.md). Dead-end forensics từng item: [bugs/BLOCKED.md](bugs/BLOCKED.md).
> Cập nhật ô nào khi 1 tool đổi verdict (vd ❌→✅ qua UXP) — xem [CONTRIBUTING.md §Definition of Done](../CONTRIBUTING.md).

**Legend:** ✅ chạy thật (live-verified) · 🟡 một phần / read-only · ❌ không có surface · 🧟 ZOMBIE (API trả success nhưng no-op/destructive) · ⚠️ disabled/risk.

> **Bài học cốt lõi (dán lên đầu vì lặp đi lặp lại): _code/type tồn tại ≠ API chạy._** Nhiều surface "có mặt" nhưng **zombie** trên 26.2.2 (transcript-import, CEP `apply_audio_effect`, `createCaptionTrack`, `exportFramePNG`, Channel Mixer…) — trả success rồi không làm gì (hoặc phá data). **Luôn live-probe `execute_uxp`/`execute_extendscript` + read-back verify** trước khi tin.

## Ma trận

| Nhóm chức năng | CEP/ExtendScript | UXP `premierepro` | MCP hiện có | Verdict |
|---|---|---|---|---|
| **Timeline cơ bản** (insert/overwrite/ripple/razor) | ✅ | ✅ | ✅ `add_to_timeline`, `overwrite_clip`, `ripple_delete_range`, `razor_*` | **WORKING** (CEP primary) |
| **Move clip trong time** | ✅ `clip.move(Time)` (KHÔNG `clip.start=`) | ✅ | ✅ `move_clip` (fix #125) | WORKING |
| **Trim / extend clip** | 🟡 trim OK; **extend = fail-silent** | ✅ | ⚠️ `trim_clip` (thiếu read-back khi extend) | **DEAD-END vận hành** → WS-0 |
| **Roll / slip / slide** | ⚠️ DISABLED (#39 data-loss) | (chưa probe) | ⚠️ disabled | BLOCKED (low value) |
| **Clip transform** (pos/scale/rot/opacity/anchor) | ✅ Motion comp | ✅ ComponentParam | ✅ `set_clip_*` | WORKING |
| **Keyframe** (Motion + effect) | ✅ (trên component) | ✅ `ComponentParam.createKeyframe` | ✅ `add_keyframe`, `set_keyframe_interpolation` | WORKING |
| **Video effects** (~134) | ✅ `getVideoEffectByName`/`addVideoEffect` | ✅ `VideoFilterFactory` (105 matchNames) | ✅ ~139 tool | WORKING (vài obsolete zombie ↓) |
| Channel Mixer / Color Balance HLS·RGB | 🧟 stub, `addVideoEffect` no-op | ❌ không trong 105 | honest-fail | DEAD-END → Lumetri thay |
| **Lumetri color** | ✅ (match prop theo NAME — HDR shift index) | ✅ | ✅ `color_correct`, `set_lumetri_*`, `rescue_exposure` | WORKING |
| **Audio CLIP-fx** (DeNoise/EQ/Limiter…) | 🧟 `qe addAudioEffect` no-op | ✅ `AudioFilterFactory` + `ComponentChain` (apply/remove/reorder) | ✅ `uxp_apply_audio_effect`, `uxp_list_clip_audio_effects`, `uxp_remove_audio_effect`, `uxp_reorder_audio_chain` (v1.2.87) | **WORKING qua UXP** |
| Audio effect PARAM set/read | ❌ | 🟡 set OK (`createSetValueAction`), **value-read GONE** | ⚠️ `uxp_set_audio_param` (set:true, `verified:false` always) | **SET-ONLY** — ComponentParam trên 26.2.2 chỉ phơi `displayName`; `getValue`/`value` undefined → không verify được (giới hạn nền tảng, v1.2.87). Component NAME cũng async-only (`await getDisplayName()`; xem [bugs/OPEN.md](bugs/OPEN.md) #150) |
| **Audio clip volume/pan/crossfade** | ✅ Volume keyframe per-clip | ✅ | ✅ `set_clip_volume`, `apply_audio_crossfade`, `finalize_audio_chain` | WORKING |
| **Audio TRACK-level** (vol/pan/solo/send/submix, ESS role, auto-duck, loudness) | ❌ chỉ `setMute` | ❌ `AudioTrack` chỉ `setMute` | 🟡 `mute_track`; ducking = clip-keyframe workaround | **DEAD-END cả 2 runtime** |
| **Transcript — READ** | ❌ `seq.transcribe` gone | ✅ `Transcript.exportToJSON` (14 seg, word-level — SEQUENCE-level) | ✅ `uxp_export_transcript`, `uxp_has_transcript` | **WORKING qua UXP (read)** |
| **Transcript — IMPORT/WRITE** | ❌ | 🧟 `importFromJSON`+`createImportTextSegmentsAction` no-op/corrupt | ⚠️ `uxp_import_transcript` (gated) | **DEAD-END** |
| **Caption track** (create/edit/filler-cut) | ❌ `seq.captionTracks` gone; `createCaptionTrack` 🧟 | 🟡 read-only (`getCaptionTrackCount`/`getCaptionTrack`); no create, no per-segment edit | workaround `analyze_transcript_gaps`+`batch_ripple_delete` (SRT-file) | **DEAD-END editing** |
| **Mask / bezier / mask-feather / mask-track** | ❌ `addMask`/`addBezierMask`/`setMaskPath` gone | ❌ chỉ `ObjectMaskUtils.hasObjectMask` (bool) | 🟡 `apply_crop_mask` (rect), `apply_edge_feather`, `apply_track_matte_key` | **DEAD-END → AE round-trip** |
| **Multicam** (create/sync-audio/camera/flatten) | ❌ toàn bộ gone | ❌ chỉ `isMulticamClip()` (read) | — | **DEAD-END (UI-only)** |
| **Time remap** (speed ramp, bezier speed curve) | ❌ time-remap component gone | ❌ chỉ `getSpeed()` (read) | ✅ flat `speed_change`, Optical Flow, `reverse_clip`; ❌ ramp | **DEAD-END cho ramp** |
| **Face detect / face-track mask** | ❌ no `detectFaces`, no face effect | ❌ no surface | — → AE | **DEAD-END → AE** |
| **Frequency separation** (subtract/Calculations/Set Matte/Arithmetic) | ❌ effects gone | ❌ không trong 105 matchNames | 🟡 `apply_skin_soften` (dup+blur+opacity) | DEAD-END (low value) |
| **Frame export → file** | 🧟 `exportFramePNG` true, no file (#100) | (không dùng) | ✅ `extract_frame_from_source` (ffmpeg) | **WORKING qua ffmpeg** |
| **Project / bin / media mgmt** | ✅ rộng | ✅ | ✅ rất nhiều tool | WORKING |
| **Import/Export** (AAF/EDL/FCPXML/OMF/captions) | ✅ (per-call `suppressUI`) | ✅ AAF/FCPXML/OTIO (no EDL/OMF/import) | ✅ `export_aaf`, `export_edl`, `export_as_fcp_xml`, `export_omf`, `import_captions` | WORKING |
| **Render queue / encode (AME)** | ✅ | ✅ | ✅ `add_to_render_queue`, `encode_*`, `start_batch_encode` | WORKING |
| **Markers / metadata / proxies / stock** | ✅ | ✅ (Markers chạy trên seq + clip) | ✅ nhiều tool | WORKING |
| **Modal-dialog suppress** (`userInteractionLevel`) | ❌ subsystem gone (per-call flag còn) | 🟡 transaction tránh phần nào; UI dialog vẫn block | ⚠️ `__withDialogsSuppressed` fallthrough | **RISK** |
| **AE Dynamic Link** | 🟡 `importAEComps` ✅; `replaceWithAEComp` gone | (n/a) | ✅ `import_ae_comps` | WORKING (1 chiều import) |

## Đọc nhanh
UXP **chỉ** thêm giá trị thật ở **2 ô**: *Audio CLIP-fx* (vá zombie CEP) + *Transcript-read*. Mọi ô ❌/🧟 còn lại UXP **không** cứu → giải bằng **AE round-trip** ([ae-roundtrip-blocked-vfx.md](ae-roundtrip-blocked-vfx.md)) hoặc **Premiere UI**, hoặc **Engine Sidecar** (compute-ngoài, xem [ROADMAP](plans/ROADMAP.md) WS-2).

## Re-probe khi host update
Adobe có thể khôi phục bất cứ lúc nào (transcript-import, caption-create…). Khi `app.version` đổi → chạy `execute_uxp`/`execute_extendscript` re-probe ô nghi ngờ; nếu chuyển ❌→✅, cập nhật ô + chuyển item từ BLOCKED.md → ROADMAP.
</content>
