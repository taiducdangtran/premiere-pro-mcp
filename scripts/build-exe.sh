#!/usr/bin/env bash
#
# Wrap the already-built Windows release dir
# (release/PremierePro-MCP-windows-x64/) into a single .exe installer via NSIS.
# Cross-builds fine from macOS — install NSIS with `brew install makensis`.
#
# Prereq: run  BUN_TARGET=bun-windows-x64 scripts/build-binary.sh  first so the
# payload dir exists.
#
# Usage:   scripts/build-exe.sh
# Output:  release/PremierePro-MCP-windows-x64-Setup.exe
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

command -v makensis >/dev/null || { echo "ERROR: makensis not found. Install: brew install makensis"; exit 1; }

VER="$(node -p "require('./package.json').version")"
SRCDIR="release/PremierePro-MCP-windows-x64"
OUT="release/PremierePro-MCP-windows-x64-Setup.exe"

[ -d "$SRCDIR" ] || { echo "ERROR: $SRCDIR missing. Run: BUN_TARGET=bun-windows-x64 scripts/build-binary.sh"; exit 1; }
[ -f "$SRCDIR/premiere-pro-mcp.exe" ] || { echo "ERROR: $SRCDIR/premiere-pro-mcp.exe missing."; exit 1; }

# NSIS reads the source files at compile time from the host FS; absolute path
# avoids ambiguity. makensis on macOS accepts '/' separators in File paths.
ABS_SRC="$REPO_ROOT/$SRCDIR"

echo "=== Building Windows installer (v${VER}) → $OUT ==="
makensis \
  -DVERSION="$VER" \
  -DSRCDIR="$ABS_SRC" \
  -DOUTFILE="$REPO_ROOT/$OUT" \
  "$REPO_ROOT/scripts/installer.nsi"

# Ship the teammate-facing install guide beside the installer (tracked source).
cp scripts/HUONG-DAN-CAI-DAT.txt release/HUONG-DAN-CAI-DAT.txt 2>/dev/null || true

echo
echo "→ $OUT  ($(du -h "$OUT" | cut -f1))"
echo "NOTE: unsigned → Windows SmartScreen shows 'More info → Run anyway' on first launch."
