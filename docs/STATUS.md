# STATUS — ảnh chụp hiện tại (đọc FILE NÀY đầu tiên khi resume)

> **Golden record IN-REPO.** Con trỏ "đang ở đâu / làm gì tiếp". Đổi mỗi lần ship.
> Quy ước: **STATUS = con trỏ vào [ROADMAP](plans/ROADMAP.md)** (ROADMAP = epics & thứ tự). KHÔNG list việc-pending ở 2 nơi.
> Tool-count là autogen ở [MAP.md](MAP.md) — đừng hardcode ở đây.

## Baseline
- **Version:** v1.2.87 (xem [CHANGELOG](../CHANGELOG.md) top cho bản mới nhất)
- **Tool count:** **485** premiere + **141** AE — nguồn duy nhất: [MAP.md](MAP.md) (autogen)
- **Host:** Premiere Pro **26.2.2** (build 3) · 3-runtime CEP + UXP + Python sidecar (file-bridge + HTTP :5679)
- **Năng lực / dead-end:** [CAPABILITIES.md](CAPABILITIES.md) (canonical) · forensics [bugs/BLOCKED.md](bugs/BLOCKED.md)

## Active (đang làm)
- **S2 Sprint 2 (WS-1 UXP audio-chain) — ✅ DONE (v1.2.87, RE-VERIFIED LIVE 2026-06-06).** +4 tool, chạy đúng cả `effect_name` lẫn `effect_index`. 2 bug fixed + re-verified ([bugs/RESOLVED.md](bugs/RESOLVED.md)): **#150** name `"[object Promise]"` → `__resolveCompName` async (`await getDisplayName()` ngoài lockedAccess) + 4 tool two-phase → list trả "Volume/DeNoise/Parametric Equalizer"; **#151** error `"[object Object]"` → UXP `__error` nhận object. **Giới hạn nền tảng** (CAPABILITIES): `uxp_set_audio_param` luôn `verified:false` — ComponentParam 26.2.2 không có API đọc value (set commit nhưng không verify được; honest). Còn lại WS-1: `uxp_apply_video_effect`+keyframe, clip-markers.
- **S2 (WS-2 sidecar slice) — ✅ DONE** (5/5 gate PASS, v1.2.86, commit `c8106c0`): `transcribe_local` + `cut_filler_words_local`.
- **S1 Sprint 1 — ✅ DONE** (5/5 gate PASS, v1.2.85, commit `0454faa`+`c45e3fc`). Chi tiết memory `sprint1-verify-gate-results`.

## Next — thứ tự ƯU TIÊN ADOBE TRƯỚC (chi tiết: [ROADMAP §1 + §3](plans/ROADMAP.md))
1. **S2 verify-gate (chờ tester):** xác nhận 4 tool UXP audio-chain v1.2.87 live trên SANDBOX (CHANGELOG). → rồi WS-1 còn lại: `execute(getActions)` helper · `uxp_apply_video_effect`+`uxp_set_effect_keyframe` (two-phase) · clip-level markers. Mọi tool live-probe `execute_uxp` trước.
2. **S3 — WS-3 Adobe tool ports:** 36 tool ayushozha new-real (analytics/report read-only → XMP editorial → marker-CSV → effects/grade). SPIKE `execute_menu_item`.
3. **S4 — WS-5 headless** (Remotion/FFmpeg) → **cuối:** WS-4 packaging · native C++ (SKIP per D11).
4. **Deferred khỏi S1:** render-dir guard (WS-0 table). **Task riêng (không phải gate):** trim_clip giờ TRUNG THỰC nhưng chưa resize được timeline trên 26.2.2 (`setInPoint`/`setOutPoint` đều gone) — nếu cần trim chạy thật phải razor+ripple hoặc QE trim.

## Blocked
Adobe API gone trên 26.2.2 (cả CEP lẫn UXP): multicam · mask/bezier · time-remap ramp · caption-edit · audio track-fader · face-track. → AE round-trip hoặc UI. **Đừng respike** — re-probe `execute_uxp` khi host update. Chi tiết: [CAPABILITIES](CAPABILITIES.md).

## Recently shipped (5 gần nhất — đầy đủ ở CHANGELOG)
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
