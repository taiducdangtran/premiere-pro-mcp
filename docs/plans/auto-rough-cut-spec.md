# Spec — Auto Rough-Cut từ Transcript (Premiere-MCP)

> **Trạng thái:** ✅ ĐÃ IMPLEMENT trong **v1.2.70** (2026-06-04) — cả 2 tool đã build + live-verify trên Premiere 26.2.2.
> **Recipe + e2e (2026-06-04):** orchestration đã wire vào skill `tglt-cut-rhythm` **v1.1.0** (mục "Auto rough-cut từ transcript"). E2e read-only PASS: `analyze_transcript_gaps` trên fixture `.claude/skills/tglt-cut-rhythm/auto-rough-cut-e2e.srt` → đúng **3 gap** (1.5/2.0/2.5s), loại quãng 0.3s, `totalSilence=6.0s`. Acceptance **cắt PASS** trên sequence nháp (bars+tone 29.83s → cắt 2 range 7s → 22.82s, V/A sync, marker xoá đúng) — cố ý KHÔNG chạy trên project dựng thật. **9.2 hoàn tất.**
> **Nguồn gốc:** AE-MCP Phase 9.2 (xem `~/after-effects-mcp/docs/phases/phase-9-ai-premium.md`). Bản scope AE chốt: "auto-edit thuộc Premiere, không phải AE" → tách sang đây.
> **Người viết:** Claude (AE-MCP session) · **Người làm:** Dev Premiere-MCP

> ### 🔧 Kết quả implement (v1.2.70 + v1.2.76 — đọc trước)
> - **`batch_ripple_delete`** ✅ (v1.2.76) — executor đóng gói bước d-e của orchestration (mục 6) thành 1 tool: `mode:preview` (default) drop marker "CUT" từng range để user duyệt, `mode:apply` ripple-delete **reverse-order tự động** (latest-first) + overlap-reject, gọi `ripple_delete_range` per range. Bước c (chọn range theo ngữ nghĩa) VẪN là Claude. Marker-gate + ordering giờ baked-in tool nên caller không quên được. Preview verified live SANDBOX. [src/tools/advanced.ts](../../src/tools/advanced.ts)
> - **`ripple_delete_range`** ✅ build + **live-verify PASS** (single-clip + 3-clip case): V≡A sync, source in/out giữ nguyên, duration co đúng delta. [src/tools/advanced.ts](../../src/tools/advanced.ts)
> - **`analyze_transcript_gaps`** ✅ build — **đổi hướng**: parse file **.srt/.vtt** là chính (xem dưới), captionTracks chỉ là fallback 25.4. [src/tools/captions.ts](../../src/tools/captions.ts)
> - ⚠️ **SỬA giả định sai của spec (probe live 26.2.2):** `seq.captionTracks` = **undefined** (đã gone), nên `get_captions` KHÔNG đọc được transcript trên host hiện tại — mục 3 & 6 đã sửa bên dưới. `seq.transcribe` / `importCaptionFile` / `exportCaptionFile` cũng gone.
> - ⚠️ **Gotcha quan trọng cho mọi tool dịch clip:** `clip.start = Time` KHÔNG di chuyển clip — nó **resize mép trái** (kéo dãn, hỏng source). Phải dùng **`clip.move(Time)`** (translate start+end, giữ inPoint/outPoint). `clip.remove(false,false)` = LIFT (để lại gap, không ripple). Bug này bị bắt đúng lúc live-verify.

---

## 1. Mục tiêu (1 câu)

Cho một sequence thoại dài (review/đập hộp/hướng dẫn TGLT), **tự cắt bỏ các đoạn "chết"** — im lặng, ậm ừ/filler, lạc đề — để ra một **rough-cut** gọn, **giữ đồng bộ tiếng-hình**, mà editor chỉ cần tinh chỉnh lại.

## 2. Phân vai (quan trọng — đọc trước khi code)

Tính năng này **KHÔNG phải 1 tool AI làm hết**. Chia 3 lớp:

| Lớp | Ai làm | Việc |
|---|---|---|
| **Ngữ nghĩa** ("đoạn nào nên cắt") | **Claude** (đọc transcript) | Quyết định đoạn nào là im lặng / ậm ừ / lạc đề → ra danh sách `[start, end]` cần xoá |
| **Trích dữ liệu** | Tool Premiere (có sẵn + 1 helper mới) | Lấy transcript dạng segment + tính khoảng lặng |
| **Thực thi cắt** | Tool Premiere (**1 tool mới chính**) | Xoá khoảng `[start, end]` + dồn gap, giữ sync mọi track |

→ **Dev chỉ cần code phần "Trích dữ liệu" + "Thực thi cắt".** Phần ngữ nghĩa do Claude lo qua orchestration (mục 6).

## 3. Hiện trạng (đã verify live 2026-06-04)

| Tool có sẵn | File | Dùng được cho việc gì | Ghi chú |
|---|---|---|---|
| `transcribe_sequence` | `src/tools/captions.ts` | ❌ **HỎNG** | `seq.transcribe` bị gỡ ở Premiere 25.4 (Bug #64). Đã honest-fail sẵn. |
| `get_caption_tracks` / `get_captions` | `src/tools/captions.ts` | ❌ **ZOMBIE trên 26.2.2** | ~~"nguồn transcript thực tế"~~ — SAI. Probe live 2026-06-04: `seq.captionTracks` = **undefined** trên 26.2.2 → 2 tool này trả rỗng. Chỉ chạy trên 25.4. **Nguồn transcript thật trên 26.x = file .srt/.vtt export từ UI Transcript panel.** |
| `analyze_transcript_gaps` (MỚI) | `src/tools/captions.ts` | ✅ Lấy segments + gaps | Param `srt_path` (ưu tiên, parse .srt/.vtt) hoặc `track_index` (fallback 25.4). Read-only. |
| `scene_edit_detection` | `src/tools/advanced.ts` | ✅ Cắt cảnh B-roll | `performSceneEditDetectionOnSelection('CreateMarkers'|'ApplyCuts', linkedAudio, 'Low/Medium/HighSensitivity')`. Cho phần hình, không phải thoại. |
| `cut_to_markers` | `src/tools/track-targeting.ts` | ✅ Razor theo marker | Razor across all tracks tại mỗi marker (+ type filter + offset). |
| `razor_all_tracks` / `razor_timeline_at_time` | `src/tools/timeline.ts` | ✅ Razor 1 điểm | Building block razor. |
| `ripple_delete` | `src/tools/advanced.ts` | ⚠️ Chỉ **1 clip** | Nhận `node_id`, xoá 1 clip + đóng gap (QE DOM). **KHÔNG xoá được nguyên khoảng đa-track giữ sync.** |
| `add_marker` | `src/tools/markers.ts` | ✅ Đánh dấu | `add_marker(time, name, comments, color, duration)`. |
| `build_rough_cut_from_script` | `src/tools/timeline.ts` | ✅ Ghép B-roll theo marker | Khác bài toán (ghép B-roll vào marker script), nhưng cùng họ. |

**Lỗ hổng cốt lõi:** chưa có primitive **"xoá nguyên 1 khoảng thời gian `[start,end]` trên mọi track rồi dồn phần sau lại, giữ đồng bộ"**. `ripple_delete` chỉ làm 1 clip, ripple từng clip độc lập sẽ **lệch sync** giữa track hình và tiếng. Đây là phần Dev phải code.

---

## 4. Tool mới #1 (BẮT BUỘC) — `ripple_delete_range`

Primitive nền tảng. Xoá khoảng `[start, end]` + dồn toàn bộ phần sau sang trái đúng `(end - start)` trên **mọi track cùng lúc** → giữ sync.

### Schema đề xuất

```ts
ripple_delete_range: {
  description:
    "Remove a time range [start, end] from the active sequence and ripple-close the gap " +
    "across ALL targeted tracks uniformly (keeps audio/video in sync). Razors every track " +
    "at start and end, then ripple-deletes the isolated segment so every downstream clip " +
    "shifts left by exactly (end - start). Returns the duration removed and per-track results.",
  parameters: {
    type: "object",
    properties: {
      start_seconds: { type: "number", description: "Range start (seconds)." },
      end_seconds:   { type: "number", description: "Range end (seconds), > start." },
      track_type:    { type: "string", enum: ["video", "audio", "both"], description: "Default 'both'." },
      ripple_markers:{ type: "boolean", description: "Also shift sequence markers after `start` left by the removed duration. Default true." }
    },
    required: ["start_seconds", "end_seconds"]
  }
}
```

### Thuật toán (mô tả hành vi — Dev tự chọn API QE/DOM)

1. **Validate**: `end > start`, cả hai trong `[0, seq.duration]`. Nếu sai → `__error`.
2. **Razor 2 đầu**: razor mọi track được chọn tại `start` và tại `end` (tái dùng logic `razor_all_tracks` / `#128 fix` — đếm clip read-back). Marker rơi đúng biên clip → không phải lỗi (giống `cut_to_markers.boundarySkips`).
3. **Ripple-delete khoảng giữa ĐỒNG NHẤT**: KHÔNG ripple từng clip độc lập (sẽ lệch). Phải dịch **mọi clip có start ≥ `end`** sang trái `(end - start)` trên **tất cả** track cùng lúc, và xoá các clip nằm trong `[start, end]`.
   - Gợi ý cách làm (Dev verify trên QE DOM): chọn toàn bộ clip trong `[start, end]` trên các track → một thao tác "ripple delete" cấp sequence (tương đương Shift+Delete trong UI) dịch downstream đồng bộ. Nếu QE không có API range-ripple, fallback: tính danh sách clip cần dịch, set start mới = `oldStart - (end-start)` theo thứ tự từ trái sang (tránh chồng), xoá clip giữa.
   - **Lưu ý sync**: video + audio (kể cả linked) phải dịch cùng lượng. Đừng để track audio dồn khác track video.
4. **Marker**: nếu `ripple_markers=true`, mọi sequence marker có `time > start` → `time -= (end - start)` (marker trong `[start,end]` thì xoá). Tái dùng `list_markers` + `add/delete marker`.
5. **Return**:
```json
{
  "removed": true,
  "start": <start>, "end": <end>, "durationRemoved": <end-start>,
  "tracksAffected": { "video": <n>, "audio": <n> },
  "clipsDeleted": <n>, "clipsShifted": <n>,
  "markersShifted": <n>, "boundarySkips": <n>,
  "newSequenceDuration": <seq.duration mới>
}
```

### Edge cases phải xử lý
- Khoảng `[start,end]` rơi **giữa** 1 clip → razor tách đúng (clip bị chia 3, xoá phần giữa).
- Clip **linked audio/video** → ripple cả cặp, không tách lệch.
- Track **locked** → bỏ qua + báo trong result (đừng fail toàn bộ).
- Nhiều đoạn cần xoá → **xoá từ CUỐI về ĐẦU** (end→start giảm dần) để time của các đoạn trước không bị dịch (đây là điều Claude/orchestration phải đảm bảo, nhưng tool nên idempotent với 1 range).
- `start`/`end` không trùng biên frame → snap về frame gần nhất.

---

## 5. Tool mới #2 (NÊN CÓ) — `analyze_transcript_gaps`

Tiện ích trích dữ liệu: đọc caption + tính khoảng lặng, để Claude (hoặc orchestration) có sẵn ứng viên cắt. Thuần đọc, không sửa timeline.

### Schema đề xuất

```ts
analyze_transcript_gaps: {
  description:
    "Read a caption track and return its segments plus computed silence gaps between them. " +
    "Read-only helper for auto rough-cut: surfaces candidate dead-air ranges. Does NOT cut anything.",
  parameters: {
    type: "object",
    properties: {
      track_index:     { type: "number", description: "Caption track index (0-based). Default 0." },
      min_gap_seconds: { type: "number", description: "Only report gaps >= this as silence candidates. Default 0.8." }
    }
  }
}
```

### Output đề xuất
```json
{
  "segmentCount": 42,
  "segments": [{ "index": 1, "text": "...", "start": 0.0, "end": 2.4 }, ...],
  "gaps": [{ "afterSegment": 3, "start": 6.2, "end": 7.5, "duration": 1.3 }, ...],
  "totalSilence": 9.8,
  "note": "Gaps >= min_gap_seconds. Filler/off-topic detection is semantic — let Claude read `segments` and decide ranges to remove via ripple_delete_range."
}
```

> Lý do tách helper này: gap (im lặng) tính **bằng số được** (deterministic) nên để tool làm; còn filler ("ờ", "à", "ừm", lặp từ) và lạc đề **cần đọc hiểu** nên để Claude. Tool chỉ "dọn bàn".

---

## 6. Orchestration (Claude làm — KHÔNG cần code Premiere)

Đây là recipe Claude chạy, dùng tool ở trên. Ghi vào skill `tglt-cut-rhythm` (hoặc `tglt-video-editing`), không phải tool mới.

```
1. (UI 1 lần) User: Window > Text > Transcript > Transcribe Sequence,
   rồi EXPORT transcript/captions ra file .srt (vì captionTracks DOM đã gone trên 26.x).
2. analyze_transcript_gaps(srt_path="/path/to.srt", min_gap_seconds=0.8)
   → segments + gaps (im lặng) tính sẵn.
   (Trên Premiere 25.4: có thể bỏ srt_path, dùng track_index đọc captionTracks.)
3. Claude ĐỌC segments, quyết định ranges cần xoá:
   - im lặng: gap >= ngưỡng (vd 0.8s)
   - filler: segment chỉ chứa "ờ/à/ừm/uh/um/kiểu như/thì là...", hoặc lặp câu
   - lạc đề: Claude đánh giá ngữ nghĩa (tùy chọn, hỏi user trước khi cắt mạnh)
4. (Tùy chọn) add_marker tại từng range để user DUYỆT trước khi cắt.
5. Xoá: gọi ripple_delete_range(start, end) cho TỪNG range,
   theo thứ tự thời gian GIẢM DẦN (cuối → đầu) để time không lệch.
6. (Tùy chọn) scene_edit_detection('CreateMarkers') cho phần B-roll hình.
```

**Nguyên tắc an toàn:** mặc định **đánh marker + báo user duyệt** trước khi ripple-delete hàng loạt (cắt nhầm thoại là tốn công khôi phục). Chỉ auto-cut thẳng khi user xác nhận "cứ cắt im lặng".

---

## 7. Tiêu chí nghiệm thu (acceptance)

1. Sequence thoại 2 phút có **3 quãng im** rõ → orchestration bỏ đúng 3 quãng, **không lệch tiếng-hình**, nội dung thoại còn nguyên.
2. `ripple_delete_range(10, 13)` trên sequence có cả V1+A1 → mọi clip sau 13s dịch trái đúng 3s, V/A vẫn khớp, `newSequenceDuration` giảm 3s.
3. Range rơi giữa 1 clip dài → clip bị chia, phần giữa mất, 2 phần còn lại liền mạch.
4. `ripple_markers=true` → marker sau range dịch đúng; marker trong range bị xoá.
5. `analyze_transcript_gaps(min_gap=0.8)` trên transcript có 5 gap (2 cái <0.8s) → trả đúng 3 gap.
6. Track locked → bỏ qua track đó, báo trong result, không crash.

## 8. Nơi thêm code

- `ripple_delete_range` → `src/tools/advanced.ts` (cạnh `ripple_delete`, `scene_edit_detection`) hoặc `src/tools/timeline.ts` (cạnh razor). Tái dùng helper razor của `razor_all_tracks` (#128) + QE-clip-count read-back.
- `analyze_transcript_gaps` → `src/tools/captions.ts` (cạnh `get_captions`).
- Đăng ký theo pattern object `toolName: { description, parameters, handler }` + cập nhật `src/dashboard.ts` (label tiếng Việt như các tool khác).
- Bump version + CHANGELOG theo lệ repo.

## 9. Rủi ro / lưu ý
- **QE DOM range-ripple**: cần Dev verify API thật trên Premiere 26.x (QE undocumented). Nếu không có range-ripple atomic → dùng fallback dịch-thủ-công (mục 4.3) nhưng test kỹ sync.
- **Linked clips**: dễ lệch nhất — ưu tiên test cặp V+A linked.
- **Undo**: bọc toàn bộ ripple_delete_range trong 1 undo group để user Ctrl+Z 1 phát hoàn tác cả range.
- **transcribe API**: đừng phụ thuộc `seq.transcribe` (đã gỡ) — luôn đi qua caption/get_captions.
- **Đừng nhồi phần ngữ nghĩa vào tool**: filler/lạc đề để Claude; tool chỉ làm phần đo được + thực thi cắt.
