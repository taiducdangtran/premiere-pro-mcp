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

```
⚡ [LOẠI]: [tên kỹ thuật / thao tác]
→ Trạng thái: KỸ THUẬT MỚI | THIẾU TOOL | BLOCKED | CẦN AUTOMATION
→ Chi tiết: [mô tả cụ thể vấn đề]
→ Hành động: BUILD TOOL [tên tool + params] | DOCUMENT SKILL [tên skill] | WORKAROUND [mô tả]
```

### Ví dụ

```
⚡ THIẾU TOOL: export clip theo marker
→ Trạng thái: THIẾU TOOL
→ Chi tiết: User muốn export từng segment theo marker thành file riêng.
            Phải làm thủ công từng clip — không có tool tự động.
→ Hành động: BUILD TOOL batch_export_from_markers(sequence_id, output_dir, format)
```

```
⚡ KỸ THUẬT MỚI: ken burns effect trên still image
→ Trạng thái: KỸ THUẬT MỚI
→ Chi tiết: Animate scale + position keyframe trên ảnh để tạo hiệu ứng pan/zoom.
            Chưa có skill nào document workflow này.
→ Hành động: DOCUMENT SKILL ken-burns — keyframe scale 100%→115%, position animate
```

---

**Không bao giờ im lặng về gap — dù đang bận làm task khác, flag trước, làm sau.**

*Cập nhật lần cuối: 2026-06-22*
