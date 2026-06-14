# 🔍 Báo Cáo Chẩn Đoán Lỗi — PremierePro-MCP v1.2.102

**Ngày kiểm tra:** 2026-06-09  
**Đường dẫn:** `C:\Users\PC\Downloads\New folder\PremierePro-MCP-windows-x64\`  
**Phiên bản exe:** 1.2.102 (98.67 MB, self-contained binary)  
**MCP client đã cấu hình:** Claude Desktop

---

## Tóm Tắt Kết Quả

| # | Mức độ | Vấn đề | Trạng thái |
|---|--------|--------|------------|
| 1 | 🔴 CRITICAL | Đường dẫn exe chứa **khoảng trắng** (`New folder`) | Có thể gây lỗi spawn process |
| 2 | 🔴 CRITICAL | MCP **chưa đăng ký** trong Antigravity (công cụ đang dùng) | Chỉ có trong Claude Desktop |
| 3 | 🟡 WARNING | Thiếu thư mục **sidecar/** | Headless tools không hoạt động |
| 4 | 🟡 WARNING | **ffmpeg** chưa có trên PATH | Headless tools cần ffmpeg |
| 5 | 🟢 INFO | CSInterface.js là **minimal shim** | Có thể thiếu API |

---

## ✅ Những Thứ Đã Hoạt Động Đúng

| Thành phần | Chi tiết |
|------------|----------|
| CEP Plugin đã cài | `%APPDATA%\Adobe\CEP\extensions\MCPBridgeCEP` ✔ (đủ 6 file) |
| PlayerDebugMode | Registry CSXS.8 → CSXS.16 = `1` ✔ |
| Premiere Pro | Đang chạy (PID 7820, khởi động 12:43) ✔ |
| EXE hoạt động | `premiere-pro-mcp.exe --version` → `1.2.102`, exit code 0 ✔ |
| Temp bridge dir | `%TEMP%\premiere-mcp-bridge` tồn tại ✔ (trống, không có file stale) |
| Claude Desktop config | Đã đăng ký đúng server `premiere-pro` ✔ |

---

## 🔴 Lỗi 1 — Đường Dẫn Chứa Khoảng Trắng (CRITICAL)

> [!CAUTION]
> Đường dẫn tới `premiere-pro-mcp.exe` nằm trong thư mục `New folder` — chứa **dấu cách**.
> Nhiều MCP client (bao gồm cả Claude Desktop) spawn process bằng cách split command string theo whitespace, dẫn tới lỗi **"file not found"** hoặc **crash khi khởi động**.

**Đường dẫn hiện tại:**
```
C:\Users\PC\Downloads\New folder\PremierePro-MCP-windows-x64\premiere-pro-mcp.exe
```

**Trong Claude Desktop config:**
```json
{
  "mcpServers": {
    "premiere-pro": {
      "command": "C:\\Users\\PC\\Downloads\\New folder\\PremierePro-MCP-windows-x64\\premiere-pro-mcp.exe"
    }
  }
}
```

### 🛠 Cách sửa

Di chuyển toàn bộ thư mục `PremierePro-MCP-windows-x64` tới đường dẫn **không có khoảng trắng**, ví dụ:

```
C:\Tools\PremierePro-MCP\
```

Sau đó cập nhật config Claude Desktop:
```json
{
  "mcpServers": {
    "premiere-pro": {
      "command": "C:\\Tools\\PremierePro-MCP\\premiere-pro-mcp.exe"
    }
  }
}
```

> [!IMPORTANT]
> Sau khi di chuyển, **chạy lại `install.bat`** để cập nhật CEP plugin path và registry.

---

## 🔴 Lỗi 2 — MCP Chưa Đăng Ký Trong Antigravity (CRITICAL)

> [!CAUTION]
> Nếu bạn đang dùng **Antigravity** (công cụ hiện tại) chứ không phải Claude Desktop, thì MCP server `premiere-pro` **chưa được đăng ký** ở đây.

**File config Antigravity:** `C:\Users\PC\.gemini\config\mcp_config.json`  
**Nội dung hiện tại:** Rỗng (0 bytes)

### 🛠 Cách sửa

Thêm config vào file `C:\Users\PC\.gemini\config\mcp_config.json`:

```json
{
  "mcpServers": {
    "premiere-pro": {
      "command": "C:\\Tools\\PremierePro-MCP\\premiere-pro-mcp.exe"
    }
  }
}
```

*(Dùng đường dẫn mới sau khi sửa Lỗi 1)*

---

## 🟡 Lỗi 3 — Thiếu Thư Mục `sidecar/` (WARNING)

> [!WARNING]
> README ghi rõ: *"Headless tools (local transcribe, loudnorm, concat, autosub) run only if a sidecar/ folder is present."*
> Thư mục `sidecar/` **không tồn tại** trong package.

**Ảnh hưởng:** Các tool sau sẽ **không hoạt động**:
- `transcribe` — phiên âm audio
- `loudnorm` — chuẩn hóa âm lượng
- `concat` — nối video/audio
- `autosub` — tự động tạo phụ đề

### 🛠 Cách sửa

Hỏi đồng nghiệp (dev) xem:
- `sidecar/` có được gửi kèm trong package gốc không?
- Có cần download riêng không?
- Nếu team không dùng các headless tool này thì có thể bỏ qua.

---

## 🟡 Lỗi 4 — ffmpeg Chưa Có Trên PATH (WARNING)

> [!WARNING]
> `ffmpeg` không được tìm thấy trên PATH. Đây là dependency bắt buộc cho các headless tools.

### 🛠 Cách sửa

1. Tải ffmpeg từ [https://ffmpeg.org/download.html](https://ffmpeg.org/download.html) (bản Windows build)
2. Giải nén, copy `ffmpeg.exe` vào thư mục trong PATH (ví dụ `C:\Tools\ffmpeg\bin`)
3. Thêm vào PATH:
   ```
   Hệ thống > Biến môi trường > Path > Thêm C:\Tools\ffmpeg\bin
   ```
4. Restart terminal để kiểm tra: `ffmpeg -version`

> Lỗi này chỉ ảnh hưởng nếu bạn cần các headless tools (xem Lỗi 3). Nếu không, có thể bỏ qua.

---

## 🟢 Lỗi 5 — CSInterface.js Là Bản Minimal Shim (INFO)

File [CSInterface.js](file:///C:/Users/PC/Downloads/New%20folder/PremierePro-MCP-windows-x64/cep-plugin/CSInterface.js) chỉ là **bản rút gọn** (71 dòng) thay vì bản đầy đủ của Adobe (~1800+ dòng). Bản này chỉ implement 3 method:

- `evalScript()` ✔
- `getHostEnvironment()` ✔
- `getSystemPath()` ✔

**Ảnh hưởng tiềm ẩn:** Nếu `main.js` hoặc code nào đó gọi các API khác của CSInterface (ví dụ `addEventListener`, `requestOpenExtension`, `closeExtension`, v.v.) thì sẽ lỗi `undefined is not a function`.

**Đánh giá:** Dựa trên code [main.js](file:///C:/Users/PC/Downloads/New%20folder/PremierePro-MCP-windows-x64/cep-plugin/main.js), chỉ dùng `evalScript()` → **bản shim đủ dùng**. Đây là vấn đề minor.

---

## 🔄 Quy Trình Sửa Lỗi Đề Xuất

```mermaid
flowchart TD
    A["1. Di chuyển thư mục<br/>→ C:\Tools\PremierePro-MCP\"] --> B["2. Chạy lại install.bat"]
    B --> C["3. Cập nhật MCP config<br/>(Claude Desktop &/or Antigravity)"]
    C --> D["4. Restart Premiere Pro"]
    D --> E["5. Window → Extensions → MCP Bridge"]
    E --> F["6. Click Start Bridge"]
    F --> G["7. Restart MCP client"]
    G --> H{"Test: gọi tool<br/>premiere-pro"}
    H -->|✔ Hoạt động| I["✅ Done!"]
    H -->|✘ Lỗi| J["Kiểm tra log<br/>trong MCP Bridge panel"]
```

---

## ✅ Checklist Sau Khi Sửa

- [ ] Thư mục nằm ở path không có khoảng trắng
- [ ] Chạy lại `install.bat` thành công
- [ ] Config MCP client đã cập nhật path mới
- [ ] Premiere Pro đã restart
- [ ] MCP Bridge panel hiện trong Window → Extensions
- [ ] Nhấn "Start Bridge" → status dot xanh (Connected)
- [ ] Premiere status dot xanh (hiện version)
- [ ] MCP client restart và thấy server `premiere-pro`
- [ ] Test gọi một tool đơn giản (ví dụ: lấy tên project)
