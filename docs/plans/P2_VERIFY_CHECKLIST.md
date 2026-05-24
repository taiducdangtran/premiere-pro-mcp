# P2 verify-live checklist

Drafted 2026-05-24 after v1.2.55 ship. 6 gate cần host session (Premiere 26.2.2, MCP reconnected, SANDBOX seq sẵn sàng). Mỗi gate có:
- **Setup** — state cần có trước khi probe
- **Probe** — MCP tool call cụ thể
- **PASS signal** — response shape khẳng định work
- **FAIL signal** — response shape báo zombie/silent-fail

Estimated: 30–60 phút host time tổng cộng.

---

## Gate 1 — `apply_track_matte_key` (v1.2.54)

**Setup:**
- V1 clip với footage hình ảnh
- V2 clip với matte content (text/shape/gradient) overlay V1 clip — start+end ticks tương đồng
- Active sequence = SANDBOX

**Probe sequence:**
```
1. apply_track_matte_key({ node_id: <V1 clip nodeId>, matte_video_track: 2, composite_using: "alpha", reverse: false })
   → PASS: { success:true, applied:true, current: { matte: 2, compositeUsing: 0 (or "alpha"), reverse: false } }
   → FAIL: applied:false / probe shows component absent / current.matte !== 2

2. Visual check trên Program Monitor: V1 chỉ reveal nơi V2 có alpha content.
   → PASS: rendered preview matches expectation.
   → FAIL: V1 full visible (matte không apply) hoặc fully hidden (sentinel `None` 4294967295).

3. apply_track_matte_key({ same clip, matte_video_track: 2, composite_using: "luma", reverse: true })
   → PASS: component updated in place (qeClip.components count unchanged), current.compositeUsing changed, current.reverse: true.
   → FAIL: duplicate Track Matte Key component created.

4. apply_track_matte_key({ same clip, matte_video_track: 99 })  (> numTracks)
   → PASS: { success:false, error: "...matte_video_track > numTracks..." }
   → FAIL: silent applied:true with bad value.
```

**Why deferred:** sandbox state lúc ship bị DOM/QE desynced sau probe. Cần fresh clip.

---

## Gate 2 — `move_clip_to_track` (v1.2.51)

**Setup:**
- 1 clip trên V1, có Lumetri Color + Transform effect đã apply
- V2 trống

**Probe:**
```
1. move_clip_to_track({ node_id: <V1 clip>, target_track_index: 1, target_track_type: "video" })
   → PASS: { moved:true, newTrackIndex:1, name preserved, start preserved, inPoint/outPoint preserved, effectsReapplied: [...] }
   → FAIL: moved:false / clip duplicated / name changed / effects gone

2. Kiểm Effect Controls: Lumetri + Transform vẫn còn, properties default (B1-1 documented: re-applied at defaults, not preserved values).
   → PASS: components present.
   → FAIL: missing components.

3. force_qe_first=true path:
   move_clip_to_track({ node_id: <V2 clip>, target_track_index: 0, force_qe_first: true })
   → PASS: { moved:true, path:"QE-first" or similar diagnostic }
   → FAIL: throws / silent no-op.
```

---

## Gate 3 — `build_intro_sequence`

**Setup:**
- 1 sequence sạch (KHÔNG dùng master sandbox — production sandbox có 21 marker + clip ở 0s gây conflict). Tạo seq mới qua `create_sequence` nếu cần.
- 1 b-roll bin có ít nhất 3 clip type-1.

**Probe:**
```
build_intro_sequence({ broll_bin: "<bin name>", logo_text: "TGLT", duration_seconds: 8 })
→ PASS: { success:true, builtSequence: <name>, clipsPlaced: 3+, durationSeconds: ~8, markers: [...] }
→ FAIL: any error referencing "clip at 0s conflict" / "marker collision" / silent zero placements.
```

---

## Gate 4 — `stabilize_with_freeze_fallback` force_freeze path

**Setup:**
- Clip có camera shake nhẹ (handheld footage)

**Probe:**
```
stabilize_with_freeze_fallback({ node_id: <clip>, force_freeze: true })
→ PASS: { success:true, applied:"freeze-frame", method:"...", stabilizerSkipped:true }
→ FAIL: applied:"warp-stabilizer" (force_freeze ignored) / silent no-op.
```

---

## Gate 5 — `build_rough_cut_from_script` happy-path

**Setup:**
- 1 sequence sạch (NOT master sandbox — production có 21 marker)
- Add 4-5 comment markers ở các time points (vd. 5s/15s/30s/45s)
- 1 bin với 4-5 b-roll clip-type children

**Probe:**
```
build_rough_cut_from_script({ broll_bin: "<bin>", script_marker_type: "Comment", auto_duration: true, video_track: 0, audio_track: 0 })
→ PASS: { placedCount: 4+, placements:[ { placed:true, markerTime, brollName, actualDuration } ... ], unusedMarkers:0, unusedBrolls:0 or small }
→ FAIL: placedCount:0 / placements with error:"..." / sequence trống sau khi chạy.

Sau khi PASS happy-path:
   Drag từng master broll từ Project panel vào timeline khác — verify start nằm ở 0s (NOT ở mutated in-point từ rough-cut run).
   → PASS: master in/out đã restore (B1-1 v1.2.55 fix).
   → FAIL: master nằm ở range rough-cut vừa set.
```

**Note:** B1-1 mutation fix tự nó pattern-equivalent với 3pt (đã verify), nên FAIL path #2 cực kỳ unlikely. Probe để absolute certainty.

---

## Gate 6 — `build_rough_cut_from_script` master-restore (B1-1 v1.2.55)

Subsumed bởi Gate 5 step #2 ở trên. Không cần probe riêng.

---

## Gate 7 — AME boot sleep (v1.2.56)

**Setup:**
- Adobe Media Encoder CHƯA chạy (close hẳn nếu đang mở)
- 1 sequence sạch để render
- 1 .epr preset file path biết trước

**Probe:**
```
1. close AME nếu đang chạy (manual)
2. add_to_render_queue({ output_path: "/tmp/v1256-ame-test.mp4", preset_path: "<.epr path>" })
   → PASS (sleep working): { queued:true, outputPath: ... }, AME boots fully, job appears in AME queue UI within 1-3s
   → FAIL (race condition): error message từ encoder / queue empty trong AME
```

**Why:** previously `encoder.launchEncoder()` immediately followed by `encodeSequence()` could race when AME chưa boot xong. 800ms sleep ensures AME ready. Verify chỉ ý nghĩa khi AME chưa chạy (cold boot path).

---

## Gate 8 — Fuzzy sequence lookup (v1.2.56)

**Setup:**
- 1 sequence tên chính xác `"My_Test_Sequence"` (có underscore)

**Probe:**
```
1. set_active_sequence({ sequence_id: "My_Test_Sequence" }) — Pass 1 exact match
   → PASS: { active: "My_Test_Sequence" }
2. set_active_sequence({ sequence_id: "my test sequence" }) — Pass 2 fuzzy (lowercase + _→space)
   → PASS: { active: "My_Test_Sequence" } (resolved via fuzzy)
3. set_active_sequence({ sequence_id: "My-Test-Sequence" }) — Pass 2 fuzzy (_/- equivalence)
   → PASS: { active: "My_Test_Sequence" }
4. set_active_sequence({ sequence_id: "Test" }) — Pass 2 fuzzy fallback (contains, score 50)
   → PASS: null returned (below threshold 70) HOẶC matches if no other seq contains "Test"
5. set_active_sequence({ sequence_id: "abc-12345678-9abc-def0-1234-567890abcdef" }) — UUID guard
   → PASS: returns null (looks like UUID, fuzzy disabled)
```

**FAIL signal:** fuzzy resolves to wrong sequence / exact name no longer works / UUID falsely fuzzy-matched.

---

## Gate 9 — Auto-linked audio cleanup (v1.2.56)

**Setup:**
- Video file với linked audio (footage.mp4 stereo) import vào bin
- Sequence sạch

**Probe:**
```
1. add_to_timeline({ item_id: "footage.mp4", track_index: 0, audio_track_index: -1 })
   → Observe: clip on V1 + (POSSIBLY) auto-linked audio on A1 in spite of -1
   → If no auto-link xảy ra trên 26.2.2 → cleanup is no-op, autoLinkedAudioCleanup: null (cleanup not requested)

2. clear timeline, retry với cleanup:
   add_to_timeline({ item_id: "footage.mp4", track_index: 0, audio_track_index: -1, cleanup_auto_linked_audio: true })
   → PASS scenario A (Premiere auto-links): autoLinkedAudioCleanup: { removed: 1, scanned: N }, A1 empty after.
   → PASS scenario B (Premiere doesn't auto-link on 26.2.2): autoLinkedAudioCleanup: { removed: 0, scanned: N }, A1 already empty. Cleanup is no-op nhưng tool không break.

3. Default-off behaviour: add_to_timeline({ ..., audio_track_index: -1 }) (KHÔNG pass cleanup_auto_linked_audio)
   → PASS: autoLinkedAudioCleanup: null (helper not called)
```

**Why deferred:** chưa biết Premiere 26.2.2 có auto-link không. Helper an toàn khi no-op.

---

## After-action

Sau khi run hết 6 gate:
1. Update memory `sprint-status-post-v1255.md`: di chuyển gate đã PASS từ "verify-live gates outstanding" → "verified".
2. Tools nào FAIL → ghi vào `docs/bugs/bug.md` sweep mới, set as #-tagged bug.
3. Update `DONE.md` entry v1.2.55 với verify-live status: "all 6 gate PASS" hoặc danh sách FAIL.

## Pre-flight checklist trước khi chạy

- [ ] HEAD = v1.2.55 (`git log -1`)
- [ ] `npm run build` chạy clean
- [ ] MCP reconnected (ping returns `mcpServerVersion: "1.2.55"`)
- [ ] Active sequence = SANDBOX (NOT production)
- [ ] `get_version_info` shows `app.version` = 26.2.2 (theo memo [[premiere-host-version]])
