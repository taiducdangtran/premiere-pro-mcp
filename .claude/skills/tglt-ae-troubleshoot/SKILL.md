---
version: 1.0.0
name: tglt-ae-troubleshoot
description: |
  Xử lý sự cố thường gặp khi dùng After Effects MCP (Claude điều khiển After Effects), giải
  thích tiếng Việt đời thường cho người KHÔNG phải editor. Dùng khi: "tool không
  chạy", "không kết nối được AE", "bị treo/đứng", "vừa thêm tool mà gọi không
  được", "chữ tiếng Việt mất dấu", "render lỗi", "catalog không tìm thấy",
  "queueInAME treo", "sao chậm thế", "lỗi ... là sao". Mỗi mục: TRIỆU CHỨNG →
  CÁCH XỬ LÝ ngắn gọn. Triggers: "lỗi", "không chạy", "treo", "đứng", "fix",
  "sự cố", "sao bị", "troubleshoot". Một phần thư viện dựng video TGLT.
  Mới bắt đầu → tglt-ae-onboarding. Thuật ngữ khó → tglt-ae-glossary.
allowed-tools: Read, mcp__ae-mcp__get_project_info
---

# tglt-ae-troubleshoot — Gỡ rối After Effects MCP (cho người ngoài ngành)

> Cách dùng (cho Claude): tìm triệu chứng khớp → đưa **cách xử lý ngắn**, giọng
> đời thường. Nếu cần, gọi `get_project_info` để kiểm tra AE còn kết nối không.
> Tất cả lỗi dưới đây đúc từ sự cố thật của dự án After Effects MCP.

## A. Kết nối / khởi động

| Triệu chứng | Cách xử lý |
|---|---|
| **"Make sure After Effects is running" / tool không phản hồi** | (1) After Effects đã mở chưa? (2) Panel After Effects MCP đã mở chưa: `Window > Extensions > After Effects MCP`. (3) Nếu vừa mở panel, thử lại sau 2–3 giây. |
| **Vừa kiểm tra kết nối thì chậm ~20–30s rồi mới trả lời** | Bình thường lần gọi ĐẦU sau khi panel "ngủ" — panel thức dậy mất vài giây. Lần sau sẽ nhanh. |
| **Tool MỚI vừa build xong nhưng Claude báo không có tool đó** | Cần `/restart` Claude Code **một lần** để nhận diện tool mới (đừng `pkill` — bị chặn). Sửa generator/tool xong: build → `/restart`. Chỉ cần reload panel AE khi sửa phần chạy trong AE (host.jsx). |

## B. Treo / chậm / "đứng hình"

| Triệu chứng | Cách xử lý |
|---|---|
| **Lệnh "treo" ~60 giây rồi báo lỗi mơ hồ** | Gần như chắc chắn **có hộp thoại AE bật ngầm** đang chặn (Save As / chọn file / "font thiếu" / "footage thiếu" / Choose LUT). → **Chuyển sang After Effects, tìm cửa sổ pop-up, bấm Cancel/Close** để giải phóng. Các tool hay gây: save_project, open_project, import_footage, apply_lut, mogrtify_existing_aep. |
| **Render/phân tích lâu** | Render (xuất file) + Warp Stabilizer + analyze chạy ngầm, tốn thời gian theo độ dài/độ nét. Không phải treo — chờ, hoặc dùng comp/đoạn ngắn để test. |

## C. Chữ / Font tiếng Việt

| Triệu chứng | Cách xử lý |
|---|---|
| **Chữ tiếng Việt mất dấu / ô vuông** | Gọi `set_vietnamese_font_safe` trên comp → tự đổi sang font hỗ trợ dấu (BeVietnamPro / SVN-Gilroy). Hoặc `audit_missing_fonts` để xem font nào thiếu. |
| **Phụ đề dài bị tràn khung** | Point text không tự xuống dòng → chia segment ngắn (~42 ký tự/dòng) khi tạo `generate_subtitles_from_transcript`. |

## D. Render / xuất file / MOGRT

| Triệu chứng | Cách xử lý |
|---|---|
| **MOGRT nhập vào Premiere mà không sửa được gì** | Comp chưa "mở" property nào ra Essential Graphics. → `add_property_to_essential_graphics` (vd Source Text, màu) rồi xuất lại. Chạy `validate_for_mogrt_export` trước cho chắc. |
| **Render H.264 không đúng bitrate mong muốn** | Script không set được bitrate tuỳ ý — `render_h264_advanced` chọn template gần nhất. Muốn chính xác: tạo preset H.264 trong AE 1 lần rồi dùng `render_composition` với tên template đó. |
| **Cần ProRes / DPX / EXR nhưng tool báo "no template"** | Máy chưa có preset OM cho format đó. Làm theo hướng dẫn tool trả về: tạo preset 1 lần trong AE (Output Module > Format) rồi gọi lại với `template="..."`. |
| **PNG sequence: `saveFrameToPng` không ra file** | Quirk đã biết của AE 26 — `suggest_color_grade` tự chuyển sang render-queue (X-Factor) nên vẫn ra ảnh. Không cần làm gì. |
| **"Send to AME" treo / không chạy trên Mac** | `queueInAME` hỏng trên macOS AE 2025+. → dùng `render_composition` / `render_h264_advanced` (render thẳng trong AE). `send_to_ame` trên Mac tự fallback render native + cảnh báo. |

## E. Asset / Catalog / Library

| Triệu chứng | Cách xử lý |
|---|---|
| **`query_tglt_asset_library` báo "Catalog not found" / 0 asset** | (1) Ổ ngoài `/Volumes/Hi` đã gắn chưa? (2) Path đúng là `EDITOR` (KHÔNG có `#`). Có thể đè bằng biến môi trường `TGLT_CATALOG_PATH`. |
| **Thư mục command `ae-mcp-commands/` phình to** | Chạy `npm run clean:queue` (xoá file IPC cũ > 60 phút; `--all` để xoá hết). |

## F. Khi không rõ lỗi gì

1. Bảo Claude **kiểm tra kết nối** (`get_project_info`) — còn trả về project là AE vẫn sống.
2. Chạy `audit_project_health` — soi missing footage/font/effect/expression lỗi/comp hỏng một lượt.
3. Chạy `npm run smoke` (terminal) — kiểm server MCP + đếm tool còn nguyên (không cần mở AE).

---
*Người dùng không phải dân kỹ thuật → giải thích đời thường, trả lời tiếng Việt. Liên quan: quy trình reload (build → /restart) ở memory `ae-mcp-reload-workflow`.*
