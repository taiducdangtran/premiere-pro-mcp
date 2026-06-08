@echo off
REM Internal installer for PremierePro-MCP (Windows).
REM Double-click in Explorer, or run: install.bat [--client claude^|cursor^|windsurf]
setlocal enabledelayedexpansion

set "DIR=%~dp0"
set "BIN=%DIR%premiere-pro-mcp.exe"

echo === PremierePro-MCP installer (Windows) ===
echo Binary: %BIN%
echo.

REM --- 1. Install the CEP bridge plugin -------------------------------------
set "CEPDIR=%APPDATA%\Adobe\CEP\extensions\MCPBridgeCEP"
echo Installing CEP plugin to "%CEPDIR%" ...
if exist "%CEPDIR%" rmdir /s /q "%CEPDIR%"
xcopy /E /I /Y "%DIR%cep-plugin" "%CEPDIR%" >nul

REM --- 2. Enable PlayerDebugMode so the unsigned extension loads ------------
REM CEP reads PlayerDebugMode (REG_SZ "1") per CSXS major version.
for %%V in (8 9 10 11 12 13 14 15 16) do (
  reg add "HKCU\Software\Adobe\CSXS.%%V" /v PlayerDebugMode /t REG_SZ /d 1 /f >nul 2>&1
)
echo CEP debug mode enabled for CSXS 8-16.
echo.

REM --- 3. Register this binary with the MCP client (CEP already done) -------
"%BIN%" --install --skip-cep %*

echo.
echo Next steps:
echo   1. Restart Premiere Pro -^> Window ^> Extensions ^> MCP Bridge -^> Start Bridge.
echo   2. Restart your MCP client. The server appears as "premiere-pro".
echo.
pause
