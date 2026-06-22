---
version: 1.0.0
name: premiere-captions
description: |
  Caption và phụ đề trong Premiere Pro: import SRT, tạo caption track, chỉnh
  timing/text, export đa platform. Dùng khi: "thêm phụ đề", "caption",
  "subtitle", "import SRT", "xuất phụ đề", "SRT file", "VTT", "phụ đề
  tiếng Việt", "burn-in subtitle", "chỉnh caption". Một phần thư viện
  dựng video TGLT (hub: premiere-video-editing). Transcribe giọng nói →
  speech-to-text trước, rồi dùng skill này để import kết quả vào Premiere.
allowed-tools: Bash, Read, Write, Edit, TodoWrite
---

# premiere-captions — Caption & Phụ Đề

## Chọn workflow

| Tình huống | Workflow |
|---|---|
| Đã có SRT từ speech-to-text | Import SRT → chỉnh → export |
| Cần transcribe từ đầu | Dùng `speech-to-text` trước → rồi import SRT |
| Thêm caption thủ công | Tạo caption track → add từng caption |
| Burn-in phụ đề vào video | Export → chọn "Burn Captions Into Video" |

---

## 1. Import SRT vào Premiere

```
# Import SRT đã có (từ speech-to-text hoặc dịch tay)
import_captions(
  sequenceName="Main Sequence",
  filePath="/path/to/subtitles.srt",
  format="SRT",          # "SRT" | "VTT" | "SCC" | "TTML"
  trackName="Captions"
)
```

Premiere tự tạo caption track và map timing từ SRT.

---

## 2. Tạo Caption Track thủ công

```
create_caption_track(
  sequenceName="Main Sequence",
  trackName="Captions VIE",
  format="SRT"
)
```

---

## 3. Add / Update Caption

```
# Thêm 1 caption mới
add_caption(
  sequenceName="Main Sequence",
  trackName="Captions VIE",
  text="Xin chào, đây là video hướng dẫn.",
  startTime=1.5,    # giây
  endTime=3.2
)

# Chỉnh nội dung hoặc timing
update_caption(
  sequenceName, trackName, captionIndex=0,
  text="Xin chào! Đây là video hướng dẫn.",
  startTime=1.4,
  endTime=3.5
)

# Xem tất cả captions
get_captions(sequenceName, trackName="Captions VIE")
```

---

## 4. Export Caption

```
# Export ra SRT (YouTube, Facebook)
export_captions(
  sequenceName="Main Sequence",
  trackName="Captions VIE",
  outputPath="/export/video_captions.srt",
  format="SRT"
)

# Export VTT (web player, HTML5)
export_captions(sequenceName, trackName, outputPath="captions.vtt", format="VTT")

# Export SCC (broadcast, legacy)
export_captions(sequenceName, trackName, outputPath="captions.scc", format="SCC")
```

---

## 5. Platform Targets TGLT

| Platform | Format | Ghi chú |
|---|---|---|
| YouTube | SRT | Upload riêng trong Studio → auto-sync |
| TikTok | Burn-in | TikTok không hỗ trợ file phụ đề riêng |
| Facebook | SRT | Upload trong Creator Studio |
| Web/CMS | VTT | HTML5 `<track>` element |
| TV/Broadcast | SCC | Closed caption chuẩn |

**Burn-in cho TikTok:**
```
# Export sequence với caption burned in
export_sequence(
  sequenceName,
  outputPath="/export/tiktok_with_captions.mp4",
  burnInCaptions=True,
  captionTrack="Captions VIE"
)
```

---

## 6. Workflow hoàn chỉnh: Transcript → Phụ Đề YouTube

```
# B1: Transcribe (nếu chưa có SRT)
# → dùng speech-to-text skill

# B2: Import SRT vào Premiere
import_captions("Main Sequence", "/path/transcript.srt", format="SRT")

# B3: Review + chỉnh
captions = get_captions("Main Sequence", "Captions")
# Xem các caption có timing sai → update_caption từng cái

# B4: Export SRT cho YouTube
export_captions("Main Sequence", "Captions",
  outputPath="/delivery/video_vie.srt", format="SRT")

# B5: Export riêng bản burn-in cho TikTok
export_sequence("Main Sequence",
  outputPath="/delivery/tiktok.mp4", burnInCaptions=True)
```

---

## Lưu ý

- Caption API trên Premiere 26.2.2 có giới hạn: một số thao tác style (font, màu, vị trí)
  cần làm thủ công trong Essential Graphics panel — MCP chưa expose đầy đủ.
- Số ký tự/dòng tối ưu: ≤42 ký tự/dòng, ≤2 dòng/caption, ≥1s mỗi caption.
- Phụ đề tiếng Việt: dùng font Unicode (không dùng font VNI/TCVN cũ — mất dấu).
