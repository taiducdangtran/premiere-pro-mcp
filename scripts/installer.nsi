; PremierePro-MCP — Windows installer (NSIS, cross-built from macOS via makensis).
;
; Per-user install (no admin / UAC): lays the release dir into
; %LOCALAPPDATA%\Programs\PremierePro-MCP, copies the CEP bridge into
; %APPDATA%\Adobe\CEP\extensions\MCPBridgeCEP, enables PlayerDebugMode, then runs
; the in-binary MCP-client registration. Mirrors scripts/dist-install.bat but as
; a real wizard with an uninstaller + Add/Remove Programs entry.
;
; Driven by scripts/build-exe.sh, which passes /D defines:
;   SRCDIR  = release/PremierePro-MCP-windows-x64   (host path, forward slashes)
;   VERSION = package.json version
;   OUTFILE = release/PremierePro-MCP-windows-x64-Setup.exe

!ifndef SRCDIR
  !error "SRCDIR not defined — run via scripts/build-exe.sh"
!endif
!ifndef VERSION
  !define VERSION "0.0.0"
!endif
!ifndef OUTFILE
  !define OUTFILE "PremierePro-MCP-windows-x64-Setup.exe"
!endif
; Fully-formed File globs with the host-native separator (set by build-exe.sh).
; Fallback to forward slashes for a direct macOS makensis invocation.
!ifndef SRCALL
  !define SRCALL "${SRCDIR}/*"
!endif
!ifndef SRCCEP
  !define SRCCEP "${SRCDIR}/cep-plugin/*"
!endif

!define APPNAME   "PremierePro-MCP"
!define PUBLISHER "TGLT"
!define CEPDIR    "$APPDATA\Adobe\CEP\extensions\MCPBridgeCEP"
!define UNINSTKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APPNAME}"

Unicode true
Name "${APPNAME} ${VERSION}"
OutFile "${OUTFILE}"
RequestExecutionLevel user
InstallDir "$LOCALAPPDATA\Programs\${APPNAME}"
InstallDirRegKey HKCU "Software\${APPNAME}" "InstallDir"
ShowInstDetails show
ShowUninstDetails show
SetCompressor /SOLID lzma

!include "MUI2.nsh"

!define MUI_ABORTWARNING
!define MUI_FINISHPAGE_TEXT "Da cai xong.$\r$\n$\r$\n1. Mo lai Premiere Pro > Window > Extensions > MCP Bridge > Start Bridge.$\r$\n2. Mo lai Claude Desktop. Server hien ten 'premiere-pro'."
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

Section "Install"
  ; --- 0. Stop any running server so its .exe isn't file-locked ------------
  ; A previous version's MCP server keeps premiere-pro-mcp.exe RUNNING — it's
  ; launched (and held open) by Claude Desktop / Claude Code, and the CEP bridge
  ; spawns the premiere-sidecar.exe child. Windows locks a running executable's
  ; file, so RMDir/File below would fail with "Error opening file for writing"
  ; on upgrade. Kill them first (/T also takes the spawned sidecar), then give
  ; the OS a moment to release the lock before we overwrite.
  DetailPrint "Dong server cu dang chay (neu co)..."
  nsExec::ExecToLog 'taskkill /F /T /IM premiere-pro-mcp.exe'
  Pop $0
  nsExec::ExecToLog 'taskkill /F /IM premiere-sidecar.exe'
  Pop $0
  Sleep 1500

  ; --- 1. App files into the per-user programs dir -------------------------
  ; Wipe any previous install in this dir first so the new version fully
  ; replaces it (no stale files from older versions). User data lives in
  ; ~/.premiere-mcp, not here, so this is safe.
  RMDir /r "$INSTDIR"
  ; Globs are pre-built by build-exe.sh with the host-native separator (see
  ; SRCALL/SRCCEP) so this works under both Windows and macOS makensis.
  SetOutPath "$INSTDIR"
  File /r /x ".DS_Store" "${SRCALL}"

  ; --- 2. CEP bridge plugin into the Adobe extensions dir ------------------
  RMDir /r "${CEPDIR}"
  SetOutPath "${CEPDIR}"
  File /r /x ".DS_Store" "${SRCCEP}"

  ; --- 3. Enable PlayerDebugMode (REG_SZ "1") for CSXS 8..16 ---------------
  WriteRegStr HKCU "Software\Adobe\CSXS.8"  "PlayerDebugMode" "1"
  WriteRegStr HKCU "Software\Adobe\CSXS.9"  "PlayerDebugMode" "1"
  WriteRegStr HKCU "Software\Adobe\CSXS.10" "PlayerDebugMode" "1"
  WriteRegStr HKCU "Software\Adobe\CSXS.11" "PlayerDebugMode" "1"
  WriteRegStr HKCU "Software\Adobe\CSXS.12" "PlayerDebugMode" "1"
  WriteRegStr HKCU "Software\Adobe\CSXS.13" "PlayerDebugMode" "1"
  WriteRegStr HKCU "Software\Adobe\CSXS.14" "PlayerDebugMode" "1"
  WriteRegStr HKCU "Software\Adobe\CSXS.15" "PlayerDebugMode" "1"
  WriteRegStr HKCU "Software\Adobe\CSXS.16" "PlayerDebugMode" "1"

  ; --- 4. Register with the MCP client (node-free, baked into the binary) --
  DetailPrint "Registering with MCP client..."
  nsExec::ExecToLog '"$INSTDIR\premiere-pro-mcp.exe" --install --skip-cep'
  Pop $0

  ; --- 5. Uninstaller + Add/Remove Programs --------------------------------
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  WriteRegStr   HKCU "Software\${APPNAME}" "InstallDir" "$INSTDIR"
  WriteRegStr   HKCU "${UNINSTKEY}" "DisplayName"     "${APPNAME}"
  WriteRegStr   HKCU "${UNINSTKEY}" "DisplayVersion"  "${VERSION}"
  WriteRegStr   HKCU "${UNINSTKEY}" "Publisher"       "${PUBLISHER}"
  WriteRegStr   HKCU "${UNINSTKEY}" "UninstallString" "$\"$INSTDIR\Uninstall.exe$\""
  WriteRegStr   HKCU "${UNINSTKEY}" "InstallLocation" "$INSTDIR"
  WriteRegDWORD HKCU "${UNINSTKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINSTKEY}" "NoRepair" 1
SectionEnd

Section "Uninstall"
  RMDir /r "${CEPDIR}"
  RMDir /r "$INSTDIR"
  DeleteRegKey HKCU "Software\${APPNAME}"
  DeleteRegKey HKCU "${UNINSTKEY}"
SectionEnd
