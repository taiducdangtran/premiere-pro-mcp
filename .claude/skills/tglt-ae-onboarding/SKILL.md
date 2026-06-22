---
version: 1.0.0
name: tglt-ae-onboarding
description: |
  Hướng dẫn LẦN ĐẦU dùng After Effects MCP (điều khiển After Effects qua Claude) cho người
  KHÔNG phải editor. Dùng khi người dùng mới bắt đầu / hỏi "bắt đầu từ đâu",
  "After Effects MCP là gì", "làm sao để Claude dựng trong After Effects", "cần chuẩn bị
  gì", "sao nó không chạy lần đầu". Giải thích bằng tiếng Việt đời thường: nó
  làm được gì, cách diễn đạt yêu cầu, cần mở sẵn gì trong AE, và đi tiếp đâu.
  Triggers: "bắt đầu", "lần đầu", "onboarding", "After Effects MCP là gì", "hướng dẫn dùng",
  "chuẩn bị gì", "setup AE". Một phần thư viện dựng video TGLT.
  Lỗi/sự cố → tglt-ae-troubleshoot. Thuật ngữ khó → tglt-ae-glossary.
  Dựng đồ hoạ/MOGRT thật → tglt-ae-from-idea.
allowed-tools: Read, mcp__ae-mcp__get_project_info, mcp__ae-mcp__list_compositions
---

# tglt-ae-onboarding — Bắt đầu với After Effects MCP (cho người ngoài ngành)

> Skill này để **dẫn người mới**: After Effects MCP là gì, làm được gì, nói thế nào để
> Claude tự dựng. **Không dựng gì** — chỉ hướng dẫn + (tuỳ chọn) kiểm tra kết nối.

## 1. After Effects MCP là gì? (1 câu)

Là cây cầu cho **Claude điều khiển After Effects giúp bạn**: bạn mô tả bằng lời,
Claude bấm máy dựng chữ chạy, logo bay, khung chú thích, phụ đề, đổi màu… **Bạn
không cần biết After Effects.**

## 2. Cần chuẩn bị gì (1 lần)

1. **Mở After Effects** trên máy.
2. **Mở panel After Effects MCP**: trong AE vào `Window > Extensions > After Effects MCP` (panel phải đang mở thì Claude mới "nói chuyện" được với AE).
3. Xong. Giờ chỉ cần nói yêu cầu.

> Muốn chắc đã kết nối? Bảo Claude "kiểm tra kết nối AE" → nó gọi `get_project_info`, trả về tên project là OK.

## 3. Cách nói yêu cầu (quan trọng nhất)

Cứ nói tự nhiên như nhờ một bạn editor. Claude cần ~3 ý, thiếu đâu nó hỏi lại:

- **Cái gì** — chữ gì / logo nào / loại đồ hoạ nào (tên góc dưới, tựa đề, chú thích, phụ đề…)
- **Trông sao** — phong cách (hiện đại / sang / trẻ), màu, to nhỏ
- **Dùng ở đâu** — video ngang (YouTube) hay dọc (TikTok/Reels), dài bao lâu

**Ví dụ một câu đủ ý:**
> "Làm khung tên góc dưới cho anh Đức – Kỹ sư lọc nước, kiểu hiện đại, tông xanh thương hiệu, video ngang, hiện ~4 giây."

## 4. Làm được gì (menu nhanh)

| Muốn… | Cứ nói kiểu… |
|---|---|
| Khung tên góc dưới | "làm lower third cho [tên] – [chức danh]" |
| Tựa đề mở đầu | "làm tựa đề 'Hướng dẫn lắp máy lọc'" |
| Chú thích/popup chỉ vào vật | "bật chú thích mũi tên ghi 'Van xả đáy'" |
| Logo bay vào | "cho logo TGLT hiện ra đầu video" |
| Chuyển động cho lớp | "cho cái này bay vào từ trái, bounce nhẹ" *(→ apply_motion_recipe)* |
| Phụ đề theo lời thoại | "tạo phụ đề từ bản ghi lời này" *(→ generate_subtitles_from_transcript)* |
| Gợi ý chỉnh màu | "xem khung này gợi ý màu giúp" *(→ suggest_color_grade)* |
| Xuất file đăng | "xuất ra mp4 để đăng" |

## 5. Đi tiếp đâu

- **Hỏi nghĩa từ khó** (precomp, easing, MOGRT…) → skill `tglt-ae-glossary`
- **Dựng đồ hoạ/MOGRT mới** (Claude hỏi 5 câu rồi dựng) → skill `tglt-ae-from-idea`
- **Gặp lỗi / không chạy** → skill `tglt-ae-troubleshoot`
- **Dựng nguyên video trên Premiere** (cắt/ghép/nhạc) → skill `tglt-video-editing`

## 6. 3 điều nên biết trước

- **Sửa lại dễ**: đồ hoạ thường xuất dạng MOGRT → sang Premiere gõ lại chữ là xong, không phải mở lại AE.
- **Một số việc phải tự bấm trong AE**: tách nền (Roto Brush), xoá vật (Content-Aware Fill)… Adobe bắt làm tay — Claude sẽ nói rõ "đến bước này bạn bấm trong AE".
- **Vừa thêm tool mới mà gọi không được?** Cần `/restart` Claude Code một lần (xem `tglt-ae-troubleshoot`).

---
*Người dùng không phải dân kỹ thuật → giải thích jargon trong ngoặc, trả lời tiếng Việt. Đây chỉ là skill dẫn đường; muốn dựng thật thì chuyển sang skill phù hợp ở mục 5.*
