#!/usr/bin/env bash
#
# Package the UXP Executor panel (uxp-executor/) into a Creative Cloud .ccx so
# teammates install it by double-clicking — Creative Cloud Desktop's plugin
# installer (UPI) handles it. No UXP Developer Tool, no developer mode.
#
# A .ccx is just a ZIP of the plugin folder with manifest.json at the archive
# ROOT (not nested) — no signing. This mirrors what bolt-uxp's `yarn ccx`
# (vite-uxp-plugin) produces; CC's UnifiedPluginInstaller accepts the plain zip.
#
# Usage:   scripts/build-ccx.sh
# Output:  release/PremierePro-MCP-UXP-Executor.ccx
#
# Verify an install headlessly with the UPIA CLI that ships in Creative Cloud.
# NOTE: UPIA needs an ABSOLUTE path to the .ccx — a relative path returns -160.
#   UPIA="/Library/Application Support/Adobe/Adobe Desktop Common/RemoteComponents/UPI/UnifiedPluginInstallerAgent/UnifiedPluginInstallerAgent.app/Contents/MacOS/UnifiedPluginInstallerAgent"
#   "$UPIA" --install "$PWD/release/PremierePro-MCP-UXP-Executor.ccx"
#   "$UPIA" --list "Premiere Pro"
#   "$UPIA" --remove "TGLT UXP Executor (MCP bridge)"
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

SRC="uxp-executor"
OUT="release/PremierePro-MCP-UXP-Executor.ccx"

[ -f "$SRC/manifest.json" ] || { echo "ERROR: $SRC/manifest.json missing"; exit 1; }
command -v zip >/dev/null || { echo "ERROR: zip not found"; exit 1; }

VER="$(node -p "require('./$SRC/manifest.json').version" 2>/dev/null || echo "?")"
NAME="$(node -p "require('./$SRC/manifest.json').name" 2>/dev/null || echo "?")"
echo "=== Packaging UXP plugin '$NAME' v$VER → $OUT ==="

mkdir -p release

# Stage a clean copy so Finder cruft never lands in the .ccx.
WORK="$(mktemp -d)"
cp -R "$SRC/." "$WORK/"
find "$WORK" -name ".DS_Store" -delete 2>/dev/null || true

# CRITICAL: rewrite the manifest the way Creative Cloud's UPI installer requires
# (the dev/UDT manifest doesn't install as-is — UPIA --install returns status
# -267 on the raw manifest). Two transforms, matching bolt-uxp/vite-uxp-plugin:
#   • host: ARRAY → single OBJECT  (the array form is what trips -267)
#   • id:   append "_<host>"        (unique per host, avoids install conflicts)
# Verified live: object-host installs ("Installation Successful"), array-host -267.
node -e '
const fs = require("fs");
const m = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
const host = Array.isArray(m.host) ? m.host[0] : m.host;
const app = (host && host.app ? host.app : "premierepro").toLowerCase();
const newId = m.id.endsWith("_" + app) ? m.id : m.id + "_" + app;
const entrypoints = (m.entrypoints || []).map(p => ({ ...p, id: p.id.split(m.id).join(newId) }));
fs.writeFileSync(process.argv[1], JSON.stringify({ ...m, id: newId, host, entrypoints }, null, "\t"));
' "$WORK/manifest.json"

# Zip with files at the ROOT (cd into the staging dir first). -X drops extra
# macOS attributes; exclude the AppleDouble/junk that breaks some installers.
rm -f "$REPO_ROOT/$OUT"
( cd "$WORK" && zip -rqX "$REPO_ROOT/$OUT" . -x ".DS_Store" -x "__MACOSX*" )
rm -rf "$WORK"

echo "→ $OUT  ($(du -h "$OUT" | cut -f1))"
echo
echo "Archive contents (manifest.json must be at the root):"
unzip -l "$OUT"
echo
echo "Install (teammate): double-click the .ccx → Creative Cloud → Install."
echo "Requires Creative Cloud Desktop installed + running."
