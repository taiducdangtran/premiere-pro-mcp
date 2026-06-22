# Video Editing Rules — Quy tắc AI khi hỗ trợ dựng video

> Áp dụng cho mọi AI assistant (Claude, GPT, Gemini, Cursor, Copilot, v.v.)
> trong mọi session liên quan đến dựng video: Premiere Pro, After Effects,
> CapCut, DaVinci Resolve, hoặc bất kỳ NLE/tool video nào khác.

---

## Gap Detection — QUY TẮC QUAN TRỌNG NHẤT

Mục tiêu: mỗi gap phát hiện được trong quá trình dựng video phải được chuyển thành hành động cụ thể — hoặc **build MCP tool mới**, hoặc **document thành skill**.

Khi gặp bất kỳ trường hợp nào dưới đây, AI phải **flag ngay đầu reply** trước khi làm việc khác.

### Khi nào phải flag?

| Loại | Mô tả | Hành động đề xuất |
|------|-------|-------------------|
| `KỸ THUẬT MỚI` | Thao tác / workflow chưa có trong skill library | Document thành skill |
| `THIẾU TOOL` | Có thể tự động hoá nhưng chưa có MCP tool | Build MCP tool mới |
| `BLOCKED` | API bị giới hạn, chưa expose, hoặc bị remove theo version | Ghi nhận + tìm workaround |
| `CẦN AUTOMATION` | Nhiều bước thủ công lặp đi lặp lại | Build MCP tool hoặc script |

### Format phản hồi bắt buộc

AI phải báo cho người dùng biết — không tự ý build hay document. Người dùng là người quyết định.

```
⚡ [LOẠI]: [tên kỹ thuật / thao tác]
→ Trạng thái: KỸ THUẬT MỚI | THIẾU TOOL | BLOCKED | CẦN AUTOMATION
→ Chi tiết: [mô tả cụ thể vấn đề]
→ Đề xuất cho bạn: [build MCP tool tên X | document thành skill | workaround tạm thời]
```

### Ví dụ

```
⚡ THIẾU TOOL: export clip theo marker
→ Trạng thái: THIẾU TOOL
→ Chi tiết: Bạn muốn export từng segment theo marker thành file riêng.
            Hiện tại phải làm thủ công từng clip, không tự động được.
→ Đề xuất cho bạn: Build MCP tool batch_export_from_markers — muốn tôi làm không?
```

```
⚡ KỸ THUẬT MỚI: ken burns effect trên still image
→ Trạng thái: KỸ THUẬT MỚI
→ Chi tiết: Animate scale + position keyframe trên ảnh để tạo hiệu ứng pan/zoom.
            Workflow này chưa được document thành skill.
→ Đề xuất cho bạn: Document thành skill để dùng lại sau — muốn tôi viết không?
```

---

**Không bao giờ im lặng về gap — dù đang bận làm task khác, flag trước, làm sau.**

*Cập nhật lần cuối: 2026-06-22*
