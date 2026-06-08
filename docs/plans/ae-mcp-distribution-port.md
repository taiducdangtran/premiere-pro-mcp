# Kế hoạch: đóng gói closed-source + license cho `ae-mcp` (After Effects)

> Handoff cho dev After Effects. Mục tiêu: làm cho `ae-mcp` y hệt những gì đã làm
> xong cho `premiere-pro-mcp` — ship **binary đóng** (giấu source/JSX khỏi đối thủ),
> **cài 1-click** cho máy khác (không cần Node), và **license gate** (chống xài lậu).
>
> **Tin tốt:** toàn bộ đã làm + verify cho Premiere. AE **chỉ cần COPY & ADAPT**, không
> phải nghĩ lại. Repo tham chiếu (cùng máy): `/Users/tai.ddtran/premiere-pro-mcp/`.
> AE còn **đơn giản hơn** (không có Python sidecar → bỏ hẳn phần nặng nhất).

---

## 0. Bối cảnh kiến trúc (vì sao làm cách này)

`ae-mcp` = Node/TypeScript MCP server (`@modelcontextprotocol/sdk` + zod) điều khiển
After Effects qua **CEP extension + ExtendScript** (file-bridge local-disk), **giống hệt
`premiere-pro-mcp`**. Vì bridge là trao đổi file trên đĩa local + extension chạy trong
process AE → **MCP server bắt buộc chạy local** trên máy người dùng. Không deploy cloud
để điều khiển AE của ai được. → Cách phân phối = **ship binary đóng + CEP extension +
installer**, cloud chỉ lo license.

Khác biệt vs Premiere (AE đơn giản hơn):
- ❌ **KHÔNG có Python sidecar** → bỏ toàn bộ PyInstaller / ffmpeg / Intel-light.
- Thư mục CEP: `cep-extension/` (Premiere là `cep-plugin/`).
- bin: `ae-mcp` (Premiere là `premiere-pro-mcp`).
- Key trong MCP client config: `"after-effects"` (Premiere là `"premiere-pro"`).
- ExtensionBundleId riêng trong `cep-extension/CSXS/manifest.xml`.

---

## 1. Reference implementation — copy từ Premiere repo

Dev mở các file này trong `/Users/tai.ddtran/premiere-pro-mcp/` và adapt sang `ae-mcp`:

| File Premiere | Vai trò | Adapt cho AE |
|---|---|---|
| `scripts/build-binary.sh` | compile + ghép release/ + obfuscate | đổi tên bin, `cep-plugin`→`cep-extension`, **bỏ block sidecar** |
| `src/runtime-paths.ts` | `ASSET_ROOT` / `isCompiled` | copy nguyên |
| `src/version.ts` | inject version qua `--define` | copy nếu AE đọc package.json runtime (xem Step 3) |
| `src/install-client.ts` | đăng ký MCP client (no-clobber merge) | đổi `SERVER_KEY = "after-effects"` |
| `src/index.ts` (block `--install`) | cài CEP + đăng ký client | copy logic, đổi path |
| `scripts/dist-install.command` / `.bat` | installer double-click | copy, đổi tên bin |
| `src/license.ts` | license gate (inert mặc định) | copy nguyên, trỏ URL worker |
| `license-server/` | Cloudflare Worker license | **dùng chung** worker Premiere (xem Step 7) |

---

## 2. Các bước (theo thứ tự)

**Step 1 — Compile binary.** `bun build ./src/index.ts --compile --minify --outfile`.
Verify: chạy `--version`, và bắn handshake stdio (`initialize` + `tools/list`) → đúng số
tool. (bun đã có trên máy: 1.3.14.)

**Step 2 — `runtime-paths.ts`.** Copy nguyên. Cung cấp `ASSET_ROOT` = thư mục cạnh binary
khi compiled (`dirname(process.execPath)`), = repo root khi dev. Dùng để tìm
`cep-extension/` + `scripts/` lúc cài. Rewire mọi chỗ resolve asset qua `import.meta.url`.

**Step 3 — Version (KIỂM TRA trước).** Grep `src/` xem có `require('../package.json')` /
`readFileSync(package.json)` / `createRequire` không. **Recon ban đầu: KHÔNG thấy** → có thể
không dính. Nếu CÓ → đó là **gotcha boot-crash #1** (xem §3), fix bằng `--define` +
fallback như `src/version.ts` của Premiere.

**Step 4 — `build-binary.sh`.** Compile + copy `cep-extension/` + `scripts/` + installer
vào `release/AE-MCP-<os>-<arch>/`. Cross-compile qua `BUN_TARGET=bun-windows-x64` / etc.
**Bỏ toàn bộ block `SIDECAR_SRC`/sidecar** (AE không có). Output `release/` gitignore.

**Step 5 — `--install` flow.** Thêm flag `--install [--client claude|cursor|windsurf]`:
1. Cài CEP: copy `cep-extension/` vào Adobe CEP extensions dir + bật `PlayerDebugMode`
   (macOS: `defaults write com.adobe.CSXS.<n> PlayerDebugMode 1`; Windows: `reg add
   HKCU\Software\Adobe\CSXS.<n> /v PlayerDebugMode /t REG_SZ /d 1`).
2. Đăng ký binary vào MCP client config (`install-client.ts`, key `"after-effects"`,
   merge no-clobber + backup).

**Step 6 — Obfuscation (QUAN TRỌNG).** `--minify` KHÔNG giấu nội dung chuỗi → ExtendScript
`.jsx` của AE lộ nguyên qua `strings`. Đổi sang pipeline:
`bun build --target=bun` (bundle) → `bunx javascript-obfuscator@5.4.3` (string-array
base64) → `bun build --compile`. Options đã chốt ở Premiere:
```
--compact true --string-array true --string-array-encoding base64 --string-array-threshold 1
--split-strings true --split-strings-chunk-length 10 --identifier-names-generator hexadecimal
--control-flow-flattening false --dead-code-injection false --self-defending false --rename-globals false
```
Verify: `strings binary | grep -c 'app.project'` (hoặc chuỗi JSX đặc trưng của AE) → **0**.

**Step 7 — License (dùng chung hệ thống Premiere).** Đã có worker live:
`https://ppmcp-license.taiducdangtran.workers.dev` (Cloudflare, free $0, có panel `/admin`).
- Copy `src/license.ts`, gọi `await checkLicense()` đầu `main()`.
- Build bản bán: `LICENSE_URL=<worker> LICENSE_ENFORCE=1 bash scripts/build-binary.sh`.
- Mặc định INERT (không key + không enforce → 0 overhead) → bản nội bộ không bị phá.
- **Khuyến nghị:** dùng CHUNG worker, thêm field `"product":"ae"` khi issue key (1 panel
  quản lý cả 2 sản phẩm). Hoặc deploy worker riêng nếu muốn tách bạch.

**Step 8 — Đóng gói.** Zip `release/AE-MCP-*` (macOS dùng `ditto -c -k`, Windows dùng `zip`)
+ file hướng dẫn cài (tham khảo `release/HUONG-DAN-CAI-DAT.txt` của Premiere).

**Step 9 — Smoke test máy thật.** Cài sạch → mở AE → bật CEP panel → client thấy server
`after-effects` → chạy 1 tool read-only.

---

## 3. Gotchas đã vấp ở Premiere — TRÁNH lặp lại

1. **version.ts `createRequire('../package.json')` → CRASH BOOT** trong binary (`import.meta.url`
   trỏ vào `/$bunfs/root`, không có package.json). Fix: inject version qua `--define
   __APP_VERSION__` + `typeof`-guard fallback. (bun KHÔNG inline createRequire.)
2. **`import.meta.url` path → gãy trong binary.** Mọi asset phải resolve qua
   `ASSET_ROOT = dirname(process.execPath)` khi compiled. → `runtime-paths.ts`.
3. **`--minify` không giấu chuỗi → JSX/ExtendScript lộ qua `strings`.** → bắt buộc obfuscate
   string-array (Step 6). Ở Premiere giảm 187→0.
4. **macOS Gatekeeper:** binary chưa ký bị chặn. Installer phải `xattr -dr
   com.apple.quarantine "$DIR"` cả thư mục; user lần đầu **chuột-phải → Open**.
5. **Windows SmartScreen:** "More info → Run anyway".
6. **bash 3.2 (macOS) expand mảng rỗng dưới `set -u`** → dùng `${arr[@]+"${arr[@]}"}`.
7. **Cross-compile:** bun build được cho cả windows/linux từ máy Mac → **không cần máy đích
   để build binary**. (Chỉ khi nào AE thêm Python sidecar mới cần PyInstaller trên đúng OS.)
8. **License client-side patch được** → chỉ chống xài lậu thông thường (80/20). `account_id`
   + `ADMIN_TOKEN` **không commit** (secret nằm trong Cloudflare).

---

## 4. Chi phí & ước lượng

- **Tiền:** $0 (license dùng chung Cloudflare free tier).
- **Công:** vì copy từ Premiere + không có sidecar → ước ~**1–2 ngày** cho dev quen việc.
  Phần tốn nhất (sidecar/ffmpeg/Intel) đã được loại bỏ.

## 5. Checklist nghiệm thu

- [ ] Binary boot + `tools/list` đúng số tool AE
- [ ] `strings binary | grep` chuỗi JSX đặc trưng → **0** (không lộ source)
- [ ] `--install` cài CEP + đăng ký client OK, có backup config
- [ ] Bản `LICENSE_ENFORCE=1`: key đúng → chạy; key sai/không key → chặn
- [ ] Bản mặc định (không key): boot bình thường (gate inert)
- [ ] 3 gói zip + hướng dẫn cài
- [ ] Smoke test cài thật 1 vòng trên máy có After Effects

---

*Tham chiếu chi tiết từng phần: xem `docs/plans/distribution-packaging.md` của
`premiere-pro-mcp` (có progress log + mọi quyết định kỹ thuật).*
