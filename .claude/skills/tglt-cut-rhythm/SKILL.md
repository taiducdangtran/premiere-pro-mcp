---
version: 1.0.0
name: tglt-cut-rhythm
description: |
  Khâu 2–3 — Dựng thô & cắt tinh theo nhịp: rough cut, fine cut, cắt theo nhịp
  BGM/SFX (Style A/C) hoặc theo câu nói/transcript (Style B), bỏ khoảng chết,
  punch-in giả. Dùng khi: "cắt timeline", "dựng thô", "cắt tinh", "cắt theo
  nhịp", "cắt theo lời nói", "dựng theo kịch bản", "text-based editing",
  "ripple delete", "punch-in". Một phần thư viện dựng video TGLT (hub:
  tglt-video-editing).
allowed-tools: Bash, Read, Write, Edit, TodoWrite
---

# Khâu 2–3 — Dựng thô & cắt tinh

Nguyên tắc xuyên suốt: **cắt dày, nhịp nhanh, KHÔNG khoảng chết**. Timeline thật
có 500–1000 clip.

## Dựng thô (rough cut)
Mục tiêu: mạch kể đúng kịch bản, chưa cần đẹp.
- **Style A** — footage theo kịch bản: tổng quan → cận cảnh → tính năng → demo →
  kết. Đưa lên V1 (`add_to_timeline` / `overwrite_clip` / `three_point_edit`).
- **Style B** — đưa **toàn bộ take người nói lên V1** trước (xương sống); b-roll
  lên V2 sau; lấy transcript bằng faster-whisper `large-v3` ép `language=vi`
  (`transcribe_sequence` đã bị gỡ API ở Premiere 25.4; STT Premiere không có tiếng Việt).
- **Style C** — ráp mạch TVC/branding, chừa ô trống cho comp AE/MOGRT.
- `scene_edit_detection` tách cảnh từ file footage dài.
- **SOP sắp xếp QUAY/V.O + trám source** theo kịch bản JSON (kèm cảnh báo tool
  hỏng ở Premiere 25.4): `MOGRT and Library/style-bible/QUY-TRINH-Sap-xep-Source-Tram.md`.

## Cắt tinh (fine cut)
Công cụ: `split_clip`, `ripple_delete`, `set_sequence_in_out_points` + `extract_selection`.

> ⚠️ Premiere 25.4: `razor_all_tracks`/`razor_timeline_at_time` no-op và `trim_clip`
> hay no-op. Để cắt bỏ một đoạn → set in/out rồi `extract_selection` (ripple, đóng
> gap). Footage 59.94fps có thể còn khe ~4 frame sau extract → đóng tay (Close Gap).

- **Style A / C** — cắt theo **nhịp BGM/SFX**: điểm cut rơi vào phách nhạc. Mỗi
  cảnh giữ vừa đủ để người xem nhận thông tin rồi cắt. Style C cắt thưa hơn —
  để đồ hoạ chạy hết animation.
- **Style B** — cắt theo **câu nói**: bỏ "à, ừm", khoảng lặng, câu hỏng; mỗi
  câu/ý là một cut. Dùng transcript để định vị (text-based editing).
- **SOP cắt tinh chính xác theo lời thoại** (transcript-anchored với word-level
  Whisper + RMS walk-back/forward, fix lỗi RMS-only dính 3-2-1 / take reject /
  cụt phụ âm cuối tiếng Việt):
  `MOGRT and Library/style-bible/QUY-TRINH-Cat-Tinh-Theo-Loi-Thoai.md`. Helper
  scripts ở `MOGRT and Library/scripts/cut-anchored/`.

## Punch-in giả (mọi style — rất hay dùng)
Cùng một take: `duplicate_clip` → `apply_transform` scale 110–130% tạo "góc máy
thứ 2", giấu điểm cut. Motion/Transform là effect top mọi editor.

## Dựng theo kịch bản (video có thoại/VO)
Quy trình transcript-driven: Brief → cut-list → duyệt → cắt timeline đúng lời
nói. Định dạng Brief + cut-list xem `tglt-video-editing/references/script-to-cut.md`.

## Nguyên tắc
- Khoá fine cut XONG mới ráp transition & effect — đừng làm ngược.
- Không để khoảng chết, câu lặp, "à ừm".
- Cảnh quay tay rung → đánh dấu để Warp Stabilizer (`tglt-motion-effects`).
