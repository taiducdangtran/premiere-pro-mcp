# STATUS — ảnh chụp hiện tại (đọc FILE NÀY đầu tiên khi resume)

> **Golden record IN-REPO.** Con trỏ "đang ở đâu / làm gì tiếp". Đổi mỗi lần ship.
> Quy ước: **STATUS = con trỏ vào [ROADMAP](plans/ROADMAP.md)** (ROADMAP = epics & thứ tự). KHÔNG list việc-pending ở 2 nơi.
> Tool-count là autogen ở [MAP.md](MAP.md) — đừng hardcode ở đây.

## Baseline
- **Version:** v1.2.95 (xem [CHANGELOG](../CHANGELOG.md) top cho bản mới nhất) — ✅ VERIFIED LIVE (WS-3 timeline snapshot/diff 2/2, 2026-06-07)
- **Tool count:** **507** premiere + **141** AE — nguồn duy nhất: [MAP.md](MAP.md) (autogen)
- **Host:** Premiere Pro **26.2.2** (build 3) · 3-runtime CEP + UXP + Python sidecar (file-bridge + HTTP :5679)
- **Năng lực / dead-end:** [CAPABILITIES.md](CAPABILITIES.md) (canonical) · forensics [bugs/BLOCKED.md](bugs/BLOCKED.md)

## Active (đang làm)
- **S3 (WS-3 timeline version/diff group) — ✅ DONE, VERIFIED LIVE 2/2 (v1.2.95, 2026-06-07).** +2 tool ở [analytics.ts](../src/tools/analytics.ts): `snapshot_timeline` (ES: capture clips/markers/fingerprint → JSON file, read-only) · `compare_timeline_snapshots` (PURE TS: diff 2 snapshot, clips added/removed/changed by nodeId + marker diff + duration delta). Verified end-to-end trên SANDBOX (snapshot→apply blur+add marker→snapshot→compare): clipsChanged:1 (effectCount 2→3), markersAdded:1, A→A identical:true. **1 bug fix trong gate:** fingerprint là OBJECT → so sánh bằng JSON.stringify (không phải `!==` reference). compare chạy qua built handler thật (pure TS, không cần Premiere). (v1.2.94 = effects/grade doc accuracy nits.)
- **S3 (WS-3 effects/grade group) — ✅ DONE, VERIFIED LIVE 3/3 (v1.2.93, 2026-06-07).** +3 tool ở module mới [effects-grade.ts](../src/tools/effects-grade.ts): `compare_effect_settings` (read-only diff) · `animate_effect_parameter` (bulk keyframe từ JSON array) · `apply_color_grade_to_all` (copy effect primitive props → mọi clip cùng track có effect đó). Verified: compare "Motion" 11 props; animate Scale 3 kf value=150; grade Scale=133 → 21 clip, target verified. **Finding: keyframe time là CLIP-LOCAL** (không phải seq-relative); `setTimeVarying(true)` auto tạo 1 kf đầu (keyCountAfter=requested+1). Built trên idiom effect/keyframe sẵn có (clip.components/comp.properties/prop.getValue+setValue+addKey+setValueAtKey+getKeys, __findClip/__findClipForMutation).
- **S3 (WS-3 marker-CSV group) — ✅ DONE, VERIFIED LIVE 3/3 (v1.2.91, 2026-06-07).** +3 tool ở [markers.ts](../src/tools/markers.ts): `export_markers_as_csv` (read-only) · `import_markers_from_csv` (CSV parser + clear/append) · `generate_chapters_from_markers` (setTypeAsChapter). Verified: export 25 marker → CSV (comma-laden VN comment quote đúng RFC-4180, byteLength=true bytes); import round-trip 25→25 verified trên SANDBOX; chapters 25 Comment→Chapter verified. marker.start LÀ Time object (.ticks OK) — khác seq.end (string). **XMP editorial SKIP** (probe: 263 footage chỉ 4 có camera XMP=stock jpg, 0 GPS/scene → media transcoded mất EXIF; build được nhưng 0 data để verify). plus byteLength fix v1.2.90.
- **S3 (WS-3 Analytics/report group) — ✅ DONE, VERIFIED LIVE 8/8 (v1.2.89, 2026-06-07).** +8 read-only tool ([src/tools/analytics.ts](../src/tools/analytics.ts)): `get_pacing_report` · `get_track_utilization_report` · `get_transitions_usage_report` · `get_clip_usage_in_sequences` · `compare_sequences` · `export_clip_list` · `export_timeline_as_text` · `export_project_report`. Port từ ayushozha audit; compute từ sequence/project DOM (0 mutation → chạy thẳng project thật, không cần SANDBOX). Verified live qua `execute_extendscript` trên "Sequence dựng official Copy" (68V/27A). **3 bug 26.2.2 found+fixed trong gate** ([bugs/RESOLVED.md](bugs/RESOLVED.md) #153): (a) `seq.end` là ticks STRING không phải Time → dùng `__ticksToSeconds(seq.end)`; (b) `__projectItemType` trả lowercase `"bin"`/`"footage"`; (c) ExtendScript File mặc định CR trên macOS → `f.lineFeed="Unix"` + `fromCharCode(10)`. Next WS-3: XMP editorial → marker-CSV → effects/grade groups.
- **S2 Sprint 2 (WS-1 video effect + keyframe + clip-markers) — ✅ DONE, VERIFIED LIVE PASS (v1.2.88, 2026-06-07).** +6 tool (`uxp_list_video_effects` · `uxp_apply_video_effect` · `uxp_list_clip_video_effects` · `uxp_set_effect_keyframe` two-phase · `uxp_list_markers` · `uxp_add_marker`) + helper `execute(getActions)` ở [uxp-script-builder.ts](../src/bridge/uxp-script-builder.ts). **7/7 gate PASS** trên SANDBOX 26.2.2 (qua `execute_uxp` — session MCP còn 1.2.87 nên chạy thẳng JS gen): apply chain 2→3 · **keyframe `verified:true`** (count 0→1, value đọc lại =30 qua `getKeyframePtr`, bezier OK) · **marker trên project-item** 0→1 (UXP-only win) · error string sạch. **1 bug found+fixed trong gate:** `list_clip_video_effects.value` trả `"[object Keyframe]"` → `__kfScalar` unwrap `kf.value.value` (cùng họ #150). matchName 26.2.2 là `AE.*` (vd `AE.ADBE Gaussian Blur 2`), không phải `PR.*`. **→ WS-1 KHÉP SỔ.** SANDBOX đã xoá + project-item marker đã cleanup; client pristine.
- **S2 Sprint 2 (WS-1 UXP audio-chain) — ✅ DONE (v1.2.87, RE-VERIFIED LIVE 2026-06-06, commit `92d602d`).** +4 tool, chạy đúng cả `effect_name` lẫn `effect_index`. 2 bug fixed + re-verified ([bugs/RESOLVED.md](bugs/RESOLVED.md)): **#150** name `"[object Promise]"` → `__resolveCompName` async (`await getDisplayName()` ngoài lockedAccess) + 4 tool two-phase → list trả "Volume/DeNoise/Parametric Equalizer"; **#151** error `"[object Object]"` → UXP `__error` nhận object. **Giới hạn nền tảng** (CAPABILITIES): `uxp_set_audio_param` luôn `verified:false` — ComponentParam 26.2.2 không có API đọc value (set commit nhưng không verify được; honest).
- **S2 (WS-2 sidecar slice) — ✅ DONE** (5/5 gate PASS, v1.2.86, commit `c8106c0`): `transcribe_local` + `cut_filler_words_local`.
- **S1 Sprint 1 — ✅ DONE** (5/5 gate PASS, v1.2.85, commit `0454faa`+`c45e3fc`). Chi tiết memory `sprint1-verify-gate-results`.

## Next — thứ tự ƯU TIÊN ADOBE TRƯỚC (chi tiết: [ROADMAP §1 + §3](plans/ROADMAP.md))
1. **WS-1 ✅ KHÉP SỔ** (v1.2.88 verified). Hết item Adobe-surface ở WS-1. → tiếp **S3 / WS-3**.
2. **S3 — WS-3 Adobe tool ports (đang chạy):** Analytics/report ✅ (v1.2.89, 8) · marker-CSV ✅ (v1.2.91, 3) · effects/grade ✅ (v1.2.93, 3) · timeline version/diff ✅ (v1.2.95, 2) · **XMP editorial ⏸️ SKIP** (media transcoded, 0 camera/GPS/scene XMP). Còn lại các nhóm: **media file ops** (move/rename_media_file, reveal_in_finder — ⚠️ đụng file thật, cẩn thận) → **footage interp** (set_footage_field_order/alpha_channel) → app-lifecycle/assembly (caveats). SPIKE `execute_menu_item` (`qe.executeCommand` — có thể dead per BLOCKED.md, probe trước). Mọi tool live-probe verify.
3. **S4 — WS-5 headless** (Remotion/FFmpeg) → **cuối:** WS-4 packaging · native C++ (SKIP per D11).
4. **Deferred khỏi S1:** render-dir guard (WS-0 table). **Task riêng (không phải gate):** trim_clip giờ TRUNG THỰC nhưng chưa resize được timeline trên 26.2.2 (`setInPoint`/`setOutPoint` đều gone) — nếu cần trim chạy thật phải razor+ripple hoặc QE trim.

## Blocked
Adobe API gone trên 26.2.2 (cả CEP lẫn UXP): multicam · mask/bezier · time-remap ramp · caption-edit · audio track-fader · face-track. → AE round-trip hoặc UI. **Đừng respike** — re-probe `execute_uxp` khi host update. Chi tiết: [CAPABILITIES](CAPABILITIES.md).

## Recently shipped (5 gần nhất — đầy đủ ở CHANGELOG)
- **v1.2.95** WS-3 timeline version/diff (✅ VERIFIED LIVE 2/2): snapshot_timeline + compare_timeline_snapshots (git-diff cho timeline). Bug fix: fingerprint object so sánh JSON.stringify. (v1.2.94 = effects/grade doc nits.)
- **v1.2.93** WS-3 effects/grade (✅ VERIFIED LIVE 3/3): compare_effect_settings + animate_effect_parameter (bulk keyframe) + apply_color_grade_to_all. Module mới effects-grade.ts. (v1.2.92 = AE.* doc fix + CSV \r quote.)
- **v1.2.91** WS-3 marker-CSV (✅ VERIFIED LIVE 3/3): export/import_markers_as_csv + generate_chapters_from_markers. RFC-4180 quote, round-trip 25→25, 25 chapters. XMP editorial skipped (no data). (v1.2.90 = analytics byteLength fix.)
- **v1.2.89** WS-3 Analytics/report (✅ VERIFIED LIVE 8/8): 8 read-only report tool (pacing/track-util/transitions-usage/clip-usage/compare-sequences + export clip-list/timeline-text/project-report). Compute từ DOM, 0 mutation. 3 bug 26.2.2 found+fixed (seq.end-as-string · projectItemType lowercase · File CR→Unix). Module mới analytics.ts.
- **v1.2.88** Sprint 2 WS-1 (✅ VERIFIED LIVE 7/7): UXP video effect + two-phase keyframe + clip-level markers (`uxp_list_video_effects` · `uxp_apply_video_effect` · `uxp_list_clip_video_effects` · `uxp_set_effect_keyframe` · `uxp_list_markers` · `uxp_add_marker`) + `execute(getActions)` helper. Keyframe VERIFIABLE (count+value read-back); marker trên project-item = UXP-only win. 1 bug found+fixed in gate (`list_clip_video_effects.value` `[object Keyframe]` → `kf.value.value`). **WS-1 khép sổ.**
- **v1.2.87** Sprint 2 WS-1: UXP audio-chain editors (`uxp_list_clip_audio_effects` · `uxp_remove_audio_effect` · `uxp_set_audio_param` · `uxp_reorder_audio_chain`). **RE-VERIFIED LIVE PASS** — name+index path đều chạy; #150 (`[object Promise]`) + #151 (`[object Object]`) fixed; set_audio_param honest `verified:false` (platform limit).
- **v1.2.86** Sprint 2 sidecar slice: `transcribe_local` (faster-whisper word-level STT→SRT) + `cut_filler_words_local`. **5/5 verify-gate PASS live** (transcribe file+clip mode · filler 5/5 V/A synced · remove_silence regression 2/2). Commit `c8106c0`.
- **v1.2.83–85** Hybrid-Plugin Sprint 1 (WS-0 hygiene + WS-2 sidecar) — **5/5 verify-gate PASS live**. v1.2.84 fix G2 (trim guard theo timeline-geometry) + G4 frame-snap; v1.2.85 fix G4 sâu (`ripple_delete_range` re-anchor về razor cut thật).
- **v1.2.80–82** UXP runtime + transcript-read + audio-clip-fx (CEP `apply_audio_effect` là QE zombie).
- **v1.2.76** `batch_ripple_delete` (auto rough-cut executor).
- **v1.2.75** B2-2/B2-3/B1-7 deferred batch cleared.
- **v1.2.74** `apply_stabilization_qc` + alias helper.
- **v1.2.70–71** auto rough-cut primitives + `move_clip` #125 fix.

## Bug backlog
**0 open** ([bugs/OPEN.md](bugs/OPEN.md)). Chỉ còn BLOCKED (Adobe API gone).

---
*Memory `~/.claude/.../sprint-status-current.md` giờ chỉ TRỎ về file này — không lặp nội dung.*
</content>
