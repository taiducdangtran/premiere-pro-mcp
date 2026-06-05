# STATUS — ảnh chụp hiện tại (đọc FILE NÀY đầu tiên khi resume)

> **Golden record IN-REPO.** Con trỏ "đang ở đâu / làm gì tiếp". Đổi mỗi lần ship.
> Quy ước: **STATUS = con trỏ vào [ROADMAP](plans/ROADMAP.md)** (ROADMAP = epics & thứ tự). KHÔNG list việc-pending ở 2 nơi.
> Tool-count là autogen ở [MAP.md](MAP.md) — đừng hardcode ở đây.

## Baseline
- **Version:** v1.2.82 (xem [CHANGELOG](../CHANGELOG.md) top cho bản mới nhất)
- **Tool count:** **477** premiere + **141** AE — nguồn duy nhất: [MAP.md](MAP.md) (autogen)
- **Host:** Premiere Pro **26.2.2** (build 3) · dual-runtime CEP + UXP (file-bridge)
- **Năng lực / dead-end:** [CAPABILITIES.md](CAPABILITIES.md) (canonical) · forensics [bugs/BLOCKED.md](bugs/BLOCKED.md)

## Active (đang làm)
- **Docs/status reorg → kiến trúc Hybrid Plugin** (plan này): gộp docs phân mảnh, đưa golden record vào repo, định nghĩa Definition-of-Done, sắp roadmap Adobe-first. *Code 477 tool không đổi.*

## Next — thứ tự ƯU TIÊN ADOBE TRƯỚC (chi tiết: [ROADMAP §1 + §3](plans/ROADMAP.md))
1. **S1 — WS-0 Adobe hygiene** (code-only, rủi ro ~0): `trim_clip` extend-guard · `overwriteClip(-1)` V1-guard · `bridge_status` · zombie-guard helper · render-dir guard. *Bug field thật `[SOF-2026-00678]`.*
2. **S2 — WS-1 UXP surface:** audio-fx hoàn thiện (`uxp_remove/set_param/reorder_audio`) · `execute(getActions)` helper · `uxp_apply_video_effect`+keyframe · clip-level markers.
3. **S3 — WS-3 Adobe tool ports:** 36 tool ayushozha new-real (analytics/report read-only → XMP editorial → marker-CSV → effects/grade). SPIKE `execute_menu_item`.
4. **S4 — WS-2 sidecar** (Python, ghi-về Adobe): `remove_silence_local`, `transcribe_local`→SRT.
5. **S5 — WS-5 headless** (Remotion/FFmpeg) → **cuối:** WS-4 packaging · native C++ (SKIP per D11).

## Blocked
Adobe API gone trên 26.2.2 (cả CEP lẫn UXP): multicam · mask/bezier · time-remap ramp · caption-edit · audio track-fader · face-track. → AE round-trip hoặc UI. **Đừng respike** — re-probe `execute_uxp` khi host update. Chi tiết: [CAPABILITIES](CAPABILITIES.md).

## Recently shipped (5 gần nhất — đầy đủ ở CHANGELOG)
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
