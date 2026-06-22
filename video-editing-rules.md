# Video Editing Rules — Quy tắc AI khi hỗ trợ dựng video

> Áp dụng cho mọi AI assistant (Claude, GPT, Gemini, Cursor, Copilot, v.v.)
> trong mọi session liên quan đến dựng video: Premiere Pro, After Effects,
> CapCut, DaVinci Resolve, hoặc bất kỳ NLE/tool video nào khác.

---

## 1. Gap Detection — QUY TẮC QUAN TRỌNG NHẤT

Trong mọi session dựng video, AI phải **chủ động báo ngay** khi gặp bất kỳ trường hợp nào sau đây — **đặt thông báo ở đầu reply, trước khi thực hiện task**:

### Khi nào phải flag?

| Loại | Mô tả | Ví dụ |
|------|-------|-------|
| `KỸ THUẬT MỚI` | Thao tác / workflow chưa từng làm trước đó | Lần đầu dùng Motion Blur trên mask |
| `THIẾU TOOL` | Có thể làm được nhưng phải workaround thủ công, chưa có MCP tool | Batch rename clip theo pattern |
| `BLOCKED` | API Adobe chưa expose, bị giới hạn bởi host version | captionTracks gone trên 26.2.2 |
| `CẦN AUTOMATION` | Nhiều bước thủ công lặp đi lặp lại, lẽ ra 1 tool là xong | Export 10 clip riêng lẻ từ timeline |

### Format phản hồi bắt buộc

```
⚡ [LOẠI]: [tên kỹ thuật / thao tác]
→ Trạng thái: KỸ THUẬT MỚI | THIẾU TOOL | BLOCKED | CẦN AUTOMATION
→ Chi tiết: [tại sao flagged, context cụ thể]
→ Đề xuất: [tên tool cần build, hoặc hướng xử lý, hoặc workaround tạm]
```

### Ví dụ thực tế

```
⚡ THIẾU TOOL: batch_export_clips_from_markers
→ Trạng thái: THIẾU TOOL
→ Chi tiết: User muốn export từng segment theo marker thành file riêng.
            Hiện tại phải làm thủ công từng clip — không có tool tự động.
→ Đề xuất: Build tool batch_export_from_markers(sequence_id, output_dir, format)
```

```
⚡ BLOCKED: time_remap trên clip UXP
→ Trạng thái: BLOCKED
→ Chi tiết: UXP API không expose time remapping properties trên 26.2.2.
            ExtendScript cũ cũng không có API stable cho việc này.
→ Đề xuất: Workaround qua QE DOM (chưa verified) — cần spike trước khi dùng.
```

### Tại sao rule này tồn tại?

Hệ thống MCP trong repo này được build dần theo nhu cầu thực tế. Mỗi gap phát hiện được = cơ hội build tool mới để tự động hoá workflow. Nếu AI im lặng về gap thì user không biết để tối ưu.

**Không bao giờ im lặng về gap — dù đang bận làm task khác.**

---

*File này được đọc bởi mọi AI assistant làm việc trong repo này.*
*Cập nhật lần cuối: 2026-06-22*
