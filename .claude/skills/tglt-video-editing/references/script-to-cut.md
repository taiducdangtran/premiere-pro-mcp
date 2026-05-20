# Dựng theo kịch bản — đọc transcript để cắt timeline

Quy trình "text-based editing": dùng kịch bản gốc + transcript có timecode để
quyết định cắt timeline cho đúng lời nói. Áp chủ yếu cho **Style B (Presenter
Review)** và mọi video có voice-over / có thoại.

---

## 1. Agent xử lý được gì — chỗ nào cần tai người

Agent **không nghe được audio**. Nhưng "không nghe" ≠ "không dùng được audio" —
audio vẫn biến thành **dữ liệu** (số + timecode) để agent dùng. Chia quyết định
làm ba loại:

| Loại quyết định | Ai xử lý | Dựa vào |
|---|---|---|
| **Văn bản** — câu vấp, câu lặp, từ đệm ("à/ờ/ừm"), nói lạc đề, sai kịch bản | Agent tự làm | transcript |
| **Đo được** — khoảng lặng/dead air, take yếu hơi (năng lượng thấp), nhịp BGM | Agent làm, qua dữ liệu | ffmpeg trích từ audio (mục 5) |
| **Phải nghe** — take nào diễn hay hơn, ngữ điệu, cảm xúc, đọc sai/ngọng, hụt hơi | **Editor nghe** | agent xuất clip ngắn, để dòng `LISTEN` |

Quy tắc: agent **không đoán** loại "phải nghe". Gặp chỗ đó → xuất một đoạn audio
ngắn cho editor nghe + để dòng `LISTEN` trong cut-list, không tự quyết.

Hình ảnh thì ngược lại — agent **xem được**: `export_frame` xuất frame ra ảnh,
agent kiểm tra được nét/mờ, người có nhìn máy, bố cục… khi cần.

**Nguyên tắc bất biến:** không bao giờ `ripple_delete` mù. Luôn ra cut-list +
đánh marker để editor duyệt trước, rồi mới thực thi. Transcript tiếng Việt sai
lệch tuỳ phiên bản Premiere — luôn đối chiếu cột TRANSCRIPT trước khi duyệt.

---

## 2. Pipeline 5 bước

```
Footage ─┬─ transcribe_sequence ──→ transcript + timecode ──┐
         └─ export WAV + ffmpeg ──→ bản đồ lặng/năng lượng ─┤
                          Brief (Format A, editor đưa) ──────┤
                                                             ▼
        Agent align: câu nào / take nào / cắt ở đâu / chỗ nào cần nghe
                                                             ▼
              Cut-list (Format B) ── editor duyệt ── thực thi
```

1. **Lấy transcript** — `transcribe_sequence` cho sequence có thoại, rồi
   `get_caption_tracks` + `get_captions` để đọc transcript kèm timecode.
   Với footage một file dài: thêm `scene_edit_detection` để có sẵn điểm tách cảnh.
2. **Trích tín hiệu audio** — xuất audio sequence ra WAV, chạy ffmpeg lấy bản đồ
   khoảng lặng + năng lượng (mục 5). Biến audio thành dữ liệu agent dùng được.
3. **Align** — agent map từng dòng `[L#]` trong Brief vào đoạn transcript khớp
   nhất, xác định IN/OUT, đánh dấu đoạn thừa là `RIPPLE`, đoạn cần nghe là `LISTEN`.
4. **Duyệt** — agent trả cut-list (Format B) + gọi `add_marker` tại mỗi điểm cắt
   để editor mở Premiere soi trực tiếp. Editor reply `OK` hoặc sửa từng dòng.
5. **Thực thi** — sau khi duyệt: cắt + ripple-delete (xem mục 6).

---

## 3. Format A — Brief dựng (editor đưa cho agent)

Hai kiểu, dùng tuỳ quy mô. **A1 — Brief gọn** cho tác vụ cắt lẻ một timeline có
sẵn. **A2 — Storyboard brief** (bảng 7 cột) cho dự án dựng nguyên từ đầu.

### A1 — Brief gọn

Một file markdown. Mỗi dòng thoại gắn tag ý đồ; không ghi tag thì mặc định
`keep:best | trim:breath`.

```markdown
# BRIEF
sequence: Review_LocA_16x9      # tên sequence trong Premiere
style: B                        # A=showcase/unboxing, B=presenter review
ratio: 16:9

## SCRIPT
[L1] hook | keep:best | trim:tight
Máy lọc này thay đổi cách bạn uống nước mỗi ngày.

[L2] intro | keep:all | trim:breath
Xin chào, hôm nay mình review máy lọc tổng X.

[L3] demo | broll:lap_rap.mp4 | cut:on-beat
Lắp đặt chỉ mất năm phút, không cần thợ.

[L4] CUT
(đoạn nói lan man về bảo hành — bỏ hẳn)
```

### Header

| Field | Ý nghĩa |
|---|---|
| `sequence` | Tên sequence đích trong Premiere (agent dùng `findSequenceByName` fuzzy) |
| `style` | `A` hoặc `B` — quyết định nhịp cắt (xem `methodology.md`) |
| `ratio` | `16:9` hoặc `9:16` |

### Tag trên mỗi dòng `[L#]`

| Tag | Tác dụng |
|---|---|
| `keep:best` | Có nhiều take, agent giữ take **sạch nhất theo chữ** (ít vấp/đệm) |
| `keep:all` | Giữ mọi take của câu này (không loại) |
| `keep:take2` | Chỉ định cứng take số 2 (1-based, theo thứ tự xuất hiện trên timeline) |
| `trim:tight` | Cắt sát mép từ đầu/cuối, không chừa khoảng lặng |
| `trim:breath` | Chừa ~0.2s nhịp thở mỗi đầu (mặc định) |
| `broll:<file>` | Đoạn này sẽ đắp b-roll — agent giữ tiếng, đánh marker để ghép sau |
| `cut:on-beat` | Điểm cắt nên rơi vào phách BGM (cần BGM đã có trên timeline) |
| `[L#] CUT` | Cả dòng này bỏ hẳn khỏi timeline |

Nhãn vai trò (`hook`, `intro`, `demo`…) chỉ để editor dễ đọc — agent bỏ qua khi
align, không bắt buộc.

### A2 — Storyboard brief (bảng 7 cột)

Đây là brief sản xuất thật của editor TGLT — bảng kịch bản phân cảnh. Editor đưa
nguyên bảng (Google Sheet, ảnh chụp, hoặc paste markdown table). Bảy cột:

| Cột | Nội dung | Agent dùng để |
|---|---|---|
| **STT** | số thứ tự đoạn | thứ tự clip trên timeline |
| **PHÂN ĐOẠN** | tên chương ("Mở đầu", "Thiết kế"…) | đặt marker chương |
| **VOICE (V.O)** | lời voice-over (in đậm) | kịch bản đích — đặt VO, transcribe, cắt theo lời |
| **QUAY** | hướng dẫn quay | đã quay xong → chỉ đọc tham khảo để chọn take |
| **REF** | video/ảnh mẫu | agent xem được ảnh tĩnh, **không** xem được video |
| **DỰNG** | TEXT HIỂN THỊ + YÊU CẦU DỰNG | text overlay + thao tác dựng (phân loại dưới) |
| **TAKENOTE** | số hiệu clip nguồn + đường dẫn VO | map ra clip thật trong bin |

**Giải mã cột TAKENOTE** — số = đuôi tên file clip:
- Quy ước camera ghi ở đầu cột (vd "Source 2 số là A6400"): số **2 chữ số** →
  clip camera A6400. `27` → dò trong bin clip có tên chứa `A6400` + `0027`.
- Số khác độ dài → camera/nguồn khác (vd `6607`, `612`).
- Agent dò bằng `search_project_items` / `find_project_item_by_name`. Không thấy
  → liệt kê ra hỏi editor, **không đoán bừa**.
- Đường dẫn VO cũng nằm ở cột này (vd "VO: 7140 folder SOF-2025-01413").

**Phân loại YÊU CẦU DỰNG** — agent làm tới đâu:

| Nhóm | Ví dụ trong brief | Agent xử lý |
|---|---|---|
| ✅ Tự động (MCP) | ráp đoạn, cắt VO, text overlay, Cross Dissolve, chèn b-roll, split-screen 4 ô | làm trọn |
| 📦 Cần asset có sẵn | intro/outro "style cuckoo", MOGRT pop-up | editor đưa file → agent import & đặt |
| ❌ Ngoài tầm MCP | đồ hoạ 3D "cut xuyên lõi lọc", "mô phỏng 7 tấm điện cực" | việc After Effects — agent chỉ ghép khi đã có bản render |

Quy trình A2 vẫn ra **cut-list (Format B)** để duyệt như A1. Khác biệt: mỗi dòng
gắn thêm `STT` của brief; dòng nhóm 📦/❌ để `ACTION` = `HOLD` (chừa chỗ + marker
ghi rõ "chờ asset X") thay vì cắt.

**Trước khi chạy A2, agent cần:** project `.prproj` đã import footage + VO (hoặc
folder để `import_folder`); quy ước đặt tên clip để giải mã TAKENOTE; folder asset
(intro/outro, MOGRT, đồ hoạ 3D đã render).

---

## 4. Format B — Cut-list (agent trả về để duyệt)

Bảng cố định, kèm marker đã đánh trên timeline. Timecode theo display format của
sequence.

```
SEG  LINE  IN          OUT         ACTION   TRANSCRIPT (đối chiếu)        NOTE
01   L1    00:00:04:10 00:00:07:02 KEEP     "máy lọc này thay đổi..."    take 2, sạch
02   --    00:00:07:02 00:00:09:18 RIPPLE   "ờ... à khoan"               vấp, bỏ
03   L2    00:00:09:18 00:00:14:00 KEEP     "xin chào hôm nay mình..."   chừa 0.2s thở
04   L4    00:00:30:00 00:00:48:12 RIPPLE   "về bảo hành thì..."         lan man, bỏ
05   L5    00:01:02:00 00:01:09:10 LISTEN   "công suất lọc rất mạnh"     2 take giống chữ → nghe seg05.wav
```

| Cột | Nội dung |
|---|---|
| `SEG` | Số thứ tự đoạn, liên tục theo timeline |
| `LINE` | Dòng `[L#]` trong Brief, hoặc `--` nếu là đoạn thừa không thuộc kịch bản |
| `IN` / `OUT` | Timecode điểm cắt trên sequence |
| `ACTION` | `KEEP` giữ · `RIPPLE` cắt rồi ripple-delete · `BROLL` giữ tiếng, chờ đắp hình · `LISTEN` agent chưa quyết, editor phải nghe clip xuất kèm · `HOLD` chừa chỗ, chờ asset/đồ hoạ ngoài MCP |
| `TRANSCRIPT` | Trích transcript thật tại đoạn đó — để editor đối chiếu agent có đọc đúng không |
| `NOTE` | Lý do quyết định; với `LISTEN` ghi tên file clip đã xuất |

Editor duyệt: reply `OK` để chạy toàn bộ, hoặc sửa dòng cụ thể
(vd "SEG 02 đổi thành KEEP", "SEG 04 OUT lùi về 00:00:45:00"). Với dòng `LISTEN`,
editor nghe clip rồi chỉ định (vd "SEG 05 giữ take 1"). Agent cập nhật cut-list
rồi mới thực thi — **không thực thi khi còn dòng `LISTEN` chưa được trả lời.**

---

## 5. Trích tín hiệu audio thành dữ liệu

Agent không nghe, nhưng `ffmpeg` biến audio thành con số có timecode. Yêu cầu:
máy có `ffmpeg`/`ffprobe` (kiểm tra: `which ffmpeg`).

1. Xuất audio của sequence ra WAV: `export_sequence` / `encode_file` với preset
   audio-only (hoặc `export_direct`). Ghi nhớ start time của sequence để cộng bù.

2. **Bản đồ khoảng lặng** — tìm dead air, nhịp thở, chỗ trim sát:
   ```
   ffmpeg -i seq.wav -af silencedetect=noise=-35dB:d=0.3 -f null - 2>&1 | grep silence_
   ```
   `noise` = ngưỡng (dB), `d` = thời lượng tối thiểu coi là lặng (giây).

3. **Năng lượng / loudness** — phát hiện take yếu hơi, chỗ tiếng nhỏ:
   ```
   ffmpeg -i seq.wav -af ebur128=framelog=verbose -f null - 2>&1 | grep M:
   ```
   hoặc `volumedetect` lấy mean/max khi cần so hai take cùng câu.

4. **Nhịp BGM** (cho tag `cut:on-beat`) — ffmpeg không dò beat sẵn:
   - Editor cho biết **BPM** → agent dựng lưới phách từ điểm beat-1; hoặc
   - Cài `aubio` (`brew install aubio`) → `aubiotrack bgm.wav` ra timecode phách.

5. **Xuất clip cho dòng `LISTEN`** — cắt riêng đoạn cần nghe để editor không phải
   tua cả timeline:
   ```
   ffmpeg -i seq.wav -ss <IN> -to <OUT> -c copy seg05.wav
   ```

Mọi timecode ffmpeg trả về là **offset trong file WAV** — cộng start time của
sequence để ra timecode timeline.

---

## 6. Thực thi cắt + ripple-delete (sau khi duyệt)

Chỉ chạy khi editor đã `OK` cut-list. Trình tự an toàn:

1. `save_project` — tạo mốc snapshot để undo nếu cần.
2. Xử lý các đoạn `RIPPLE` **từ cuối timeline về đầu** (timecode giảm dần) — để
   việc xoá đoạn sau không làm lệch timecode các đoạn chưa xử lý.
3. Mỗi đoạn `RIPPLE`:
   - `razor_all_tracks` tại `IN` và tại `OUT` (cắt cả track video + audio linked).
   - `get_clip_at_position` xác nhận đúng clip cần xoá.
   - `ripple_delete` đoạn nằm giữa hai vết cắt.
4. Đoạn `BROLL`: chỉ `add_marker` (loại comment, ghi tên file b-roll) — không cắt,
   không xoá. Việc ghép hình lên V2 làm ở bước riêng.
5. `get_timeline_gaps` kiểm tra không còn khoảng chết ngoài ý muốn.
6. `save_project` lần nữa.

Nếu transcript sai lệch nhiều (cột TRANSCRIPT không khớp lời thật) → dừng, báo
editor, không cắt tiếp.

---

## 7. Tool map nhanh

| Việc | Tool MCP / lệnh |
|---|---|
| Tạo transcript có timecode | `transcribe_sequence` |
| Đọc transcript | `get_caption_tracks`, `get_captions` |
| Tách cảnh tự động | `scene_edit_detection` |
| Xuất audio WAV để phân tích | `export_sequence`, `encode_file`, `export_direct` |
| Phân tích audio (lặng/loudness/clip) | `ffmpeg` qua Bash — xem mục 5 |
| Xuất frame để agent xem hình | `export_frame`, `capture_frame` |
| Soi timeline / clip | `get_full_sequence_info`, `get_clip_at_position`, `get_timeline_gaps` |
| Đánh dấu điểm cắt để duyệt | `add_marker` |
| Cắt | `razor_all_tracks`, `razor_timeline_at_time`, `split_clip` |
| Xoá đoạn thừa | `ripple_delete` |
| Snapshot | `save_project` |
