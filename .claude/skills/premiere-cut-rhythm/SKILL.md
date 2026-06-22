---
version: 1.1.0
name: premiere-cut-rhythm
description: |
  Khâu 2–3 — Dựng thô & cắt tinh theo nhịp: rough cut, fine cut, cắt theo nhịp
  BGM/SFX (Style A/C) hoặc theo câu nói/transcript (Style B), bỏ khoảng chết,
  punch-in giả. Dùng khi: "cắt timeline", "dựng thô", "cắt tinh", "cắt theo
  nhịp", "cắt theo lời nói", "dựng theo kịch bản", "text-based editing",
  "ripple delete", "punch-in". Một phần thư viện dựng video TGLT (hub:
  premiere-video-editing).
allowed-tools: Bash, Read, Write, Edit, TodoWrite
---

# Khâu 2–3 — Dựng thô & cắt tinh

Nguyên tắc xuyên suốt: **cắt dày, nhịp nhanh, KHÔNG khoảng chết**. Timeline thật
có 500–1000 clip.

## Dựng thô (rough cut)
Mục tiêu: mạch kể đúng kịch bản, chưa cần đẹp.
- **Style A** — footage theo kịch bản: tổng quan → cận cảnh → tính năng → demo →
  kết. Đưa lên V1 (`add_to_timeline` / `overwrite_clip` / `three_point_edit`).
- **Style B** — đưa **toàn bộ take người nói lên V1** trước (xương sống); b-roll
  lên V2 sau; lấy transcript bằng faster-whisper `large-v3` ép `language=vi`
  (`transcribe_sequence` đã bị gỡ API ở Premiere 25.4; STT Premiere không có tiếng Việt).
- **Style C** — ráp mạch TVC/branding, chừa ô trống cho comp AE/MOGRT.
- `scene_edit_detection` tách cảnh từ file footage dài.
- **SOP sắp xếp QUAY/V.O + trám source** theo kịch bản JSON (kèm cảnh báo tool
  hỏng ở Premiere 25.4): `MOGRT and Library/style-bible/QUY-TRINH-Sap-xep-Source-Tram.md`.

## Cắt tinh (fine cut)
Công cụ: `split_clip`, `ripple_delete`, `set_sequence_in_out_points` + `extract_selection`.

> ⚠️ Premiere 25.4: `razor_all_tracks`/`razor_timeline_at_time` no-op và `trim_clip`
> hay no-op. Để cắt bỏ một đoạn → set in/out rồi `extract_selection` (ripple, đóng
> gap). Footage 59.94fps có thể còn khe ~4 frame sau extract → đóng tay (Close Gap).

- **Style A / C** — cắt theo **nhịp BGM/SFX**: điểm cut rơi vào phách nhạc. Mỗi
  cảnh giữ vừa đủ để người xem nhận thông tin rồi cắt. Style C cắt thưa hơn —
  để đồ hoạ chạy hết animation.
- **Style B** — cắt theo **câu nói**: bỏ "à, ừm", khoảng lặng, câu hỏng; mỗi
  câu/ý là một cut. Dùng transcript để định vị (text-based editing).
- **SOP cắt tinh chính xác theo lời thoại** (transcript-anchored với word-level
  Whisper + RMS walk-back/forward, fix lỗi RMS-only dính 3-2-1 / take reject /
  cụt phụ âm cuối tiếng Việt):
  `MOGRT and Library/style-bible/QUY-TRINH-Cat-Tinh-Theo-Loi-Thoai.md`. Helper
  scripts ở `MOGRT and Library/scripts/cut-anchored/`.

## Auto rough-cut từ transcript — bỏ khoảng chết tự động (Style B · Phase 9.2)

Tự cắt **khoảng lặng / ậm ừ / lạc đề** khỏi clip thoại dài, **giữ đồng bộ tiếng–hình**,
ra rough-cut gọn để editor tinh chỉnh. Chia 3 lớp: **ngữ nghĩa (Claude)** + **đo dữ
liệu (tool)** + **thực thi cắt (tool)**.

> ⚠️ **Nguồn transcript:** Premiere 26.x đã gỡ `seq.captionTracks` (đọc caption qua DOM
> = no-op). Lấy transcript bằng UI 1 lần: **Window > Text > Transcript > Transcribe
> Sequence** → **Export to .srt**, rồi truyền đường dẫn file đó. (Premiere 25.4 có thể
> bỏ `srt_path`, dùng `track_index` đọc DOM.)

**Quy trình:**

1. **Đo khoảng lặng (read-only):**
   ```
   analyze_transcript_gaps(srt_path="/path/to.srt", min_gap_seconds=0.8)
   # → { segments[], gaps[{afterSegment,start,end,duration}], totalSilence }
   ```
   Gap (im lặng) tính được bằng số → để tool. Filler/lạc đề cần đọc hiểu → để Claude.

2. **Claude chọn ranges cần xoá** (đọc `segments`):
   - im lặng: lấy thẳng `gaps[]`
   - filler: segment chỉ chứa "ờ / à / ừm / uh / um / kiểu như / thì là…", hoặc lặp câu
   - lạc đề: đánh giá ngữ nghĩa — **HỎI user trước khi cắt mạnh**

3. **Preview cho user duyệt (KHÔNG cắt gì):**
   ```
   batch_ripple_delete(
     ranges = [{start_seconds, end_seconds, label}, ...],
     mode   = "preview"      # mặc định — chỉ rải marker "CUT" mỗi range
   )
   ```
   → user nhìn marker trên timeline, OK rồi mới cắt.

4. **Cắt thật (sau khi user OK):**
   ```
   batch_ripple_delete(ranges = [...], mode = "apply", track_type = "both")
   ```
   `batch_ripple_delete` tự khoá 2 quy tắc an toàn: **cắt cuối→đầu** (descending time —
   khỏi lệch timecode) + gọi `ripple_delete_range` (primitive abort-safe, giữ V/A sync).
   Range chồng nhau bị từ chối up-front.

> Cắt 1 range lẻ: `ripple_delete_range(start_seconds, end_seconds, track_type="both", ripple_markers=true)`.

**Nguyên tắc an toàn (BẮT BUỘC):** mặc định **preview → user duyệt → apply**. Chỉ
auto-apply thẳng khi user nói rõ "cứ cắt im lặng". **Đừng chạy `apply` lên project đang
dựng thật khi chưa hỏi** — cắt nhầm thoại tốn công khôi phục.

**E2e (verify live Premiere 26.2.2, 2026-06-04):** fixture `auto-rough-cut-e2e.srt` (5
câu, các quãng 0.3 / 1.5 / 2.0 / 2.5s) → `analyze_transcript_gaps(min_gap=0.8)` trả
**đúng 3 gap** (1.5 / 2.0 / 2.5s), loại quãng 0.3s, `totalSilence=6.0s`, `source=file:srt`.
✅ Stage đo khoảng lặng chạy đúng end-to-end. **Stage cắt: acceptance PASS** trên
sequence nháp (2026-06-04): bars+tone 29.83s → preview 2 marker (không cắt) → apply 2
range [3–6]+[18–22]=7s → **22.82s**, V1=A1 clip (sync giữ), `syncIntegrity:true`, marker
trong range xoá đúng. Cố ý KHÔNG chạy trên project dựng thật.

**Spec đầy đủ:** `~/premiere-pro-mcp/docs/plans/auto-rough-cut-spec.md`.

## Punch-in giả (mọi style — rất hay dùng)
Cùng một take: `duplicate_clip` → `apply_transform` scale 110–130% tạo "góc máy
thứ 2", giấu điểm cut. Motion/Transform là effect top mọi editor.

## Dựng theo kịch bản (video có thoại/VO)
Quy trình transcript-driven: Brief → cut-list → duyệt → cắt timeline đúng lời
nói. Định dạng Brief + cut-list xem `premiere-video-editing/references/script-to-cut.md`.

## Nguyên tắc
- Khoá fine cut XONG mới ráp transition & effect — đừng làm ngược.
- Không để khoảng chết, câu lặp, "à ừm".
- Cảnh quay tay rung → đánh dấu để Warp Stabilizer (`premiere-motion-effects`).

## Cut-to-beat workflow (Style A/C — pain #3 của ĐỨC, "lâu nhưng đáng")

ĐỨC: "Mấy video nào mà anh cắt chuyển cảnh cho khớp với beat nhạc luôn thì sẽ
lâu hơn chút, bù lại thì video coi sẽ có nhịp độ hơn, đỡ đều đều." Quy trình
đã đầy đủ wrapper:

1. **Đặt marker tại beat** — 2 cách:
   - Tay: Premiere có *Audio > Generate Beat Markers* (built-in, không expose
     qua MCP) → BGM track sinh marker `beat`.
   - **✅ Tự động (đã có wrapper) — `add_markers_from_beat_list` (v1.2.46):**
     chạy ffmpeg + onset detection (librosa/Audition) trên file BGM lấy
     timestamps array → 1 call rail toàn bộ lên sequence:
     ```
     add_markers_from_beat_list(
       timestamps = [12.4, 13.1, 14.2, ...],   # seconds
       name_prefix = "beat",                    # marker "beat 1", "beat 2", ...
       color = 6,                                # Blue
       comments = "beat onset 120bpm"
     )
     # → {added: N, requested: N, errors: []}
     ```
2. **✅ Razor đồng loạt — `cut_to_markers` (v1.2.43):** không còn loop tay
   `razor_all_tracks`. 1 call cắt tất cả marker đã đặt:
   ```
   cut_to_markers(
     marker_type = "Comment",   # khớp với add_markers_from_beat_list
     offset_seconds = 0.05,     # bù trừ nếu beat lệch điểm cut "đẹp"
     track_type = "both"        # "video" | "audio" | "both"
   )
   # → {markersProcessed, totalSplits, perMarker[{time, splits, atBoundary}]}
   ```
   ⚠️ **Undo coalescing:** N razor trong 1 ExtendScript được Premiere gộp thành
   1 undo step (không phải N). Wrapper trả `perMarker[]` đầy đủ — nếu cần
   rollback selective, dùng map đó để xoá razor bằng `qeClip.remove` thay vì
   `undo(N)`.
3. **Tinh chỉnh** — đã thấm vào offset_seconds (bước 2). Hoặc post-cut:
   `select_clips_in_range` + `ripple_delete` các gap 1-2 frame.

## Rough cut từ bin b-roll (Style A — pain #1 của ĐỨC)

ĐỨC: "Khâu dựng khung sườn clip (dựng thô) đó Tài". Pain xuất phát từ lội
qua bin b-roll và xếp đúng thứ tự kịch bản.

**✅ Dùng wrapper `build_rough_cut_from_script` (shipped v1.2.47)** — auto pair
marker kịch bản với clip trong bin theo thứ tự, duration = next-marker gap mặc
định (matches VO sentence pacing ĐỨC muốn):

```
build_rough_cut_from_script(
  broll_bin = "B-roll-Script",      # bin nodeId hoặc name (uses __findProjectItem)
  script_marker_type = "Comment",    # default; "Chapter"/"Segmentation" cũng được
  marker_name_prefix = "S",          # filter: chỉ marker tên "S1", "S2", ...
  default_clip_duration = 3,         # fallback cho marker cuối
  auto_duration = true,              # true = next-marker gap (default)
  video_track = 0,                   # V1
  audio_track = 0,                   # A1 (-1 = skip audio routing)
  start_marker_index = 0             # skip N marker đầu (intro tag)
)
# → {placedCount, placements[], unusedMarkers, unusedBrolls}
```

**⚠️ Side effect documented:** wrapper mutate `inPoint`/`outPoint` của mỗi
broll item trong bin. Nếu cần giữ nguyên, duplicate bin trước qua `create_bin`
+ copy items. Wrapper cap duration theo media length available (không
overshoot).
