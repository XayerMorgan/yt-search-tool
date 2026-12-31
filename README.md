# YouTube Advanced Search Pro (`YT Search Pro`)

A privacy-focused, locally hosted YouTube search studio that pairs native YouTube boolean syntax (`OR`, `AND`, `-NOT`) with strict client-side post-filters (`XAND`, `XOR`), rapid result curation, and persistent URL lists — without sending your API keys to any external third-party server.

> [!WARNING]
> **SerpAPI Key Required:** Live YouTube searches require your own **[SerpAPI](https://serpapi.com/) API key** (an [Apify](https://apify.com/) token is also supported as an alternative engine). No API key is bundled with this repository — add yours in the in-app **Settings** tab or in a local `.env` file (which is gitignored and stays strictly on your machine).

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
- **Saved Templates, Batch Radar & Watchlist Diff**: Save reusable Boolean templates to `presets.json` (`/api/presets`), run all presets in 1 click (`⚡ Check All Presets`), and automatically badge newly discovered videos (`★ Unseen`) on repeat runs via `seen.json` (`/api/seen`).
- **Dual Engine Support**: Search via [SerpAPI](https://serpapi.com/) or [Apify](https://apify.com/) (`streamers/youtube-scraper`).
- **Privacy-First & Local Proxy**: Runs on `http://127.0.0.1:8042` with a token-protected Python server (`server.py`), `.env`-only API key storage (`/api/config`), and atomic `lists.json` persistence (`/api/lists`).
- **Result Triage, Command Palette (`Ctrl+K`), Duration Filter & Collection Tray**: Keep, hide (with Undo), filter by video length (`No Shorts ≥1m`, `Short`, `Medium`, `Long 20m+`), sort by date/views/likes/duration, exclude noisy channels in 1 click, jump to any action/preset/collection via **`Ctrl+K`**, preview inline (with **1-click Caption Fetch + Local AI Video Summary**), and curate directly in the docked Collection Tray.
- **Annotated Saved Lists, Instant Playlists, Local AI Digest & Workspace Backup**: Organize curated YouTube URLs with inline per-video research notes in `lists.json`, launch up to 50 videos back-to-back (`Play All on YouTube`), generate offline Markdown research briefs via **LM Studio** (`✦ Local AI Digest`, loopback-only, incorporating spoken transcripts and your notes), and export/restore your entire workspace (lists + presets + seen history, zero API keys) in 1 JSON file.
- **Visible Build Version QC**: Single-source `VERSION` (`v2.5.0`) displayed in the sidebar footer, Settings, Help modal, `/api/config`, version-keyed asset URLs (`?v=2.5.0`), and desktop window title so browser and `.exe` builds can be verified at a glance.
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
*(Keys are saved strictly in your local `.env` file via `/api/config` — never in browser storage.)*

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
python -m PyInstaller --noconsole --onefile --clean --exclude-module cryptography --name "YT-Search-Pro" --add-data "index.html;." --add-data "style.css;." --add-data "app.js;." --add-data "HELP.md;." --add-data "VERSION;." --add-data "fonts;fonts" desktop.py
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
├── index.html          # Main SPA markup, Screening Room desk, tray, and modals
├── style.css           # Dark/light themes, responsive layout, accessibility styles
├── app.js              # Query builder, boolean/local filters, results triage, lists & tray
├── server.py           # Local-only HTTP server, API proxy, atomic .env & lists.json storage
├── desktop.py          # Native desktop wrapper (pywebview) with socket readiness check
├── fonts/              # Local bundled typography
├── tests/              # Automated server + client logic tests and mock fixtures
├── HELP.md             # Full user help & reference guide (also served at /HELP.md)
├── VERSION             # Single-source build version (e.g. 2.5.0) shown in UI, API & EXE title
├── docs/screenshots/   # UI screenshots for documentation
├── .env.example        # Sample environment configuration
└── requirements.txt    # Python dependencies (python-dotenv, pywebview, pyinstaller)
```
