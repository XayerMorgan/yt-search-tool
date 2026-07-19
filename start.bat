@echo off
setlocal
cd /d "%~dp0"

set "PORT=8042"
set "URL=http://localhost:%PORT%"

echo.
echo  YT Search Pro
echo  -------------
echo  Starting local server on %URL%
echo  Close this window to stop the server.
echo.

REM Open the browser shortly after the server begins listening
start "" cmd /c "timeout /t 2 /nobreak >nul && start \"\" \"%URL%\""

python server.py
if errorlevel 1 (
  echo.
  echo Failed to start the server.
  echo Make sure Python is installed and available on PATH.
  echo Try: python --version
  echo.
  pause
  exit /b 1
)

pause
