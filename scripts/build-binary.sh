#!/usr/bin/env bash
#
# Build a closed-source, self-contained distribution of the Premiere Pro MCP
# server: the TypeScript source is compiled into a single bun executable (the
# code is opaque — no .ts/.js shipped), then assembled next to the assets the
# binary loads at runtime (cep-plugin/, scripts/install-cep.sh).
#
# Usage:
#   scripts/build-binary.sh                # host platform (macOS arm64 here)
#   BUN_TARGET=bun-windows-x64 scripts/build-binary.sh   # cross-compile
#
# Output: release/PremierePro-MCP-<os>-<arch>/
#
# See docs/plans/distribution-packaging.md.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

command -v bun >/dev/null || { echo "ERROR: bun not found. Install from https://bun.sh"; exit 1; }

VER="$(node -p "require('./package.json').version")"

# Real tool count from source (same heuristic as scripts/build-map.mjs: a
# 4-space `key: {` whose body declares description/parameters/handler). Injected
# into README-INTERNAL so the shipped count can never drift from the binary.
TOOLCOUNT="$(node -e '
const fs=require("fs"),path=require("path"),dir="src/tools";let n=0;
for(const f of fs.readdirSync(dir)){
  if(!f.endsWith(".ts")||f.endsWith(".d.ts")||f.endsWith(".bak"))continue;
  const L=fs.readFileSync(path.join(dir,f),"utf-8").split("\n");
  for(let i=0;i<L.length;i++){const m=L[i].match(/^    ([a-z_0-9]+): \{$/);if(m&&/\b(description|parameters|handler):/.test(L.slice(i+1,i+6).join("\n")))n++;}
}
process.stdout.write(String(n));
' 2>/dev/null || echo '?')"

# --- resolve platform label + bun --target -----------------------------------
HOST_OS="$(uname -s)"; HOST_ARCH="$(uname -m)"
case "${BUN_TARGET:-}" in
  bun-windows-x64) OSLABEL="windows"; ARCHLABEL="x64"; BIN="premiere-pro-mcp.exe" ;;
  bun-linux-x64)   OSLABEL="linux";   ARCHLABEL="x64"; BIN="premiere-pro-mcp" ;;
  bun-linux-arm64) OSLABEL="linux";   ARCHLABEL="arm64"; BIN="premiere-pro-mcp" ;;
  bun-darwin-x64)  OSLABEL="macos";   ARCHLABEL="x64"; BIN="premiere-pro-mcp" ;;
  bun-darwin-arm64)OSLABEL="macos";   ARCHLABEL="arm64"; BIN="premiere-pro-mcp" ;;
  "")  # host
    case "$HOST_OS" in Darwin) OSLABEL="macos";; Linux) OSLABEL="linux";; *) OSLABEL="$HOST_OS";; esac
    case "$HOST_ARCH" in arm64|aarch64) ARCHLABEL="arm64";; x86_64) ARCHLABEL="x64";; *) ARCHLABEL="$HOST_ARCH";; esac
    BIN="premiere-pro-mcp" ;;
  *) echo "ERROR: unknown BUN_TARGET '$BUN_TARGET'"; exit 1 ;;
esac

OUT="release/PremierePro-MCP-${OSLABEL}-${ARCHLABEL}"
echo "=== Building PremierePro-MCP v${VER} → ${OUT} (${BUN_TARGET:-host}) ==="

rm -rf "$OUT"
mkdir -p "$OUT"

# --- compile the server into a single opaque binary --------------------------
TARGET_ARG=()
[ -n "${BUN_TARGET:-}" ] && TARGET_ARG=(--target "$BUN_TARGET")

# Optional license gate baked at build time (see src/license.ts).
#   LICENSE_URL=https://license.<acct>.workers.dev LICENSE_ENFORCE=1 build-binary.sh
# Defaults: no URL, enforcement OFF → the gate is inert (internal builds).
# LICENSE_CACHE_SECRET signs the local activation cache so it can't be hand-edited
# to forge a fresh timestamp. It MUST stay stable across releases (changing it
# only forces existing activations to re-validate online — harmless but avoid it).
# Resolution order: explicit env var → committed .license-cache-secret file →
# (for enforced builds) auto-generate once and persist. The file is committed to
# this PRIVATE repo on purpose so git history IS the backup — no manual backup,
# and every release reuses the same secret. (Safe: this secret only blocks
# hand-editing the local cache JSON; anyone with the binary can extract it
# anyway. If this repo ever goes public, rotate the secret out of source.)
# Internal/non-enforced builds with no secret use the in-source dev fallback.
SECRET_FILE="$REPO_ROOT/.license-cache-secret"
if [ -z "${LICENSE_CACHE_SECRET:-}" ] && [ -f "$SECRET_FILE" ]; then
  LICENSE_CACHE_SECRET="$(cat "$SECRET_FILE")"
  echo "Using license cache secret from $SECRET_FILE"
fi
if [ -z "${LICENSE_CACHE_SECRET:-}" ] && [ "${LICENSE_ENFORCE:-0}" = "1" ]; then
  command -v openssl >/dev/null || { echo "ERROR: openssl needed to generate a cache secret"; exit 1; }
  LICENSE_CACHE_SECRET="$(openssl rand -hex 32)"
  printf '%s' "$LICENSE_CACHE_SECRET" > "$SECRET_FILE"
  chmod 600 "$SECRET_FILE"
  echo "Generated a new license cache secret → $SECRET_FILE (KEEP + BACK IT UP; reuse for all releases)."
fi
LIC_DEFINE=(
  --define "__LICENSE_URL__=\"${LICENSE_URL:-}\""
  --define "__LICENSE_ENFORCE__=\"${LICENSE_ENFORCE:-0}\""
  --define "__LICENSE_CACHE_SECRET__=\"${LICENSE_CACHE_SECRET:-}\""
)

if [ "${SKIP_OBFUSCATE:-0}" = "1" ]; then
  # Fast path (dev iteration): minify only. NOTE: --minify mangles identifiers
  # but NOT string contents, so the embedded ExtendScript/QE logic + comments
  # stay readable via `strings`. Do NOT ship this build to outsiders.
  echo "(SKIP_OBFUSCATE=1 → minify-only, strings readable)"
  bun build ./src/index.ts \
    --compile --minify \
    ${TARGET_ARG[@]+"${TARGET_ARG[@]}"} \
    --define "__MCP_VERSION__=\"$VER\"" \
    "${LIC_DEFINE[@]}" \
    --outfile "$OUT/$BIN"
else
  # Distribution path: bundle → obfuscate → compile. The obfuscator base64-encodes
  # every string literal into a string array, so the embedded ExtendScript, tool
  # logic and dev comments do NOT appear in `strings` on the shipped binary.
  # (string-array encoding only; control-flow-flattening/dead-code OFF to avoid
  # runtime breakage + bloat. bunx fetches the pinned tool on first run.)
  echo "(obfuscating — encodes ExtendScript/strings; ~12s)"
  WORK="$(mktemp -d)"
  bun build ./src/index.ts --target=bun \
    --define "__MCP_VERSION__=\"$VER\"" \
    "${LIC_DEFINE[@]}" \
    --outfile "$WORK/bundle.js"
  bunx javascript-obfuscator@5.4.3 "$WORK/bundle.js" \
    --output "$WORK/bundle.obf.js" \
    --compact true \
    --string-array true --string-array-encoding base64 --string-array-threshold 1 \
    --split-strings true --split-strings-chunk-length 10 \
    --identifier-names-generator hexadecimal \
    --control-flow-flattening false --dead-code-injection false \
    --self-defending false --rename-globals false
  bun build "$WORK/bundle.obf.js" \
    --compile \
    ${TARGET_ARG[@]+"${TARGET_ARG[@]}"} \
    --outfile "$OUT/$BIN"
  rm -rf "$WORK"
fi

# --- assemble runtime assets next to the binary ------------------------------
# The binary resolves these via ASSET_ROOT = dirname(execPath) (see
# src/runtime-paths.ts), so they MUST sit beside the executable.
cp -R cep-plugin "$OUT/cep-plugin"
mkdir -p "$OUT/scripts"
cp scripts/install-cep.sh "$OUT/scripts/install-cep.sh"

# Video-editing skills → bundled so `--install` can drop them into the user's
# ~/.claude/skills (see installSkills() in src/install-client.ts). Drop the
# .DS_Store and any symlinks (e.g. a dev self-link) so only real skill folders
# travel; harmless if the source dir is absent.
if [ -d .claude/skills ]; then
  cp -R .claude/skills "$OUT/skills"
  find "$OUT/skills" -name ".DS_Store" -delete 2>/dev/null || true
  find "$OUT/skills" -type l -delete 2>/dev/null || true
fi

# User-facing installer — pick the script that matches the target OS.
case "$OSLABEL" in
  windows)
    cp scripts/dist-install.bat "$OUT/install.bat"
    INSTALLER="install.bat (double-click in Explorer)" ;;
  macos)
    cp scripts/dist-install.command "$OUT/install.command"
    chmod +x "$OUT/install.command"
    INSTALLER="./install.command (double-click in Finder or run in Terminal)" ;;
  *)  # linux / other — reuse the bash installer without the macOS bits
    cp scripts/dist-install.command "$OUT/install.sh"
    chmod +x "$OUT/install.sh"
    INSTALLER="./install.sh" ;;
esac

# Bundle a pre-built frozen sidecar for this target if one exists (produced by
# scripts/build-sidecar-macos.sh / build-sidecar-windows.ps1). PyInstaller can't
# cross-compile, so each OS/arch sidecar must be built ON that platform. When
# absent, the package still ships — headless tools just won't be available.
SIDECAR_SRC="sidecar-dist/${OSLABEL}-${ARCHLABEL}/premiere-sidecar"
if [ -d "$SIDECAR_SRC" ]; then
  mkdir -p "$OUT/sidecar"
  cp -R "$SIDECAR_SRC/." "$OUT/sidecar/"
  echo "Bundled frozen sidecar from $SIDECAR_SRC"
else
  echo "NOTE: no frozen sidecar at $SIDECAR_SRC — headless tools (transcribe,"
  echo "      loudnorm, concat, autosub) will be unavailable in this package."
  echo "      Build one ON ${OSLABEL} via scripts/build-sidecar-* to include it."
fi

cat > "$OUT/README-INTERNAL.txt" <<EOF
PremierePro-MCP v${VER} — internal build (${OSLABEL}-${ARCHLABEL})

Install:
  ${INSTALLER}

What it does:
  - Installs the CEP bridge plugin into Premiere Pro (enables debug mode).
  - Registers this binary with your MCP client (Claude Desktop by default).
    Pick another client: append  --client cursor   or  --client windsurf.

After install:
  1. Restart Premiere Pro > Window > Extensions > MCP Bridge > Start Bridge.
  2. Restart your MCP client. The server appears as "premiere-pro".

The ${BIN} binary is self-contained (no Node/Python needed for the core ${TOOLCOUNT}
tools). Do not move it out of this folder — it loads cep-plugin/, scripts/ and
sidecar/ from beside itself.

Headless tools (local transcribe, loudnorm, concat, autosub) run only if a
sidecar/ folder is present here AND ffmpeg is on PATH (install: macOS
"brew install ffmpeg"; Windows — add ffmpeg.exe to PATH). The sidecar bundles
its Python runtime, so Python is NOT required.
EOF

echo
echo "=== Done. Contents: ==="
# `|| true`: head -40 closes the pipe early; on a big tree (e.g. the bundled
# sidecar's _internal/) ls then dies with SIGPIPE (141), which `set -o pipefail`
# would turn into a build failure. This listing is cosmetic — never fail on it.
ls -lhR "$OUT" | head -40 || true
echo
echo "Binary size: $(du -h "$OUT/$BIN" | cut -f1)"
