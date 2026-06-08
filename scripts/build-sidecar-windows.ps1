# Freeze the Python engine sidecar into a self-contained Windows binary using
# PyInstaller. RUN THIS ON A WINDOWS MACHINE — PyInstaller cannot cross-compile,
# so the macOS build (scripts/build-sidecar-macos.sh) cannot produce this.
#
# Prereqs: Python 3.11+ and ffmpeg available to the target machine at runtime.
#
# Output: sidecar-dist\windows-x64\premiere-sidecar\  (premiere-sidecar.exe + _internal\)
# Then run, in Git Bash on the same machine:  bash scripts/build-binary.sh
# which bundles this into release\PremierePro-MCP-windows-x64\sidecar\.
#
# See docs/plans/distribution-packaging.md.

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
Set-Location $RepoRoot

$Venv = "sidecar\.venv"
if (-not (Test-Path "$Venv\Scripts\python.exe")) {
    Write-Host "Creating sidecar venv..."
    python -m venv $Venv
    & "$Venv\Scripts\python.exe" -m pip install --quiet --upgrade pip
    & "$Venv\Scripts\python.exe" -m pip install --quiet -r sidecar\requirements.txt
}
& "$Venv\Scripts\python.exe" -m pip install --quiet pyinstaller

$Out = "sidecar-dist\windows-x64"
Write-Host "=== Freezing sidecar -> $Out\premiere-sidecar (windows-x64) ==="
if (Test-Path $Out) { Remove-Item -Recurse -Force $Out }
New-Item -ItemType Directory -Force -Path $Out | Out-Null

& "$Venv\Scripts\pyinstaller.exe" `
    --onedir --noconfirm --clean `
    --name premiere-sidecar `
    --distpath $Out `
    --workpath "$env:TEMP\sidecar-build\work" `
    --specpath "$env:TEMP\sidecar-build" `
    --paths sidecar `
    --collect-all faster_whisper `
    --collect-all ctranslate2 `
    --collect-all onnxruntime `
    --collect-all av `
    --collect-all uvicorn `
    --hidden-import faster_whisper `
    sidecar\app.py

$Exe = "$Out\premiere-sidecar\premiere-sidecar.exe"
if (Test-Path $Exe) {
    Write-Host "Done: $Exe"
} else {
    throw "Build failed: $Exe not found"
}
