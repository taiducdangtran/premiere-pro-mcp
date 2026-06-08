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

bun build ./src/index.ts \
  --compile --minify \
  ${TARGET_ARG[@]+"${TARGET_ARG[@]}"} \
  --define "__MCP_VERSION__=\"$VER\"" \
  --outfile "$OUT/$BIN"

# --- assemble runtime assets next to the binary ------------------------------
# The binary resolves these via ASSET_ROOT = dirname(execPath) (see
# src/runtime-paths.ts), so they MUST sit beside the executable.
cp -R cep-plugin "$OUT/cep-plugin"
mkdir -p "$OUT/scripts"
cp scripts/install-cep.sh "$OUT/scripts/install-cep.sh"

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

# Note: sidecar/ (Python headless engines) is intentionally omitted from the
# internal v1 package — it is spawned on demand only by a handful of tools
# (remove_silence_local, headless_*). Add a PyInstaller binary here in Phase 2.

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

The ${BIN} binary is self-contained (no Node/Python needed for the core 516
tools). Do not move it out of this folder — it loads cep-plugin/ and scripts/
from beside itself.
EOF

echo
echo "=== Done. Contents: ==="
ls -lhR "$OUT" | head -40
echo
echo "Binary size: $(du -h "$OUT/$BIN" | cut -f1)"
