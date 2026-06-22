---
version: 1.1.0
name: premiere-stock-fetch
description: |
  Router lấy stock asset miễn phí từ Pexels (video + photo), Unsplash
  (photo), Icons8 (icon + 3D illustration), Pixabay (sfx/music fallback,
  v1.2.63 curl bypass), và Freesound (SFX + music) khi catalog TGLT
  local không có asset cần. Dùng tool `stock_search` + `stock_download`
  của Premiere MCP. Pattern: query catalog local TRƯỚC qua
  premiere-asset-library → nếu không có → TRANSLATE keyword Việt → English
  → search stock API → user pick → download → import_media vào Premiere.
  Triggers tiếng Việt: "kiếm video stock X", "tải SFX whoosh", "có
  nhạc nền nào", "tìm ảnh sản phẩm trên Pexels", "stock free", "asset
  online", "lấy hiệu ứng âm thanh từ Freesound", "Pixabay có nhạc nào",
  "tìm tiếng vù", "kiếm BGM upbeat", "video stock nguồn nước", "tìm icon
  free", "lấy icon 3D", "biểu tượng miễn phí", "icon cho infographic",
  "3D illustration Icons8".
  Triggers English: "find stock video", "download SFX whoosh",
  "search Pexels for kitchen", "find royalty-free music", "get
  background music", "stock photo", "Freesound search", "Pixabay
  music", "fetch SFX impact", "find b-roll footage", "Icons8 icon",
  "3D illustration", "icon for infographic", "free icon png". KHÔNG dùng
  cho: asset đã có trong TGLT catalog (→ premiere-asset-library), tạo
  asset AI mới (→ higgsfield-*), Envato (chưa support V1).
allowed-tools: Bash, Read, Write, Edit, TodoWrite
---

# TGLT — Stock fetch từ Pexels / Unsplash / Icons8 / Pixabay / Freesound

Skill này bổ trợ [premiere-asset-library](../premiere-asset-library/SKILL.md) —
khi user cần asset mà catalog local KHÔNG có, hoặc cần thêm variety.
V1 cover 3 nền tảng FREE official API.

## Setup (chỉ làm 1 lần)

1. Lấy API token từ 3 platform:
   - **Pexels:** https://www.pexels.com/api/ → đăng ký, copy API Key.
   - **Pixabay:** https://pixabay.com/api/docs/ → đăng ký, copy API key (profile).
   - **Freesound:** https://freesound.org/apiv2/apply/ → đăng ký app, copy API token.

2. Tạo / edit file `.env` tại `premiere-pro-mcp/.env` (gitignored, không commit token):
   ```
   PEXELS_API_KEY=<paste here>
   PIXABAY_API_KEY=<paste here>
   FREESOUND_API_KEY=<paste here>
   UNSPLASH_ACCESS_KEY=<paste here>
   ICONS8_API_KEY=<paste here>          # https://icons8.com/api → đăng ký, copy token
   STOCK_OUTPUT_DIR=/Volumes/Hi/SOURCE/_STOCK_API   # optional, default
   ```

   **Icons8 free tier:** ký miễn phí tại icons8.com/api → nhận token. Attribution bắt
   buộc: thêm "Icon by [Icons8](https://icons8.com)" vào video description khi publish.

   **Pixabay curl bypass (v1.2.63):** adapter dùng curl subprocess thay Node fetch để
   bypass Cloudflare. Cài curl-impersonate để đáng tin cậy hơn:
   ```bash
   brew install curl-impersonate
   ```
   System curl cũng work cho nhiều config CF nhưng không đảm bảo 100%.

3. **Default output path (v1.2.61+):** `<active-project-dir>/_STOCK/<source>/<type>/` —
   asset tải xuống nằm CẠNH project Premiere đang mở. Dễ quản lý: project
   move đi đâu, asset đi theo đó.

   Fallback chain (nếu không có project active):
   - `STOCK_OUTPUT_DIR` env var (override toàn cục)
   - `/Volumes/Hi/SOURCE/_STOCK_API/` (TGLT shared cache cũ)
   - `~/Documents/premiere-stock-api/` (final fallback)

## Pattern (3 bước)

### Bước 1 — Check catalog local TRƯỚC

Đừng vội search online. TGLT đã có 144k asset indexed:

```
# Check qua premiere-asset-library skill
node query-assets.mjs --category sfx --text "<keyword>" --limit 5
```

Nếu có match → import trực tiếp, skip stock fetch.

### Bước 2 — Search stock API (nếu local thiếu)

**⚠️ Quan trọng — auto translate Vietnamese → English:** 3 platform đều
index English. Claude PHẢI tự dịch keyword Việt → English trước khi gọi
`stock_search`. KHÔNG hỏi user "translate giúp" — tự làm và show user
keyword đã dùng.

| User nói | Claude query (English) |
|---|---|
| "tiếng vù" | "whoosh" |
| "tiếng đập" | "impact thud" |
| "tiếng beep" | "beep notification" |
| "nhạc nền vui tươi" | "upbeat corporate" |
| "nhạc chill" | "chill lofi ambient" |
| "video nhà bếp hiện đại" | "modern kitchen interior" |
| "video lò nướng" | "oven baking kitchen appliance" |
| "video máy lọc nước" | "water filter purifier" |
| "ảnh sản phẩm tối giản" | "minimalist product photo" |
| "tiếng giọt nước" | "water drop droplet" |
| "tiếng gió" | "wind ambient" |
| "transition chuyển cảnh" | "whoosh transition swoosh" |

```
stock_search(
  query = "whoosh impact transition",  # ALWAYS English
  type = "sfx",                         # "video" | "photo" | "music" | "sfx"
  source = "auto",                      # default — route theo type
  limit = 10
)
```

Show user kết quả tìm kiếm + KEYWORD ĐÃ DÙNG để user biết Claude đã
translate gì — nếu sai, user có thể correct.

Ví dụ output:
> "Đã search keyword English: **whoosh impact transition**.
> Tìm thấy 5 SFX từ Freesound. Top 3:
> 1. 'Big Impact With Swoosh' 13s CC-BY-NC ⚠️ (NC = không commercial)
> 2. 'Dark Muffled Impact' 14s CC-BY
> 3. 'Transition Hit Whoosh' 4s CC0 ✅
>
> Bạn chọn cái nào?"

**Routing logic V2 (v1.2.63):**
| Type | Provider (order) | Note |
|---|---|---|
| video | Pexels | High-quality, commercial OK |
| photo | Pexels → Unsplash | Pexels: product/commercial style; Unsplash: artistic/lifestyle. Set `aggregate=true` query CẢ HAI |
| sfx | Freesound → Pixabay | Freesound first (CC license per-sound); Pixabay fallback (curl bypass) |
| music | Freesound → Pixabay | Cùng chain. Pixabay có nhạc free phong phú hơn Freesound |
| icon/3D illustration | **Icons8 (explicit)** | Set `source="icons8"`, `type="photo"`. Prefix query: "3d home", "ios search", "fluent star" |

Icons8 KHÔNG trong auto-route (quá specific) — gọi explicit: `stock_search(query="3d water drop", type="photo", source="icons8")`

**Aggregate mode cho photo** — query cả Pexels lẫn Unsplash để có variety:
```
stock_search(query="modern kitchen", type="photo", aggregate=true, limit=5)
# → up to 10 results (5 từ Pexels + 5 từ Unsplash)
```
Pexels nghiêng product-shot/clean; Unsplash nghiêng moody/lifestyle. Khác
nhau rõ rệt — TGLT Style A (showcase) → Pexels; Style B (presenter
lifestyle) → Unsplash; Style C (TVC) tuỳ scene.

Output: array `{ id, source, type, title, download_url, preview_url, license, width, height, duration_seconds, author, page_url }`.

**Aggregate mode** — query CẢ 2 provider để có variety:
```
stock_search(query, type, source="auto", aggregate=true, limit=10)
# → up to 20 results (10 từ mỗi provider hỗ trợ type đó)
```

### Bước 3 — User pick + download

Present top 3-5 result với title + duration + preview URL. User chọn 1 →:

```
stock_download(
  id = "<result.id>",
  source = "<result.source>",
  type = "<result.type>",
  download_url = "<result.download_url>"   # optional optimization — bypass resolve
)
# Returns: { path, sizeBytes, ext, savedInto, hint }
# savedInto: "project" (default) | "override" | "env" | "premiere-default" | "home-fallback"
```

Default save về `<projectDir>/_STOCK/<source>/<type>/<source>_<id>.<ext>` — cạnh project
Premiere đang mở. Mở project khác → asset tải về folder project khác. Trường hợp
không có project active, dùng fallback path.

### Bước 4 — Import vào Premiere

```
mcp__premiere-pro__import_media(
  paths = ["<stock_download.path>"]
)
```

Sau đó dùng như footage thường (add_to_timeline, apply_lut, …).

## Use case TGLT thực tế

### "Tìm SFX whoosh cho transition Style A"
```
1. node query-assets.mjs --category sfx --text "swoosh" → kiểm catalog
2. Nếu thiếu: stock_search(query="whoosh", type="sfx", source="auto")
   → ưu tiên Freesound, fallback Pixabay
3. Present 3-5 sound, user pick (nghe qua preview_url)
4. stock_download → import_media → add vào A3 SFX track
```

### "Cần BGM upbeat 30s cho TVC ngắn"
```
1. node query-assets.mjs --category music --text "upbeat" → kiểm
2. Stock: stock_search(query="upbeat corporate 30s", type="music")
   → Pixabay first (chỉ Pixabay có music free trong V1)
3. Filter result: duration_seconds 25-35s
4. Download + import vào A2 BGM track
```

### "Tìm video stock nguồn nước cho cảnh chuyển"
```
1. node query-assets.mjs --topic water --type video → catalog đã có ~2.2k
   (thường đủ; skip stock fetch)
2. Nếu cảnh đặc thù: stock_search(query="water filter close-up", type="video")
   → Pexels first
3. Download mp4 1080p → import → add V1 timeline
```

### "Photo sản phẩm tham khảo"
```
stock_search(query="kitchen appliance", type="photo", source="pexels", limit=5)
→ download → drop into V3 reference layer, blur background
```

## License (luôn check trước khi commercial use)

| Provider | License | Attribution? |
|---|---|---|
| Pexels | Pexels License | Không bắt buộc, suggested |
| Unsplash | Unsplash License | Không bắt buộc, suggested |
| Pixabay | Pixabay Content License | Không bắt buộc |
| Freesound | Per-sound CC license | **Bắt buộc** check page_url → license URL trong result |
| **Icons8** | Icons8 Free License | **Bắt buộc** — "Icon by [Icons8](https://icons8.com)" trong video description |

**Freesound đặc biệt:** mỗi sound có license riêng (CC0, CC-BY, CC-BY-NC).
- CC0: free anyway
- CC-BY: phải credit author trong description video
- CC-BY-NC: KHÔNG dùng cho commercial (TGLT đa số commercial → tránh)

V1 không tự filter — Claude đọc `result.license` (URL string) khi present
cho user; nếu thấy `/nc/` trong URL → cảnh báo.

## Limitation V2 (cập nhật 2026-05-25, v1.2.63)

- **Pixabay curl bypass** — v1.2.63 đổi từ Node fetch sang curl subprocess để
  bypass Cloudflare. Cài `brew install curl-impersonate` để đảm bảo hơn
  (Chrome TLS fingerprint). System curl là fallback. Nếu vẫn 403 → CF config
  thay đổi → re-spike.
- **Icons8 attribution** — gọi `source="icons8"` khi cần icon/3D illustration.
  Attribution bắt buộc: "Icon by Icons8". ICONS8_API_KEY required.
- **Freesound full-resolution** — V1 dùng preview-HQ-MP3 (~256kbps). Original
  format (WAV/FLAC) cần OAuth2 user flow — defer V2.
- **Envato** — chưa support, cần subscription.
- **YouTube Audio Library** — chưa, sẽ wrap qua yt-dlp khi Phase B.
- **Rate limit handling** — V1 throw error khi hit limit; V2 sẽ retry với backoff.
- **Cache deduplication** — V1 không check file đã tồn tại; ghi đè. V2 sẽ
  check + skip download nếu cùng filename.
- **Vietnamese keywords** — 3 platform đều index English tốt hơn. Tip: translate
  trước khi search ("swoosh" thay vì "tiếng vù").

## Verified working V1

| Platform | Asset type | Status | Smoke test result |
|---|---|---|---|
| Pexels | video | ✅ Reliable | 3 results "Pexels video by Kindel Media" 16s |
| Pexels | photo | ✅ Reliable | 3 results "Elegant minimalist skincare" 4000×5328 |
| Freesound | sfx | ✅ Reliable | 3 results "Big Impact With Swoosh" 13s |
| Freesound | music | ✅ Reliable | 3 results "Upbeat Corporate" 116s |
| Pixabay | sfx/music | ⚠️ curl bypass, cần test | Routing lại qua curl subprocess v1.2.63 — cần smoke test mới |
| Icons8 | icon/3D illustration (photo) | 🟡 REQUIRES ICONS8_API_KEY | Explicit: source="icons8", type="photo"; prefix "3d", "ios", "fluent" |

## Khi nào KHÔNG dùng skill này

- Asset đã có trong catalog local → `premiere-asset-library`.
- Cần tạo asset độc nhất (logo, character) → `higgsfield-*` (AI gen).
- MOGRT/template Premiere/AE → `premiere-graphics-mogrt` + `ae-from-idea`.
- LUT cụ thể (S-Log3→Rec.709) → đã có trong catalog (`category=lut_color`).

## Tài liệu tool

- `stock_search` — search across 3 free platform với auto-routing.
- `stock_download` — download asset by ID + source → return local path.
- Source: [src/tools/stock.ts](../../src/tools/stock.ts) (premiere-pro-mcp v1.2.60+).
