---
version: 1.0.0
name: premiere-export-delivery
description: |
  Khâu 8b — Xuất bản & bản dọc theo phong cách TGLT: render 16:9, tạo bản dọc
  9:16 bằng auto_reframe, sửa đồ hoạ lệch trên bản dọc, render queue, đặt tên
  file xuất. Dùng khi: "xuất video", "render", "làm bản dọc 9:16", "auto
  reframe", "export sequence", "thêm vào render queue", "xuất 2 tỉ lệ".
  Một phần thư viện dựng video TGLT (hub: premiere-video-editing).
allowed-tools: Bash, Read, Write, Edit, TodoWrite
---

# Khâu 8b — Xuất bản & bản dọc

**Mọi project xuất 2 tỉ lệ:** ngang 16:9 và dọc 9:16.

## Trước khi xuất
- [ ] Render preview, kiểm tra Warp Stabilizer đã phân tích xong.
- [ ] Nghe + xem full 1 lượt, sửa lỗi.
- [ ] `save_project`.

## Xuất bản ngang 16:9
- `add_to_render_queue` → `get_render_queue_status`, hoặc `export_sequence` /
  `export_direct`.
- Tên file: `<STT>. <Tên> [SOF-xxxx]` (xem `Format xuất Premiere.jpg` trong
  `#EDITOR/Premiere Pro` nếu cần preset cụ thể).

## Tạo bản dọc 9:16
1. `duplicate_sequence` bản ngang → đổi tên hậu tố `_(Dọc)`.
2. `auto_reframe_sequence` đưa nội dung về 1080×1920, motion bám chủ thể.
3. **Sửa tay** — text/lower-third/đồ hoạ bị crop hoặc lệch → reposition bằng
   `apply_transform`. Áp khung overlay `Khung 9-16` (track V5).
4. Grade giữ nguyên từ bản ngang (đã copy theo `duplicate_sequence`).
5. Xuất riêng, file hậu tố `_(Dọc)`.

## Bản dọc cho social
Hook 0–3s; subtitle vertical luôn bật; text to cho mobile; nhịp nhanh hơn.

## Checklist hoàn tất
- [ ] Xuất 16:9
- [ ] Tạo + sửa tay bản dọc 9:16, áp khung 9-16
- [ ] Xuất 9:16 (hậu tố `_(Dọc)`)
- [ ] `save_project` lần cuối
