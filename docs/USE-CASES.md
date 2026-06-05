# USE-CASES — intent → cụm tool → spec → skill

> Token-saver cho AI session: đi từ "user muốn X" tới đúng vài tool, **không quét 477**.
> Tên tool đối chiếu [MAP.md](MAP.md); skill ở `~/.claude/skills/`. Năng lực/giới hạn: [CAPABILITIES.md](CAPABILITIES.md).

| Use case | Cụm tool (canonical) | Spec | Skill |
|---|---|---|---|
| **Auto rough-cut** (cắt theo transcript / silence / filler) | `analyze_transcript_gaps` → `batch_ripple_delete` → `ripple_delete_range` · (sắp: `transcribe_local`, `remove_silence_local`) | [auto-rough-cut-spec.md](plans/auto-rough-cut-spec.md) | `tglt-cut-rhythm` |
| **Color / grade** | `color_correct`, `set_lumetri_creative`, `set_lumetri_hsl_secondary`, `set_lumetri_vignette`, `apply_lut`, `rescue_exposure`, `shot_match_to_reference` | — | `tglt-color-grading`, `tglt-shot-matching-advanced`, `tglt-exposure-rescue` |
| **Transcript / caption** | `uxp_export_transcript`, `uxp_has_transcript`, `import_captions`, `analyze_transcript_gaps` (caption-edit BLOCKED → SRT route) | CAPABILITIES §transcript | `tglt-cut-rhythm` |
| **Audio post** | `uxp_apply_audio_effect`, `uxp_list_audio_effects`, `finalize_audio_chain`, `set_clip_volume`, `apply_audio_crossfade`, `add_audio_keyframes` | — | `tglt-audio-post` |
| **VFX-bridge** (mask/track/face/FS — Premiere không làm được) | `import_ae_comps` + ae-mcp 141 tool (`add_mask`, `apply_mocha_workflow`, `apply_keylight`, `apply_set_matte`) | [ae-roundtrip-blocked-vfx.md](ae-roundtrip-blocked-vfx.md) | `tglt-ae-from-idea` |
| **Stabilize / footage rescue** | `stabilize_clip`, `apply_stabilization_qc`, `stabilize_with_freeze_fallback`, `smooth_judder`, `apply_rolling_shutter_repair` | — | `tglt-stabilization-qc`, `tglt-rescue-footage` |
| **Retouch / skin** | `apply_skin_soften`, `apply_skin_tone_smoothing` (frequency-sep BLOCKED) | — | `tglt-style-presenter` |
| **Stock (SFX/music/video)** | `stock_search`, `stock_download` (Pexels/Unsplash/Freesound/Mixkit; Pixabay dead) | — | `tglt-stock-fetch`, `tglt-asset-library` |
| **Graphics / MOGRT / title** | `import_mogrt`, `set_mogrt_property`, `add_text_overlay`, `add_text_with_sfx`, `build_intro_sequence`, `create_caption_track`(zombie→UI) | — | `tglt-graphics-mogrt` |
| **Transitions / cut rhythm** | `add_transition`, `batch_add_transitions`, `apply_audio_crossfade`, `add_markers_from_beat_list`, `cut_to_markers` | — | `tglt-transitions`, `tglt-cut-rhythm` |
| **Speed / motion** | `speed_change`, `set_clip_time_interpolation` (Optical Flow), `reverse_clip`, `apply_timewarp` (ramp BLOCKED → UI) | — | `tglt-motion-effects` |
| **Export / delivery** | `export_sequence`, `add_to_render_queue`, `start_batch_encode`, `split_for_vertical_delivery`, `auto_reframe_sequence`, `burn_in_timecode` | — | `tglt-export-delivery` |
| **Project setup / proxy / offline** | `create_project`, `create_sequence`, `auto_create_proxies`, `batch_relink_media`, `get_offline_media`, `relink_media` | — | `tglt-project-setup`, `tglt-offline-proxy-workflow` |
| **Frame xem / vision** | `extract_frame_from_source` (ffmpeg → Read multimodal); `export_frame` | — | — |

> **Khi BLOCKED:** mask/multicam/time-remap-ramp/caption-edit/track-fader → [CAPABILITIES.md](CAPABILITIES.md) chỉ đường (AE round-trip, UI, hoặc sidecar sắp có).
> v1 hand-curate; có thể autogen sau (đối chiếu cụm tool với MAP).
</content>
