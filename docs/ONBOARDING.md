# ONBOARDING — hiểu repo này trong 5 phút (dev / AI session)

> Cửa vào DUY NHẤT. Đọc top-down, đủ thì dừng. Mục tiêu: token-rẻ, không phải đọc 477 tool.

## Đây là gì
MCP server (~477 tool) tự động hoá **Adobe Premiere Pro 26.2.2** cho workflow dựng video TGLT (review/unboxing/TVC + MOGRT + After Effects). Kiến trúc **Hybrid Plugin**: một server Node điều phối nhiều runtime/engine, mỗi lớp làm đúng thế mạnh, fallback khi Adobe khoá API.

## Kiến trúc Hybrid Plugin (4 lớp)
```
                  ┌──────────── MCP SERVER (Node, src/) ───────────┐
 Claude / AI ────►│  src/server.ts: gộp getXxxTools() → server.tool │
                  └──┬──────────┬───────────┬────────────┬─────────┘
        ┌────────────▼─┐ ┌──────▼─────┐ ┌───▼────────┐ ┌─▼──────────────┐
 LỚP 1  │ CEP /        │ │ UXP /      │ │ Engine     │ │ Headless (sau) │ LỚP 4
        │ ExtendScript │ │ premierepro│ │ Sidecar    │ │ FFmpeg/MoviePy │
        │ ~471 tool    │ │ (transcript│ │ (Python:   │ │ /Remotion →    │
        │              │ │  audio-fx, │ │ Whisper/   │ │ render KHÔNG   │
 LỚP 1  │              │ │  fx+kf)    │ │ FFmpeg)    │ │ mở Premiere    │
        └──────┬───────┘ └─────┬──────┘ └─────┬──────┘ └───────┬────────┘
        /tmp/...-bridge  /tmp/...-uxp-bridge  HTTP :5679    server render
               └────────────────┴─► PREMIERE PRO ◄┘ (ghi kết quả về timeline)
 LỚP 3 (lever VFX): AE round-trip (ae-mcp 141 tool → import_ae_comps) cho mask/track/face Premiere không làm được.
 LỚP 0 (tùy chọn): native C++ SDK — CHỈ nếu cần 1 effect/codec native. Ngoài automation path.
```
Chi tiết + verdict 4 phương pháp (C++/headless/Motion-panel/hybrid): [plans/ROADMAP.md §0.5](plans/ROADMAP.md).

## Thứ gì ở đâu
| Thứ | Ở đâu |
|---|---|
| **Tool code** (~477, 39 module) | [`src/tools/`](../src/tools/) — `effects.ts` là merger spread 8 `effects-*`; bảng module→tool: [MAP.md](MAP.md) |
| **Đăng ký tool** | [`src/server.ts`](../src/server.ts) — gộp mọi `getXxxTools(bridgeOptions)` qua spread → `server.tool()` |
| **Bridge CEP** | [`src/bridge/file-bridge.ts`](../src/bridge/file-bridge.ts) (`sendCommand`, transport `/tmp/premiere-mcp-bridge`) + [`script-builder.ts`](../src/bridge/script-builder.ts) (`buildToolScript` + ES3 helper `__findClip`/`__result`/`__error`) |
| **Bridge UXP** | [`uxp-bridge.ts`](../src/bridge/uxp-bridge.ts) (`sendUxpCommand`) + [`uxp-script-builder.ts`](../src/bridge/uxp-script-builder.ts) (`buildUxpScript` + `ppro`/`getProject`/`resolveClip`/`runTransaction`) |
| **Panel trong Adobe** | [`cep-plugin/`](../cep-plugin/) (CEP, poll cmd_*.jsx → `cs.evalScript` ES3) · [`uxp-executor/`](../uxp-executor/) (UXP, eval modern JS) |
| **Engine sidecar** (sắp có) | `sidecar/` (Python FastAPI :5679) — xem ROADMAP WS-2 |

## Đọc tiếp theo thứ tự nào
1. **[STATUS.md](STATUS.md)** — đang ở đâu, làm gì tiếp (đọc TRƯỚC).
2. **[CAPABILITIES.md](CAPABILITIES.md)** — Premiere/MCP làm được X không (canonical matrix).
3. **[MAP.md](MAP.md)** — tool nào ở module nào (autogen index).
4. **[USE-CASES.md](USE-CASES.md)** — "muốn auto-cut/color/transcript" → đúng cụm tool (token-saver lớn nhất cho AI).
5. **[ARCHITECTURE.md](ARCHITECTURE.md)** — sâu: giao thức file-bridge, ES3 helper, error model.
6. **[plans/ROADMAP.md](plans/ROADMAP.md)** — chiến lược WS-0..WS-5 + 13 quyết định D1-D13.

## Thêm 1 tool (tóm tắt — recipe đầy đủ ở [CONTRIBUTING.md](../CONTRIBUTING.md))
- **CEP/ExtendScript** (ES3, đa số tool): thêm key vào `getXxxTools()` của module hợp domain → `handler` build script bằng `buildToolScript(\`…ES3…\`)` → `sendCommand(script, bridgeOptions)`. Script kết thúc bằng `return __result({...})` / `return __error("…")`.
- **UXP** (modern JS, surface ExtendScript đã mất): thêm vào `getUxpTools()` trong [`src/tools/uxp.ts`](../src/tools/uxp.ts) → `buildUxpScript` + `sendUxpCommand`; mutation bọc `runTransaction`; tên tool prefix `uxp_`.
- **Quy tắc vàng:** live-probe trước (`execute_uxp`/`execute_extendscript`), SANDBOX-verify, honest-fail + read-back (zombie-guard). Code tồn tại ≠ API chạy.

## Xong 1 tool thì cập nhật vào đâu
Theo checklist **Definition of Done** ở [CONTRIBUTING.md](../CONTRIBUTING.md): CODE → VERIFY-GATE → `npm run build:map` → CHANGELOG → STATUS → (CAPABILITIES nếu đổi verdict) → BLOCKED/RESOLVED → tick ROADMAP. **Tool-count chỉ author ở build:map (MAP autogen).**

## Quy tắc bất biến
- **Scope:** chỉ modify trong `/Users/tai.ddtran/premiere-pro-mcp/`. Repo tham chiếu ngoài (`~/Documents/uxp-mcp-reference/`) = read-only.
- **Reconnect MCP** sau mỗi build `dist/` (Node không hot-reload) → `ping` confirm `mcpServerVersion`.
- **Beta ≠ stable:** `@adobe/premierepro` types là beta-channel; luôn live-probe stable 26.2.2.
</content>
