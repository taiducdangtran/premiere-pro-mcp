#!/usr/bin/env bash
# Internal installer for PremierePro-MCP (macOS).
# Double-click in Finder, or run: ./install.command [--client claude|cursor|windsurf]
set -euo pipefail

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BIN="$DIR/premiere-pro-mcp"

[ -x "$BIN" ] || chmod +x "$BIN" 2>/dev/null || true

# Unsigned internal binary — clear Gatekeeper quarantine so it will run.
xattr -dr com.apple.quarantine "$BIN" 2>/dev/null || true
xattr -dr com.apple.quarantine "$DIR/cep-plugin" 2>/dev/null || true

echo "=== PremierePro-MCP installer ==="
echo "Binary: $BIN"
echo
exec "$BIN" --install "$@"
