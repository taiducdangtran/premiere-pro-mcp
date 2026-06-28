---
version: 1.0.0
name: premiere-asset-library
description: |
  Tra cứu catalog MOGRT/SFX/LUT/overlay asset của TGLT trên /Volumes/Hi.
  Dùng khi cần tìm asset có sẵn trước khi build mới: "có MOGRT lower-third nào
  không?", "tìm SFX pop/swoosh", "LUT nào cho Sony log?", "overlay nào phù hợp
  Style A?". Khi /Volumes/Hi không mount → trả 0 match → pipeline fallback:
  stock_search (SFX/video) hoặc ae-from-idea (MOGRT mới).
  Triggers: "tìm MOGRT", "có sẵn asset nào", "library có gì", "catalog",
  "query asset", "MOGRT có sẵn", "SFX library", "LUT TGLT". Một phần thư
  viện dựng video TGLT (hub: premiere-video-editing). KHÔNG dùng để build asset
  mới — dùng ae-from-idea (MOGRT) hoặc premiere-stock-fetch (SFX/video).
allowed-tools: Bash, Read, mcp__premiere-pro__query_tglt_asset_library, mcp__premiere-pro__get_available_mogrts, mcp__premiere-pro__import_mogrt, mcp__premiere-pro__import_mogrt_from_library
---

# premiere-asset-library — Tra cứu catalog asset TGLT

**Catalog root path (verified 2026-05-25):**

> ⚠️ `/Volumes/Hi` là tên drive của team TGLT — mỗi máy/user có thể khác. Kiểm tra: `ls /Volumes/` để xác nhận tên drive thực tế.

```
/Volumes/Hi/#EDITOR/Premiere Pro/Premiere MCP Video Editor/1- MOGRT and Library/library/
```

⚠️ Lưu ý folder name có **`1- `** ở đầu và có **`/library/`** ở cuối — đừng quên.

**Số liệu thực tế (đếm live):** 393 file `.mogrt` thuần · 65 file `.aep` (ở folder AE riêng) · 8 file `.cube` LUT.

## Trạng thái drive

```bash
ls /Volumes/Hi 2>/dev/null && echo "MOUNTED" || echo "OFFLINE"
```

- **MOUNTED** → query bình thường
- **OFFLINE** → mọi query trả 0 match → dùng fallback bên dưới

---

## Cách query

### 1. Qua MCP tool (Premiere đang mở)

```
query_tglt_asset_library(
  category: "mogrt" | "sfx" | "lut" | "overlay" | "font" | "all",
  type?: string,          // sub-type vd "lower_third", "callout", "title"
  tag?: string,           // vd "style-a", "premiere-composer", "sony-log"
  includeOffline?: false  // default false — chỉ trả asset đang mount
)
```

### 2. Qua get_available_mogrts (MOGRT đang install trong Premiere)

```
get_available_mogrts()
```

Trả tất cả MOGRT trong Essential Graphics library — bao gồm cả MOGRT đã import
từ /Volumes/Hi và MOGRT từ Adobe Stock.

---

## Catalog structure thực tế (13 danh mục đánh số)

Bên trong `…/1- MOGRT and Library/library/`:

| Folder | Nội dung |
|---|---|
| `00_README.md` | Index ghi chú thủ công |
| `00_TGLT/` | MOGRT brand TGLT (logo, intro chuẩn) |
| `01_INTRO_OUTRO/` | Mở đầu / kết thúc video |
| `02_TITLE/` | Title card (Subtitle 1/3/7…) |
| `03_LOWER_THIRD/` | Lower third (giới thiệu chuyên gia) |
| `04_CALLOUT_POPUP/` | Mũi tên chỉ, hộp pop-up |
| `07_SFX/` | MOGRT có sẵn nhạc (`Music.mogrt`) |
| `08_LUT_COLOR/` | MOGRT áp LUT màu |
| `09_LOGO_REVEAL/` | Logo reveal animation |
| `10_INFOGRAPHIC/` | Đồ hoạ infographic |
| `11_MOGRT/` | MOGRT generic |
| `12_ELEMENT_PACK/` | Element bổ trợ |
| `_wishlist/` | Danh sách MOGRT muốn build thêm |

**AE template riêng** (không phải MOGRT — file `.aep`/`.aegraphic`):
`/Volumes/Hi/#EDITOR/After Effects/02_TEMPLATES/` → 7 nhóm: ELEMENT-PACK, GRAPHIC, LOGO-ANIMATION, SLIDE-SHOW, TEXT-3D, TEXT-ANIMATION, TITLE.

**LUT riêng:**
`/Volumes/Hi/#EDITOR/...` → 8 file `.cube` (chưa có folder thống nhất, scan toàn drive khi cần).

---

## MOGRT hay dùng theo Style

### Style A — Showcase/Unboxing (editor ĐỨC)
| Loại | File điển hình | Track |
|---|---|---|
| Title card | `Title 01.mogrt` | V3 |
| Lower third | `Lower Third 01.mogrt` | V3 |
| Callout / chỉ điểm | `Callout Arrow 01.mogrt` | V3-V4 |
| Infographic bar | `Info Bar 01.mogrt` | V3 |
| Outro CTA | `End Card 01.mogrt` | V3 |

### Style B — Presenter Review (editor HUY DƯƠNG)
| Loại | File điển hình | Track |
|---|---|---|
| Name tag MC | `Name Tag MC 01.mogrt` | V3 |
| Chapter divider | `Chapter 01.mogrt` | V3 |
| Fact callout | `Fact Box 01.mogrt` | V3 |

### Style C — TVC/Branding (editor PVH)
| Loại | File điển hình | Track |
|---|---|---|
| Logo reveal | `Logo Reveal 01.mogrt` | V4 |
| Brand title | `Brand Title 01.mogrt` | V3 |
| Stinger | `Stinger 01.mogrt` | V3 |

---

## Import MOGRT sau khi có path

```
import_mogrt(
  mogrt_path: "/Volumes/Hi/#EDITOR/Premiere Pro/Premiere MCP Video Editor/1- MOGRT and Library/library/03_LOWER_THIRD/<File>.mogrt",
  start_seconds: 12.5,
  video_track: 2,          // V3 mặc định (track index 2)
  text_slot: "Source Text" // default; kiểm tra get_mogrt_properties trước
)
```

Hoặc dùng `import_mogrt_from_library` nếu MOGRT đã install trong Essential
Graphics của Premiere.

---

## Fallback khi drive offline hoặc query trả 0

| Nhu cầu | Fallback |
|---|---|
| SFX / nhạc nền | `premiere-stock-fetch` → Freesound/Pexels Audio |
| B-roll / stock video | `premiere-stock-fetch` → Pexels Video/Unsplash |
| MOGRT mới custom | `ae-from-idea` → build pipeline AE-MCP |
| MOGRT generic đơn giản | `add_text_overlay` trực tiếp Premiere |

---

## Workflow chuẩn (có drive)

```
1. ls /Volumes/Hi → confirm MOUNTED
2. query_tglt_asset_library(category="mogrt", type="lower_third") → lấy path
3. get_mogrt_properties(mogrt_path) → kiểm tra text slots, param names
4. import_mogrt(mogrt_path, start_seconds, video_track, text_slot)
5. set_mogrt_property(clip_id, property_name, value) → điền nội dung
```

## Workflow fallback (drive offline)

```
1. ls /Volumes/Hi → OFFLINE
2. Thông báo user: "Drive /Volumes/Hi chưa mount — dùng fallback"
3. Nếu MOGRT: gọi ae-from-idea để build fresh
4. Nếu SFX/music: gọi premiere-stock-fetch
5. Nếu chỉ cần text đơn giản: add_text_overlay trực tiếp
```
