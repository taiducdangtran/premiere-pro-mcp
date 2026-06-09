#!/bin/bash
# One-shot setup for a fresh machine.
# Runs the automatable layers — deps + build + CEP plugin install — then prints
# the manual steps that can only be done inside Premiere Pro itself.
#
# Usage:
#   npm run setup            # symlink the CEP plugin (development)
#   npm run setup -- --copy  # copy the CEP plugin instead (production)

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(dirname "$SCRIPT_DIR")"
cd "$PROJECT_DIR"

# Detect Windows (Git Bash / MSYS / Cygwin) — drives the temp-dir rewrite below.
case "${OSTYPE:-}" in
  msys*|cygwin*|win32*) IS_WINDOWS=1 ;;
  *)                    IS_WINDOWS=0 ;;
esac

# On Windows there is no /tmp. If .mcp.json still holds the POSIX default, rewrite
# PREMIERE_TEMP_DIR to a real Windows temp folder so the server + panel can match.
if [ "$IS_WINDOWS" -eq 1 ] && [ -f "$PROJECT_DIR/.mcp.json" ] \
   && grep -q '/tmp/premiere-mcp-bridge' "$PROJECT_DIR/.mcp.json"; then
  raw_temp="${TEMP:-${TMP:-${LOCALAPPDATA:-${APPDATA:-}}/Temp}}"
  # forward slashes are JSON-safe and understood by Node + Premiere on Windows
  win_base="$(printf '%s' "$raw_temp" | tr '\\' '/')"
  WIN_TEMP_DIR="${win_base%/}/premiere-mcp-bridge"
  sed -i "s|/tmp/premiere-mcp-bridge|$WIN_TEMP_DIR|g" "$PROJECT_DIR/.mcp.json"
  echo "✓ Windows detected — rewrote PREMIERE_TEMP_DIR in .mcp.json → $WIN_TEMP_DIR"
  echo ""
fi

# Temp dir the server is pinned to in .mcp.json — the CEP panel must match it.
TEMP_DIR="/tmp/premiere-mcp-bridge"
if [ -f "$PROJECT_DIR/.mcp.json" ]; then
  parsed="$(grep -o '"PREMIERE_TEMP_DIR"[^,}]*' "$PROJECT_DIR/.mcp.json" | sed -E 's/.*:[[:space:]]*"([^"]+)".*/\1/' || true)"
  [ -n "$parsed" ] && TEMP_DIR="$parsed"
fi
# Make sure the bridge folder exists so "Start Bridge" doesn't fail on a missing dir.
mkdir -p "$TEMP_DIR" 2>/dev/null || true

echo "=== premiere-pro-mcp · one-shot setup ==="
echo "Project: $PROJECT_DIR"
echo ""

# --- Prerequisite: Node + npm -------------------------------------------------
if ! command -v node >/dev/null 2>&1; then
  echo "✗ Node.js not found. Install Node >= 18 first: https://nodejs.org" >&2
  exit 1
fi
NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
if [ "$NODE_MAJOR" -lt 18 ]; then
  echo "✗ Node $(node -v) is too old. This project needs Node >= 18." >&2
  exit 1
fi
echo "✓ Node $(node -v)"
echo ""

# --- Layer 2a: dependencies ---------------------------------------------------
echo "[1/3] Installing dependencies (npm install)..."
npm install
echo ""

# --- Layer 2b: build TypeScript -> dist/ -------------------------------------
echo "[2/3] Building (npm run build)..."
npm run build
if [ ! -f "$PROJECT_DIR/dist/index.js" ]; then
  echo "✗ Build finished but dist/index.js is missing — check the tsc output above." >&2
  exit 1
fi
echo "✓ dist/index.js built"
echo ""

# --- Layer 3: CEP Bridge plugin into Premiere's extensions folder ------------
echo "[3/3] Installing the CEP Bridge plugin..."
bash "$SCRIPT_DIR/install-cep.sh" "$@"
echo ""

# --- Manual steps (Premiere-only) --------------------------------------------
cat <<EOF
============================================================
✓ Automated setup complete. Remaining MANUAL steps (Premiere can't be scripted):

  1. Restart Premiere Pro (fully quit, then reopen).
  2. Window > Extensions > MCP Bridge  → opens the panel.
  3. On the panel: set temp dir to
         $TEMP_DIR
     (must match PREMIERE_TEMP_DIR in .mcp.json) → click "Start Bridge".
  4. Open this repo in your MCP client:
       - Claude Code: approve the project .mcp.json when prompted.
       - Other clients (Claude Desktop / Cursor / Antigravity): point them at
         node $PROJECT_DIR/dist/index.js

  Verify with the ping tool — expect connected:true + premiereVersion.

  Windows note: this script already rewrote .mcp.json's PREMIERE_TEMP_DIR to a
  real Windows temp folder and enabled PlayerDebugMode in the registry for you.
  Just make sure the panel temp dir in step 3 matches the path shown above.
============================================================
EOF
