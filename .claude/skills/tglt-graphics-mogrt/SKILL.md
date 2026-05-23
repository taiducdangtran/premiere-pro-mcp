---
version: 1.0.0
name: tglt-graphics-mogrt
description: |
  Khâu 8a — Đồ hoạ & MOGRT theo phong cách TGLT: title, lower-third, callout/
  popup, infographic, intro/outro, logo, áp MOGRT, text overlay, đồ hoạ giải
  thích. Dùng khi: "dựng title", "thêm lower third", "làm callout", "popup",
  "infographic", "áp MOGRT", "text overlay", "intro outro", "logo reveal",
  "đồ hoạ giải thích". Một phần thư viện dựng video TGLT (hub: tglt-video-editing).
allowed-tools: Bash, Read, Write, Edit, TodoWrite
---

# Khâu 8a — Đồ hoạ & MOGRT

Đặt đồ hoạ trên track **V3**. Tìm asset có sẵn qua skill `tglt-asset-library`
(MOGRT/callout/lower-third/infographic/logo) — đừng dựng lại cái đã có.

## Title
`add_text_overlay` hoặc `import_mogrt` (MOGRT title). Reveal có animation
(Text Animator / Pop Motion) + **1 SFX pop** đúng beat. Font sans-serif đậm,
to, dễ đọc trên mobile.

## Lower-third
Track V3; Pop Motion bật ra + **Drop Shadow** cho nổi (đặc biệt Style B).
Đặt tên/chức danh người nói.

## Callout / popup / notification
MOGRT callout (bộ "Essential Typography" của PVH có sẵn nhiều). Bật ra theo
nhịp + SFX pop-up; nền mờ (Gaussian Blur) phía sau cho dễ đọc.

## Infographic / timeline động
Trực quan hoá thông số kỹ thuật, quy trình lọc nước (tầng lọc, pH). Số liệu bật
ra theo nhịp + SFX `infographic-pop`/`data-sfx`. Asset: AE GRAPHIC, Dynamic
liquid elements MOGRT.

## Intro / Outro / Logo
- Intro & Outro **dựng sẵn** trong `SOURCE` (`INTRO.mp4`, `TGLT_OUTRO`,
  `TGDG_NEW OUTTRO`, `Fuji Smart OUTTRO`) — `import_media`, KHÔNG dựng lại.
- Logo TGLT/TGDG góc khung suốt video.
- Logo reveal ở intro/outro: MOGRT logo sting + SFX.

## Áp MOGRT — lưu ý
- `import_mogrt`; chỉnh text qua các slot có sẵn (`get_mogrt_properties`,
  `set_mogrt_property`).
- Ưu tiên MOGRT có slot text chỉnh được; tránh MOGRT khoá cứng nội dung.
- Mỗi MOGRT/đồ hoạ reveal → ghép **1 SFX** đúng beat.

## Combo Text + SFX (pain #2 của ĐỨC, lặp nhiều nhất Style A)

ĐỨC: "Chèn text thì lặp lại khá nhiều". Mỗi text reveal đều cần 1 SFX pop
đi kèm — lặp 5-30 lần / video.

**✅ Dùng wrapper `add_text_with_sfx` (shipped v1.2.43)** — MOGRT-based pivot
(Adobe gỡ Title Designer API năm 2024+, `add_text_overlay` chỉ trả instruction).
Wrapper gói `seq.importMGT` + write text slot + optional import + place SFX
trên audio track trong 1 ExtendScript atomic.

```
add_text_with_sfx(
  text = "Tiết kiệm 30% điện",
  mogrt_path = "/Volumes/Hi/.../Title 01.mogrt",  # path từ tglt-asset-library
  start_seconds = 12.5,
  video_track = 2,                  # V3 mặc định Style A
  text_slot = "Source Text",        # default; nhiều MOGRT dùng "Text 01"
  sfx_path = "/path/to/whoosh-pop.wav",  # optional — SFX cùng start_seconds
  audio_track = 2                   # A3
)
# → {textApplied, sfxImported, sfxPlaced, sfxItemNodeId, sfxClipNodeId, ...}
```

Reveal animation baked vào .mogrt được chọn (Pop / Fade / Slide tuỳ template).
SFX search: `node query-assets.mjs --category sfx --tag premiere-composer`.

## Theo style
- **A (ĐỨC)** — đồ hoạ giải thích nhiều lớp, dựng Mask/Shape/Text trong Premiere.
- **B (HUY)** — lower-third + Pop Motion + Drop Shadow.
- **C (PVH)** — đồ hoạ động chính làm ở After Effects, đưa qua MOGRT/Dynamic
  Link; dùng thư viện "Essential Typography".

---

## RECIPE: Batch Text Title MOGRT (đã verify 2026-05-21, project SOF-2026-00678)

### Tóm tắt path đã hoạt động
- MOGRT mẫu Style A 2-line title: `/Volumes/Hi/#EDITOR/Premiere Pro/TÀI NGUYÊN/VFX FOR STUDENT/PRE-TEM/MOGRT/text-animations-premiere-pro-2023-12-28-17-32-52-utc/Text Animations - Premiere Pro/Master Files/Title 01.mogrt`
- Property `Text 01` (large) + `Text 02` (small) — chấp nhận **string thẳng** (MCP wrapper tự gói JSON nội bộ).
- Bộ Essential Typography PVH "(3) Text Box - Fill Rounded" = đúng style Capsule pill bo tròn của ĐỨC — nhưng đường dẫn `/Volumes/TGDG/PROJEC_PVH/...` trong catalog hiện không mount (drive đổi sang `TGDG 7TB`). Cần re-index trước khi dùng.

### Pseudo-recipe (per scene)
```
# 1. Switch sequence by NAME (set_active_sequence by ID có thể no-op)
set_active_sequence("SEQUENCE 02 - MASTER (Nested)")
verify_with(get_premiere_state)

# 2. SEQUENTIAL import — KHÔNG parallel (race condition mất clip)
for each scene in scenes:
    import_mogrt(
        mogrt_path="…/Title 01.mogrt",
        start_seconds=scene.start + 2,    # text vào sau 2s khi voice setup
        duration_seconds=3,               # ⚠️ BỊ IGNORE bởi Premiere
        track_index=1                     # V2
    )
    # Đợi MCP response trước khi import tiếp

# 3. Set text qua clip_index (V2 sort tự động theo start time)
for clip_index, scene in enumerate(scenes):
    set_mogrt_property(track=1, clip_index, "Text 01", scene.text_main)
    set_mogrt_property(track=1, clip_index, "Text 02", scene.text_sub)
```

### 3 BUG KHÔNG NÉ ĐƯỢC qua MCP (Premiere 26.2.2, build 3)

1. **`add_text_overlay` đã removed legacy Title Designer** từ Premiere 2024+ — Adobe không có DOM API tạo text graphic trực tiếp. **BẮT BUỘC** dùng `import_mogrt` + `set_mogrt_property`. Wrapper add_text_overlay trả về instruction để dùng MOGRT thay vì thật sự tạo.

2. **`duration_seconds` của `import_mogrt` bị Premiere IGNORE** — MOGRT fill toàn bộ duration cho tới clip kế tiếp trên track. Workaround:
   - **A. Import REVERSE order** (từ cuối timeline về đầu): mỗi MOGRT mới sẽ bị giới hạn bởi MOGRT đã thêm trước đó ở sau nó.
   - **B. Add placeholder clip** (black video 0.1s) right sau mỗi MOGRT để limit duration. Phức tạp hơn nhưng cho phép chèn không cần reverse.
   - **C. Accept long duration** — MOGRT animation thường complete trong 2-4s đầu, sau đó có thể hiện text static (tuỳ template). Test visual trong Premiere để xác nhận.

3. **`trim_clip` direct-assignment NO-OP trên 25.4+** — outPoint read-back đúng nhưng durationSeconds không đổi. Memory entry: `premiere_25_4_transition_limits`. Workaround: dùng ExtendScript bypass `clip.setOutPoint(ticks, mediaType)` với mediaType theo track type.

4. **Project context switch** giữa session — nếu user mở file `.prproj` khác giữa chừng (vd reference project), active sequence flip → tất cả clip_index calls dùng node ID cũ sẽ fail "out of range" hoặc apply sai sequence. Verify với `get_project_info` + `get_premiere_state` trước mỗi loạt set_property.

### Visual test → nếu duration ignore không sửa được
MOGRT "Title 01.mogrt" có animation ~2-3s reveal + sustain text. Text vẫn show xuyên suốt clip cho tới khi clip end. Nếu MOGRT dài 30s (do Premiere extend), text sẽ hiện 30s. Có thể OK hoặc không tuỳ design intent.

### Asset alternative (test khi cần)
- `Subtitle 1-7.mogrt` — subtitle style (small text bottom). Tốt cho talking-head Style B.
- `Text Animation 01-09.mogrt` — animated text reveal, không có box background.
- Bộ "Essential Typography (3) Text Box - Fill Rounded" — đúng Capsule pill style ĐỨC dùng (cần re-index catalog vì path đổi).

### Combo Text + SFX — đã có wrapper

**✅ `add_text_with_sfx` (v1.2.43)** thay thế chain 5 bước thủ công bên dưới
bằng 1 call atomic. Signature đầy đủ + ví dụ → §"Combo Text + SFX (pain #2
ĐỨC)" ở đầu file. Nếu cần debug từng bước, manual chain vẫn dùng được:
1. `import_mogrt` (text)
2. `tglt-asset-library` query SFX pop/swoosh → lấy path (`node query-assets.mjs --category sfx --tag premiere-composer`)
3. `import_media([sfx_path])` → bin
4. `add_to_timeline(item_id=sfx_clip_name, start_seconds=text_start, track_index=2)` (A3)
5. Lặp cho mỗi capsule

### Liên kết
- 3 pitfall MCP Premiere (set_active by-ID bug, node-ID sequence-scoped, add_adjustment_layer removed) → memory `mcp_premiere_pitfalls.md`
- Transition workaround ExtendScript → memory `premiere_25_4_transition_limits.md`

---

## ⚠️ HARD LIMIT: Premiere Composer MOGRT — KHÔNG access được qua MCP

**Phát hiện 2026-05-21** trên project SOF-2026-00678:

Brand "Capsule pill bo tròn" mà editor ĐỨC dùng ở project 85 (25 lần) là từ
**Premiere Composer plugin** (Mister Horse). Asset name: `Rectangles 2-Color
- Left (1fc8a4c9)_3840x2160.aegraphic` — chỉ tồn tại dưới dạng `.aegraphic`
trong "Motion Graphics Template Media" cache khi PROJECT đã được mở trong
Premiere với Composer plugin active.

- **KHÔNG có file `.mogrt` standalone** để `import_mogrt(path)` gọi.
- Plugin Mister Horse quản lý MOGRT nội bộ, deliver qua Composer panel trong
  UI (drag-drop manual).
- `.aegraphic` file là derived cache, không phải import source.

### Workaround duy nhất hiện tại
Manual UI: mở Premiere Composer panel → kéo asset "Rectangles 2-Color - Left"
vào timeline → edit text trong Essential Graphics panel.

### MCP-accessible MOGRT alternatives đã test (ĐỀU không pass user feedback)
| MOGRT | Test result | Pain point |
|---|---|---|
| **Title 01.mogrt** (`text-animations-...`) | ❌ Che giữa khung hình + box 1 màu uniform | Center position, fill box, không transparent |
| **Subtitle 1.mogrt** (Subtitles and Captions PR) | ❌ Box opacity 60% gần top-center | Position vẫn ở center area, không phải lower-third |
| **Text Animation 02.mogrt** | ❌ Text + stroke không có box | Khó đọc trên nền sáng |

### Pitfall: `add_tracks` inserts NEW EMPTY tại idx 0 (V1=bottom)
- Khi cần V_top empty để đặt MOGRT trên top of stack → KHÔNG đạt được
  vì add_tracks chèn ở đáy, các track cũ shift lên giữ b-roll trên top.
- Hệ quả: nếu import_mogrt vào track_index N-1 (top, was b-roll sau shift)
  → OVERWRITE b-roll. **Đã xảy ra trên SOF-2026-00678: 26 b-roll trám mất.**
- Phải restore từ auto-save. Memory entry: `mcp_premiere_pitfalls.md` mục 4-6.

### Pitfall: `delete_track` cũng removed 25.4+
- Không xóa được V1 empty thừa sau add_tracks.
- Workaround: chấp nhận track empty harmless hoặc right-click UI > Delete.

### Recommend cho project tương lai
1. **Nếu cần brand Capsule**: Editor manual UI qua Composer panel.
2. **Nếu chấp nhận generic MOGRT**: dùng MCP với Title/Subtitle/Text Animation
   nhưng customize qua `set_mogrt_property` (BG Color, Position, Opacity)
   để compensate. Cần test trước khi scale.
3. **Track placement**: nếu sequence đã có 3+ track (spine + b-roll + multi),
   add_tracks sẽ chèn empty ở dưới — MOGRT bottom track sẽ invisible.
   Best là dùng V (multicam) tracks có gap, hoặc làm manual UI.
