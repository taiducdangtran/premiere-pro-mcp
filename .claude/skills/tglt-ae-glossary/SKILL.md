---
version: 1.0.0
name: tglt-ae-glossary
description: |
  Giải thích thuật ngữ After Effects / dựng video bằng tiếng Việt đời thường,
  1–2 câu cho người KHÔNG phải dân kỹ thuật/editor. Dùng khi người dùng hỏi
  "X là gì", "không hiểu X", "giải thích X cho dễ hiểu" về các từ như: comp,
  precomp, layer, keyframe, easing, track matte, mask, expression, MOGRT,
  Essential Graphics, render, output module, codec, H.264, ProRes, alpha,
  bitrate, fps, độ phân giải, anchor point, null, adjustment layer, roto brush,
  content-aware fill, mocha, LUT, lower third, callout, v.v.
  Triggers: "X là gì", "nghĩa là sao", "giải thích thuật ngữ", "không hiểu từ này",
  "AE nói gì vậy", "dịch giúp từ kỹ thuật". KHÔNG gọi tool, KHÔNG dựng gì —
  chỉ giải thích. Muốn dựng thật → tglt-ae-from-idea / tglt-video-editing.
  Một phần thư viện dựng video TGLT (hub: tglt-video-editing).
allowed-tools: Read
---

# tglt-ae-glossary — Từ điển dựng video cho người ngoài ngành

> **Skill này để LÀM GÌ?** Khi anh/chị đọc một câu trả lời có từ kỹ thuật khó
> hiểu (precomp, easing, track matte…), hỏi "X là gì" → em giải thích bằng
> tiếng Việt đời thường, 1–2 câu, kèm ví dụ so sánh. **Không dựng gì, không
> bấm tool** — chỉ giải thích cho dễ hiểu.
>
> Muốn dựng thật → `tglt-ae-from-idea` (làm đồ hoạ/MOGRT mới) hoặc
> `tglt-video-editing` (dựng video Premiere).

## Cách trả lời (cho Claude)

1. Tìm từ trong bảng dưới → trả lời **1–2 câu tiếng Việt đời thường + 1 ví dụ so sánh**.
2. **Không dùng jargon để giải thích jargon.** Nếu buộc phải dùng 1 từ kỹ thuật khác, giải thích luôn từ đó trong ngoặc.
3. Nếu từ không có trong bảng: giải thích theo tinh thần "nói cho người ngoài ngành nghe hiểu", giữ giọng thân thiện, ngắn gọn.
4. Nếu người dùng hỏi "làm sao để…" (muốn THAO TÁC) chứ không phải "X là gì" → chỉ sang skill phù hợp (`tglt-ae-from-idea`, `tglt-video-editing`), đừng sa đà giải thích.

---

## A. Khái niệm nền tảng

| Từ kỹ thuật | Giải thích đời thường |
|---|---|
| **Comp / Composition (khung dựng)** | Là "khung làm việc" — như một trang giấy có kích thước + thời lượng cố định, mình xếp chữ, hình, video lên đó. Mỗi video con là một comp. |
| **Precomp (gói lồng)** | Gom nhiều lớp lại thành 1 "gói" rồi coi gói đó như một lớp duy nhất — giống bỏ nhiều món vào 1 hộp rồi xách cả hộp cho gọn. |
| **Layer (lớp)** | Một thành phần xếp chồng lên nhau: lớp chữ, lớp hình, lớp video. Lớp trên che lớp dưới, như xếp giấy bóng kính chồng lên. |
| **Timeline (dòng thời gian)** | Thanh thời gian chạy từ trái sang phải; mình đặt "khi nào cái gì xuất hiện" trên đó. |
| **Keyframe (điểm mốc)** | Một cái mốc ghi "lúc giây này, vật ở đây / to thế này". Đặt 2 mốc khác nhau → máy tự làm chuyển động nối giữa hai mốc. Giống đánh dấu điểm đầu và điểm cuối, máy vẽ đường đi ở giữa. |
| **fps (số hình/giây)** | Bao nhiêu tấm hình chiếu trong 1 giây. 24–30 là chuẩn phim/video thường; cao hơn thì mượt hơn. |
| **Độ phân giải (resolution)** | Kích thước khung tính bằng điểm ảnh, vd 1920×1080 (Full HD) hay 3840×2160 (4K). Số lớn = nét hơn, file nặng hơn. |
| **16:9 / 9:16** | Tỉ lệ khung: 16:9 là nằm ngang (YouTube/TV), 9:16 là dọc (TikTok/Reels). |

## B. Chuyển động & nhịp

| Từ kỹ thuật | Giải thích đời thường |
|---|---|
| **Easing / Ease (mượt hoá)** | Làm chuyển động "tăng tốc rồi giảm tốc" cho tự nhiên, thay vì chạy đều đơ như robot. Giống xe lăn bánh: nhích nhẹ → nhanh dần → phanh êm. |
| **Anchor point (điểm neo)** | Cái "đinh ghim" của vật — vật xoay/phóng to quanh điểm này. Ghim ở giữa thì xoay quanh tâm; ghim ở góc thì xoay quanh góc. |
| **Motion blur (mờ chuyển động)** | Vệt mờ khi vật di chuyển nhanh, làm chuyển động trông thật như mắt nhìn ngoài đời. |
| **Time remap (đổi tốc độ)** | Tua nhanh/chậm/đứng hình/chạy ngược một đoạn video theo ý mình. |
| **Parent (gắn cha-con)** | Gắn vật B theo vật A: A di chuyển thì B đi theo. Giống buộc bóng bay vào tay — tay đi đâu bóng theo đó. |
| **Loop (lặp)** | Cho một chuyển động chạy đi chạy lại liên tục không dừng. |

## C. Che & ghép hình

| Từ kỹ thuật | Giải thích đời thường |
|---|---|
| **Mask (vùng cắt)** | Vẽ một vùng để "chỉ chừa phần này, giấu phần kia" của một lớp. Giống lấy kéo cắt theo hình mình muốn. |
| **Track matte (khuôn lộ hình)** | Dùng hình/chữ của lớp này làm "khuôn" để lộ hình lớp kia qua đó. Ví dụ: chữ "SALE" mà bên trong là video lửa cháy. |
| **Alpha (kênh trong suốt)** | Phần "trong suốt" của ảnh — chỗ không có gì, nhìn thấy lớp dưới. Ảnh PNG có alpha là ảnh nền trong suốt, dán lên đâu cũng được. |
| **Adjustment layer (lớp chỉnh chung)** | Một lớp "kính lọc" đặt lên trên: chỉnh màu/hiệu ứng trên nó thì mọi lớp bên dưới đều bị ảnh hưởng. Tiện để chỉnh màu cả khung một lần. |
| **Null (lớp điều khiển)** | Một lớp tàng hình chỉ để "cầm lái" cho nhiều lớp khác di chuyển theo. Không hiện ra trong video. |
| **Solid (lớp màu đặc)** | Một lớp tô kín một màu, hay dùng làm nền hoặc làm nơi gắn hiệu ứng. |

## D. Hiệu ứng & màu

| Từ kỹ thuật | Giải thích đời thường |
|---|---|
| **Effect (hiệu ứng)** | Bộ lọc gắn lên lớp để đổi vẻ ngoài: làm mờ, đổ bóng, phát sáng, đổi màu… |
| **Expression (công thức tự động)** | Một dòng "công thức" để vật tự chuyển động theo quy tắc, khỏi đặt mốc tay. Vd: rung lắc nhẹ liên tục. (Giống công thức trong Excel nhưng cho chuyển động.) |
| **LUT (bộ màu sẵn)** | Một "filter màu" pha sẵn, áp vào là cả khung đổi tông màu theo phong cách (vd tông phim điện ảnh). |
| **Color grade (chỉnh màu)** | Tinh chỉnh sáng/tối/màu cho video đẹp và đồng nhất tông. |
| **Keylight / Chroma key (tách phông xanh)** | Xoá nền xanh/xanh lá để ghép người vào cảnh khác. |

## E. Đồ hoạ TGLT (chữ, khung, popup)

| Từ kỹ thuật | Giải thích đời thường |
|---|---|
| **MOGRT (mô-grin)** | Một "mẫu đồ hoạ đóng gói" làm sẵn trong After Effects, mang sang Premiere là sửa được chữ/màu ngay mà không cần mở lại AE. Giống file mẫu PowerPoint điền nội dung vào là xong. |
| **Essential Graphics (bảng chỉnh nhanh)** | Bảng trong Premiere để chỉnh nội dung của MOGRT (đổi chữ, đổi màu) mà không đụng tới phần dựng gốc. |
| **Lower third (khung tên góc dưới)** | Dải chữ hiện góc dưới màn hình để giới thiệu tên người / chức danh / chủ đề. |
| **Title card (khung tựa đề)** | Màn hình tựa đề lớn, thường đầu video hoặc chuyển chương. |
| **Callout / Popup (chú thích bật)** | Khung chú thích nhỏ bật ra để nhấn mạnh một chi tiết (mũi tên, vòng tròn, hộp chữ). |
| **Logo reveal (mở màn logo)** | Đoạn ngắn cho logo xuất hiện có hiệu ứng, thường ở đầu/cuối video. |

## F. Xuất file (render)

| Từ kỹ thuật | Giải thích đời thường |
|---|---|
| **Render (kết xuất)** | "Nướng" dự án thành file video/ảnh thật để gửi đi hoặc đăng. Trước khi render chỉ là bản dựng, chưa thành file xem được ngoài phần mềm. |
| **Output module (kiểu file ra)** | Cài đặt "ra file định dạng gì" khi render: nén nhẹ để đăng, hay chất lượng cao để lưu trữ. |
| **Codec (cách nén)** | Cách nén video. Mỗi codec cân bằng khác nhau giữa nhẹ file và nét hình. |
| **H.264 (.mp4)** | Định dạng video phổ biến nhất, nhẹ, hợp đăng mạng (YouTube, Facebook, TikTok). |
| **ProRes (.mov)** | Định dạng chất lượng cao, file nặng, dùng làm "bản gốc" để lưu hoặc dựng tiếp — không hợp đăng thẳng lên mạng. |
| **Bitrate (lượng dữ liệu/giây)** | Đổ bao nhiêu dữ liệu vào mỗi giây video. Cao = nét hơn + nặng hơn; thấp = nhẹ hơn + dễ bể hình. |
| **PNG sequence (chuỗi ảnh PNG)** | Xuất video thành một loạt ảnh PNG, mỗi khung một tấm — thường để giữ nền trong suốt (alpha) đem ghép tiếp. |
| **Lossless (không mất chất)** | Bản render gần như không nén, nét tối đa, file rất nặng — để lưu gốc. |

## G. VFX nâng cao (ít dùng cho video review/đập hộp)

| Từ kỹ thuật | Giải thích đời thường |
|---|---|
| **Roto Brush (tách vật thể)** | Công cụ "tô" để tách một người/vật ra khỏi nền từng khung. Phải tô tay trong After Effects — máy không tự làm hộ được. |
| **Content-Aware Fill (xoá vật)** | Xoá một vật khỏi cảnh, máy tự "vá" lại chỗ trống cho liền. Bấm trong After Effects, không tự động hoàn toàn. |
| **Mocha (bám phẳng)** | Công cụ "dán" chữ/hình bám theo một bề mặt phẳng đang di chuyển (vd dán logo lên tường khi máy quay lia). |
| **Stabilize (chống rung)** | Làm video bớt rung khi quay tay. |

---

## Ghi chú phong cách (cho Claude khi giải thích)

- Người dùng **không phải dân kỹ thuật/editor** → tránh nói như dân dev; giải thích như cho người ngoài ngành (xem memory `user-non-technical`).
- Trả lời bằng **tiếng Việt** (xem memory `feedback-language-vietnamese`).
- Ưu tiên **ví dụ so sánh đời thường** hơn định nghĩa hàn lâm.
- Ngắn: mỗi từ 1–2 câu. Người dùng hỏi gì giải thích nấy, đừng đổ cả bảng.
