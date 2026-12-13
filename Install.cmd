@echo off
setlocal
cd /d "%~dp0"
node -e "process.exit(Number(process.versions.node.split('.')[0])>=24 ? 0 : 1)" >nul 2>&1
if errorlevel 1 (
  echo Node.js 24 or newer is required.
  exit /b 1
)
if "%~2"=="" (
  findstr /x /c:"3" "runtime\plugin\FEEDBACK-PROTOCOL.txt" >nul 2>&1
  if errorlevel 1 (
    echo The tracked Windows plugin predates physics feedback protocol 3.
    echo Use a published updated runtime or pass a freshly built plugin as argument 2.
    exit /b 1
  )
)
if "%~2"=="" if not exist "runtime\plugin\64\win.xpl" (
  echo Missing tracked runtime plugin. Check your Git checkout.
  exit /b 1
)
if not exist "runtime\apps\server\dist\main.js" exit /b 1
call npm ci --prefix "%~dp0runtime\apps\server" --omit=dev --no-audit --no-fund
if errorlevel 1 exit /b 1
node -e "require('node:fs').cpSync('runtime/vendor/xplane-shared','runtime/apps/server/node_modules/@xplane/shared',{recursive:true})"
if errorlevel 1 exit /b 1
node runtime\scripts\install-live-flight.cjs %*
if errorlevel 1 exit /b 1
echo Installation complete. Run Start.cmd.
