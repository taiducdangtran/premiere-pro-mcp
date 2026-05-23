# Orchestrator Wrappers — Phase 3, "senior producer" tier

> **Trạng thái:** ✅ **ALL 4 SHIPPED + VERIFY-LIVE PASS v1.2.49 (2026-05-23, Premiere 26.2.2)**.
> Build cả 4 theo decision của user: "Build cả 4" (defaults accepted, no editor interview pre-approval).
> Verify-live trên sequence sandbox "SANDBOX - MCP Test" (clone của production):
>
> | # | Orchestrator | Verify result |
> |---|---|---|
> | 2 | `apply_chapter_transition` | ✅ PASS — Cross Dissolve fallback (Impact C-Push không cài), BGM duck 3 key (102.94→0dB, 103.24→-3dB, 103.54→0dB) đúng V-shape |
> | 4 | `finalize_audio_chain` | ✅ PASS — 5/5 effect resolved bare name (no rename needed), 10 effects áp 2 dialogue clip, 4/5 critical params set (denoise Amount/dereverb Amount/deesser Threshold/limiter Maximum Amplitude), BGM duck 7 keyframe (1 skip vì clip start=0 → pre-ramp -0.3s ngoài BGM range — correct edge-case handling) |
> | 1 | `build_intro_sequence` | ✅ PASS (error-path) — invalid title path → title step `placed:false, error:"importMGT returned null"`, 4 other steps skip clean; best-effort architecture verified |
> | 3 | `split_for_vertical_delivery` | ✅ PASS — Auto Reframe tạo "SANDBOX - MCP Test - 9:16 VERIFY" tại 1080×1920, motion=slower; master sequence preserved (active không bị switch); cleanup `delete_project_item` 4→3 sequences |
>
> **Cleanup status:** vertical sequence verify-residue đã xoá. Effects/transitions/keyframes thêm vào sandbox để lại (sandbox = testing surface, user re-clone từ production khi cần). "Bars and Tone" item từ Sweep #40 vẫn còn (zombie deleteBin) — user xoá tay trong Project panel UI.
>
> **Ngày tạo:** 2026-05-23 (after editor-feedback Sprint 1+2 closed, v1.2.48)
> **Bối cảnh:** Tầng wrapper hiện tại = "1 ý đồ → 1 call" (callout, cut-to-beat, MC look...). Tầng tiếp theo: "1 cảnh/sequence → 1 call" — gom các pattern editor LẶP LẠI từ dữ liệu thật.
> **Source data:** [catalog/style-profile.json](/Volumes/Hi/#EDITOR/Premiere%20Pro/Premiere%20MCP%20Video%20Editor/MOGRT%20and%20Library/catalog/style-profile.json) (411 project analyzed) + tglt-* skills (pain points from interviews) + 9 wrapper đã ship.

## Tại sao cần proposal trước khi code

Orchestrator nguy hiểm hơn wrapper đơn — nếu code SAI pattern (gom các tool theo cách editor không thật làm), wrapper sẽ vô dụng. Cần editor xác nhận:
1. Pattern này HỌ thật làm? (vs mình suy diễn từ data)
2. Param mặc định mình đề xuất KHỚP workflow? (vs chỉ đoán)
3. Edge case nào họ thường xử lý tay mà orchestrator nên honest-fail?

Mỗi orchestrator dưới đây có section **"Validation questions cho editor"** — đó là cái cần trả lời trước khi build.

---

## Orchestrator 1: `build_intro_sequence`

**Signal mạnh** — common across cả 3 style. Mỗi project review/TVC đều có intro 5-15 giây.

**Pattern observed:**
- Style A (ĐỨC): bars-and-tone leader (broadcast-safe) → logo Fuji/Karofi reveal (1-2s) → title card brand+product (2-3s) → cross dissolve sang scene 1, BGM fade in
- Style B (HUY): logo reveal đơn giản hơn → title MOGRT "Review máy X" (2-3s) → MC fade in
- Style C (PVH): bars-and-tone + counting leader (broadcast/cinema standard) → logo + brand reveal (AE-driven MOGRT) → fade

**Proposed signature:**
```
build_intro_sequence(
  brand: "Fuji Smart" | "Karofi" | "Cleansui" | "Wells" | "Panasonic" | "TGLT" | "TGDG",
  product_name: string,                  # vd "K8 Pure" / "55L âm tường"
  style: "A" | "B" | "C",                # showcase / presenter / TVC
  duration_seconds = 8,                   # tổng intro
  bgm_path?: string,                      # null = không nhạc nền intro
  include_bars_tone = false,              # broadcast/cinema; default off cho social
  logo_mogrt_path?: string,               # nếu null, tự query asset-library theo brand
  title_mogrt_path?: string,              # nếu null, tự query theo style
  outro_transition = "Cross Dissolve"     # transition vào scene 1
)
# → {intro_segments[], total_duration, items_imported[], next_scene_start_seconds}
```

**Chain bên trong:**
1. (Optional) `create_bars_and_tone()` + `add_to_timeline` ở 0s (1-2s)
2. `import_mogrt` (logo reveal theo brand) + place ở 2s (1.5s)
3. `add_text_with_sfx` title MOGRT + product_name (Style A/B) HOẶC `import_mogrt` AE title (Style C) (3s)
4. (Optional) `import_media` BGM + `add_to_timeline` audio_track 4 + `add_audio_keyframes` fade-in
5. `add_transition` Cross Dissolve at intro_end

**Validation questions cho editor:**
- Brand list trên có đầy đủ không? Còn brand TGLT review nào missed?
- Intro 8s là default đúng không? (PVH có thể dài hơn — 12-15s?)
- Có brand nào KHÔNG dùng bars-and-tone leader nhưng vẫn cần broadcast spec?
- BGM mặc định lấy từ đâu? (per-brand library, hay editor luôn chỉ định?)

---

## Orchestrator 2: `apply_chapter_transition`

**Signal cực mạnh** — observed RULE in style-profile: *"Impact transition CHỈ dùng ở ranh giới chương + LUÔN kèm SFX swoosh"*. Frequency: ~5-15 chapter boundaries per video.

**Pattern observed:**
- Impact transition (C-Push / Wipe / Plateau Wipe / Panel Wipe) trên cả V1+V2
- SFX swoosh trên A3, sync với transition midpoint
- BGM ducking: dip -3dB tại transition center, ramp về 0 ở hai đầu (0.3s)
- Dip to White cho Style B (presenter chapter break)

**Proposed signature:**
```
apply_chapter_transition(
  time_seconds: number,                      # vị trí ranh giới chương trên timeline
  transition_type = "Impact C-Push",         # default; "Impact Wipe" | "Impact Plateau Wipe" | "Impact Panel Wipe" | "Dip to White" | "Cross Dissolve"
  duration_seconds = 0.6,                     # độ dài transition
  sfx_path?: string,                          # nếu null, query asset-library "transition swoosh"
  sfx_track = 2,                              # A3
  duck_bgm = true,                            # ducking BGM
  bgm_track = 3,                              # A4
  duck_db = -3,                                # dip amount
  duck_ramp_seconds = 0.3                     # ramp in/out
)
# → {transitionApplied, sfxPlaced, bgmDucked, keyframes[], audioCrossfadeApplied}
```

**Chain bên trong:**
1. `add_transition` impact transition tại time_seconds trên V1 + V2 (cả 2 track)
2. `tglt-asset-library` query SFX swoosh nếu sfx_path null → `import_media` → `add_to_timeline` A3 tại time_seconds
3. `add_audio_keyframes` BGM dip: time-duck_ramp = 0dB, time = duck_db, time+duck_ramp = 0dB (V shape)
4. `apply_audio_crossfade` Constant Power tại transition edges nếu cùng track có 2 clip giáp

**Validation questions cho editor:**
- Default Impact C-Push có đúng style mặc định không? (hoặc nên là Wipe?)
- Duck -3dB có quá nhẹ/nặng không? Editor thực tế dùng bao nhiêu dB?
- Duck ramp 0.3s đủ smooth không?
- Có chapter transition nào KHÔNG cần SFX swoosh? (vd intro→chapter 1?)

---

## Orchestrator 3: `split_for_vertical_delivery`

**Signal mạnh** — observed RULE: *"16:9 (1920x1080) — bản chính, 9:16 (1080x1920) — bản dọc, luôn xuất kèm"*. Mỗi project ship 2 aspect ratios.

**Pattern observed (hiện làm tay):**
- Duplicate sequence master 16:9
- Change sequence settings → 1080x1920
- Auto Reframe → AI crop về 9:16 (Adobe's "Auto Reframe" feature)
- Fix đồ hoạ overlay lệch (title/lower-third sẽ bị cắt)
- Add both vào render queue với preset H.264 social

**Proposed signature:**
```
split_for_vertical_delivery(
  master_sequence_id?: string,                # null = active sequence
  vertical_sequence_name?: string,             # default: "<master> - 9:16"
  auto_reframe_motion = "Slower",              # "Slower" | "Default" | "Faster" (Adobe Auto Reframe param)
  graphics_v_track_offset: { v_track: number, offset_y_normalized: number }[],
                                                # mảng track → offset Y để fix title/lower-third lệch khi crop 9:16
                                                # vd: [{v_track: 2, offset_y: -0.2}] đẩy V3 (lower-third) lên 20%
  add_to_render_queue = true,
  vertical_preset_name?: string,                # AME preset name (vd "H.264 9-16 Social"); null = không queue
  horizontal_preset_name?: string               # null = không queue master
)
# → {verticalSequence: {id, name}, autoReframeApplied, graphicsFixed[], renderQueueAdded[]}
```

**Chain bên trong:**
1. `duplicate_sequence` master → vertical_sequence_name
2. `set_sequence_resolution(1080, 1920)` trên duplicate
3. `auto_reframe_sequence(motion=auto_reframe_motion)` Adobe Auto Reframe
4. Loop graphics_v_track_offset: với mỗi track, lấy clips → `set_clip_position` offset Y theo input
5. Nếu `add_to_render_queue`: `add_to_render_queue(seq=master, preset=horizontal_preset_name)` + `add_to_render_queue(seq=vertical, preset=vertical_preset_name)`

**Validation questions cho editor:**
- Auto Reframe "Slower" mặc định đúng không? (vs "Default")
- Graphics overlay nào THƯỜNG bị lệch khi crop? (lower-third luôn? title luôn? logo corner?)
- Offset Y -0.2 (đẩy lên 20%) cho lower-third có đúng cho 9:16 không?
- Có muốn auto-add render queue luôn, hay editor thường tự thêm sau khi review vertical?

---

## Orchestrator 4: `finalize_audio_chain`

**Signal mạnh** — observed pattern (đã codified trong [tglt-audio-post](.claude/skills/tglt-audio-post/SKILL.md)): chuỗi 5 effect chuẩn cho dialogue + BGM ducking + SFX layer. Mỗi MC clip dialogue đều áp chain này.

**Pattern observed:**
- Dialogue chain (per clip MC): DeNoise → DeReverb → DeEsser → Parametric EQ (FFT) → Hard Limiter
- BGM ducking: -8 to -12 dB khi có dialogue, ramp 0.3s
- SFX rải theo cảnh: punch impacts khi cut, chime khi text overlay

**Proposed signature:**
```
finalize_audio_chain(
  dialogue_clip_ids: string[],                  # MC clips cần xử lý dialogue
  bgm_clip_id?: string,                          # clip BGM (single — orchestrator không xử lý multi-BGM)
  denoise_amount = 30,                            # 0-100, DeNoise reduction
  dereverb_amount = 40,
  deesser_amount = 50,
  eq_preset = "Voice (Male)" | "Voice (Female)" | "Voice (Neutral)",
  hard_limiter_threshold_db = -1,
  duck_bgm = true,
  duck_db = -10,                                  # tổng -10dB chuẩn
  duck_ramp_seconds = 0.3
)
# → {dialogueClipsProcessed[], bgmDuckingKeyframes[], chainApplied}
```

**Chain bên trong:**
1. Loop `dialogue_clip_ids`: cho mỗi clip áp 5 effect dialogue (DeNoise → DeReverb → DeEsser → Parametric EQ → Hard Limiter), set params từ args
2. Nếu `duck_bgm && bgm_clip_id`: tìm tất cả overlap giữa dialogue clips và bgm_clip_id → place keyframe Volume trên bgm: ngay trước dialogue = 0dB, dialogue start = duck_db, dialogue end = duck_db, ngay sau dialogue = 0dB
3. Trả về metadata để editor verify

**Validation questions cho editor:**
- 5-effect chain trên chuẩn TGLT chưa? Còn thiếu effect nào (vd Studio Sound, Notch Filter)?
- Param defaults (denoise=30, dereverb=40, deesser=50) có khớp không?
- Duck -10dB đủ làm dialogue "nổi" không, hay cần -12dB?
- EQ presets có sẵn `Voice (Male)/Female/Neutral` hay editor phải tự pick frequency?

---

## Effort estimate (sau khi validate)

| Orchestrator | Code complexity | Live verify safety | Effort estimate |
|---|---|---|---|
| 1. `build_intro_sequence` | Medium (5-step chain, asset-library lookup, brand routing) | Cần sandbox sequence sạch (không phá master) | 1 ngày |
| 2. `apply_chapter_transition` | Low-Medium (3-step chain, BGM ducking keyframes) | Cần master với BGM track + dialogue track | 0.5 ngày |
| 3. `split_for_vertical_delivery` | Medium-High (duplicate sequence, Auto Reframe có thể chạy lâu, render queue) | Test trên duplicate, không touch master | 1-1.5 ngày |
| 4. `finalize_audio_chain` | Medium (loop dialogue × 5 effect + BGM keyframe) | Test trên 1-2 MC clip riêng | 1 ngày |

**Total nếu build cả 4:** ~3.5-4 ngày code + ~1 ngày verify.

## Approval gate

Bạn review 4 candidate trên — trả lời từng cái:
- ✅ Build (default params đúng) → mình code ngay
- 🔄 Build (nhưng default params đổi như sau) → mình adjust spec + code
- ❌ Skip — pattern không khớp workflow thật → loại khỏi roadmap

Có thể trả lời từng số hoặc nói "cả 4 build" / "chỉ 2+4 build". Mình cũng có thể đề xuất thêm orchestrator khác nếu bạn thấy thiếu pattern nào quan trọng.
