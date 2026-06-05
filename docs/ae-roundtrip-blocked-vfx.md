# AE round-trip — unblocking Premiere's gone VFX APIs

> **Why this exists:** Premiere 26.2.2 removed the ExtendScript/QE surfaces for masks, mask-tracking,
> face detection, multicam, time-remap keyframes, and the subtract/Apply-Image effects (see
> [docs/bugs/BLOCKED.md](bugs/BLOCKED.md)). **After Effects still has all of these** (and the
> `after-effects-mcp` server exposes 140 tools for them). For VFX that Premiere can't script, the
> practical answer is: do it in AE, bring the result back to Premiere. No waiting on Adobe.
>
> This is the **handling strategy for the 🟡 "stuck + valuable" BLOCKED group** — the VFX subset.
> (Multicam / true caption-track editing / speed-ramp are NOT VFX and AE doesn't help — those wait
> on the [UXP capability matrix](CAPABILITIES.md).)

## The round-trip loop

Two directions; pick by whether you want a live link or a baked render.

**A. Dynamic Link (live, no render) — preferred for iteration:**
1. In Premiere, select the clip(s) → (UI) `File > Adobe Dynamic Link > Replace with After Effects Composition`, **or** in AE pull the cut in with `import_premiere_sequence` + `match_premiere_sequence_settings`.
2. Do the VFX in AE (recipes below).
3. The AE comp updates live in Premiere's timeline — no export step.

**B. Import baked comp — preferred for final/locked shots:**
1. AE: build the comp, render (`render_prores` / `render_png_sequence_alpha` for alpha).
2. Premiere: `import_ae_comps` (already in [src/tools/project.ts](../src/tools/project.ts)) or `import_media` the render.
3. Place on the timeline over the original.

> Premiere-side bring-back tool: **`import_ae_comps`** (project.ts). AE-side pull-in tools:
> **`import_premiere_sequence`** + **`match_premiere_sequence_settings`**.

---

## Per-BLOCKED-item recipe

### B4-3 `apply_face_tracking_mask` → AE mocha / face track
Premiere has no scriptable face detect + mask-track is UI-only.
- AE: `apply_mocha_workflow` (planar tracker — track the face region as a plane) **or** `add_motion_tracker` + `analyze_motion_track` + `apply_tracker_to_layer` for point/feature tracking.
- Build the matte: `add_mask` on the subject layer → the tracker drives the mask over time.
- Apply the masked effect (blur for privacy, grade for beauty) inside the mask.
- Bring back: render with alpha (`render_png_sequence_alpha`) → Premiere `import_ae_comps` → place over original.

### B0-2 custom bezier mask + `enable_mask_tracking` → AE masks
Premiere's `addMask/addBezierMask/setMaskPath` are gone; only rect via `apply_crop_mask` remains.
- AE: `add_mask` (real bezier mask with path), animate or track with `apply_mocha_workflow`.
- For matte-from-another-layer: `set_track_matte` / `apply_set_matte`.
- Bring back via Dynamic Link or render.

### B4-2 eye / teeth brighten → AE mask + track + grade
- AE: `add_mask` around eyes/teeth → `apply_mocha_workflow` to track → Curves/Lumetri brighten inside mask.
- Premiere fallback already documented: track-matte recipe in the `tglt-style-presenter` skill.

### B4-4 `apply_frequency_separation` → AE (has the subtract primitive)
Premiere removed Calculations/Arithmetic (no per-pixel subtract). AE keeps them.
- AE: `apply_set_matte` + the Calculations/Channel effects (via `apply_effect`) to build the classic
  low (blurred) + high `(original − blur + 0.5)` Linear-Light stack — the real FS Premiere can't do.
- For most TGLT moving-footage retouch, **`apply_skin_soften`** (Premiere, v1.2.67) is enough; reserve
  AE FS for luxury close-up beauty stills.

### B0-3 chroma key color-pick at frame → AE Keylight
- `pick_key_color_at_frame` needs a pixel read Premiere can't do in-script.
- AE: `apply_keylight` (samples + keys robustly), or pre-pick the color with ffmpeg
  (`extract_frame_from_source` → read pixel) and feed the hex to Premiere `apply_ultra_key`.

---

## Caveats
- **Render/Dynamic-Link cost:** AE comps are heavier than a native Premiere effect — use for the shots
  that genuinely need it, not the whole timeline.
- **Sync:** when pulling a Premiere cut into AE, `match_premiere_sequence_settings` first so fps /
  resolution / start-time line up; otherwise the round-trip drifts.
- **Two MCP servers:** this workflow spans `premiere-pro` + `ae-mcp` — both must be connected.
- **What AE does NOT unblock:** multicam, caption-track editing, speed-ramp keyframes, track-level
  audio mixer — those are Premiere-host features with no AE equivalent → see the UXP spike.

## Related
- [docs/bugs/BLOCKED.md](bugs/BLOCKED.md) — the full blocked inventory + probe evidence.
- [docs/CAPABILITIES.md](CAPABILITIES.md) — the other unblock lever (modern Premiere API); provenance in [docs/archive/uxp-capability-spike.md](archive/uxp-capability-spike.md).
- Memory: `vfx-person-disintegration-pipeline` — a worked AE↔Premiere VFX example.
