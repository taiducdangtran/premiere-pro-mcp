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
đi kèm — hiện đang phải gọi tách rời. Quy trình hiện tại:
1. `add_text_overlay(text, start_time, duration)`
2. Tìm SFX swoosh/pop trong `tglt-asset-library` (vd `whoosh-light.wav`).
3. `import_media` SFX + `add_to_timeline` trên A3 đồng vị với text.
4. Lặp 5-30 lần / video.

Wrapper cần: `add_text_with_sfx(text, start, duration, sfx_id_from_library)`
— gói 4 bước trên + auto-duration theo độ dài text + reveal animation chuẩn
Style A. Bookmark ở `docs/plans/editor-feedback-2026-05.md`.

## Theo style
- **A (ĐỨC)** — đồ hoạ giải thích nhiều lớp, dựng Mask/Shape/Text trong Premiere.
- **B (HUY)** — lower-third + Pop Motion + Drop Shadow.
- **C (PVH)** — đồ hoạ động chính làm ở After Effects, đưa qua MOGRT/Dynamic
  Link; dùng thư viện "Essential Typography".
