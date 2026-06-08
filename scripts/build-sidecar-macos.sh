#!/usr/bin/env bash
#
# Freeze the Python engine sidecar into a self-contained binary (no Python
# needed on the target machine) using PyInstaller. PyInstaller CANNOT
# cross-compile, so this produces a sidecar for the CURRENT macOS arch only;
# build the Windows sidecar on Windows (scripts/build-sidecar-windows.ps1).
#
# Output: sidecar-dist/macos-<arch>/premiere-sidecar/  (onedir: exe + _internal/)
# build-binary.sh picks this up automatically and ships it beside the binary.
#
# Engines bundled: audio_cut, concat, loudnorm, subtitle_burn (ffmpeg+Pillow)
# and transcribe (faster-whisper → ctranslate2/onnxruntime/av, collected whole).
# ffmpeg itself is NOT bundled — the target machine needs it on PATH.
#
# See docs/plans/distribution-packaging.md.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

VENV=sidecar/.venv
[ -x "$VENV/bin/python3" ] || { echo "ERROR: sidecar venv missing. Run: cd sidecar && python3 -m venv .venv && .venv/bin/pip install -r requirements.txt"; exit 1; }
"$VENV/bin/pyinstaller" --version >/dev/null 2>&1 || "$VENV/bin/pip" install --quiet pyinstaller

case "$(uname -m)" in arm64|aarch64) A=arm64;; x86_64) A=x64;; *) A="$(uname -m)";; esac
OUT="sidecar-dist/macos-$A"
echo "=== Freezing sidecar → $OUT/premiere-sidecar (macos-$A) ==="
rm -rf "$OUT" /tmp/sidecar-build
mkdir -p "$OUT"

"$VENV/bin/pyinstaller" \
  --onedir --noconfirm --clean \
  --name premiere-sidecar \
  --distpath "$OUT" \
  --workpath /tmp/sidecar-build/work \
  --specpath /tmp/sidecar-build \
  --paths sidecar \
  --collect-all faster_whisper \
  --collect-all ctranslate2 \
  --collect-all onnxruntime \
  --collect-all av \
  --collect-all uvicorn \
  --hidden-import faster_whisper \
  sidecar/app.py 2>&1 | grep -iE "error|completed successfully|unable to|failed" | tail -8

# Bundle a static, portable ffmpeg next to the frozen sidecar so the target
# machine needs no system ffmpeg. find_ffmpeg() picks it up automatically.
FF="vendor-ffmpeg/ffmpeg-darwin-$A"
if [ ! -f "$FF" ]; then
  echo "Downloading static ffmpeg (darwin-$A)..."
  mkdir -p vendor-ffmpeg
  curl -sL --max-time 180 \
    "https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1/ffmpeg-darwin-$A" \
    -o "$FF"
fi
chmod +x "$FF"
cp "$FF" "$OUT/premiere-sidecar/ffmpeg"

echo
echo "Done: $OUT/premiere-sidecar"
du -sh "$OUT/premiere-sidecar"
echo "Sanity: exe + bundled ffmpeg present?"
ls -lh "$OUT/premiere-sidecar/premiere-sidecar" "$OUT/premiere-sidecar/ffmpeg"
