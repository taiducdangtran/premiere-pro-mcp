# Distribution & Packaging Plan — closed-source, installable build

**Status:** in progress · **Started:** 2026-06-08 · **Owner:** Đức Tài
**Mode chosen:** **Internal-first.** Ship to teammates' machines now; external sale + license DRM deferred.
**Primary goal:** hide source from competitors (compile to binary) + one-shot installable package.

---

## 1. The hard constraint (why this shape)

The MCP server controls Premiere through a **local-disk file bridge**
(`/tmp/premiere-mcp-bridge/cmd_*.jsx` ← MCP writes, CEP plugin inside Premiere reads &
writes `res_*.json` back — see [`src/bridge/file-bridge.ts`](../../src/bridge/file-bridge.ts)).
A cloud function (Vercel/Fly) cannot touch a user's local disk or their Premiere process,
so **the server must run locally on every user's machine**. No way around it.

Therefore "give it to another machine without leaking source" = **ship a compiled binary +
the CEP/UXP extension + (optional) sidecar**, wrapped in an installer. Cloud is only for
landing/license/updates later.

## 2. Pieces that land on a user machine

| Piece | What | Secret? | Packaging |
|---|---|---|---|
| MCP server | `dist/index.js` (Node/ESM) | **Yes** — the IP | `bun build --compile` → single binary |
| CEP plugin | `cep-plugin/` (JSX + HTML) | partially | folder next to binary; unsigned (internal) |
| Python sidecar | `sidecar/app.py` + engines | low | PyInstaller binary (Phase 2; on-demand only) |
| MCP client config | Claude Desktop / Cursor JSON | no | installer writes the entry |

## 3. Spike results (2026-06-08)

- `bun 1.3.14` present; `bun build ./src/index.ts --compile --minify` → **62 MB Mach-O arm64,
  273 modules, ~0.1 s**. Compiles clean. Cross-compile to win/linux supported by bun.
- **Boot blocker found:** binary crashes at startup — `Cannot find module '../package.json'`.
  Root: [`src/version.ts`](../../src/version.ts) uses `createRequire(import.meta.url)` →
  `require("../package.json")`. Under the compiled binary `import.meta.url` is
  `file:///$bunfs/root/...`, so `../package.json` does not exist. → **must fix (Step 2).**
- **Latent path breakage** (same cause): asset roots resolved via `import.meta.url` →
  `projectRoot` ([`index.ts:11-13`](../../src/index.ts#L11)) and sidecar/cep-plugin dirs
  ([`sidecar-bridge.ts:26-29`](../../src/bridge/sidecar-bridge.ts#L26)) point into `$bunfs`
  when compiled. → **must fix (Step 3)** by resolving assets next to `process.execPath`
  in compiled mode.

## 4. Detection of "running as compiled binary"

`import.meta.url.includes("/$bunfs/")` → true only in a bun single-file executable.
Wrap in one helper module so every asset path uses it.

```
ASSET_ROOT = isCompiled ? dirname(process.execPath)         // assets ship beside the binary
                        : resolve(dirname(import.meta.url), "..")   // repo root in dev
```

Version: replace `createRequire` with a static JSON import
`import pkg from "../package.json" with { type: "json" }` — bun inlines it at compile time,
tsc (`resolveJsonModule` already on) resolves `dist/../package.json` in dev/npm. Works in all modes.

## 5. Shipped folder layout (internal)

```
PremierePro-MCP/
  premiere-pro-mcp            # compiled binary (your code — opaque)
  cep-plugin/                 # CEP extension assets
  sidecar/                    # Phase 2: PyInstaller binary (omit for v1 internal)
  install.sh / install.command  # one-shot installer
```

## 6. Step-by-step (internal MVP)

- [x] **Step 1** — Write this plan.
- [ ] **Step 2** — Fix `version.ts` → static JSON import. Verify `npm run build` (tsc) still green.
- [ ] **Step 3** — Add `src/runtime-paths.ts` (`ASSET_ROOT`, `isCompiled`); rewire
      `sidecar-bridge.ts` + `index.ts` to use it. Keep dev behaviour identical.
- [ ] **Step 4** — Recompile binary; re-run stdio handshake → expect `initialize` +
      `tools/list` (≈516 tools) green.
- [ ] **Step 5** — `scripts/build-binary.sh`: compile + assemble the shipped folder
      (binary + cep-plugin). Output to `release/` (gitignored).
- [ ] **Step 6** — Internal installer: enable CEP `PlayerDebugMode`, copy `cep-plugin/`
      into the Adobe CEP extensions dir, write the MCP entry into the user's client config.
- [ ] **Step 7 (verify)** — On this machine: install fresh, reconnect MCP in Premiere,
      `ping` for `mcpServerVersion`, run a read-only tool end-to-end.

## 7. Deferred (external-sale phase, not now)

- License/activation server (Fly/Vercel) + client gate — anti-piracy.
- `.zxp`/`.ccx` signing (`ZXPSignCmd`) + Adobe Exchange distribution.
- Sidecar as PyInstaller binary + bundled ffmpeg.
- Cross-compile Windows/Linux targets; auto-update feed.
- Stronger obfuscation (`javascript-obfuscator`, bytenode) on top of `--minify`.

## 8. Open questions

- Which MCP client do teammates use (Claude Desktop vs Cursor vs Windsurf)? Installer must
  target the right config path. Default: Claude Desktop.
- Do internal users need the headless/sidecar tools on day one? If no → omit sidecar from v1.
- Adobe CEP extensions dir is per-OS; internal v1 targets macOS only unless told otherwise.
