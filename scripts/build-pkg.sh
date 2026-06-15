#!/usr/bin/env bash
#
# Wrap an already-built macOS release dir (release/PremierePro-MCP-macos-<arch>/)
# into a double-clickable .pkg installer. The payload installs to
# /Applications/PremierePro-MCP/ and a postinstall script runs the normal
# `--install` flow (CEP plugin + PlayerDebugMode + MCP-client registration) as
# the logged-in user.
#
# Prereq: run scripts/build-binary.sh first (BUN_TARGET=bun-darwin-arm64 / -x64)
# so the payload dir exists. pkgbuild/productbuild ship with macOS.
#
# Usage:
#   scripts/build-pkg.sh            # host arch (arm64 here)
#   scripts/build-pkg.sh x64        # Intel
#   scripts/build-pkg.sh all        # every release/PremierePro-MCP-macos-* present
#
# Output: release/PremierePro-MCP-macos-<arch>.pkg   (unsigned, internal build)
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

command -v pkgbuild   >/dev/null || { echo "ERROR: pkgbuild not found (macOS only)";   exit 1; }
command -v productbuild >/dev/null || { echo "ERROR: productbuild not found (macOS only)"; exit 1; }

VER="$(node -p "require('./package.json').version")"
IDENTIFIER="com.tglt.premiere-pro-mcp"
INSTALL_LOC="/Applications/PremierePro-MCP"

# --- resolve which arch(es) to package ---------------------------------------
case "${1:-}" in
  arm64|x64) ARCHES=("$1") ;;
  all)       ARCHES=() ;;  # filled by glob below
  "")
    case "$(uname -m)" in arm64|aarch64) ARCHES=("arm64") ;; x86_64) ARCHES=("x64") ;; *) echo "ERROR: unknown host arch $(uname -m); pass arm64|x64|all"; exit 1 ;; esac ;;
  *) echo "ERROR: bad arg '$1' (use arm64|x64|all)"; exit 1 ;;
esac
if [ "${1:-}" = "all" ]; then
  for d in release/PremierePro-MCP-macos-*; do
    [ -d "$d" ] || continue
    case "$d" in *.pkg) continue ;; esac   # skip if a .pkg dir ever appears
    ARCHES+=("${d##*-}")
  done
  [ ${#ARCHES[@]} -gt 0 ] || { echo "ERROR: no release/PremierePro-MCP-macos-* dirs found. Run build-binary.sh first."; exit 1; }
fi

build_one() {
  local arch="$1"
  local payload="release/PremierePro-MCP-macos-${arch}"
  local bin="$payload/premiere-pro-mcp"
  [ -d "$payload" ] || { echo "ERROR: payload dir missing: $payload (run build-binary.sh with BUN_TARGET=bun-darwin-${arch})"; return 1; }
  [ -x "$bin" ]     || { echo "ERROR: binary missing/not executable: $bin"; return 1; }

  echo "=== Building .pkg for macos-${arch} (v${VER}) ==="
  local work; work="$(mktemp -d)"
  local root="$work/root"
  local scripts="$work/scripts"
  mkdir -p "$root" "$scripts"

  # Clean payload into the pkg root (drop Finder cruft + the .bat — macOS doesn't need it).
  cp -R "$payload/." "$root/"
  find "$root" -name ".DS_Store" -delete 2>/dev/null || true
  rm -f "$root/install.bat" 2>/dev/null || true

  # --- postinstall: finish the install as the logged-in user -----------------
  cat > "$scripts/postinstall" <<'POSTINSTALL'
#!/bin/bash
# Runs as root inside the Installer. Hand the actual install off to the
# logged-in user so CEP files + MCP-client config land in their ~/Library.
set -u
APP="/Applications/PremierePro-MCP"
BIN="$APP/premiere-pro-mcp"
LOG="$APP/install.log"

CONSOLE_USER="$(/usr/bin/stat -f '%Su' /dev/console 2>/dev/null || true)"
[ -z "$CONSOLE_USER" ] && CONSOLE_USER="${USER:-}"

chmod -R +x "$BIN" 2>/dev/null || true
chmod +x "$APP/sidecar/premiere-sidecar" 2>/dev/null || true
# Unsigned internal build — clear quarantine so the binary + sidecar dylibs run.
/usr/bin/xattr -dr com.apple.quarantine "$APP" 2>/dev/null || true

{
  echo "PremierePro-MCP postinstall — user=$CONSOLE_USER"
  if [ -n "$CONSOLE_USER" ] && [ "$CONSOLE_USER" != "root" ]; then
    /usr/bin/sudo -H -u "$CONSOLE_USER" "$BIN" --install
  else
    "$BIN" --install
  fi
} >"$LOG" 2>&1 || echo "  (client registration reported an issue — see $LOG)" >>"$LOG"

# Never fail the package over a client-config hiccup; files are already laid down.
exit 0
POSTINSTALL
  chmod +x "$scripts/postinstall"

  # preinstall: wipe any previous install so the new version fully replaces it
  # (removes stale files from older versions). Fixed path; user data lives in
  # ~/.premiere-mcp (untouched). Runs as root before the payload is laid down.
  cat > "$scripts/preinstall" <<'PREINSTALL'
#!/bin/bash
APP="/Applications/PremierePro-MCP"
[ -d "$APP" ] && /bin/rm -rf "$APP"
exit 0
PREINSTALL
  chmod +x "$scripts/preinstall"

  local component="$work/component.pkg"
  pkgbuild \
    --root "$root" \
    --scripts "$scripts" \
    --identifier "$IDENTIFIER" \
    --version "$VER" \
    --install-location "$INSTALL_LOC" \
    "$component"

  # productbuild wrapper → titled install wizard.
  cat > "$work/distribution.xml" <<EOF
<?xml version="1.0" encoding="utf-8"?>
<installer-gui-script minSpecVersion="1">
  <title>PremierePro-MCP ${VER}</title>
  <organization>com.tglt</organization>
  <options customize="never" require-scripts="false" hostArchitectures="$( [ "$arch" = arm64 ] && echo arm64 || echo x86_64 )"/>
  <volume-check>
    <allowed-os-versions><os-version min="10.15"/></allowed-os-versions>
  </volume-check>
  <choices-outline><line choice="default"/></choices-outline>
  <choice id="default" title="PremierePro-MCP"><pkg-ref id="${IDENTIFIER}"/></choice>
  <pkg-ref id="${IDENTIFIER}" version="${VER}" onConclusion="none">component.pkg</pkg-ref>
</installer-gui-script>
EOF

  local out="release/PremierePro-MCP-macos-${arch}.pkg"
  productbuild \
    --distribution "$work/distribution.xml" \
    --package-path "$work" \
    "$out"

  rm -rf "$work"
  echo "→ $out  ($(du -h "$out" | cut -f1))"
  echo
}

for a in "${ARCHES[@]}"; do build_one "$a"; done

# Ship the teammate-facing install guide beside the installers (tracked source).
cp scripts/HUONG-DAN-CAI-DAT.txt release/HUONG-DAN-CAI-DAT.txt 2>/dev/null || true

echo "=== Done. .pkg files: ==="
ls -lh release/*.pkg 2>/dev/null || true
echo
echo "NOTE: unsigned build. On macOS 15 (Sequoia) / 26 (Tahoe) the old"
echo "      'right-click → Open' trick does NOT work for .pkg files. End users must:"
echo "        • try to open → System Settings → Privacy & Security → 'Open Anyway', OR"
echo "        • xattr -dr com.apple.quarantine <file>.pkg   (then double-click), OR"
echo "        • sudo installer -pkg <file>.pkg -target /    (CLI bypasses Gatekeeper)."
echo "      Teammate-facing steps live in release/HUONG-DAN-CAI-DAT.txt."
