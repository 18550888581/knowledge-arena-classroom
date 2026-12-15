@echo off
setlocal
cd /d "%~dp0"
where npm.cmd >nul 2>nul
if errorlevel 1 (
  echo Please install Node.js 24 with npm first.
  goto :fail
)
if not exist "node_modules\.bin\vite.cmd" (
  call npm.cmd ci --no-fund --no-audit
  if errorlevel 1 goto :fail
)
if not exist "dist\index.html" (
  call npm.cmd run build
  if errorlevel 1 goto :fail
)
call npm.cmd run classroom
if errorlevel 1 goto :fail
exit /b 0
:fail
pause
exit /b 1
