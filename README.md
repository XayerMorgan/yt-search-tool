# YouTube Advanced Search Pro (`YT Search Pro`)

A privacy-focused, locally hosted YouTube search studio that pairs native YouTube boolean syntax (`OR`, `AND`, `-NOT`) with strict client-side post-filters (`XAND`, `XOR`), rapid result curation, and persistent URL lists — without sending your API keys to any external third-party server.

---

## Screenshots

### Query Builder & Live Effective Query Preview
![YT Search Pro Query Builder](docs/screenshots/search-builder.png)

### Results Curation, Saved Lists & Settings
| Results Panel | Saved Lists |
| :---: | :---: |
| ![Results Panel](docs/screenshots/results-view.png) | ![Saved Lists](docs/screenshots/saved-lists.png) |

| Settings & API Keys | In-App Help & Shortcuts |
| :---: | :---: |
| ![Settings](docs/screenshots/settings.png) | ![Help Modal](docs/screenshots/help-modal.png) |

---

## Features

- **Advanced Boolean Query Builder**: Combine native YouTube operators (`OR`, `AND`, `NOT`) with strict local post-filters (`XAND`, `XOR`) and inspect the live `Effective Query` string before searching.
- **One-Click Starter Presets & Recent History**: Test complex queries immediately with built-in examples or reload recent searches.
- **Dual Engine Support**: Search via [SerpAPI](https://serpapi.com/) or [Apify](https://apify.com/) (`streamers/youtube-scraper`).
- **Privacy-First & Local Proxy**: Runs on `http://localhost:8042` with a built-in Python CORS proxy (`server.py`) and automatic `.env` key syncing (`/api/config`).
- **Result Triage & Inline Preview**: Keep, dismiss, filter, sort, preview inline, and navigate results with `J`/`K`/`A`/`X`/`P`/`O` keyboard shortcuts.
- **Saved Lists & Export**: Curate and export lists of YouTube URLs locally.
- **Dark & Light Themes + Responsive Layout**: Accessible keyboard navigation, reduced-motion support, and mobile-friendly bottom navigation.
- **Standalone Desktop App**: Launch natively via `pywebview` (`desktop.py`) or build `.exe` (Windows) and `.app` (macOS) binaries.

---

## Quick Start

### 1. Prerequisites
- Python 3.9+
- Install dependencies (optional for browser mode; required for `.env` auto-loading and desktop mode):
  ```bash
  pip install -r requirements.txt
  ```

### 2. Run Locally (Browser Mode)
```bash
python3 server.py
```
Then open **[http://localhost:8042](http://localhost:8042)** in your browser.  
*(On Windows, you can also double-click `start.bat`.)*

### 3. Run as a Standalone Desktop Window
```bash
python3 desktop.py
```

---

## Adding Your API Keys

You only need **one** provider (**SerpAPI** or **Apify**) to run searches:

### Option 1: Via the Settings UI (Recommended)
1. Open the **Settings** tab (or press `4`).
2. Paste your **SerpAPI Key** or **Apify Token**.
3. Click **Test Connection**, then **Save Settings**.
*(Keys are saved in browser storage and synced to your local `.env` file.)*

### Option 2: Via `.env` File
Copy `.env.example` to `.env` in the project directory:
```ini
SERPAPI_API_KEY=your_serpapi_key_here
APIFY_API_TOKEN=your_apify_token_here
APIFY_ACTOR_ID=streamers/youtube-scraper
```
Restart `server.py` to load the keys automatically.

---

## Documentation & Help

- Full operator guide, curation workflow, shortcuts, and troubleshooting: **[HELP.md](HELP.md)**
- Press **`?`** anywhere inside the app (or click **Help** in the sidebar) to open the quick reference modal.

---

## Building Standalone Executables

### Windows (`.exe`)
Double-click `build_windows.bat` or run:
```cmd
pip install -r requirements.txt
python -m PyInstaller --noconsole --onefile --clean --exclude-module cryptography --name "YT-Search-Pro" --add-data "index.html;." --add-data "style.css;." --add-data "app.js;." --add-data "crypto.js;." desktop.py
```
Output: `dist\YT-Search-Pro.exe`

### macOS (`.app`)
```bash
chmod +x build_mac.sh
./build_mac.sh
```
Output: `dist/YT-Search-Pro.app` and `dist/YT-Search-Pro-macOS.zip`

### Automated Cross-Platform Builds
GitHub Actions (`.github/workflows/build.yml`) automatically builds both Windows `.exe` and macOS `.app` artifacts.

---

## Project Structure

```text
yt-search-tool/
├── index.html          # Main SPA markup, panels, and modals
├── style.css           # Dark/light themes, responsive layout, accessibility styles
├── app.js              # Query builder, boolean/local filters, results triage, lists
├── crypto.js           # Client-side helper utilities
├── server.py           # Local HTTP server, CORS proxy, and .env config API
├── desktop.py          # Native desktop wrapper (pywebview)
├── HELP.md             # Full user help & reference guide
├── docs/screenshots/   # UI screenshots for documentation
├── .env.example        # Sample environment configuration
└── requirements.txt    # Python dependencies (python-dotenv, pywebview, pyinstaller)
```
