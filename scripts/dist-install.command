#!/usr/bin/env bash
# Internal installer for PremierePro-MCP (macOS).
# Double-click in Finder, or run: ./install.command [--client claude|cursor|windsurf]
set -euo pipefail

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BIN="$DIR/premiere-pro-mcp"

[ -x "$BIN" ] || chmod +x "$BIN" 2>/dev/null || true
chmod +x "$DIR/sidecar/premiere-sidecar" 2>/dev/null || true

# Unsigned internal build — clear Gatekeeper quarantine on the whole folder
# (binary, cep-plugin, sidecar + its _internal dylibs) so everything will run.
xattr -dr com.apple.quarantine "$DIR" 2>/dev/null || true

echo "=== PremierePro-MCP installer ==="
echo "Binary: $BIN"
echo
exec "$BIN" --install "$@"
