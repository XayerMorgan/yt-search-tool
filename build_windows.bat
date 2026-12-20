@echo off
setlocal
cd /d "%~dp0"

echo.
echo ==============================================
echo  Building YT Search Pro for Windows (.exe)
echo ==============================================
echo.

python -m pip install -r requirements.txt
if errorlevel 1 (
    echo [ERROR] Failed to install requirements.
    pause
    exit /b 1
)

python -m PyInstaller --noconsole --onefile --clean ^
    --exclude-module cryptography ^
    --name "YT-Search-Pro" ^
    --add-data "index.html;." ^
    --add-data "style.css;." ^
    --add-data "app.js;." ^
    --add-data "HELP.md;." ^
    --add-data "VERSION;." ^
    --add-data "fonts;fonts" ^
    desktop.py

if errorlevel 1 (
    echo.
    echo [ERROR] Build failed!
    pause
    exit /b 1
)

echo.
echo ==============================================
echo  Build successful!
echo  Executable created at: dist\YT-Search-Pro.exe
echo ==============================================
echo.
pause
