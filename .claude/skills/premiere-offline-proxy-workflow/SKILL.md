---
version: 1.0.0
name: premiere-offline-proxy-workflow
description: |
  Khâu 1b — Quy trình xử lý offline media (footage mất link khi đổi
  drive, di chuyển thư mục, hệ thống TGLT chia /Volumes/Hi nhiều ổ
  cứng) + sinh proxy cho 4K nặng để timeline mượt. Recipe phát hiện
  offline, batch relink theo old-root → new-root, tạo proxy theo
  preset, toggle online/offline trước khi render. Dùng khi: "footage
  mất link", "media offline", "video không hiển thị", "đổi ổ cứng",
  "footage 4K nặng quá", "timeline lag", "scrub chậm", "tạo proxy",
  "chuyển sang proxy", "trở về full res". Sub-skill của
  premiere-rescue-footage. Phần setup project ban đầu → premiere-project-setup.
allowed-tools: Bash, Read, Write, Edit, TodoWrite
---

# Khâu 1b — Offline media + Proxy workflow

Hệ thống TGLT chia 5+ ổ cứng (/Volumes/Hi, /Volumes/Hi 1, …). Khi sang
máy khác hay rename folder, hàng loạt footage offline. Skill này cứu
nhanh + setup proxy đúng cách.

> **Quy tắc bất biến:** xử lý offline TRƯỚC khi grade/effect/export.
> Tool MCP chạy được trên offline clip nhưng không thấy frame thực →
> verify visual sẽ sai.

## Phần 1 — Offline media: phát hiện + relink

### Bước 1.1 — Phát hiện offline

```
check_offline_media()  # check sequence active
```
Hoặc:
```
get_offline_media()  # list toàn project, không chỉ sequence
```

Trả về: list `{ projectItemId, name, missingPath }`.

Nếu list trống → tất cả online, skip phần 1.

### Bước 1.2 — Phân loại theo root path

Output từ `get_offline_media` thường chia thành group cùng root:
- `/Volumes/OldDrive/PROJ/...` → drive bị unmount/đổi tên
- `/Users/old-user/Documents/...` → import từ máy khác

Group theo prefix chung để batch relink hiệu quả.

### Bước 1.3 — Relink

**Single file:**
```
relink_media(
  project_item_id = "<offline_id>",
  new_media_path = "/Volumes/Hi/...new_path.mp4"
)
```

**Batch (cùng root):** ĐANG GAP — Phase B sẽ ship `batch_relink_media`.
Hiện tại: vòng lặp manual qua `find_items_by_media_path` + `relink_media`.

Pattern manual hiện có:
```
1. find_items_by_media_path(path_pattern = "/Volumes/OldDrive/*")
   → list project_item_ids
2. For each: relink_media(id, new_path = id_old_path.replace("/Volumes/OldDrive", "/Volumes/Hi"))
```

### Bước 1.4 — Verify

```
get_offline_media()  # expect empty
```
Nếu còn → check path mới có tồn tại không, có thể typo case-sensitive
(`/Volumes/Hi` ≠ `/volumes/hi`).

### Special case — Dynamic Link AE comps

Footage import từ After Effects (Dynamic Link) **không** relink cùng
cách. Nếu offline → mở AE project, re-link trong AE, refresh Premiere.

## Phần 2 — Proxy generation (footage 4K nặng)

### Khi nào cần proxy?

| Footage | Cần proxy? | Lý do |
|---|---|---|
| 1080p 30fps H.264 | ❌ Không | Đủ nhẹ |
| 4K 30fps H.264 | ⚠️ Nếu lag scrub | Tuỳ máy |
| 4K 60fps H.264/H.265 | ✅ Nên | H.265 decode nặng |
| 4K Sony S-Log3 XAVC-S | ✅ Bắt buộc | Codec dày |
| 6K-8K RAW/ProRes | ✅ Bắt buộc | Không edit native được |
| 1080p ProRes | ❌ Không | Đã nhẹ |

Quy tắc nhanh: nếu scrub timeline lag, playback drop frame → tạo proxy.

### Bước 2.1 — Kiểm tra footage có proxy chưa

```
has_proxy(project_item_id)  # boolean
```

### Bước 2.2 — Generate proxy

Tool: `manage_proxies` (orchestrator)

Workflow điển hình:
```
manage_proxies(
  bin_id = "<bin chứa footage>",   # optional, default toàn project
  action = "create",                 # "create" | "attach" | "detach"
  preset = "H.264 1080p Proxy",      # AME preset name
  proxy_location = "<base dir>/<original-filename>_proxy.mp4"
)
```

AME chạy background, sinh proxy mp4 cạnh footage gốc. Sau khi xong,
Premiere tự attach proxy → toggle button (Settings menu) chọn "Use
Proxies" để dùng.

Note: tool action="create" submit qua AME queue (cần AME đang chạy).

### Bước 2.3 — Toggle online/offline (proxy vs full res)

Premiere có nút "Toggle Proxies" góc dưới preview monitor. Có thể bật
qua keyboard shortcut, MCP không expose toggle button trực tiếp.

**Quan trọng trước render:**
- Render BẰNG full-res (tắt proxy) để output đủ chất lượng.
- Render BẰNG proxy chỉ cho preview / draft (chất lượng thấp).

### Bước 2.4 — Naming convention proxy TGLT

Convention dùng trong [premiere-project-setup](../premiere-project-setup/SKILL.md):
- Proxy folder: `<root>/proxy/` (cạnh footage gốc)
- Proxy file: `<originalname>_proxy.mp4` (cùng tên + suffix)

Lý do: di chuyển drive cần relink cả original + proxy cùng cấu trúc.

### Bước 2.5 — Detach proxy khi không cần

```
detach_proxy(project_item_id)  # unlink proxy, giữ original
```

Khi nào detach:
- Sau khi finish project, xoá proxy giải phóng disk.
- Khi proxy bị offline mà original online — proxy stale, detach + tạo lại.

## Phần 3 — Set transcode on ingest (proxy tự động khi import)

Cho project mới, có thể bật transcode tự động: footage import → AME
generate proxy ngay.

```
set_transcode_on_ingest(
  enabled = true,
  preset = "H.264 1080p Proxy",
  proxy_location = "/Volumes/Hi/proxy/<project-name>/"
)
```

Khi nào dùng:
- Project lớn với 4K nhiều giờ footage → bật ngay từ đầu.
- Style C TVC podcast nhiều cam 4K → bắt buộc.

Khi nào TẮT:
- Project nhỏ <30 phút footage 1080p.
- Drive đầy không có chỗ chứa proxy.

## Recipe troubleshoot

### Footage offline sau khi chuyển sang máy khác

Pattern phổ biến TGLT:
1. Project tạo ở `/Volumes/Hi/PROJ_X` máy 1.
2. Mở project ở máy 2 → footage offline vì máy 2 mount drive là `/Volumes/Hi 1`.

Fix:
```
get_offline_media() → list
find_items_by_media_path("/Volumes/Hi/")
# rename root /Volumes/Hi → /Volumes/Hi 1
for each item: relink_media(id, new_path_with_new_root)
```

### Proxy stale (proxy offline, original online)

Detach + re-create:
```
detach_proxy(item_id)
manage_proxies(action="create", ...)
```

### Footage online nhưng Premiere báo "Media Pending" mãi

Cache Adobe corrupt. Fix:
1. Save project.
2. `flush_cache()` (tool MCP nếu có) hoặc thủ công xoá Media Cache.
3. Reopen project.

## Tích hợp với pipeline

- **Trước khâu 2-3 (cut):** check offline + relink hết. Nếu có 4K nặng, generate proxy.
- **Trước khâu 6 (color):** confirm online toàn bộ, vì color cần frame thực.
- **Trước khâu 8b (export):** TOGGLE OFF proxy → render full-res.
- **Sau khi finish:** consider `consolidate_and_transfer` để gom footage + project về 1 nơi (giảm rủi ro offline tương lai).

## Khi nào KHÔNG dùng skill này

- Setup project mới từ đầu → `premiere-project-setup` (skill này lo bin/sequence/import).
- Render final → `premiere-export-delivery` (mention toggle off proxy trong checklist).
- Footage hỏng (cháy/rung) không phải offline → `premiere-rescue-footage` route sang sub-skill khác.

## Limitation đã document

- **Toggle "Use Proxies" button** — UI-only, MCP không expose. Editor bấm thủ công khi cần.
- **AME queue trạng thái** — `manage_proxies` submit job, không poll completion. Đợi banner Premiere báo "Proxy ingest complete".
- **Dynamic Link AE relink** — chỉ relink Premiere-imported assets; AE Dynamic Link cần fix trong AE side.
