#!/usr/bin/env bash
set -e

cd "$(dirname "$0")"

echo ""
echo "=============================================="
echo " Building YT Search Pro for macOS (.app)"
echo "=============================================="
echo ""

python3 -m pip install -r requirements.txt

python3 -m PyInstaller --windowed --clean \
    --exclude-module cryptography \
    --name "YT-Search-Pro" \
    --add-data "index.html:." \
    --add-data "style.css:." \
    --add-data "app.js:." \
    --add-data "HELP.md:." \
    --add-data "VERSION:." \
    --add-data "fonts:fonts" \
    desktop.py

# Create a clean zip for distribution
cd dist
zip -r -q "YT-Search-Pro-macOS.zip" "YT-Search-Pro.app"
cd ..

echo ""
echo "=============================================="
echo " Build successful!"
echo " App bundle created at: dist/YT-Search-Pro.app"
echo " Zip archive created at: dist/YT-Search-Pro-macOS.zip"
echo "=============================================="
echo ""
