# YouTube Advanced Search Pro

A privacy-focused, locally hosted YouTube search utility that allows you to perform advanced boolean queries, manage search results, and build curated URL lists without sending your API keys to any external third-party server.

---

## Features
- **Advanced Query Builder**: Construct complex search strings using AND, OR, XOR, and Negative terms.
- **Dual Engine Support**: Search using either [SerpAPI](https://serpapi.com/) or [Apify](https://apify.com/).
- **Privacy First & Local**: All queries and keys run locally on your machine.
- **Zero Friction**: No master passwords required. Configure keys via the UI or a local `.env` file.
- **Date Constraints**: Filter results by exact upload date ranges.
- **List Management**: Curate, save, and export text lists of YouTube URLs.
- **Standalone Desktop App**: Can be packaged into a native `.exe` (Windows) and `.app` (macOS).

---

## Adding Your API Keys

You only need **one** provider to get started:

### Option 1: Via the Settings UI
1. Start the app (e.g. run `start.bat` or `python server.py`).
2. Go to the **Settings** tab.
3. Paste your **SerpAPI Key** or **Apify Token**.
4. Click **Test Connection**, then **Save Settings**.
*(Keys are stored in your browser's local storage and synced with your local `.env` file).*

### Option 2: Via Local `.env` File
Create a `.env` file in the project directory (or copy from `.env.example`):
```ini
SERPAPI_API_KEY=your_serpapi_key_here
APIFY_API_TOKEN=your_apify_token_here
APIFY_ACTOR_ID=streamers/youtube-scraper
```
The server will automatically load these keys on startup.

---

## Running Locally (Browser Mode)

### Windows
Double-click `start.bat` or run:
```cmd
python server.py
```
Then open `http://localhost:8042` in your browser.

### macOS / Linux
```bash
python3 server.py
```
Then open `http://localhost:8042` in your browser.

---

## Standalone Desktop App (Executable)

You can run and build this tool as a standalone native desktop window (no separate browser tab needed).

### Quick Run
```bash
python desktop.py
```

### Building the Standalone Executable

#### On Windows:
Double-click `build_windows.bat` or run:
```cmd
pip install -r requirements.txt
python -m PyInstaller --noconsole --onefile --clean --exclude-module cryptography --name "YT-Search-Pro" --add-data "index.html;." --add-data "style.css;." --add-data "app.js;." --add-data "crypto.js;." desktop.py
```
Output: `dist\YT-Search-Pro.exe`

#### On macOS:
Run `build_mac.sh`:
```bash
chmod +x build_mac.sh
./build_mac.sh
```
Output: `dist/YT-Search-Pro.app` (and `dist/YT-Search-Pro-macOS.zip`)

#### Cross-Platform GitHub Actions
This repository includes `.github/workflows/build.yml`. When you push to GitHub or trigger the workflow, GitHub's cloud runners build both the Windows `.exe` and macOS `.app` automatically!
