---
version: 1.0.0
name: premiere-quality-gates
description: |
  Quy trình QC trước render — checklist verify cả visual + audio +
  technical settings để tránh ship video lỗi (graphics lệch trên bản
  dọc, BGM nuốt lời, marker work còn sót, footage offline, audio
  peak quá, color không khớp, frame rate sai). Dùng khi: "kiểm tra
  trước xuất", "verify trước render", "check chất lượng", "review
  cuối", "QC video", "trước khi export", "đã sẵn sàng render chưa".
  Chạy SAU khâu 8a (graphics done) và TRƯỚC khâu 8b (export). Bổ trợ
  premiere-export-delivery (checklist tích hợp trước render queue).
allowed-tools: Bash, Read, Write, Edit, TodoWrite
---

# TGLT — Quality gates pre-render

Lỗi cuối hay xảy ra: ship video xong mới phát hiện marker work còn,
graphics che mặt MC trên bản dọc 9:16, audio peak vượt -3 dB, footage
offline ở 1 cảnh không ai để ý. Skill này là **checklist tự động** chạy
trước mỗi render — không skip.

> **Nguyên tắc:** mỗi gate FAIL phải fix hết trước khi sang gate tiếp.
> Không "tạm bỏ qua" — render lại tốn thời gian hơn fix bây giờ.

## Pipeline QC — 8 gate

Chạy tuần tự, mỗi gate có pass criteria rõ ràng.

### Gate 1 — Sequence settings correctness

```
get_sequence_settings(sequence_id)
```

Pass criteria (TGLT chuẩn):
- [ ] Resolution: 1920×1080 (bản ngang) / 1080×1920 (bản dọc).
- [ ] Frame rate: 30 fps (29.97 nếu footage 29.97 native).
- [ ] Pixel aspect ratio: Square Pixels (1.0).
- [ ] Audio sample rate: 48000 Hz.
- [ ] Field type: Progressive (No Fields).
- [ ] Color space: Rec.709 / sRGB.

Fail → `set_sequence_settings()` correct lại.

### Gate 2 — Offline media check

```
get_offline_media()
```

Pass criteria:
- [ ] Empty list. Không clip nào offline.

Fail → route sang [premiere-offline-proxy-workflow](../premiere-offline-proxy-workflow/SKILL.md) relink.

**Đặc biệt cảnh báo:** TOGGLE OFF "Use Proxies" trước render — render
bằng full-res, không bằng proxy.

### Gate 3 — Visual frame sampling

Pick 5-7 thời điểm cách đều trong timeline (start, 25%, 50%, 75%, end +
2 highlight moments). Extract frame mỗi điểm:

```
extract_frame_from_source(
  source_item_id = "<at playhead>",  # or item dưới timeline
  time_seconds = <thời điểm>,
  format = "jpg"
)
```

Read tool đọc tuần tự, check:
- [ ] Exposure đều (không cảnh tối, không cảnh cháy đột ngột).
- [ ] Skin tone MC nhất quán giữa các cảnh (không xanh / đỏ lệch).
- [ ] White balance ổn (không cảnh A xanh, cảnh B vàng).
- [ ] Subject trong khung hình (không bị crop quá sau Warp Stabilizer).
- [ ] Text/graphics không che mặt MC.
- [ ] Logo TGLT đứng đúng vị trí góc.

Fail → route sang skill tương ứng ([premiere-exposure-rescue](../premiere-exposure-rescue/SKILL.md), [premiere-shot-matching-advanced](../premiere-shot-matching-advanced/SKILL.md), [premiere-stabilization-qc](../premiere-stabilization-qc/SKILL.md)).

### Gate 4 — Audio levels + ducking

Check toàn timeline:

```
get_timeline_summary(sequence_id)
# Liệt kê tracks → A1 dialog, A2 BGM, A3-A4 SFX
```

Per track:
- [ ] A1 (Dialog/VO): peak -6 to -3 dB. Check via `get_clip_volume()` từng clip.
- [ ] A2 (BGM): peak -18 to -14 dB khi không thoại; -28 to -22 dB khi đang thoại (ducking).
- [ ] A3-A4 (SFX): peak -3 to -1 dB cho impact, -28 to -24 dB cho ambient.
- [ ] Có dùng `finalize_audio_chain` hoặc `apply_audio_ducking` chưa? Nếu chưa → BGM nuốt voice.

Fail → route sang [premiere-audio-post](../premiere-audio-post/SKILL.md).

### Gate 5 — Marker hygiene

```
list_markers(sequence_id)
```

Pass criteria:
- [ ] Không còn marker `work`, `TODO`, `?`, `fix`, `temp` (TGLT convention markers viết note dựng).
- [ ] Marker chương / publish point có comment rõ ràng.

Fail → `delete_marker()` các marker tạm; giữ marker reference quan trọng.

### Gate 6 — Track structure check

```
list_sequence_tracks(sequence_id)
```

Pass criteria TGLT (theo [premiere-project-setup](../premiere-project-setup/SKILL.md)):
- [ ] V1: main footage.
- [ ] V2: B-roll / cutaway / matte content.
- [ ] V3: text/graphics chính.
- [ ] V4: adjustment layer (Lumetri tổng).
- [ ] V5: logo overlay (optional).
- [ ] A1: dialog/VO.
- [ ] A2: BGM.
- [ ] A3-A4: SFX.

Track nào empty → cân nhắc delete (clean up). Track nào label sai → rename.

### Gate 7 — Vertical 9:16 graphics offset

Chỉ cho project có bản dọc:
- [ ] Switch active sequence sang sequence 9:16: `set_active_sequence("...(Dọc)")`.
- [ ] Extract frame 3 điểm có graphics (lower-third, title, logo).
- [ ] Confirm graphics KHÔNG bị crop khỏi 1080×1920 frame.

Fail → sửa graphics position trên bản dọc thủ công (graphics đặt ở V3
nhưng khi reframe 9:16 thường bị lệch). Xem [premiere-export-delivery](../premiere-export-delivery/SKILL.md) §"Sửa đồ hoạ lệch bản dọc".

### Gate 8 — Export preset verification

Trước khi `add_to_render_queue()`:
- [ ] Preset = "Match Source - High Bitrate" hoặc TGLT custom preset.
- [ ] Output path đúng convention: `<STT>. <Tên> [SOF-xxxx].mp4`.
- [ ] Sequence in/out points đúng (không bị bỏ frame đầu/cuối).
- [ ] "Use Proxies" TOGGLED OFF.
- [ ] Audio sample rate 48kHz, video bitrate ≥ 20 Mbps cho 1080p.

## Auto-run checklist orchestrator (cách dùng nhanh)

Pattern hội thoại với Claude:

```
User: "QC giúp video trước khi xuất"

Claude →
1. Run gate 1-2 (sequence settings + offline) — báo cáo pass/fail.
2. Nếu pass → run gate 3 (visual frame sampling), present 5 frames.
3. User confirm visual OK → Claude run gate 4-6 (audio + marker + tracks).
4. Nếu có bản dọc → run gate 7.
5. Final: gate 8 confirm preset.
6. Output: ✅ list pass + ❌ list fail kèm skill route fix.
```

## TGLT specific check (theo style)

### Style A (showcase/đập hộp)
- [ ] Có intro/outro chuẩn TGLT? (`build_intro_sequence` đã chạy chưa)
- [ ] Logo TGLT outro xuất hiện 2-3 giây cuối?
- [ ] SFX impact ở mỗi cut nhịp BGM?
- [ ] Punch-in giả ở các sản phẩm key feature?

### Style B (presenter review)
- [ ] `apply_mc_look` áp lên các cảnh MC?
- [ ] Skin smoothing nhẹ (intensity 20)?
- [ ] Lower-third giới thiệu MC ở đầu video?
- [ ] B-roll cảnh sản phẩm xen kẽ với MC talking-head?

### Style C (TVC/podcast/phỏng vấn)
- [ ] AE comps đã render preview xong (Dynamic Link không offline)?
- [ ] Multi-cam (nếu có): sync đúng audio waveform?
- [ ] Color grade nhất quán brand TGLT (sạch, hiện đại)?
- [ ] Audio normalize -14 LUFS qua loudness radar?

## Output template (cho Claude)

Khi user yêu cầu "QC", Claude trả về dạng:

```
✅ Gate 1 Sequence settings: 1920×1080, 30fps, 48kHz — PASS
✅ Gate 2 Offline media: 0 clip offline — PASS
⚠️ Gate 3 Visual (5 frames):
   - Frame 0:30 — Exposure OK, skin tone OK
   - Frame 1:15 — ⚠️ skin tone hơi đỏ (Saturation cao)
   - Frame 2:00 — OK
   - Frame 2:45 — OK
   - Frame 3:20 — OK
   → Fix: route sang premiere-color-grading §HSL Secondary

[... gate khác ...]

❌ Gate 5 Marker: còn 3 marker "work" tại 0:45, 1:30, 2:50
   → Fix: delete trước render.

Tổng: 6/8 gate pass. 2 gate fail cần fix. Có muốn fix tự động không?
```

## Khi nào KHÔNG dùng skill này

- Đang giữa dựng (chưa xong khâu 8a graphics) → quá sớm, sẽ tốn công verify đi verify lại.
- User chỉ muốn xuất draft preview → skip Gate 3-4, run Gate 1+2+8 đủ.
- Render lần 2 sau khi đã fix 1 gate cụ thể → chỉ re-run gate đó, không cần full pipeline.

## Limitation đã document

- **Lumetri Scope visual reading** — DOM không expose scope. Quan sát highlights/blacks qua extract_frame + Read multimodal đánh giá.
- **Loudness Radar -14 LUFS** — Premiere có tool tích hợp nhưng MCP chưa expose. Manual check qua Audio workspace.
- **AME render preview** — không thể trigger "render preview" qua MCP (chỉ render queue). Verify visual qua extract_frame thay thế.
