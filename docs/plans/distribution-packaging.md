# Distribution & Packaging Plan — closed-source, installable build

**Status:** build complete · **Started:** 2026-06-08 · **Last update:** 2026-06-09 · **Owner:** Đức Tài
**Mode chosen:** **Internal-first.** Shipped to teammates' machines; external-sale layer (license) also built + deployed.
**Primary goal:** hide source from competitors (obfuscated binary) + one-shot installable package.

## 0. Progress log

Everything doable from the dev Mac is DONE. Branch `main`, all pushed.

**2026-06-08 — packaging**
- `43a866b` closed-source binary via `bun --compile` (+ `runtime-paths.ts` ASSET_ROOT, version `--define`, `--install` flow, `install.command`/`install.bat`). Boots, 516 tools. macOS arm64/x64 + Windows x64.
- `2d16cc6` headless sidecar frozen with PyInstaller (5 engines) + `freeze_support()` fix; `sidecar-bridge.ts` prefers `FROZEN_BIN`.
- `c6ec64e` installer clears Gatekeeper quarantine on the whole folder.
- `6855438` static portable ffmpeg bundled (no system ffmpeg) + macOS Intel LIGHT sidecar via Rosetta (4 engines, no transcribe).
- `e6a621a`/`c54283a` obfuscation pass (bundle → `javascript-obfuscator` base64 string-array → compile): `strings` leak of ExtendScript 187→0.
- Built 3 zips + `release/HUONG-DAN-CAI-DAT.txt` (VN install guide).

**2026-06-09 — license + status**
- `34c6448` Cloudflare Worker license server (`license-server/`, KV-backed, issue/validate/revoke, 12/12 logic tests) + inert client gate `src/license.ts`.
- `c3da4be` deployed LIVE → `https://ppmcp-license.taiducdangtran.workers.dev` (CF acct taiducdangtran). End-to-end verified: valid key boots, wrong/no key refused.
- `c03f8c7` web admin panel at `/admin` (list/issue/revoke with buttons).
- `45cbbc6` docs synced.

**Remaining** (none doable from this Mac):
1. **Step 7 smoke test** — clean install → Premiere reconnect → ping → run a tool, on a real target (best: a teammate's machine). The one verification gap.
2. **Windows sidecar** — run `scripts/build-sidecar-windows.ps1` ON Windows (PyInstaller can't cross-compile). Until then Windows = core 516 tools only.
3. **Full Intel transcribe** — needs a real Intel Mac + older Python (`av` has no x86_64/py3.14 wheel).
4. **External-sale polish (deferred, costs $):** code-sign + notarize (Apple $99/yr + Win cert) to kill Gatekeeper/SmartScreen; `.pkg`/`.exe` wizard; auto-update feed.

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
  sidecar/                    # frozen PyInstaller binary + bundled ffmpeg (macOS)
  install.sh / install.command  # one-shot installer
```

## 6. Step-by-step (internal MVP)

- [x] **Step 1** — Write this plan.
- [x] **Step 2** — Fix `version.ts` (inject via `--define`, createRequire fallback). tsc green.
- [x] **Step 3** — Add `src/runtime-paths.ts` (`ASSET_ROOT`, `isCompiled`); rewired
      `sidecar-bridge.ts`, `index.ts`, `lib/stock/env.ts`. Dev behaviour identical.
- [x] **Step 4** — Compiled binary boots; stdio handshake returns `initialize` +
      `tools/list` (516 tools). Built macOS arm64/x64 + Windows x64.
- [x] **Step 5** — `scripts/build-binary.sh`: compile + assemble `release/` (binary +
      cep-plugin + scripts + installer + sidecar). Cross-compile via `BUN_TARGET`.
- [x] **Step 6** — Installer done: `--install` (CEP `--copy` + PlayerDebugMode + no-clobber
      client-config merge) via `install.command` / `install.bat`. Registration verified.
- [ ] **Step 7 (verify) — NOT YET RUN.** No full clean-install → Premiere reconnect →
      `ping` mcpServerVersion → run-a-tool cycle on a real target machine. Components
      verified in isolation (binary boot, sidecar /health, config merge). Deliberately
      skipped on THIS machine to preserve the dev CEP symlink. Do it on first teammate
      install, or via a safe test-install here.

## 6b. Sidecar packaging (DONE for macOS, 2026-06-08)

The Python engine sidecar is frozen with PyInstaller (no Python on the target):
- `scripts/build-sidecar-macos.sh` → `sidecar-dist/macos-<arch>/premiere-sidecar/`
  (onedir, ~197 MB: exe + `_internal/`). `build-binary.sh` auto-bundles it into
  the package's `sidecar/`. `sidecar-bridge.ts` prefers a frozen binary
  (`FROZEN_BIN`) over the dev venv.
- `scripts/build-sidecar-windows.ps1` → run ON Windows (PyInstaller can't
  cross-compile), then `bash scripts/build-binary.sh` bundles it.
- Verified macOS-arm64: `/health` lists all 5 engines + ffmpeg; transcribe job
  reaches `running` (faster-whisper/ctranslate2/onnxruntime import in the frozen
  binary). ffmpeg IS bundled now (see below) — target needs nothing on PATH.

**Gotcha fixed:** PyInstaller + multiprocessing (faster-whisper starts a
`resource_tracker`) requires `multiprocessing.freeze_support()` at the top of
`app.py`'s `__main__`, else spawned children re-exec the frozen binary →
orphaned helpers, grabbed ports, flaky/hung startup. Added; no-op in dev.
(SIGALRM-killing the sidecar in tests still orphans a resource_tracker — the
bridge uses clean SIGTERM, so production is fine.)

**ffmpeg bundled (2026-06-08):** a static, fully-portable ffmpeg (ffmpeg-static
release b6.1.1, 0 non-system dylib deps) is shipped next to the sidecar exe;
`audio_cut.find_ffmpeg()` prefers `dirname(sys.executable)/ffmpeg` when frozen,
so the target needs NO system ffmpeg. Binaries cached under `vendor-ffmpeg/`
(gitignored); build scripts download on demand.

**macOS Intel (x86_64) — LIGHT build (2026-06-08):** built from Apple Silicon
via Rosetta (`scripts/build-sidecar-macos-intel.sh`): 4 ffmpeg/Pillow engines +
bundled x64 ffmpeg, but NO transcribe — faster-whisper's `av` dep has no x86_64
wheel for host Python 3.14. Verified: x86_64 exe, /health ok, bundled ffmpeg.
Full Intel (with transcribe) needs a real Intel Mac + older Python.

Still per-OS: the Windows sidecar must be built on Windows.

## 7. Deferred (external-sale phase, not now)

- License/activation: **BUILT + DEPLOYED LIVE (2026-06-09)** — Cloudflare Worker
  `license-server/` at `https://ppmcp-license.taiducdangtran.workers.dev` (free
  tier $0; KV-backed; issue/validate/revoke; web admin panel at `/admin`).
  Client gate `src/license.ts` wired into startup, INERT by default; enable for
  sale with `LICENSE_URL=… LICENSE_ENFORCE=1 bash scripts/build-binary.sh`.
  Verified end-to-end live (valid key boots, wrong/no key refused). 14-day
  offline cache. DONE — nothing left here except issuing keys when selling.
- `.zxp`/`.ccx` signing (`ZXPSignCmd`) + Adobe Exchange distribution.
- Windows sidecar build (run build-sidecar-windows.ps1 ON Windows); Linux N/A.
- Full Intel sidecar with transcribe (needs a real Intel Mac + older Python).
- Auto-update feed.

**Obfuscation — DONE (2026-06-08):** `build-binary.sh` now bundles → obfuscates
(`javascript-obfuscator@5.4.3`, base64 string-array encoding) → compiles. The
embedded ExtendScript/QE recipes + dev comments no longer appear in `strings`
(leak count for `app.project.activeSequence` / `Bug #` / `QE DOM`: 187/208/37 →
0). `SKIP_OBFUSCATE=1` for fast dev builds. Note: still recoverable by a
determined reverse-engineer — raises the bar, not a cryptographic guarantee.
The only true hide remains cloud-siding the logic (deferred, external-sale).

## 8. Open questions

- Which MCP client do teammates use (Claude Desktop vs Cursor vs Windsurf)? Installer must
  target the right config path. Default: Claude Desktop.
- Do internal users need the headless/sidecar tools on day one? If no → omit sidecar from v1.
- Adobe CEP extensions dir is per-OS; internal v1 targets macOS only unless told otherwise.
