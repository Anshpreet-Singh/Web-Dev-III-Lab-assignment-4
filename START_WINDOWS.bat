@echo off
cd /d "%~dp0"
where node >nul 2>&1
if errorlevel 1 (
  echo ERROR: Node.js is not installed or is missing from PATH.
  echo Install Node.js 20 or later, then restart VS Code.
  pause
  exit /b 1
)
if not exist "node_modules" (
  echo Installing dependencies...
  call npm install
  if errorlevel 1 (pause & exit /b 1)
)
if not exist ".env" (
  call npm run setup
  if errorlevel 1 (pause & exit /b 1)
)
echo.
echo Open http://localhost:5000 in your browser.
echo Stop the server with Ctrl+C.
echo.
call npm start
pause
