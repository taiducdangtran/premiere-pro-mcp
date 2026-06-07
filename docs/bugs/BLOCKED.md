# BLOCKED — Bug & API limit KHÔNG fix được (cập nhật 2026-05-23)

> Items đã probe + xác nhận Adobe API gone hoặc signature undiscoverable. KHÔNG fix bằng code-only effort. Cần (a) Adobe SDK reference, (b) Adobe bug-fix release, hoặc (c) rewrite tool với alternative pattern (như Sweep #41 đã làm cho #98).
>
> Khi Adobe release SDK doc mới hoặc fix upstream → item chuyển sang [../plans/ROADMAP.md](../plans/ROADMAP.md).

> ## Cách xử lý (handling strategy) — đọc trước
> Không phải item nào cũng đáng gỡ. Triage 3 nhóm + 2 đòn bẩy chủ động:
> - 🟢 **Use-case đã phủ** (ducking→`finalize_audio_chain`, rect mask→`apply_crop_mask`, color balance→Lumetri, slow-mo→Optical Flow, frame→ffmpeg, caption-cut→`analyze_transcript_gaps`+`batch_ripple_delete`, retouch→`apply_skin_soften`) → **không cần làm gì**.
> - 🟡 **Stuck + có giá trị** (multicam, bezier mask + mask-track, caption editing, speed ramp, face track, eye/teeth) → 2 lever:
>   1. **AE round-trip** (VFX: mask/track/face/FS/eye-teeth) — AE còn đủ API, làm được NGAY. Playbook: [../ae-roundtrip-blocked-vfx.md](../ae-roundtrip-blocked-vfx.md).
>   2. **UXP migration audit** (multicam/caption/time-remap — AE không giúp) — Adobe gỡ ExtendScript vì chuyển sang UXP. SHIPPED: UXP runtime + transcript/audio tools ([../uxp-executor-bridge.md](../uxp-executor-bridge.md)); ma trận: [../CAPABILITIES.md](../CAPABILITIES.md).
> - **🔴 UXP VERDICT:** UXP chỉ gỡ được **transcript-read** + **audio-clip-fx** (đã ship); mọi dead-end còn lại (multicam, mask/bezier, caption-create, time-remap, track-fader, face/scene, freq-sep, transcript-import) blocked ở **CẢ CEP lẫn UXP**. **Ma trận canonical: [../CAPABILITIES.md](../CAPABILITIES.md).** Đừng respike — re-probe `execute_uxp` khi host update.
> - ⚪ **Low value kể cả gỡ** (frequency separation, counting leader, roll/slip/slide #39) → bỏ.
> - **Policy mặc định:** honest-fail wrapper + workaround + document. Không bao giờ fake success.

---

## Confirmed upstream-zombie / API gone

### Menu-command automation (`execute_menu_item` / `apply_effect_preset`) — GONE, verified spike 2026-06-07 (v1.2.97, host 26.2.2)
- **Spike (WS-3a):** probed whether the ayushozha `execute_menu_item` / `apply_effect_preset` path (rides `app.executeCommand` / `qe.executeCommand` / `qe.executeMenuCommand`) works on 26.2.2. **Verdict: DEAD — no menu-command surface at all.**
- **Probed live:** `app.executeCommand` = **undefined**; `app.enableQE()` ok; `qe` global exists but `qe.executeCommand` / `qe.executeMenuCommand` = **undefined**, `qe.app` = **undefined**. Full enumeration of `qe` members: `{audioChannelMapping, codeProfiler, config, ea, language, location, name, platform, project, source, tqm, version}` — **zero** command/menu/exec functions.
- **Implication:** anything that depends on firing a Premiere menu item by name/ID (incl. `apply_effect_preset` via `qeClip.addEffectPreset`, and `assemble_from_edl` which the audit already refuted) has no automation entry point. **Do NOT build `execute_menu_item`.**
- **Resolution path:** needs Adobe to expose a command/menu API (CEP or UXP). Re-probe on host update. Use the dedicated typed tools (apply_effect, add_transition, etc.) instead of generic menu firing.

### ✅ RESOLVED v1.2.100 — ffmpeg subtitle BURN-IN needs libass → worked around (PNG-overlay), 2026-06-07
- **Was:** WS-5 `batch_autosub_export` planned a transcribe → SRT → **burn-in** pipeline. The libass burn step (`-vf subtitles=`/`ass`/`drawtext`) requires an ffmpeg built with **libass** (+ libfreetype). The dev machine's homebrew **ffmpeg 8.0.1** has NONE of those filters (`ffmpeg -filters | grep subtitles` = empty; `-buildconf` has no libass/libfreetype) → the libass path can't run/verify here. Not Adobe, not a code bug — purely the local ffmpeg build.
- **Resolution (v1.2.100):** did NOT install a libass ffmpeg (would replace the system ffmpeg every other sidecar engine depends on; and modern homebrew dropped `--with-libass` anyway). Instead **side-stepped libass**: render each cue to a transparent PNG with **Pillow** (Vietnamese-capable via Arial system TTF) and composite with ffmpeg `overlay` (which IS present), time-gated per cue via `enable='between(t,s,e)'`. Engine [subtitle_burn.py](../../sidecar/engines/subtitle_burn.py), tool `batch_autosub_export`, live-verified e2e. The local ffmpeg still lacks libass ([[ffmpeg-libass-absent]]) — but burn-in no longer needs it.

### UXP `ppro.Transcript` IMPORT zombie — verified Premiere 26.2.2 spike 2026-06-05 (v1.2.81)
- **Runtime:** UXP (`require("premierepro")`) via the UXP Executor panel — NOT ExtendScript. The modern UXP transcript **read** path WORKS (see below); only **import** is zombie.
- **What works (✅ shipped):** `ppro.Transcript.exportToJSON(seqClipProjectItem)` — verified live: active sequence → 6877 bytes, **14 segments**, word-level timing/confidence/eos. Transcript is **SEQUENCE-level** (cast `ClipProjectItem` of contentType SEQUENCE; MEDIA items throw `"Illegal Parameter type"`). `hasTranscript` / `querySupportedLanguages` are **beta-only** (undefined on stable 26.2.2). Tools: [`uxp_export_transcript`](../../src/tools/uxp.ts) / `uxp_has_transcript`.
- **What's zombie (❌ `uxp_import_transcript`, gated behind `confirm_experimental`):** `ppro.Transcript.importFromJSON(json)` returns a valid `[object TextSegments]` handle (no throw, for both a 2-seg subset and a full 14-seg export), and `createImportTextSegmentsAction(segments, item)` inside `project.executeTransaction` returns `imported:true` — **but no usable transcript results**:
  - On a **MEDIA** clip (throwaway imported `.mp4` with audio): export still throws `"Illegal Parameter type"` after import (no transcript created).
  - On a **SEQUENCE** (SANDBOX duplicate that had 14 segs): export throws `"Illegal Parameter type"` after import (existing transcript CORRUPTED/cleared).
- **Ruled out:** format (export JSON matches Adobe's `transcript_format_spec.json` field-for-field — Segment/Word/Speaker, `additionalProperties:false`); target type (tested both media + sequence); code (mirrors Adobe's own `premiere-api` sample exactly).
- **Pattern:** API present, returns success, no effect (media) / destructive (sequence) — same as `createCaptionTrack` (B0-5) and `exportFramePNG` (#100).
- **Safety:** verified on throwaway items only (SANDBOX duplicate sequence + a throwaway imported clip), both deleted; the real edit's transcript stayed intact (14 segs) throughout. Tool refuses to run without `confirm_experimental:true`.
- **Resolution path:** needs Adobe to fix UXP transcript import OR a different action sequence (none found). Workaround: generate transcripts in Premiere UI (Window > Text > Transcript); for translated/edited transcripts there is no MCP write path yet.
- **Reference:** spike 2026-06-05 via `execute_uxp`; [docs/uxp-executor-bridge.md](../uxp-executor-bridge.md), [uxp-api-surface memory].


### B4-3 `apply_face_tracking_mask` — no scriptable face detection or mask tracking (Premiere 26.2.2 spike 2026-06-04)
- **Premiere version probed:** `app.version` = `"26.2.2"`.
- **Probe output:**
  - Face detection DOM: `app.detectFaces` / `app.faceDetection` / `seq.detectFaces` / `seq.autoReframe` → ALL `undefined`. No scriptable face detection.
  - Effect surface: the full 134-effect list ([`list_available_effects`](../../src/tools/effects.ts)) has NO face/tracking effect — only `Mask`, `Mask2`, `Track Matte Key`, `Auto Reframe`, `Auto Align`. No Mocha, no "Face Tracker", no "Object/Mask Tracking".
  - ⚠️ `qe.project.getVideoEffectByName(name)` returns a **truthy stub for ANY string** (verified with a fake name) — NOT a valid existence check; ignore "found" from it.
  - Mask tracking is UI-only (mask DOM suite gone — see "Mask API gone" below, B0-2).
- **Why blocked:** needs (a) face detection → no API, AND (b) mask-track-to-face → UI-only. Both legs unavailable on 26.2.2.
- **Workaround:** Premiere UI (Effect Controls mask → Track) or AE (mocha/face tracking) round-trip. No MCP path.
- **Reference:** spike 2026-06-04 (B4-3).

### B4-4 `apply_frequency_separation` — no per-pixel Subtract / Apply-Image primitive (Premiere 26.2.2 spike 2026-06-04)
- **Premiere version probed:** `app.version` = `"26.2.2"`.
- **Probe output:** `qe.project.getVideoEffectByName(name).name` (the valid existence check — bogus names resolve to `.name === ""`, verified this spike) returned EMPTY for every subtract-capable effect classic frequency separation needs:
  - ❌ `Calculations`, ❌ `Arithmetic`, ❌ `Compound Arithmetic`, ❌ `Set Matte`, ❌ `Channel Mixer`, ❌ `Blend` — all `.name === ""` (not available).
  - Full 134-effect scan for `/calc|arithm|subtract|differ|channel|blend|matte|invert|compound/i` returned only: `Extract, Levels, Turbulent Displace, Track Matte Key, Invert, Channel Blur, Channel Mix, Compound Blur`. No effect performs a per-pixel `(original − blurred)` subtract or Photoshop-style "Apply Image".
- **Why blocked:** true frequency separation = high-freq layer `(original − blur + 0.5)` over a low-freq (blurred) layer with Linear Light blend. The `(a − b)` subtract + `×2/+128` offset step requires Calculations/Arithmetic (gone) OR a blend-mode reconstruction that needs to *group* two source layers (original + inverted-blur@50%) and Linear-Light that group over the low layer — Premiere blend modes compose strictly bottom-up with no grouping, so it is impossible without `nest_clips` precompose gymnastics (2 nests + per-resolution/speed fragility) for marginal gain on MOVING video.
- **Assessment:** archive already rated B4-4 `LOW VALUE` / overkill for moving footage; the host probe now adds a hard technical blocker (subtract primitive removed — same Adobe-API-removal pattern as B0/B4-3). A blend+blur "FS" would just duplicate the already-shipped `apply_skin_soften` (B4-5) with no real texture-preservation benefit.
- **Workaround:** `apply_skin_soften` (B4-5, v1.2.67) covers the practical retouch need (dup → Gaussian Blur → opacity blend; texture preserved via opacity). For true photo-grade FS use Photoshop / AE. If nesting-based FS is ever genuinely required, build via `nest_clips` (accepted as fragile/low-value).
- **Reference:** spike 2026-06-04 (B4-4), effect-list scan via `execute_extendscript`.

### #96 `add_universal_counting_leader`
- **Probe status:** `qe.project.newUniversalCountingLeader` exists (length=0, variadic) nhưng mọi signature combo probed (0-arg, 1-3 ints, 4-5 ints, string + ints, path + bool) trả `"Not Enough Parameters"` hoặc `"Illegal Parameter type"`.
- **Sweep:** #40 (v1.2.48).
- **Resolution path:** cần Adobe ExtendScript SDK reference cho Premiere 26.x.
- **Workaround:** Wrapper honest-fail với hint. Editor dùng Premiere UI: File → New → Universal Counting Leader.
- **Reference:** [archive/bug.md](archive/bug.md) sweep #40.

### Mask API (addMask / addBezierMask / setMaskPath) gone — verified Premiere 26.2.2 spike 2026-05-23
- **Premiere version probed:** `app.version` returned `"26.2.2"`.
- **History:** Documented từ v1.1.x trong [`apply_crop_mask` description](../../src/tools/effects.ts#L2118): "Premiere 25.4 ExtendScript has no real mask API (no addMask/addBezierMask)". Spike 2026-05-23 re-confirm 26.2.2 KHÔNG restore.
- **Probe output:** `comp.addMask` / `addMaskShape` / `addProperty` (for mask) / `maskExpansion` — undefined trên cả Motion, Opacity, và VFX components. No way to add a custom shape/bezier mask to an effect.
- **Tools không khả thi:**
  - ❌ `add_mask_to_effect` (custom shape)
  - ❌ `set_mask_path` (bezier handles)
  - ❌ `set_mask_feather` (per-mask, không phải whole-effect)
  - ❌ `set_mask_expansion`
  - ❌ `enable_mask_tracking` (background analysis UI-only)
- **Workaround đã có:** [`apply_crop_mask`](../../src/tools/effects.ts#L2116) (rectangular mask via Crop) + [`apply_edge_feather`](../../src/tools/effects.ts#L8832). Track Matte Key effect resolvable qua `qe.project.getVideoEffectByName("Track Matte Key")` — ergonomic wrapper `apply_track_matte_key` còn actionable.
- **Reference:** Spike output 2026-05-23.

### Frame export to file gone (`exportFramePNG/JPEG`) — already #100
- **Re-verified 2026-05-23:** DOM `seq.exportFramePNG` / `exportFrameJPEG` / `exportFrame` đều undefined. `qeSeq.exportFramePNG` resolved như function nhưng bug #100 confirm zombie (return true, no file).
- **Impact on B0-3 Chroma Key:** `pick_key_color_at_frame` không khả thi qua ExtendScript pure. Cross-process workaround (spawn ffmpeg + Node-side pixel read) khả thi nhưng phức tạp; defer.

### Audio Mixer + Essential Sound API gone — verified Premiere 26.2.2 spike 2026-05-23
- **Premiere version probed:** `app.version` returned `"26.2.2"`.
- **Probe output:**
  - **Track-level mixer:** `track.setVolume` / `setPan` / `setSolo` / `setSendVolume` / `setOutput` / `routeTo` / `insertEffect` → ALL undefined (cả DOM lẫn QE). CHỈ `track.setMute` exists (đã có ở [`mute_track`](../../src/tools/audio.ts)).
  - **Essential Sound clip role:** `clip.setEssentialSoundType` / `setESType` / `essentialSoundRole` / `getEssentialSoundType` → undefined.
  - **Loudness/ducking:** `clip.autoDuck` / `normalize` / `matchLoudness` / `autoMatchLoudness` → undefined. Sequence-level `seq.applyAutoDuck` / `normalizeAudio` / `audioMixer` → undefined.
  - **Submix routing:** `app.project.audioMixer` / `audioChannelMappings` / `qeSeq.audioMixer` → undefined.
- **Tools không khả thi:**
  - ❌ `set_track_volume` / `set_track_pan` — track-level fader API gone
  - ❌ `apply_auto_ducking` — không có Essential Sound auto-duck
  - ❌ `tag_audio_clip_role` — không có role tag API
  - ❌ `normalize_loudness` — không có LUFS normalize API
  - ❌ `route_audio_to_submix` — không có submix routing
- **Workaround đã có sẵn:** auto-ducking use case ĐÃ COVER bởi [`finalize_audio_chain`](../../src/tools/audio.ts) (v1.2.49) — dùng CLIP-level Volume keyframe (V-shape duck per dialogue clip). Clip-level audio API (`set_clip_volume`, Volume keyframes via `add_keyframe`) vẫn fully functional. **Chỉ TRACK-level mixer (toàn track) là gone.**
- **Resolution path:** cần Adobe restore track-level audio mixer API hoặc expose Essential Sound qua ExtendScript.
- **Reference:** Spike output 2026-05-23, commit pending.

### ExtendScript user-interaction subsystem gone — verified Premiere 26.2.2 spike 2026-05-24

- **Premiere version probed:** `app.version` returned `"26.2.2"`.
- **Probe output (live ExtendScript on host):**
  - `app.userInteractionLevel` → `undefined`
  - `UserInteractionLevel` enum → `undefined` (`ReferenceError: UserInteractionLevel is undefined` on read)
  - `app.executeMenuCommand` → undefined (was the fallback dismiss path)
  - `app.sendKey` / `app.showAlertPanel` / `app.setSilent` → all undefined
  - Recursive scan of `app`, `app.project`, `qe` for keys matching `/interact|silent|suppress|dialog|modal|prompt|alert/i` → ZERO match
- **Impact:** Adobe removed the entire ExtendScript interaction-level subsystem on 26.x. Once a modal dialog (Save Before Closing, Save Workspace Changes, Replace Media confirmation, Color Picker, Missing Font, source/timeline mismatch, etc.) opens, there is **NO programmatic dismiss path** — the bridge engine suspends until the user manually clicks in Premiere. Same suspend semantics as 25.4 (see [archive/notebug.md](archive/notebug.md) §"HYPOTHESIS CONFIRMED 2026-05-11"), but the suppression workaround that worked on 25.4 (`app.userInteractionLevel = NEVER_INTERACT`) is no longer available.
- **Per-call suppress flags STILL work** (these are function parameters, not the global subsystem):
  - `app.project.importFiles(paths, suppressUI=true, ...)` — second arg
  - `seq.exportAsFinalCutProXML(path, suppressUI=true)` — second arg
  - `project.closeDocument(saveDirty=0, promptIfDirty=0)` — second arg explicitly suppresses prompt
- **Tools impacted (no longer protected by `__withDialogsSuppressed` helper — helper falls through to no-op):**
  - `close_project(save_first=false)` with unsaved changes — relies on `closeDocument(0, 0)` 2nd-arg suppress; helper is belt+suspenders that no longer suspends.
  - `set_workspace` when current workspace has unsaved layout changes — Save Workspace prompt now CAN block.
  - `replace_clip` Replace Media confirmation — may block on 26.2.2 if dialog still raised.
  - `four_point_edit` source/timeline mismatch confirmation — may block.
- **Resolution path:** cần Adobe restore ExtendScript interaction-level API (or expose UXP equivalent). No code-only fix possible.
- **Workaround for users:** if bridge appears hung (timeout 30s on a tool call) → switch to Premiere window, look for an open dialog, dismiss it manually. Bridge IPC stays alive; tool will resume. See OPEN bug #143 for the code-side mitigation (warn-on-no-op).
- **Reference:** verify-live 2026-05-24 (session post-v1.2.55). Related: [#143 in OPEN.md](OPEN.md), helper at [src/bridge/script-builder.ts:444](../../src/bridge/script-builder.ts#L444).

### Obsolete effects zombie (Channel Mixer / Color Balance HLS / Color Balance RGB) — verified Premiere 26.2.2 probe 2026-05-24

- **Premiere version probed:** `app.version` = `"26.2.2"`.
- **Background:** Adobe xóa Obsolete Effects folder khỏi render engine từ Premiere v24.6. Adobe Community confirm tại [helpx.adobe.com/premiere/…/effects-and-transitions-removed](https://helpx.adobe.com/premiere/desktop/add-video-effects/commonly-used-effects/effects-and-transitions-removed-from-adobe-premiere.html).
- **Probe output (2026-05-24):**
  - `qe.project.getVideoEffectByName("Channel Mixer")` → trả object (non-null) — **nhưng zombie**
  - `qe.project.getVideoEffectByName("Color Balance (HLS)")` → trả object — **nhưng zombie**
  - `qe.project.getVideoEffectByName("Color Balance (RGB)")` → trả object — **nhưng zombie**
  - `fx.matchName` / `fx.displayName` → cả ba đều `undefined` (dấu hiệu stub)
  - `qeClip.addVideoEffect(fx)` → `numComponents` trước = sau (không thêm được component nào)
- **Kết luận:** QE lookup trả stub object nhưng không apply được — **pattern zombie** giống `seq.exportFramePNG` (bug #100) và `seq.captionTracks` (B0-5). Effects này không khả thi trên 26.2.2.
- **Tools không khả thi:**
  - ❌ `apply_channel_mixer` — Channel Mixer zombie
  - ❌ `apply_color_balance_hls` — Color Balance (HLS) zombie
  - ❌ `apply_color_balance_rgb` — Color Balance (RGB) zombie
- **Effects vẫn còn trong Obsolete folder (apply được):** Circle → `apply_circle`; Clip Name → `apply_clip_name_burn_in` (đã verify qua existing tools).
- **Workaround đã có sẵn:**
  - Channel Mixer → `apply_proc_amp` (Hue control) hoặc Lumetri Color Wheels
  - Color Balance (HLS) → Lumetri Hue vs Hue curve qua `color_correct`
  - Color Balance (RGB) → Lumetri Color Wheels / `color_correct`
- **Reference:** Probe session 2026-05-24, xem B6 trong [archive/backlog-bench-pre-roadmap.md](../plans/archive/backlog-bench-pre-roadmap.md).

### Multicam editing API gone — verified Premiere 26.2.2 spike 2026-05-23
- **Premiere version probed:** `app.version` returned `"26.2.2"` (host hiện tại của user, không phải 25.4). Regression này theo log codebase có từ 25.4 (xem [archive/notebug.md](archive/notebug.md)) — spike 2026-05-23 confirm 26.2.2 KHÔNG restore.
- **Probe output:** Adobe đã gỡ TOÀN BỘ multicam ExtendScript API:
  - DOM: `app.project.createNewMulticamSource` / `newMulticamSource` / `createMulticam` / `multicamCreate` / `syncClipsByAudio` / `syncByAudio` / `autoSyncClips` → ALL undefined
  - QE: same names → ALL undefined; scan 11 candidate names (`createNewMulticam`, `mergeClipsByAudio`, `alignByAudio`, etc.) → ZERO match
  - Clip-level: `clip.multicamCamera` / `setMulticamCamera` / `flatten` / `isMulticam` → ALL undefined
  - QE clip-level: `qeClip.setMulticamCamera` / `flattenMulticam` → ALL undefined
  - Root item: `rootItem.createMulticamClip` / `newMulticamClip` → undefined
  - UI command fallback: `app.executeCommand` + `app.findMenuCommandId` → undefined trên 26.2.2 (đã document từ Phase 3.1)
- **Tools không khả thi:**
  - ❌ `create_multicam_source` — không có API tạo multicam source sequence
  - ❌ `set_multicam_camera` — không có API đổi active camera
  - ❌ `flatten_multicam` — không có API flatten
  - ❌ `sync_clips_by_audio` — không có API audio sync
- **Resolution path:** cần Adobe restore multicam API hoặc expose qua menu command. Hiện tại workflow multicam phải làm 100% trong Premiere UI.
- **Reference:** Spike output 2026-05-23, commit pending.

### Caption track collection API gone — verified Premiere 26.2.2 verify-live 2026-05-23 (post v1.2.52)
- **Premiere version probed:** `app.version` returned `"26.2.2"`. Discovered during verify-live gate cho v1.2.52 caption orchestrators — turns out the underlying framework (existing trong [src/tools/captions.ts](../../src/tools/captions.ts) từ v1.x) cũng gone trên 26.2.2.
- **Probe output:**
  - `seq.captionTracks` → `typeof "undefined"` (collection completely removed from sequence DOM)
  - `seq.numCaptionTracks` / `seq.getCaptionTracks` / `qeSeq.numCaptionTracks` → ALL undefined
  - `seq.createCaptionTrack` → `typeof "function"` BUT ZOMBIE: returns truthy, `captionTracksBefore===0 && captionTracksAfter===0` (no track materializes anywhere reachable)
  - Sequence-level enumerable collections shrunk to ONLY 4: `audioTracks`, `markers`, `projectItem`, `videoTracks`
  - `app.executeCommand` undefined → no UI command fallback
  - `app.project` / `app` level scanned for "caption" — ZERO keys
- **Live test reproduction (2026-05-23):** Created `/tmp/v1252-verify-captions.srt` with 8 captions (incl. "ơ", "ừm", "uh" filler + "Karofi" keyword) → `import_media` OK → `create_caption_track` returned `{created:true, captionTracksBefore:0, captionTracksAfter:0}` (silent zombie) → `find_in_captions(0, "Karofi")` returned `"No caption tracks in this sequence"` (guard short-circuits because `seq.captionTracks` is undefined).
- **Tools không khả thi trên 26.2.2:**
  - ❌ `find_in_captions` — REVERTED v1.2.53 (depends on `seq.captionTracks[i]`)
  - ❌ `delete_caption_range` — REVERTED v1.2.53
  - ❌ `delete_filler_words` — REVERTED v1.2.53
  - ⚠️ `create_caption_track` — wrapper kept but surfaces `zombieDetected:true` + `apiAvailable:false` + warning
  - ⚠️ `get_caption_tracks` — returns `note: "Caption tracks API not available in this Premiere Pro version."`
  - ⚠️ `get_captions` / `add_caption` / `update_caption` / `remove_caption` — wrappers kept, all gated by honest-fail guard when `seq.captionTracks === undefined`
  - ⚠️ `transcribe_sequence` — `seq.transcribe` already documented missing trên 25.4 (Bug #64)
  - 🟢 `import_captions` / `export_captions` — may still work (use `seq.importCaptionFile` / `seq.exportCaptionFile` directly, not the collection). Not re-verified — kept as-is.
- **Resolution path:** cần Adobe restore `seq.captionTracks` collection HOẶC expose alt-API. Until then, all caption editing workflow phải làm 100% trong Premiere UI (Window > Text > Transcript / Captions panel).
- **Cross-version note:** Bug #44 trong [src/tools/captions.ts:137](../../src/tools/captions.ts#L137) đã từng document "25.4 (Bug #44): seq.captionTracks may be undefined when sequence has no caption track" — that's the SAME pattern, just confirmed deeper on 26.2.2: collection is ALWAYS undefined regardless of caption tracks existing. Framework may still work on Premiere 25.4 (untested in this verify gate — user chose to stay on 26.2.2).
- **UXP cross-runtime note (v1.2.82, 2026-06-05):** the modern UXP API does NOT rescue caption editing. `ppro` Sequence exposes ONLY `getCaptionTrackCount()` + `getCaptionTrack(i)` (READ); there is NO caption-track creation API anywhere in UXP (scanned Sequence prototype + `ppro` top-level — only `CaptionTrack` read type + `Transcript`). CEP `createCaptionTrack` is a zombie, and `import_captions` imports the .srt as a media item (not into a caption track). So a caption track cannot be created via ANY MCP path on 26.2.2 → no caption tools were built (a reader would be permanently empty/unverifiable). `CaptionTrack` itself (if a track existed) offers name/index/mute/getTrackItems. Build caption READ tools only if/when Adobe restores a creation path or the user makes captions in the UI.
- **Reference:** Verify-live output 2026-05-23 (v1.2.52 → v1.2.53 revert); UXP probe 2026-06-05 (v1.2.82); [archive/bug.md](archive/bug.md) Bug #44 / #45.

### Time Remapping keyframe API gone — verified Premiere 26.2.2 spike 2026-05-23
- **Premiere version probed:** `app.version` returned `"26.2.2"` (host hiện tại, không phải 25.4). Regression có từ 25.4 (warning ở [src/tools/timeline.ts:1167](../../src/tools/timeline.ts#L1167)) — spike 2026-05-23 confirm 26.2.2 KHÔNG restore.
- **Probe output:** Adobe đã gỡ Time Remap component khỏi clip components list (chỉ Motion + Opacity intrinsic còn lại). DOM `clip.timeRemapEnabled` / `clip.enableTimeRemap` / `clip.timeRemap` đều undefined. QE `qeClip.enableTimeRemap` / `qeClip.setTimeRemap` đều undefined. `qe.project.getVideoEffectByName("Time Remapping")` resolve được nhưng đó chỉ là effect lookup, không phải toggle time-remap mode.
- **Tools không khả thi:**
  - ❌ `enable_time_remapping` — không có API toggle
  - ❌ `add_speed_keyframe` — Time Remap component không tồn tại như keyframeable property
  - ❌ `set_speed_keyframe_interpolation` — không có keyframes
  - ❌ `set_speed_curve` (bezier handles) — không có keyframes
- **Resolution path:** cần Adobe restore time-remap keyframe API HOẶC expose alternative.
- **Workaround tested working:** flat speed change qua [`speed_change`](../../src/tools/timeline.ts#L1120) (uses `qeClip.setSpeed`); slow-mo interpolation qua [`set_clip_time_interpolation`](../../src/tools/timeline.ts#L1163) Optical Flow; reverse qua [`reverse_clip`](../../src/tools/timeline.ts#L1140) (uses `qeClip.setReverse`). Speed RAMP (time-varying speed) không có ExtendScript path — editor phải dùng Premiere UI (right-click clip → Speed/Duration → Time Remapping).
- **Reference:** Spike output 2026-05-23 (commit pending); existing warning ở [src/tools/timeline.ts:1167](../../src/tools/timeline.ts#L1167).

### #100 `freeze_frame`
- **Probe status:** `qeSeq.exportFramePNG/JPEG/TIFF` exist QE side, return `true` với `(timecode, path)` args. **BUT NO FILE WRITTEN** — Adobe gutted implementation, kept API surface back-compat. Verified `/tmp`, system temp folder, 3s sleep wait — file không bao giờ xuất hiện.
- **Sweep:** #40 confirmed (v1.2.48).
- **Resolution path:** không có code-side fix. Adobe phải restore implementation hoặc expose alternative API.
- **Workaround:** wrapper honest-fail với UI tip (drag clip vào export queue + render single frame).
- **Reference:** [archive/bug.md](archive/bug.md) sweep #40.

---

## Disabled tools — data-corruption regression (Bug #39 family)

3 tool DISABLED hoàn toàn trong code vì QE API có unit-conversion bug làm clip displaced ~69,600s khi gọi với 0.5s offset. Sweep test gây data loss thật → không enable cho đến khi correct signature được verify trên Premiere build cleaner.

| Tool | File | Status | Workaround UI |
|---|---|---|---|
| `roll_edit` | [src/tools/advanced.ts:49](../../src/tools/advanced.ts#L49) | ⚠️ DISABLED | Keyboard `N` (Rolling Edit tool) |
| `slide_edit` | [src/tools/advanced.ts:69](../../src/tools/advanced.ts#L69) | ⚠️ DISABLED | Keyboard `U` (Slide tool) |
| `slip_edit` | [src/tools/advanced.ts:88](../../src/tools/advanced.ts#L88) | ⚠️ DISABLED | Keyboard `Y` (Slip tool) |

**Resolution path:** controlled test environment để probe correct ticks/seconds signature without risking production data. Yêu cầu sandbox sequence + automated revert hook. Defer cho đến khi có Adobe doc.

**Reference:** [archive/notebug.md](archive/notebug.md) Bug #39.

---

## Other API limitations (workaround in place, no further action needed)

Các API Premiere đã rút hoặc thay đổi behavior — workaround đã ship trong tool wrapper. KHÔNG cần fix thêm.

| Limitation | Pattern wrapper áp dụng | Reference |
|---|---|---|
| Title Designer API removed (25.4+) | MOGRT-based text (importMGT + setValue) thay vì code keyframe | [../plans/archive/editor-feedback-2026-05.md](../plans/archive/editor-feedback-2026-05.md) §#3 pivot |
| HSL Secondary key-range picker không expose ES | Lumetri Creative + Tint Balance only; editor phải pick hue range manual UI | [../plans/archive/editor-feedback-2026-05.md](../plans/archive/editor-feedback-2026-05.md) §#1 limitation |
| `qeClip.moveToTrack` broken (26.2.2) | ✅ RESOLVED v1.2.51 (Sweep #41) — snapshot+remove+insertClip alternative impl | [RESOLVED.md](RESOLVED.md) #98 |
| `item.deleteBin()` zombie cho non-bin items | ✅ RESOLVED v1.2.50 — per-path read-back + moveBin cascade | [RESOLVED.md](RESOLVED.md) #142 |
| `clear_sequence_in_out` ticks-string bug | ✅ RESOLVED v1.1.5 (Phase 4 batch 5 latent fix) — pass `seq.zeroPoint.ticks` thay vì string | CHANGELOG v1.1.5 |
| `clip.inPoint` / `clip.outPoint` read-only on assignment (25.4+) | Dùng `setInPoint(ticks, mediaType)` / `setOutPoint` method thay vì assign | sweep #15 |
| `clip.setDisabled` undefined on some 25.x builds | Probe: DOM property assignment → `setDisabled` fn → QE fallback | sweep #18 |
| `app.executeCommand`, `findMenuCommandId` undefined (25.4+) | "Replace With After Effects Composition" UI command không probe được | [../plans/archive/plan.md](../plans/archive/plan.md) §Phase 3.1 |
| Dynamic Link AE — `replaceWithAEComp` / `createReplacementComp` gone | Chỉ `app.project.importAEComps` còn — wrapper `import_ae_comps` đã có | [../plans/archive/plan.md](../plans/archive/plan.md) §Phase 3.1 |
| Pan/Surround track API missing | Phase 3.6 `set_track_surround_pan` NOT FEASIBLE — track không expose pan | [../plans/archive/plan.md](../plans/archive/plan.md) §Phase 3.6 |
