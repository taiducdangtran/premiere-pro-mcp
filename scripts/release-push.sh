#!/usr/bin/env bash
#
# Push release lên GitHub Releases.
# Upload: macOS arm64 (.pkg + .zip) + Windows x64 (.exe + .zip) + UXP .ccx
# Bỏ qua bản Intel macOS (không ai trong team dùng).
#
# Usage:
#   scripts/release-push.sh              # dùng version từ package.json
#   scripts/release-push.sh 1.2.111      # override version
#   scripts/release-push.sh --draft      # tạo draft, chưa publish
#
# Yêu cầu: gh CLI đã login (gh auth login)
#
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

command -v gh >/dev/null || { echo "ERROR: gh CLI not found. Install: brew install gh"; exit 1; }

# --- version & flags -------------------------------------------------------
DRAFT=0
VERSION=""
for arg in "$@"; do
  case "$arg" in
    --draft) DRAFT=1 ;;
    [0-9]*) VERSION="$arg" ;;
    *) echo "ERROR: unknown arg '$arg'"; exit 1 ;;
  esac
done
[ -z "$VERSION" ] && VERSION="$(node -p "require('./package.json').version")"
TAG="v${VERSION}"

echo "=== PremierePro-MCP Release Push ==="
echo "Version : $VERSION"
echo "Tag     : $TAG"
echo "Draft   : $DRAFT"
echo ""

# --- files to upload -------------------------------------------------------
ARM64_PKG="release/PremierePro-MCP-macos-arm64.pkg"
ARM64_ZIP="release/PremierePro-MCP-macos-arm64.zip"
WIN_EXE="release/PremierePro-MCP-windows-x64-Setup.exe"
WIN_ZIP="release/PremierePro-MCP-windows-x64.zip"
UXP_CCX="release/PremierePro-MCP-UXP-Executor.ccx"

ASSETS=()
for f in "$ARM64_PKG" "$ARM64_ZIP" "$WIN_EXE" "$WIN_ZIP" "$UXP_CCX"; do
  if [ -f "$f" ]; then
    ASSETS+=("$f")
    echo "  ✓ $(basename $f)  ($(du -sh "$f" | cut -f1))"
  else
    echo "  ✗ MISSING: $f"
  fi
done

[ ${#ASSETS[@]} -eq 0 ] && { echo "ERROR: no release files found. Run build-binary.sh first."; exit 1; }
echo ""

# --- release notes từ CHANGELOG hoặc NOTES file ---------------------------
NOTES_FILE="release/NOTES-v${VERSION}.md"
if [ -f "$NOTES_FILE" ]; then
  NOTES_BODY="$(cat "$NOTES_FILE")"
else
  NOTES_BODY="## PremierePro MCP v${VERSION}

### Cài đặt
- **macOS (Apple Silicon):** Tải \`.pkg\` → double-click → chạy installer
- **Windows:** Tải \`-Setup.exe\` → chạy installer
- **UXP Panel:** Tải \`.ccx\` → double-click để cài vào Creative Cloud

### Yêu cầu
- Adobe Premiere Pro 25.0+
- Claude Code (claude.ai/code) hoặc Claude Desktop"
fi

# --- create release --------------------------------------------------------
DRAFT_FLAG=""
[ $DRAFT -eq 1 ] && DRAFT_FLAG="--draft"

echo "Creating GitHub release $TAG..."

# Nếu tag đã tồn tại thì xoá release cũ trước (re-release)
if gh release view "$TAG" --repo taiducdangtran/premiere-pro-mcp &>/dev/null; then
  echo "Tag $TAG đã tồn tại → xoá release cũ và tạo lại..."
  gh release delete "$TAG" --repo taiducdangtran/premiere-pro-mcp --yes --cleanup-tag 2>/dev/null || true
fi

gh release create "$TAG" \
  --repo taiducdangtran/premiere-pro-mcp \
  --title "PremierePro MCP v${VERSION}" \
  --notes "$NOTES_BODY" \
  $DRAFT_FLAG \
  "${ASSETS[@]}"

echo ""
echo "=== Done ==="
if [ $DRAFT -eq 1 ]; then
  echo "Draft release tạo xong. Vào GitHub để review rồi publish."
else
  echo "Release $TAG đã publish:"
  echo "https://github.com/taiducdangtran/premiere-pro-mcp/releases/tag/$TAG"
fi
