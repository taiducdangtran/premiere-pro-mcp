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

## 2. Quy tắc Live Probe

Trước khi khẳng định một API / tool hoạt động được:

- Luôn **live-probe** thực tế thay vì chỉ dựa vào tài liệu hoặc code cũ
- Dùng `execute_extendscript` hoặc `execute_uxp` để verify trực tiếp trên host
- **Code tồn tại ≠ API hoạt động** trên phiên bản host hiện tại

---

## 3. Quy tắc Sandbox

- Không bao giờ test thao tác mutating trực tiếp trên project thật
- Tạo sequence `SANDBOX` throwaway để test mọi thao tác có thể gây thay đổi
- Verify xong rồi mới apply lên project thật

---

## 4. Quy tắc Version

- Host Premiere hiện tại: **26.2.2**
- Một số API bị remove kể từ 25.4 — luôn verify trước khi dùng
- Khi đề cập API, ghi rõ version đã verify: `(verified 26.2.2)`

---

## 5. Scope

- Chỉ sửa file trong `/premiere-pro-mcp/` trừ khi được cho phép rõ ràng
- Read-only với các repo khác (after-effects-mcp, v.v.)
- Bug fix repo khác cần xác nhận trước

---

*File này được đọc bởi mọi AI assistant làm việc trong repo này.*
*Cập nhật lần cuối: 2026-06-22*
