# YT Search Pro — User Help & Reference Guide

Welcome to **YT Search Pro** (YouTube Advanced Search Pro), a local-first YouTube search studio that pairs native YouTube boolean syntax with strict client-side post-filtering, rapid result curation, and persistent URL lists.

---

## Table of Contents
1. [Quick Workflow](#1-quick-workflow)
2. [Boolean Search Operators vs. Local Post-Filters](#2-boolean-search-operators-vs-local-post-filters)
3. [Search Options & Date Constraints](#3-search-options--date-constraints)
4. [Curating Results & Saved Lists](#4-curating-results--saved-lists)
5. [Keyboard Shortcuts](#5-keyboard-shortcuts)
6. [API Key Setup & Local `.env` Sync](#6-api-key-setup--local-env-sync)
7. [Troubleshooting](#7-troubleshooting)

---

## 1. Quick Workflow

1. **Configure one API key** in **Settings** (either a **SerpAPI** key or an **Apify** API token).
2. **Build your query** on the **Search** tab using a Base Search Query, starter presets, or boolean operator chips.
3. **Inspect the `Effective Query` preview** to see the exact string sent to YouTube plus any local `XAND` / `XOR` filters.
4. **Run the search** (`Search YouTube` or `Ctrl + Enter` / `Enter` in the base query box).
5. **Triage results** on the **Results** tab (`Keep` / `Dismiss`, preview inline, filter, sort).
6. **Save or export** kept video URLs in **Saved Lists**.

---

## 2. Boolean Search Operators vs. Local Post-Filters

YT Search Pro splits operators into two layers so you get both YouTube's search breadth and strict local precision:

### Native YouTube Query Operators (sent to YouTube)
| Operator | Syntax Sent | Behavior | Example |
| :--- | :--- | :--- | :--- |
| **OR** | `(term1 OR term2)` | Matches **any** of the listed terms. Best for synonyms, tools, or variations. | `cursor`, `windsurf` |
| **AND** | `"term1" "term2"` | Adds quoted required phrases directly to the YouTube search query. | `tutorial` |
| **NOT** | `-term1` | Excludes terms in YouTube search **and** removes any matching results locally. | `sponsored`, `shorts` |

### Strict Local Post-Filters (applied in your browser after results return)
Because YouTube's search engine sometimes ignores strict boolean constraints in titles/descriptions, YT Search Pro enforces these locally on the returned video metadata (title, channel name, and description):

| Filter | Behavior | Example Use Case |
| :--- | :--- | :--- |
| **XAND** | **Strict client-side AND.** Every listed term must appear as a whole word in the returned video's title, channel, or description. | Require `workflow` when YouTube returns loose matches. |
| **XOR** | **Exclusive OR.** Keeps only videos matching **exactly one** of the listed terms (A or B, never both and never neither). | Compare `python` vs `typescript` tutorials without videos covering both. |

> **Tip:** Press `Enter` or `,` (comma) inside any operator field to convert text into a chip, or click the `+` button.

---

## 3. Search Options & Date Constraints

- **API Engine:** Choose between **SerpAPI** (fast YouTube search results) or **Apify** (actor-based scraper, default `streamers/youtube-scraper`).
- **Max Results:** Controls how many results are requested per search.
- **Upload Date:** Filter by upload timeframe (e.g., Last Hour, Today, This Week, This Month, This Year, or custom date constraints).
- **Country (`GL`) & Language (`HL`):** Localize YouTube search results by region and interface language.

---

## 4. Curating Results & Saved Lists

### Results Panel
- **Status Tabs:** Filter results by `All`, `Kept`, `Pending`, or `Dismissed`.
- **View Modes:** Toggle between **List view** and **Grid view**.
- **Search, Duration Filter & Sort:** Filter current results by text or duration (`No Shorts ≥1m`, `Short <4m`, `Medium 4–20m`, `Long 20m+`), or sort by relevance, newest first, views, likes, longest/shortest duration, or title.
- **Bulk Actions & Channel Exclude:** `Keep All`, `Hide All`, `Export Kept`, `Save to List`, or click the **Exclude Channel** (`⊘`) icon on any card to add that channel to `NOT` and hide all its videos (with Undo).
- **Inline Preview:** Preview videos directly inside the app or open them on YouTube.

### Saved Lists & Collection Tray
- Create named lists to organize curated YouTube URLs across multiple searches.
- **Saved Query Presets, Batch Radar & Watchlist Diff (`★ Unseen`):** Click **`+ Save Preset`** next to the starter chips to store your current query, boolean rules, and filters in local `presets.json` for 1-click reuse (delete any preset with Undo). With 2+ saved presets, click **`⚡ Check All Presets`** to run all watchlists sequentially into one deduplicated feed. Re-running any query automatically badges newly discovered videos with **`★ Unseen`** and unlocks the **`★ Unseen`** filter toggle (`seen.json`).
- **Annotated Saved Lists:** Add a 1-line research note to any video inside Saved Lists — notes auto-save to `lists.json`, export into Markdown & CSV, and feed into **✦ Local AI Digest**.
- **Instant YouTube Playlist (`Play All on YouTube`):** Click **Play All on YouTube** in the Collection Tray or any Saved List to launch up to 50 curated videos back-to-back as an anonymous YouTube playlist — no YouTube sign-in or API key required.
- **Local AI Digest & Video Transcript Summary (`✦ Local AI Digest` / `✦ Summarize (Local AI)`):** Click **✦ Local AI Digest** in the Collection Tray or any Saved List to synthesize key themes and watch order via your local **LM Studio** server (loopback-only, default `http://127.0.0.1:1234`), or click **✦ Summarize (Local AI)** inside any inline Video Preview to fetch spoken captions (`/api/transcript`) and summarize the video locally.
- **Workspace Backup & Restore:** In **Settings**, export or restore your Saved Lists (with notes), Query Presets, and Seen History in one secret-free JSON bundle.
- Use the right-docked **Collection Tray** to drag-and-drop or press `A` to collect videos, click any recent tray item to preview it inline, or click `×` to remove it (with Undo).
- Copy or download any list as **Plain URLs**, **Markdown**, or **CSV**, or back up/import all lists as JSON.
- All lists are persisted locally in `lists.json` via `/api/lists` (with browser fallback).

---

## 5. Keyboard Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `Ctrl` + `K` | Open the universal Command Palette (actions, saved presets, collections) |
| `/` | Focus the Base Search Query bar |
| `Ctrl` + `Enter` | Run search from Search or Results view |
| `Enter` (in Base Query) | Run search immediately |
| `1` – `4` | Switch panels (`1` Search, `2` Results, `3` Saved Lists, `4` Settings) |
| `J` / `K` | Move focus to next / previous result card |
| `Space` | Toggle selection on the focused result card |
| `A` | Add selected (or focused) video(s) to the active Collection Tray list |
| `X` / `D` | Hide selected (or focused) video(s) with Undo |
| `P` / `O` | Preview inline (`P`) or Open on YouTube (`O`) |
| `?` | Open the Help, Operators & Shortcuts modal |
| `Esc` | Close active modal/popover, clear selection, or cancel search |

---

## 6. API Key Setup & Local `.env` Sync

YT Search Pro never sends your API keys to any third-party backend—only to the provider you select (`serpapi.com` or `apify.com`) through the local proxy on `http://localhost:8042`.

### Option A: Settings UI (Recommended)
1. Open the **Settings** tab (`4`).
2. Paste your **SerpAPI Key** (`serpapi.com/manage-api-key`) or **Apify Token**.
3. Click **Test Connection** to verify your key works.
4. Click **Save Settings** — this stores your keys strictly in your local `.env` file via `/api/config` (never in browser storage).

### Option B: `.env` File
Copy `.env.example` to `.env` in the project root:
```ini
SERPAPI_API_KEY=your_serpapi_key_here
APIFY_API_TOKEN=your_apify_token_here
APIFY_ACTOR_ID=streamers/youtube-scraper
```
Restart `python3 server.py` (or `python server.py`) to load the updated `.env`.

---

## 7. Troubleshooting

- **"API key required" / "SerpAPI key is not configured yet"**:
  Open **Settings** (`4`), enter either a SerpAPI key or Apify token, and click **Save Settings**.
- **Zero results after searching with `XAND` or `XOR`**:
  Local post-filters strictly inspect returned video metadata. Try increasing **Max Results**, moving strict terms from `XAND` to `AND`, or relaxing `XOR` terms.
- **CORS or network errors when opening `index.html` directly (`file://`)**:
  Always run via `python3 server.py` (or `python desktop.py`) and access `http://localhost:8042` so the local CORS proxy handles API requests.
- **Port `8042` already in use**:
  Stop any existing `server.py` / `desktop.py` instance before launching a new one.
