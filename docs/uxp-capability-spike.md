# UXP Capability Spike — can the modern Premiere API unblock what ExtendScript lost?

> **UPDATE (v1.2.79, 2026-06-05):** Answered from the official `@adobe/premierepro` types + UXP
> samples ([github.com/AdobeDocs/uxp-premiere-pro-samples](https://github.com/AdobeDocs/uxp-premiere-pro-samples)),
> then **confirmed live on stable 26.2.2** via the new UXP runtime ([uxp-executor-bridge.md](uxp-executor-bridge.md)).
> Verdict: ✅ **transcript** — `exportToJSON` **VERIFIED LIVE** (14 segments, word-level timing); it is
> **SEQUENCE-level** (MEDIA items throw) and `hasTranscript`/`querySupportedLanguages` are **beta-only**
> (undefined on stable). ✅ **audio clip effects** — `AudioFilterFactory` VERIFIED LIVE; shipped
> `uxp_apply_audio_effect` (v1.2.82), the working replacement for CEP's zombie `apply_audio_effect`.
> ✅ **effects + keyframe** present. 🟡 **caption** — read-only (`getCaptionTrackCount`/`getCaptionTrack`);
> NO creation path in any runtime → not built. ❌ **mask creation / multicam editing / time-remap
> keyframes / track-level fader** — NOT present (stay on AE round-trip / UI).
> The probe below is now superseded by `execute_uxp` (live-probe the real surface directly).


> **Premise:** Adobe didn't just delete the ExtendScript APIs for captions / masks / multicam /
> time-remap / audio mixer on Premiere 26.x by accident — they're rebuilding Premiere scripting on
> **UXP** (the `premierepro` module), the same migration Photoshop/InDesign already did. The lost
> surfaces *may* exist in the UXP object model. This spike finds out, **without guessing method
> names** — it discovers the live API surface and buckets it by the features we lost.
>
> The MCP bridge today is **CEP/ExtendScript** (a separate runtime) — you cannot probe UXP from it.
> So the spike is a tiny standalone UXP panel ([uxp-probe/](../uxp-probe/)) you load once.

## What's in the box
- [uxp-probe/manifest.json](../uxp-probe/manifest.json) — UXP manifest v5, host `premierepro`.
- [uxp-probe/index.html](../uxp-probe/index.html) — one-button panel.
- [uxp-probe/main.js](../uxp-probe/main.js) — defensive API walker: requires `premierepro`, walks the
  module + live project/sequence (depth-bounded), buckets every member name by feature regex
  (caption_transcript, mask_bezier, multicam, time_remap, audio_mixer, tracking_face), writes a JSON
  report + shows a summary.

## How to run (≈10 min, one-time)
1. Install **Adobe UXP Developer Tool (UDT)** (Creative Cloud Desktop → Apps → UXP Developer Tool).
2. In Premiere 26.2.2, enable developer/plugin loading if prompted.
3. UDT → **Add Plugin** → pick [uxp-probe/manifest.json](../uxp-probe/manifest.json).
4. UDT → **Load** next to the plugin → the **UXP Probe** panel opens in Premiere
   (Window > Extensions / UXP if not auto-shown). Open a project with a sequence first.
5. Click **Run probe → write report**. Read the panel summary; the full dump is
   `uxp-probe-report.json` in the plugin data folder (path shown at the bottom of the panel).
6. Send me `uxp-probe-report.json` (or paste it) and I'll turn it into a migration decision.

> If the panel says `premierepro module: FAIL …` → this Premiere build has no UXP scripting API yet
> (or needs a different `minVersion`/host id). That itself is the answer: UXP path not available →
> fall back to [AE round-trip](ae-roundtrip-blocked-vfx.md) + wait. Try lowering `minVersion` in the
> manifest, or check Adobe's "Premiere Pro UXP scripting" availability for your build.

## What we're looking for (decision criteria)
For each 🟡 BLOCKED group, a `✓` bucket with real getter/setter/collection names = **candidate unblock**:

| Bucket | Unblocks (if present) | Map back to MCP tool to (re)build |
|---|---|---|
| `caption_transcript` | caption-track read/edit, transcript | `get_captions`/`add_caption`/`find_in_captions`/`delete_filler_words` (un-revert from v1.2.53) |
| `mask_bezier` | custom bezier mask + path | `add_mask_to_effect` / `set_mask_path` / `set_mask_feather` |
| `multicam` | multicam source / camera / sync | `create_multicam_source` / `set_multicam_camera` / `flatten_multicam` / `sync_clips_by_audio` |
| `time_remap` | speed-ramp keyframes | `enable_time_remapping` / `add_speed_keyframe` / `set_speed_curve` |
| `audio_mixer` | track-level fader / pan / submix / ducking | `set_track_volume` / `set_track_pan` / `apply_auto_ducking` / `route_audio_to_submix` |
| `tracking_face` | face detect / object track | `apply_face_tracking_mask` (else stays AE round-trip) |

## Decision tree after the report
- **Surfaces present in UXP** → plan a **hybrid bridge**: keep the CEP/ExtendScript MCP for everything
  that still works, add a UXP plugin that handles the unblocked surfaces, route those tools to it.
  (Bigger architecture change — scope + estimate once we know the surface.)
- **Partially present** → migrate only the high-value winners (likely caption editing + time-remap),
  leave VFX on the [AE round-trip](ae-roundtrip-blocked-vfx.md).
- **Absent / module not requireable** → UXP not ready for Premiere on this build → strategy stays:
  AE round-trip for VFX, external tools (ffmpeg/Whisper) for media, honest-fail + wait for the rest.

## Cost / risk
- Spike itself: ~10 min to run + read.
- If UXP is viable, a hybrid CEP+UXP bridge is a **real architecture project** (UXP is async,
  class-based, different IPC than the file-bridge). Don't migrate working tools — only the blocked ones.
- The probe is **read-only** (enumerates names, opens no dialogs, edits nothing).

## Related
- [docs/bugs/BLOCKED.md](bugs/BLOCKED.md) — the inventory this spike targets.
- [docs/ae-roundtrip-blocked-vfx.md](ae-roundtrip-blocked-vfx.md) — the other (already-actionable) lever.
