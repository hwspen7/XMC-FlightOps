@echo off
setlocal
cd /d "%~dp0runtime"
findstr /x /c:"7" "plugin\FEEDBACK-PROTOCOL.txt" >nul 2>&1
if errorlevel 1 (
  echo Matching protocol 7 runtime is required. Pull the published runtime and run Install.cmd.
  exit /b 1
)
node -e "process.exit(Number(process.versions.node.split('.')[0])>=24 ? 0 : 1)" >nul 2>&1
if errorlevel 1 (
  echo Node.js 24 or newer is required.
  exit /b 1
)
if not exist ".env" (
  echo Run Install.cmd first.
  exit /b 1
)
if not exist "apps\server\node_modules\@xplane\shared\dist\index.js" (
  echo Runtime dependencies are missing. Run Install.cmd first.
  exit /b 1
)
cd apps\server
echo Open http://127.0.0.1:3000/?view=desktop^&page=live
echo Keep this window open. Use the pairing code below.
node dist\main.js
