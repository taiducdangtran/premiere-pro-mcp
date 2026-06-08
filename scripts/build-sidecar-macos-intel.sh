#!/usr/bin/env bash
#
# Build the macOS INTEL (x86_64) sidecar from an Apple-Silicon machine via
# Rosetta. This is a LIGHT build: the 4 ffmpeg/Pillow engines (audio_cut,
# concat, loudnorm, subtitle_burn) + bundled ffmpeg. It OMITS transcribe
# (faster-whisper), because its native dep `av` has no x86_64 wheel for the
# host Python (3.14) — so local transcription is unavailable on Intel until
# built on a real Intel Mac with an older Python that has the wheels.
#
# Output: sidecar-dist/macos-x64/premiere-sidecar/  (x86_64 exe + ffmpeg + _internal)
# build-binary.sh (run with BUN_TARGET=bun-darwin-x64) bundles it.
#
# See docs/plans/distribution-packaging.md.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

arch -x86_64 /usr/bin/true 2>/dev/null || { echo "ERROR: Rosetta (x86_64) not available on this Mac."; exit 1; }

VENV="sidecar/.venv-x64"
if [ ! -x "$VENV/bin/python3" ]; then
  echo "=== creating x86_64 venv (Rosetta) ==="
  arch -x86_64 python3 -m venv "$VENV"
  arch -x86_64 "$VENV/bin/python3" -m pip install --quiet --upgrade pip
  # Minimal deps only — NO faster-whisper/av (no x86_64 wheel on host Python).
  arch -x86_64 "$VENV/bin/python3" -m pip install --quiet \
    "fastapi>=0.110" "uvicorn>=0.29" "Pillow>=10" pyinstaller
fi

OUT="sidecar-dist/macos-x64"
echo "=== Freezing INTEL sidecar → $OUT/premiere-sidecar (x86_64, light) ==="
rm -rf "$OUT" /tmp/sidecar-build-x64
mkdir -p "$OUT"

arch -x86_64 "$VENV/bin/pyinstaller" \
  --onedir --noconfirm --clean \
  --name premiere-sidecar \
  --distpath "$OUT" \
  --workpath /tmp/sidecar-build-x64/work \
  --specpath /tmp/sidecar-build-x64 \
  --paths sidecar \
  --collect-all uvicorn \
  sidecar/app.py 2>&1 | grep -iE "error|completed successfully" | tail -6

# Bundle the static x86_64 ffmpeg.
FF="vendor-ffmpeg/ffmpeg-darwin-x64"
if [ ! -f "$FF" ]; then
  mkdir -p vendor-ffmpeg
  curl -sL --max-time 180 \
    "https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1/ffmpeg-darwin-x64" -o "$FF"
fi
chmod +x "$FF"
cp "$FF" "$OUT/premiere-sidecar/ffmpeg"

echo "Done. arch check:"
file "$OUT/premiere-sidecar/premiere-sidecar" | sed 's/.*: //'
file "$OUT/premiere-sidecar/ffmpeg" | sed 's/.*: //'
du -sh "$OUT/premiere-sidecar"
