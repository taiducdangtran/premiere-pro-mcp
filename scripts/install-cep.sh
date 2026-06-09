#!/bin/bash
# Install the MCP Bridge CEP plugin for Premiere Pro
# This script creates a symlink from the CEP extensions directory to this project's cep-plugin folder.

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(dirname "$SCRIPT_DIR")"
PLUGIN_SRC="$PROJECT_DIR/cep-plugin"
PLUGIN_NAME="MCPBridgeCEP"

# Detect OS
if [[ "$OSTYPE" == "darwin"* ]]; then
  CEP_DIR="$HOME/Library/Application Support/Adobe/CEP/extensions"
elif [[ "$OSTYPE" == "msys" || "$OSTYPE" == "win32" ]]; then
  CEP_DIR="$APPDATA/Adobe/CEP/extensions"
else
  echo "Unsupported OS: $OSTYPE"
  exit 1
fi

echo "=== MCP Bridge CEP Plugin Installer ==="
echo ""
echo "Source:      $PLUGIN_SRC"
echo "Destination: $CEP_DIR/$PLUGIN_NAME"
echo ""

# Create CEP extensions directory if needed
mkdir -p "$CEP_DIR"

# Remove existing installation
if [ -e "$CEP_DIR/$PLUGIN_NAME" ] || [ -L "$CEP_DIR/$PLUGIN_NAME" ]; then
  echo "Removing existing installation..."
  rm -rf "$CEP_DIR/$PLUGIN_NAME"
fi

# Create symlink (for development) or copy (for production)
if [ "$1" == "--copy" ]; then
  echo "Copying plugin files..."
  cp -r "$PLUGIN_SRC" "$CEP_DIR/$PLUGIN_NAME"
else
  echo "Creating symlink (development mode)..."
  # Windows symlinks need admin rights or Developer Mode; fall back to a copy.
  if ! ln -s "$PLUGIN_SRC" "$CEP_DIR/$PLUGIN_NAME" 2>/dev/null; then
    echo "  Symlink failed (Windows without Developer Mode?) — copying instead..."
    cp -r "$PLUGIN_SRC" "$CEP_DIR/$PLUGIN_NAME"
  fi
fi

echo ""

# Enable CEP debug mode (allows unsigned extensions)
if [[ "$OSTYPE" == "darwin"* ]]; then
  echo "Enabling CEP debug mode..."
  for version in 8 9 10 11 12 13 14 15 16; do
    defaults write com.adobe.CSXS.$version PlayerDebugMode 1 2>/dev/null || true
  done
  echo "CEP debug mode enabled for CSXS 8-16"
elif [[ "$OSTYPE" == "msys" || "$OSTYPE" == "cygwin" || "$OSTYPE" == "win32" ]]; then
  echo "Enabling CEP debug mode (Windows registry)..."
  # MSYS_NO_PATHCONV / ARG_CONV_EXCL stop Git Bash from mangling reg.exe args —
  # otherwise a leading "/v" gets rewritten into a filesystem path and reg fails.
  # PlayerDebugMode is a REG_SZ "1" under HKCU\Software\Adobe\CSXS.<version>.
  for version in 8 9 10 11 12 13 14 15 16; do
    MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL='*' \
      reg add "HKCU\\Software\\Adobe\\CSXS.$version" /v PlayerDebugMode /t REG_SZ /d 1 /f >/dev/null 2>&1 || true
  done
  echo "CEP debug mode enabled for CSXS 8-16 (HKCU\\Software\\Adobe\\CSXS.*)"
fi

echo ""
echo "✓ Installation complete!"
echo ""
echo "Next steps:"
echo "  1. Restart Premiere Pro"
echo "  2. Go to Window > Extensions > MCP Bridge"
echo "  3. Set the temp directory and click 'Start Bridge'"
echo "  4. Configure your MCP client (e.g., Claude Desktop) to use:"
echo "     node $PROJECT_DIR/dist/index.js"
echo ""
