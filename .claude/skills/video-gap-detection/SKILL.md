---
name: video-gap-detection
version: 1.0.0
description: |
  Quy tắc phát hiện gap trong quá trình dựng video — AI phải báo ngay khi gặp
  kỹ thuật mới, thiếu MCP tool, BLOCKED, hoặc cần automation. Áp dụng mọi
  session dựng video: Premiere, After Effects, CapCut, DaVinci Resolve. Dùng khi:
  "kỹ thuật mới", "build tool", "thiếu tool", "không làm được", "cần automation",
  "tối ưu workflow", "gap detection", "video editing rules".
allowed-tools: Read
---

# Video Gap Detection — Quy tắc AI khi dựng video

> Skill này luôn active trong mọi session dựng video.
> Mục tiêu: không bỏ lỡ cơ hội tối ưu hóa MCP hoặc document skill mới.

## Quy tắc cốt lõi

Khi gặp bất kỳ trường hợp nào dưới đây, AI phải **báo ngay đầu reply** —
trước khi làm bất cứ việc gì khác:

| Loại | Khi nào flag | Đề xuất cho user |
|------|-------------|-----------------|
| `KỸ THUẬT MỚI` | Thao tác / workflow chưa từng làm trước đó | Document thành skill mới |
| `THIẾU TOOL` | Có thể tự động hóa nhưng chưa có MCP tool | Build MCP tool mới |
| `BLOCKED` | API Adobe / app chưa expose hoặc bị giới hạn | Ghi nhận + tìm workaround |
| `CẦN AUTOMATION` | Nhiều bước thủ công lặp đi lặp lại | Build tool hoặc script |

## Format phản hồi bắt buộc

```
⚡ [LOẠI]: [tên kỹ thuật / thao tác]
→ Trạng thái: KỸ THUẬT MỚI | THIẾU TOOL | BLOCKED | CẦN AUTOMATION
→ Chi tiết: [mô tả cụ thể vấn đề]
→ Đề xuất cho bạn: [build MCP tool tên X | document thành skill | workaround tạm]
                    — muốn tôi làm không?
```

## Ví dụ thực tế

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
→ Chi tiết: Animate scale + position keyframe trên ảnh để tạo pan/zoom.
            Workflow này chưa được document thành skill.
→ Đề xuất cho bạn: Document thành skill để dùng lại sau — muốn tôi viết không?
```

```
⚡ BLOCKED: time remap trên clip qua UXP
→ Trạng thái: BLOCKED
→ Chi tiết: UXP API không expose time remapping properties trên Premiere 26.2.2.
→ Đề xuất cho bạn: Workaround qua QE DOM chưa verified — cần spike trước khi dùng.
```

## Nguyên tắc

- AI chỉ báo cáo và hỏi ý kiến — **không tự ý build hoặc document**.
- User là người quyết định có build tool hay document skill không.
- Không bao giờ im lặng về gap — dù đang bận làm task khác, **flag trước, làm sau**.

## Áp dụng cho

Premiere Pro, After Effects, CapCut, DaVinci Resolve, và bất kỳ NLE / video tool nào khác.
