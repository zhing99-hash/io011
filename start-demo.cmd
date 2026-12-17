@echo off
setlocal
title io011.com - 第三结点 城市光链 demo
cd /d "%~dp0"

rem Prefer a Node.js on PATH; otherwise fall back to the runtime bundled with DSH.
set "NODE_EXE=node"
where node >nul 2>nul
if errorlevel 1 set "NODE_EXE=%USERPROFILE%\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe"

if not exist "%NODE_EXE%" (
  echo Node.js was not found. Install Node.js 20+ or run the demo from DeepSeek Harness.
  pause
  exit /b 1
)

if not exist "dist\index.html" (
  echo dist\index.html is missing. Run "pnpm build" first.
  pause
  exit /b 1
)

start "" "http://127.0.0.1:4173"
"%NODE_EXE%" "server.mjs" 4173
pause
