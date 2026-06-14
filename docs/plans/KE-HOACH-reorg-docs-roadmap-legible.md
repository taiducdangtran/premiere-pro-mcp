# Plan: Tái cấu trúc docs/status/roadmap + Dev Playbook (cho repo legible, token-rẻ)

## Context — vì sao làm việc này
Repo `premiere-pro-mcp` (v1.2.82, **477 tools**, 39 module) **không thiếu docs — mà bị PHÂN MẢNH**, khiến một dev/AI session sau tốn token đi "săn" thông tin. 3 agent explore xác nhận 4 vấn đề cụ thể:
1. **Sự thật về năng lực UXP nằm rải ở ≥4 file** (memory link · `BLOCKED.md §UXP VERDICT` · report `§B` matrix · `DONE.md`) ở các mức chi tiết khác nhau → hỏi "UXP làm được X không?" phải đọc nhiều nơi.
2. **"Việc tiếp theo" bị tách 3 nơi**: `docs/plans/BACKLOG.md` (tactical, hiện "empty except BLOCKED") ⟷ `cep-uxp-expansion-roadmap.md` (strategic WS-0..WS-5) ⟷ memory `sprint-status-current.md` (golden snapshot **nằm ngoài repo**). Dev đọc BACKLOG thấy rỗng → bỏ lỡ WS-0 (các bug field thật).
3. **Golden record sống trong `~/.claude` memory, không phải repo** → mất khi đổi máy/agent.
4. **Đếm tool lệch**: MAP.md ghi 471, thực tế 477, README 477 — vì quên chạy `build:map`.

**Mục tiêu:** gộp về **bộ file canonical tối thiểu** (consolidate, không đẻ thêm), đưa golden record **vào repo**, định nghĩa **quy trình "xong thì cập nhật vào đâu"**, và **sắp lại roadmap ưu tiên ADOBE trước** (theo yêu cầu owner). *Đây là reorg NAVIGATION/DOCS — KHÔNG refactor code 477 tool (code module đã hợp lý, effects.ts đã split sẵn).* 

> ⚠️ **Working-tree note (minh bạch):** trong lúc plan, một subagent chạy `build-map.mjs` đã **regenerate `docs/MAP.md` (471→477)** — nội dung ĐÚNG (chính là bước reconcile cần làm) nhưng là write ngoài ý muốn lúc read-only. **Khuyến nghị GIỮ** (đúng autogen). Muốn revert: `git checkout docs/MAP.md`.

---

## Bộ file canonical mục tiêu (3 tầng đọc)

Nguyên tắc: **3 độ cao, mỗi độ một file** — đọc top-down, đủ thì dừng. ORIENT → REFERENCE → DEEP.

### Tạo mới (3 file canonical — trái tim của reorg)
| File | Giữ gì | Thay cho |
|---|---|---|
| **`docs/ONBOARDING.md`** | Cửa "hiểu nhanh" (~150 dòng): 5 dòng what-is + sơ đồ hybrid 4 lớp (bản DUY NHẤT, lift từ roadmap §0.5) + bảng "thứ gì ở đâu" (`src/tools`, 4 bridge, 2 panel) + "đọc tiếp theo thứ tự nào" + link add-tool recipe (CONTRIBUTING) + link DoD checklist | gom "Quick pointers" rải ở MAP §6 |
| **`docs/STATUS.md`** | **Golden record IN-REPO** (~1 màn hình): version/tool-count (trỏ MAP autogen, không hardcode) · **"Active sprint = …"** (3-5 dòng now/next/blocked) · "Recently shipped" (3-5 headline) · pointer block (ROADMAP/CAPABILITIES/BLOCKED) | thay vai trò memory `sprint-status-current.md` (memory chỉ còn là pointer) |
| **`docs/CAPABILITIES.md`** | **Matrix năng lực canonical** — lift nguyên `report §B` (CEP/UXP/tool/verdict + legend ✅🟡❌🧟) + callout "code tồn tại ≠ API chạy" | gộp 4 nguồn UXP-truth làm 1 |

### Tùy chọn (đòn bẩy cao cho AI session)
| File | Giữ gì |
|---|---|
| **`docs/USE-CASES.md`** | Index **intent → cụm tool → spec → skill** (auto-cut, color, transcript, audio, VFX-bridge, stock, MOGRT, export). Giúp AI đi từ "muốn auto-cut" tới đúng 3 tool, không quét 477. Hand-curate v1 |

### Đổi tên / rút gọn
| Hành động | Chi tiết |
|---|---|
| **Rename** `docs/plans/cep-uxp-expansion-roadmap.md` → **`docs/plans/ROADMAP.md`** (`git mv`) | Nó là *the* roadmap rồi. Thêm header quy ước ROADMAP↔STATUS |
| **Retire** `docs/bugs/.../uxp-capability-spike.md` → `docs/archive/` (`git mv`, giữ history) | Verdict đã vào CAPABILITIES; giữ phần "Lesson" |
| **Retire** `docs/plans/BACKLOG.md` → `docs/plans/archive/backlog-bench-pre-roadmap.md` (`git mv`) | Đã "empty except BLOCKED"; xoá trùng "what's next". Lessons → ROADMAP §4 |
| **Shrink→pointer (3 chỗ)** | `BLOCKED.md §UXP VERDICT`, `DONE.md §uxp-map`, `MAP.md §6` → thay bằng 1 link tới CAPABILITIES/ONBOARDING |

### Giữ nguyên (đã canonical, autogen-safe)
`README.md` (entry, thêm 1 link STATUS) · `docs/MAP.md` (autogen tool index — **KHÔNG sửa tay trong block AUTOGEN**) · `docs/ARCHITECTURE.md` (bible CEP↔bridge) · `CONTRIBUTING.md` (add-tool recipe + thêm DoD) · `CHANGELOG.md` · `docs/ae-roundtrip-blocked-vfx.md` · `docs/uxp-executor-bridge.md` · `auto-rough-cut-spec.md` · `docs/research/*` · `docs/bugs/{OPEN,RESOLVED}.md`.

**Quy ước coexistence (ghi vào header ROADMAP + STATUS):** *ROADMAP = epics & thứ tự (đổi mỗi phiên plan). STATUS = con trỏ vào ROADMAP (đổi mỗi lần ship). KHÔNG list việc-pending ở 2 file.*

**Net:** +3 file canonical (+1 optional), −2 file retire, −4 bản sao UXP-truth, −1 file "what's next" cạnh tranh. Token-rẻ đến từ **dedup**, không phải số file.

---

## Definition of Done — "xong thì cập nhật vào đâu" (vào `CONTRIBUTING.md`)
Sau khi build + SANDBOX-verify 1 tool, cập nhật **theo đúng thứ tự** (để autogen & người không đá nhau):
```
1. CODE        — merge vào src/tools/*.ts; nếu module mới → thêm spread vào src/server.ts. `npm run build` clean.
2. VERIFY-GATE — live-probe SANDBOX (seq/clip throwaway) + honest-fail/read-back (zombie-guard). KHÔNG tính "done" bằng code-existence.
3. MAP (autogen)— `npm run build:map`  → tự cập nhật count + module rows. KHÔNG sửa tay. ĐÂY là nơi DUY NHẤT author tool-count.
4. CHANGELOG   — entry version (headline + delta + what/why).
5. STATUS.md   — cập nhật "Recently shipped" (1 dòng) + dời con trỏ "Active sprint" nếu xong item.
6. CAPABILITIES— CHỈ khi đổi verdict (vd ❌→✅ qua UXP). Phần lớn ship bỏ qua bước này.
7. BLOCKED/RESOLVED — đóng bug → OPEN→RESOLVED; probe ra dead-end → forensics vào BLOCKED.md.
8. ROADMAP     — tick checkbox WS-item.
9. MEMORY      — (ngoài repo) memory chỉ trỏ tới docs/STATUS.md; cập nhật dòng "last-synced".
10. README     — thường KHÔNG đụng (count là autogen ở MAP).
```
**+ CI/pre-commit guard:** fail nếu `docs/MAP.md` count ≠ `build-map` live → **drift không thể tái diễn**.

---

## Thứ tự triển khai ƯU TIÊN ADOBE TRƯỚC (theo yêu cầu owner)
> **Supersede D8** (trước đây chọn song song WS-0+sidecar): owner giờ yêu cầu **tool thao tác Adobe trước, headless/C++ sau cùng**. Ghi rõ là *quyết định mới* trong ROADMAP.

| Sprint | Item (map WS) | Adobe? | Vì sao thứ tự này |
|---|---|---|---|
| **S1 — Adobe hygiene** | WS-0: `trim_clip` extend-guard · `overwriteClip(-1)` V1-guard · `bridge_status` · zombie-guard helper · render-dir guard | ✅ trực tiếp | Bug field thật `[SOF-00678]`, code-only, rủi ro ~0, chắc chắn nhất |
| **S2 — UXP surface** | WS-1: audio-fx hoàn thiện (`uxp_remove/set_param/reorder`) · `execute(getActions)` helper · `uxp_apply_video_effect`+keyframe · clip-level markers | ✅ trực tiếp | Mở rộng runtime UXP đã proven; chỉ build surface official-sample xác nhận |
| **S3 — Adobe tool ports** | WS-3: 36 tool ayushozha new-real — **analytics/report (read-only) trước**, rồi XMP editorial, marker-CSV, effects/grade. SPIKE `execute_menu_item` | ✅ trực tiếp | Tăng coverage Adobe; nhóm read-only an toàn nhất trước |
| **S4 — Sidecar** | WS-2: Python sidecar + `remove_silence_local` + `transcribe_local`→SRT | ⚠️ ghi-về Adobe | Tính ngoài Premiere nhưng **ghi kết quả về timeline** → vẫn phục vụ Adobe. Sau pure-Adobe, trước headless |
| **S5 — Headless** | WS-5: `render_templated_clip` (Remotion) · `batch_autosub_export` · `headless_concat_music` | ❌ không mở Premiere | Owner-explicit gần cuối; tái dùng hạ tầng S4 |
| **CUỐI** | WS-4 packaging (defer) · L0 native C++ (SKIP per D11) | ❌ | Owner-explicit cuối |

---

## Migration steps (có thứ tự, rủi ro thấp, KHÔNG sửa tay block autogen)
1. **Reconcile count:** `npm run build:map` (đã chạy sẵn trong working tree → `git diff docs/MAP.md` xác nhận chỉ đổi numbers/modules + dòng header ngày) → commit `docs: refresh autogen MAP (471→477)`.
2. **Tạo `CAPABILITIES.md`** = lift report §B + callout "Lesson". 
3. **Repoint 3 bản sao** (BLOCKED §verdict, DONE §uxp-map) → link CAPABILITIES.
4. **`git mv` retire** `uxp-capability-spike.md` → `docs/archive/`; sửa 4 inbound link.
5. **Tạo `STATUS.md`** (seed từ BACKLOG "recently shipped" + roadmap §6 + CHANGELOG top).
6. **`git mv` retire** `BACKLOG.md` → archive; fold Lessons → ROADMAP §4; sửa inbound link (grep `BACKLOG.md` repo-wide trước).
7. **`git mv` rename** roadmap → `ROADMAP.md`; thêm header coexistence; repoint link.
8. **Tạo `ONBOARDING.md`**; chuyển MAP §6 "Quick pointers" vào, MAP §6 còn 1 link.
9. **Tạo `USE-CASES.md`** (hand-curate v1).
10. **Thêm DoD vào `CONTRIBUTING.md`** + sửa "28 modules" hardcode → link MAP.
11. **Thêm CI count-guard** (build:map idempotency check).

**Cure gốc của count-drift:** count chỉ author ở MỘT nơi (MAP autogen). CI guard biến "MAP ≠ thực tế" thành build-fail.

---

## Critical files
- `docs/MAP.md` + `scripts/build-map.mjs` — count SoT (sửa CHỈ ngoài marker AUTOGEN; là cơ sở CI guard)
- `docs/research/cep-uxp-workflow-expansion-report.md` §B — matrix nguồn để lift vào CAPABILITIES
- `docs/plans/cep-uxp-expansion-roadmap.md` → rename ROADMAP.md (đã có §0.5 hybrid + WS-0..WS-5 + D1-D13)
- `CONTRIBUTING.md` — nơi đặt add-tool recipe + DoD checklist
- `docs/plans/BACKLOG.md` + `docs/bugs/.../uxp-capability-spike.md` — 2 file retire (git mv)

## Verification (end-to-end)
1. `npm run build` + `npm test` xanh (reorg docs không đụng code → phải pass nguyên).
2. `npm run build:map` chạy lại **idempotent** (diff rỗng sau lần 1) → count 477/39 khớp README.
3. `grep -rn 'BACKLOG.md\|uxp-capability-spike' docs/ src/ README.md` → **0 dangling link** sau khi repoint.
4. Mở `ONBOARDING.md` → từ đó tới được ARCHITECTURE/MAP/STATUS/CAPABILITIES trong ≤2 hop.
5. `STATUS.md` đọc ra: version + active sprint + next + blocked — không cần mở memory.
6. CI guard: sửa tay 1 số trong MAP (block thường) hoặc thêm tool giả → build:map phát hiện lệch → guard fail.

## Risks
- **Autogen breakage (canh kỹ nhất):** 4 block `<!-- AUTOGEN-START/END -->` + dòng `> **Updated …**` bị regex thay. KHÔNG sửa tay trong/định dạng các chỗ đó.
- **Mất history:** dùng `git mv` cho BACKLOG + spike (không delete+create).
- **Dangling link:** BACKLOG & spike được tham chiếu nhiều nơi → grep trước, sửa hết trong cùng commit.
- **MAP.md working-tree:** đã regen (đúng) — quyết định giữ/revert ở bước 1.
- **Supersede D8:** Adobe-first serial thay parallel — ghi là quyết định mới trong ROADMAP, không phải drift.
- **Scope:** mọi thay đổi trong `/Users/tai.ddtran/premiere-pro-mcp/`; memory chỉ là pointer (note ngoài repo).
</content>
