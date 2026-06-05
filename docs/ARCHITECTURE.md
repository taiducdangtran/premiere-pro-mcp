# Architecture

Tài liệu mô tả cách hệ thống `premiere-pro-mcp` được lắp ráp: từ MCP client → server Node.js → CEP plugin → ExtendScript chạy bên trong Premiere Pro. Đọc README cho phần quick-start và liệt kê tool; đọc file này khi cần hiểu **luồng dữ liệu** hoặc **muốn thêm tool mới**.

---

## 1. Tổng quan kiến trúc

Hệ thống có 3 process chạy độc lập, giao tiếp qua hai cơ chế khác nhau:

```
┌───────────────┐   stdio / HTTP+SSE (MCP)   ┌──────────────┐   File-based IPC    ┌──────────────┐
│  AI Client    │ ◄──────────────────────────► │  MCP Server  │ ◄─────────────────► │  CEP Plugin  │
│  (Claude,     │                              │  (Node.js /  │   cmd_*.jsx (req)   │  (chạy trong │
│   Cursor,     │                              │   TypeScript)│   res_*.json (resp) │   Premiere)  │
│   Windsurf)   │                              └──────────────┘                     └──────┬───────┘
└───────────────┘                                                                          │ evalScript()
                                                                                           ▼
                                                                                    ┌──────────────┐
                                                                                    │ Premiere Pro │
                                                                                    │ ExtendScript │
                                                                                    │   + QE DOM   │
                                                                                    └──────────────┘
```

**Hai transport cho MCP server:**
- **stdio** ([src/index.ts](../src/index.ts)) — chạy local, MCP client spawn process trực tiếp
- **HTTP/SSE** ([src/http-server.ts](../src/http-server.ts)) — deploy lên Fly.io, client connect qua URL

Cả hai transport đều dùng chung `createServer()` ở [src/server.ts](../src/server.ts) và cùng một file-bridge.

---

## 2. Luồng một tool call

Ví dụ AI client gọi `add_to_timeline`:

1. **Client → Server**: MCP request qua stdio hoặc HTTP/SSE
2. **Server** ([src/server.ts:200](../src/server.ts#L200)): validate args bằng Zod schema, gọi handler của tool
3. **Tool handler** ([src/tools/*.ts](../src/tools/)): xây ExtendScript bằng `buildToolScript()`, gọi `sendCommand()`
4. **File-bridge** ([src/bridge/file-bridge.ts:40](../src/bridge/file-bridge.ts#L40)):
   - Generate unique ID `${Date.now()}_${counter}`
   - Write `<tempDir>/cmd_<id>.jsx`
   - Poll `<tempDir>/res_<id>.json` mỗi 100ms (timeout mặc định 30s)
5. **CEP plugin** ([cep-plugin/main.js:209](../cep-plugin/main.js#L209)): poll tempDir mỗi 200ms, đọc `cmd_*.jsx`, gọi `CSInterface.evalScript()`
6. **ExtendScript** chạy trong Premiere → return JSON string
7. **CEP plugin**: write `res_<id>.json`
8. **File-bridge**: đọc response, parse, cleanup cả hai file, return về handler
9. **Server**: wrap thành MCP content block, return về client

**Tại sao file-based IPC?** Đơn giản, không cần socket, hoạt động trên macOS/Windows không cấu hình firewall, debug dễ (xem được command/response trực tiếp trên disk khi cần).

**Trade-off:** latency ~100-200ms cho mỗi tool call do polling. Acceptable cho video editing workflow vì các operation chính (render, encode) đều ở scale giây.

---

## 3. Cấu trúc thư mục

> **Module → tool map đầy đủ ở [MAP.md](MAP.md)**. Section này chỉ vẽ layout cấp 1-2 để người đọc kiến trúc nắm tổng quan.

```
premiere-pro-mcp/
├── src/                          # MCP server (Node.js / TypeScript)
│   ├── index.ts                  # Entry point — stdio transport
│   ├── http-server.ts            # Entry point — HTTP/SSE transport
│   ├── server.ts                 # MCP server core — register tools + resources
│   ├── bridge/
│   │   ├── file-bridge.ts        # File-based IPC (cmd_*.jsx ↔ res_*.json)
│   │   └── script-builder.ts     # ExtendScript helpers + buildToolScript()
│   ├── tools/                    # 37 modules / 465 tools (v1.2.63)
│   │   ├── effects.ts            # MERGER — re-export 8 themed effects-*.ts
│   │   ├── effects-core.ts       # registry: apply_effect, remove_effect, list_*
│   │   ├── effects-{blur-shadow, key-stabilize-lumetri, stylize,
│   │   │                vr, perspective-flip, generate, extended}.ts
│   │   ├── advanced.ts           # QE DOM: ripple, roll, slide, slip, speed
│   │   ├── track-targeting.ts    # track target / patch / sync lock
│   │   ├── utility.ts            # batch ops, queue, search
│   │   ├── project.ts            # CRUD, import, build orchestrators
│   │   ├── sequence.ts · timeline.ts · export.ts · media.ts ...
│   │   └── ... (full list trong MAP.md §1)
│   └── resources/
│       └── extendscript-reference.ts  # API cheat sheet cho LLM context
├── cep-plugin/                   # CEP panel chạy trong Premiere Pro
│   ├── CSXS/manifest.xml         # Extension manifest (PPRO 14.0+)
│   ├── index.html                # Panel UI (Start/Stop bridge)
│   ├── main.js                   # Polling loop + evalScript()
│   ├── host.jsx                  # ExtendScript entry stub
│   └── CSInterface.js            # Adobe CEP API library
├── chat-plugin/ · landing/       # standalone chat client + landing page
├── tests/                        # Vitest test suite (306 pass, 2 stale fails)
├── scripts/                      # CEP installer, packaging
├── dist/                         # Compiled JS output
├── docs/                         # Working docs (file này)
│   ├── ARCHITECTURE.md           # (file này)
│   ├── MAP.md                    # 🆕 module→tool / cross-repo / skill / catalog
│   ├── plans/                    # ROADMAP.md + DONE.md + archive/ (STATUS.md ở docs/)
│   ├── bugs/                     # OPEN.md + BLOCKED.md + RESOLVED.md + archive/
│   └── research/                 # RESEARCH.md
├── Dockerfile · fly.toml         # Fly.io deployment
├── README.md                     # Quick-start + tool category summary
├── CHANGELOG.md                  # Version history
└── CONTRIBUTING.md
```

**Effects family note (v1.2.63):** `effects.ts` từng là single 526KB file / 139 tool. Đã split theo theme thành 8 sub-module (`effects-core/blur-shadow/key-stabilize-lumetri/stylize/vr/perspective-flip/generate/extended`); `effects.ts` giờ là 22-line merger re-export qua object spread. Khi add effect mới, chọn sub-module phù hợp theo theme — public API (`getEffectsTools`) không đổi.

---

## 4. File-bridge protocol chi tiết

**Temp directory mặc định:** `<os.tmpdir()>/premiere-mcp-bridge/` (override bằng env `PREMIERE_TEMP_DIR`).

**Command file** (`cmd_<id>.jsx`):
- Chứa ExtendScript đã wrap bằng `buildToolScript()`
- Đã prepend toàn bộ helpers (`__result`, `__error`, `__findSequence`, ...)
- Đã wrap trong IIFE với outer try/catch (xem [script-builder.ts:330](../src/bridge/script-builder.ts#L330))

**Response file** (`res_<id>.json`):
```json
{ "success": true,  "data": { ... } }
{ "success": false, "error": "...", "_probe": { ... } }
```

**Polling cycle:**
- Server-side polls 100ms intervals ([file-bridge.ts:6](../src/bridge/file-bridge.ts#L6))
- CEP-side polls 200ms intervals ([main.js:10](../cep-plugin/main.js#L10))
- Default timeout: 30000ms (override bằng env `PREMIERE_TIMEOUT_MS`)

**Cleanup:**
- Sau mỗi command thành công/timeout: cả `cmd_*.jsx` và `res_*.json` đều bị delete
- Khi server khởi động: `cleanupTempDir()` quét và xoá mọi `cmd_*`/`res_*` còn sót lại từ session trước

**Validation:**
- Script bị reject nếu > 500KB
- `sendCommand()` block các pattern nguy hiểm: `eval(`, `new Function(`, `System.callSystem(`
- `sendRawCommand()` bỏ qua block list — dùng cho LLM-authored scripts qua `execute_extendscript`

---

## 5. ExtendScript helpers (auto-prepended)

Mọi script gửi qua bridge đều được wrap bởi `buildToolScript()`, prepend các helper ES3-compatible:

**Time conversion** (Premiere dùng ticks nội bộ, 254016000000 ticks/giây):
- `__ticksToSeconds(ticks)`, `__secondsToTicks(s)`, `__ticksToTimecode(ticks, fps)`

**Object lookup:**
- `__findSequence(idOrName)` — tìm theo `sequenceID` hoặc `name`
- `__findProjectItem(idOrName, rootItem?)` — đệ quy qua bins
- `__findClip(nodeId)` — quét video + audio tracks của active sequence

**Return helpers:**
- `__result(data)` → `{"success":true,"data":...}`
- `__error(reasonOrObject)` → `{"success":false,"error":"...","_probe":...}`
- Cả hai đều stringify thủ công qua `__jsonStringify` (ExtendScript không có native JSON)

**Probe state:**
- `__probeState` là slot global; tool có thể set khi đang chạy probe loop
- Nếu một exception thoát ra outer catch, `__probeState` tự động merge vào error response → tester thấy được API surface đã thử

**Outer wrapper:**
```js
(function() {
  try {
    /* tool code */
  } catch(e) {
    return __error({ reason: e.toString(), _outerCatch: true });
  }
})();
```

Tool code thường tự `return __error(...)` rõ ràng; outer catch chỉ là safety net.

---

## 6. Cách thêm một tool mới

### Bước 1: Chọn module phù hợp

Tool nên thêm vào module gần nhất về mặt domain. Ví dụ:
- Operation trên clip trên timeline → [src/tools/timeline.ts](../src/tools/timeline.ts)
- Effect application → 1 trong 8 sub-module `src/tools/effects-*.ts` theo theme (`effects-blur-shadow` cho blur, `effects-key-stabilize-lumetri` cho key/mask/Lumetri, etc. — xem [MAP.md §1](MAP.md#effects-family-8-modules-139-tools--sau-split-2026-05-25)). KHÔNG add vào `effects.ts` (chỉ là 22-line merger)
- Custom scripting → [src/tools/scripting.ts](../src/tools/scripting.ts)

Nếu domain mới hoàn toàn → tạo module mới + import trong [server.ts](../src/server.ts).

### Bước 2: Skeleton tool

Mỗi module export một function `getXxxTools(bridgeOptions)` trả về object map `{ toolName: ToolDef }`. Mẫu tối giản — xem [src/tools/health.ts](../src/tools/health.ts):

```ts
import { buildToolScript } from "../bridge/script-builder.js";
import { sendCommand, BridgeOptions } from "../bridge/file-bridge.js";

export function getMyTools(bridgeOptions: BridgeOptions) {
  return {
    my_new_tool: {
      description: "Mô tả ngắn gọn để LLM hiểu khi nào dùng. Bao gồm side effects và edge cases nếu có.",
      parameters: {
        type: "object" as const,
        properties: {
          clip_id: { type: "string", description: "node_id của clip" },
          duration: { type: "number", description: "Thời lượng tính bằng giây" },
        },
        required: ["clip_id"],
      },
      handler: async (args: { clip_id: string; duration?: number }) => {
        const script = buildToolScript(`
          var clip = __findClip("${escapeForExtendScript(args.clip_id)}");
          if (!clip) return __error("Clip not found: ${args.clip_id}");
          // ... ExtendScript logic
          return __result({ ok: true });
        `);
        return sendCommand(script, bridgeOptions);
      },
    },
  };
}
```

### Bước 3: Register trong server

Thêm import + spread vào `toolModules` ở [src/server.ts](../src/server.ts):

```ts
import { getMyTools } from "./tools/my-module.js";
// ...
const toolModules = {
  // ...
  ...getMyTools(bridgeOptions),
};
```

### Bước 4: Yêu cầu bắt buộc

- **Escape user input** bằng `escapeForExtendScript()` trước khi nội suy vào string ExtendScript — tránh injection
- **ES3 syntax only** trong ExtendScript: `var` (không `let`/`const`), function expression (không arrow), không template literals
- **Return JSON string** qua `__result()` hoặc `__error()` — return giá trị khác sẽ bị parse fail
- **Test coverage**: thêm test trong [tests/tools/tool-modules.test.ts](../tests/tools/tool-modules.test.ts) — test runner verify mọi script chứa `__result` hoặc `__error`
- **Tên tool** unique trên toàn server (Object spread sẽ overwrite — không có cảnh báo)

### Bước 5: PR checklist

Xem [.github/pull_request_template.md](../.github/pull_request_template.md) — cần update `docs/research/RESEARCH.md` nếu tool dùng API mới chưa được nghiên cứu.

---

## 7. DOM API vs QE DOM

Premiere có **hai API surface** song song:

**DOM API** (documented, stable):
- `app.project`, `sequence.videoTracks[i].clips[j]`, ...
- Tài liệu chính thức Adobe ExtendScript Toolkit
- Đủ cho 80% workflow

**QE DOM** (undocumented, powerful):
- Truy cập qua `app.enableQE()` rồi dùng object global `qe`
- Cho phép các thao tác DOM không expose: ripple delete, true rolling edit, scene detect, transitions
- **Rủi ro:** không có guarantee giữa các version Premiere. Trong 25.4 vài method bị regression (xem [docs/bugs/archive/notebug.md](bugs/archive/notebug.md) Bug #39, #54, #55, #57)

**Khi nào dùng QE:**
- Operation không có DOM equivalent (ripple, roll, slide, slip)
- Performance: QE thường nhanh hơn DOM cho batch operations
- Cần đánh dấu rõ "Uses QE DOM" trong tool description để LLM biết tránh nếu có alternative

**Defensive pattern:** Test cả DOM path và QE path, fallback graceful, log API surface đã thử qua `__probeState`. Xem [src/tools/utility.ts:46](../src/tools/utility.ts#L46) cho ví dụ chain 4 fallback của Bug #82.

---

## 8. Error response convention

Mọi tool failure đều trả về dạng:

```json
{
  "success": false,
  "error": "Human-readable reason",
  "_probe": { "tool": "name", "attempts": [...], "tried_apis": [...] },
  "tip": "Hint cho LLM hoặc tester"
}
```

`_probe` field giúp tester thấy được API surface đã thử khi báo regression — quan trọng cho việc debug Adobe API thay đổi giữa các version.

`tip` field (optional) hướng dẫn LLM cách recover (vd: "Call set_active_sequence first").

Server wrap error thành MCP content block với `isError: true` ([server.ts:233](../src/server.ts#L233)) — client thấy ngay được lỗi.

---

## 9. MCP Resources

Ngoài tools, server expose 2 resource cho LLM context:

- `config://premiere-instructions` — workflow guidance, dos/don'ts. Inline trong [server.ts:35](../src/server.ts#L35)
- `config://extendscript-reference` — API cheat sheet đầy đủ cho `execute_extendscript`. Nằm trong [src/resources/extendscript-reference.ts](../src/resources/extendscript-reference.ts)

Client (Claude Desktop, Cursor, ...) tự động load resource khi register.

---

## 10. Tham khảo

- README — quick-start, danh sách tool đầy đủ, Fly.io deployment
- [docs/research/RESEARCH.md](research/RESEARCH.md) — API research, QE DOM findings, implementation status
- [docs/bugs/archive/notebug.md](bugs/archive/notebug.md) — bug log + regression patterns (đặc biệt Premiere 25.4)
- [docs/plans/archive/plan.md](plans/archive/plan.md) — upgrade plans, spike results
- [CONTRIBUTING.md](../CONTRIBUTING.md) — coding conventions, QE caveats
