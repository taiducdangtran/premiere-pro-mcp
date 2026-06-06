# STATUS — ảnh chụp hiện tại (đọc FILE NÀY đầu tiên khi resume)

> **Golden record IN-REPO.** Con trỏ "đang ở đâu / làm gì tiếp". Đổi mỗi lần ship.
> Quy ước: **STATUS = con trỏ vào [ROADMAP](plans/ROADMAP.md)** (ROADMAP = epics & thứ tự). KHÔNG list việc-pending ở 2 nơi.
> Tool-count là autogen ở [MAP.md](MAP.md) — đừng hardcode ở đây.

## Baseline
- **Version:** v1.2.85 (xem [CHANGELOG](../CHANGELOG.md) top cho bản mới nhất)
- **Tool count:** **479** premiere + **141** AE — nguồn duy nhất: [MAP.md](MAP.md) (autogen)
- **Host:** Premiere Pro **26.2.2** (build 3) · 3-runtime CEP + UXP + Python sidecar (file-bridge + HTTP :5679)
- **Năng lực / dead-end:** [CAPABILITIES.md](CAPABILITIES.md) (canonical) · forensics [bugs/BLOCKED.md](bugs/BLOCKED.md)

## Active (đang làm)
- **S1 Hybrid-Plugin Sprint 1 — ✅ DONE (5/5 verify-gate PASS live trên SANDBOX 26.2.2, v1.2.85).** Track A (WS-0): `trim_clip` extend-guard · `overwrite_clip` `cleanup_auto_linked_video` · `bridge_status` (probe CEP+UXP+sidecar) · `__verifyMutation`. Track B (WS-2): `remove_silence_local` + Python engine sidecar (`sidecar/`, audio-cut). 2 fix tìm ra lúc verify: **G2** trim_clip phán theo timeline-geometry (`clip.end`/`duration`) vì `setOutPoint` gone ([[dom-mutators-removed-26-2-2]]); **G4** `ripple_delete_range` re-anchor về đúng razor cut (QE razor snap theo CLIP frame-grid, lệch seq grid 1–2 frame → straddle giả). **→ Bắt đầu Sprint 2.**

## Next — thứ tự ƯU TIÊN ADOBE TRƯỚC (chi tiết: [ROADMAP §1 + §3](plans/ROADMAP.md))
1. **S2 — WS-1 UXP surface (kế tiếp):** audio-fx hoàn thiện (`uxp_remove_audio_effect` · `uxp_set_audio_param` · `uxp_reorder_audio_chain`) · `execute(getActions)` helper trong `uxp-script-builder.ts` · `uxp_apply_video_effect`+`uxp_set_effect_keyframe` (two-phase) · clip-level markers. Sidecar: `transcribe_local` (faster-whisper→SRT) + `cut_filler_words_local`. Mọi tool live-probe `execute_uxp` trước.
2. **S3 — WS-3 Adobe tool ports:** 36 tool ayushozha new-real (analytics/report read-only → XMP editorial → marker-CSV → effects/grade). SPIKE `execute_menu_item`.
3. **S4 — WS-5 headless** (Remotion/FFmpeg) → **cuối:** WS-4 packaging · native C++ (SKIP per D11).
4. **Deferred khỏi S1:** render-dir guard (WS-0 table). **Task riêng (không phải gate):** trim_clip giờ TRUNG THỰC nhưng chưa resize được timeline trên 26.2.2 (`setInPoint`/`setOutPoint` đều gone) — nếu cần trim chạy thật phải razor+ripple hoặc QE trim.

## Blocked
Adobe API gone trên 26.2.2 (cả CEP lẫn UXP): multicam · mask/bezier · time-remap ramp · caption-edit · audio track-fader · face-track. → AE round-trip hoặc UI. **Đừng respike** — re-probe `execute_uxp` khi host update. Chi tiết: [CAPABILITIES](CAPABILITIES.md).

## Recently shipped (5 gần nhất — đầy đủ ở CHANGELOG)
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
