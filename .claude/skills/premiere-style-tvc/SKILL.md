---
version: 1.0.0
name: premiere-style-tvc
description: |
  Công thức dựng Style C — TVC / Branding / Podcast / Phỏng vấn chuyên gia, theo
  phong cách editor PVH (155 project Premiere Pro · 1139 file After Effects).
  Dùng khi dựng video có motion graphics phức tạp làm sẵn ở After Effects: TVC
  branding, video thương hiệu, podcast nhiều cam, "chuyên gia nói gì", thí
  nghiệm, video có đồ hoạ động cao cấp. Triggers: "dựng TVC", "video branding",
  "dựng podcast", "video chuyên gia", "style C", "đồ hoạ After Effects".
  Phần thao tác chung → các skill premiere-* khâu.
allowed-tools: Bash, Read, Write, Edit, TodoWrite
---

# Style C — TVC / Branding (editor PVH)

Công thức editor PVH, đo từ **155 project** (+1139 file `.aep`). Style C **dựng
quanh motion graphics làm ở After Effects** — Premiere để ráp, grade nặng,
compositing.

## Dấu hiệu nhận Style C
TVC/branding/podcast/phỏng vấn; đồ hoạ động phức tạp. Effect đặc trưng (đo thật):
Lumetri 13.437 (cao nhất 3 editor) · Ultra Key 763 · Stroke FX 830 · C-Push 529.
Đồ hoạ *trong* `.prproj` thưa (Shape 1.504) vì làm ở After Effects.

## Công thức dựng

1. **Setup** → `premiere-project-setup`. Thêm bin `00_AE_Comps` / `04_Graphics`.
2. **Đồ hoạ làm ở After Effects trước** — typography, motion graphics, infographic
   dựng trong AE; đưa sang Premiere qua **Dynamic Link** hoặc xuất **MOGRT**.
   - Khi cần **build MOGRT mới từ ý tưởng** (không có sẵn trong library): → `ae-from-idea` (5 câu hỏi → AE-MCP pipeline → `.mogrt`).
   - Khi muốn **tra cứu MOGRT đã có**: → `premiere-asset-library` (393 MOGRT, 13 danh mục).
   - Thư viện MOGRT riêng của PVH: `PROJEC_PVH/PLUGIN PVH (Khong xoa)/Essential
     Typography` (callout, text box, lower-third) — `import_mogrt`, KHÔNG sửa gốc.
3. **Rough/fine cut** — ráp mạch theo kịch bản TVC/branding; cảnh podcast/phỏng
   vấn cắt theo lời như Style B. Cắt **thưa hơn A/B** — để đồ hoạ chạy hết
   animation rồi mới cắt. → `premiere-cut-rhythm`.
4. **Transition** — Cross Dissolve + PrComposer C-Push, Stroke FX (viền chạy).
   → `premiere-transitions`.
5. **Compositing** — Ultra Key tách nền/ghép lớp; Stroke FX cho viền chủ thể.
   → `premiere-motion-effects`.
6. **Color — khâu nặng nhất của PVH** — Lumetri grade rất kỹ, luôn trên
   adjustment layer; shot-matching từng cảnh. → `premiere-color-grading`.
7. **Audio** — BGM + SFX như Style A; đoạn podcast/phỏng vấn có thoại → áp chain
   làm sạch giọng như Style B. → `premiere-audio-post`.
8. **Xuất** 16:9 + 9:16. → `premiere-export-delivery`.

## Đặc trưng cần giữ để "giống PVH"
- Motion graphics/typography dựng ở After Effects, đưa qua bằng Dynamic Link/MOGRT.
- Grade Lumetri dày và kỹ — tông thương hiệu nhất quán.
- Ultra Key để compositing; Stroke FX viền chạy.
- Cắt thưa, ưu tiên để đồ hoạ chạy trọn animation.

## Tránh
Cố dựng đồ hoạ phức tạp bằng Shape/Text trong Premiere (PVH làm ở AE);
cắt vụn làm đứt animation; grade qua loa.
