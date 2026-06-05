# UXP Capability Map — what the modern Premiere API unblocked (spike outcome)

> **Status: spike COMPLETE (2026-06-05).** Premise was: Adobe deleted ExtendScript
> surfaces (captions/transcript, masks, multicam, time-remap, audio mixer) on Premiere 26.x
> because it is migrating scripting to **UXP** (the `premierepro` module) — so the lost
> surfaces *may* live in the UXP object model. They partly do. This was answered from the
> official `@adobe/premierepro` TypeScript types + the [UXP samples](https://github.com/AdobeDocs/uxp-premiere-pro-samples),
> then **confirmed live on stable 26.2.2** via the shipped UXP runtime — see
> [uxp-executor-bridge.md](uxp-executor-bridge.md). The original read-only discovery probe
> (`uxp-probe/`) has been **removed**: `execute_uxp` live-probes the real surface directly,
> which is how every verdict below was reached.

## Verdict (BLOCKED → UXP)

| Lost surface | UXP status on stable 26.2.2 | Outcome |
|---|---|---|
| **transcript** | ✅ `ppro.Transcript.exportToJSON` VERIFIED LIVE (14 segments, word-level timing). SEQUENCE-level (MEDIA items throw `Illegal Parameter type`). `hasTranscript` / `querySupportedLanguages` are **beta-only** (undefined on stable). | Shipped `uxp_export_transcript` / `uxp_has_transcript` (read). Import is **zombie** → `uxp_import_transcript` gated. See [bugs/BLOCKED.md](bugs/BLOCKED.md). |
| **audio clip effects** | ✅ `AudioFilterFactory.createComponentByDisplayName` + component-chain insert VERIFIED LIVE (component count +1). CEP's `apply_audio_effect` (QE) is a **zombie** (no-op). | Shipped `uxp_apply_audio_effect` / `uxp_list_audio_effects` (v1.2.82). |
| **effects + keyframe** | ✅ present (`VideoFilterFactory`, `ComponentParam` keyframes). | Not built — CEP effect/keyframe tools mostly still work; build only if a specific one zombies. |
| **caption track-level** | 🟡 read-only (`getCaptionTrackCount` / `getCaptionTrack`); **no creation API** in any runtime (CEP `createCaptionTrack` zombie, `import_captions` imports-as-media). | **Not built** — a reader would be permanently empty/unverifiable. See [bugs/BLOCKED.md](bugs/BLOCKED.md). |
| **mask creation / bezier** | ❌ only `ObjectMaskUtils.hasObjectMask` (boolean). | Stays AE round-trip ([ae-roundtrip-blocked-vfx.md](ae-roundtrip-blocked-vfx.md)). |
| **multicam editing** | ❌ only `isMulticamClip()` (read). | UI-only. |
| **time-remap keyframes** | ❌ only `getSpeed()` (read). | Flat speed via CEP `speed_change`; ramps UI-only. |
| **track-level fader (vol/pan)** | ❌ `AudioTrack` only `setMute`. | UI-only. |
| **face tracking** | ❌ no surface. | AE round-trip. |

## Architecture outcome

A **hybrid bridge** shipped — the CEP/ExtendScript MCP for everything that still works, **plus** a
UXP runtime ([uxp-executor-bridge.md](uxp-executor-bridge.md)) that handles the UXP-only surfaces.
It reuses the CEP file-bridge transport (separate temp dir), so the Node side was nearly unchanged;
the new piece is one UXP panel + an async/transactional script wrapper. Working CEP tools were **not**
migrated — only the blocked-but-now-possible surfaces (transcript read, audio FX) were added.

## Lesson

Code/type existence ≠ working API. Several surfaces are present but **zombie** on 26.2.2 (transcript
import, CEP audio `addAudioEffect`, caption `createCaptionTrack`) — they return success and do nothing
(or corrupt). Every UXP tool here was **live-probed via `execute_uxp` and SANDBOX-verified** before
shipping. Use `execute_uxp` to re-probe the stable surface whenever the host updates (the bundled
`@adobe/premierepro` types are beta-channel and drift from stable).

## Related
- [uxp-executor-bridge.md](uxp-executor-bridge.md) — the UXP runtime: how to load it + verify steps.
- [bugs/BLOCKED.md](bugs/BLOCKED.md) — the inventory this targeted + the confirmed zombies.
- [ae-roundtrip-blocked-vfx.md](ae-roundtrip-blocked-vfx.md) — the other unblock lever (VFX via After Effects).
