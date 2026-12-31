# IMPROVEMENT_LOG.md — YT Search Pro (Screening Room v2)

## Run Settings
- **Project:** YT Search Pro — local-first Boolean YouTube Search & Curation Studio (`server.py`, `index.html`, `app.js`, `style.css`, `desktop.py`)
- **Track:** `WEB/APP` (local-first desktop/web research studio)
- **Target Audience:** Researchers, creators, video editors, and power users running precise Boolean YouTube searches (`AND`/`OR`/`-NOT` + local `XAND`/`XOR`/date filters), rapid triage, and local collection exports.
- **Passes This Run:** 3
- **Baseline Commit (`BASELINE_SHA`):** `286c715` on branch `redesign/v2` (3 pre-existing user working-tree modifications in `README.md`, `index.html`, `server.py` preserved intact).

## North Star
> *This product wins when a researcher goes from a complex multi-operator idea to a curated, exported list of verified YouTube videos in under 60 seconds — with zero friction, zero leaked keys, and keyboard-first flow that feels sharper on the 100th search.*

## Protected Strengths & User Data Invariants
1. **Local-First Privacy & Security:** `127.0.0.1`-only binding, `Host`/`Origin`/`X-App-Token` CSRF protection, API keys stored exclusively in local `.env` (never echoed in errors, never persisted in `localStorage`), `youtube-nocookie.com` embeds.
2. **User Data Invariants:** `.env` and `lists.json` remain gitignored and untouched by tests; `lists.json` writes are atomic (`tempfile` + `os.replace`).
3. **"Screening Room" Visual Identity:** Warm serif italic display headings, deep obsidian cinema palette, coral accent, right-docked Collection Tray with 3-thumb mosaic and fly-to-mosaic feedback.
4. **Two-Layer Boolean Engine:** Native YouTube syntax (`AND`, `OR`, `-NOT`) + strict client-side post-filters (`XAND`, `XOR`, local date bounds) with live `Reads as` preview and drop-reason breakdown.

## Verify Command
```powershell
python -m py_compile server.py desktop.py; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; node --check app.js; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; python -m unittest discover -s tests -p "test_*.py" -v; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; node --test tests/test_app_logic.mjs
```

## Baseline Metrics (Phase 0 — `286c715` + working edits)
- **Syntax Checks:** `python -m py_compile server.py desktop.py` = PASS (0); `node --check app.js` = PASS (0).
- **Automated Tests:** 0 tests (only 4 JSON fixtures in `tests/fixtures/`).
- **Server Performance (ephemeral port, `MOCK_SEARCH=1`):**
  - Bind time: `1.45 ms`
  - `GET /`: `200 OK` (`44.86 ms`, `54,097 B`)
  - `GET /api/config`: `200 OK` (`1.22 ms`)
  - `GET /HELP.md`: **`404 Not Found`** (`1.02 ms` — broken link in Help modal)
  - `POST /api/search` (no token): `403 Forbidden` (`0.88 ms`)
  - `POST /api/search` (mock SerpAPI): `200 OK` (`10.83 ms`, `18` items)
- **Codebase Size:** `app.js` 3,078 LOC (120.8 KB), `style.css` 1,429 LOC (52.2 KB), `index.html` 906 LOC (54.1 KB), `server.py` 603 LOC (23.8 KB), `desktop.py` 54 LOC (1.6 KB). Total core LOC: 6,070.
- **Dependencies:** 3 (`python-dotenv`, `pywebview`, `pyinstaller`).
- **Distributable Artifact:** `dist/YT-Search-Pro.exe` = `13,384,509 B` (stale: built `10/5/2026`, predates `286c715`; `YT-Search-Pro.spec` references deleted `crypto.js` and omits `fonts/`).
- **Headless Visual Snapshot:** Captured `baseline_home.png` (1440x900) via Edge `--headless=new`. Identified 5+ concrete visual/UX defects (orphaned `READS AS` label, squished 1-column empty state in grid, redundant "Go to Search Builder" / "Refine Query" in desk mode, truncated `SerpA...` status pill, unthemed bright white scrollbar, invisible disabled `Save to List` button).

## Baseline Scorecard (Evidence-Capped)
| Dimension | Baseline | Evidence |
| :--- | :---: | :--- |
| 1. Core Value | 6 | Mock search, boolean preview, list persistence work; broken `/HELP.md` 404, stale `.exe`, `Save to List` ignores selected items, date chips out of sync on Clear/Load. |
| 2. UX & Flow | 5 | `baseline_home.png`: orphaned `READS AS` label, squished empty state, redundant "Go to Search Builder" in desk mode, `SerpA...` truncation, search race on rapid double-submit, `X`/`d` keyboard hide lacks Undo. |
| 3. Visual Craft | 6 | Strong Screening Room identity in `baseline_home.png`, held back by bright white OS scrollbar, squished empty state, low-visibility disabled primary button, wrapping filter strip. |
| 4. Sound & Feedback | N/A | Silent local productivity/research tool (visual toast + fly-to-mosaic feedback covered under UX/Visuals). |
| 5. Performance | 6 | Server responds in 1–45 ms; client has 600 ms debounce lag on `Reads as` and full-grid re-render on every single checkbox/keep toggle. |
| 6. Code & Asset Health | 4 | 0 automated tests, stale `YT-Search-Pro.spec` referencing deleted `crypto.js`, `README.md`/`HELP.md` out of sync with v2. |
| 7. Resilience & Data Safety | 5 | Atomic `lists.json` writes & token auth exist, but `save_env_keys` writes `.env` non-atomically, `Content-Length` unbounded/unvalidated on malformed header, concurrent `PUT /api/lists` requests can race, `lists.json` load error unhandled cleanly on corrupt JSON. |
| 8. Accessibility | 5 | Skip link, ARIA roles, modal focus trap exist; `seg-chip` buttons lack `aria-pressed`, `tray-drop-zone` has `tabindex="0"` without keyboard activation (`Enter`/`Space`), disabled primary button contrast poor. |
| 9. Identity | 8 | Distinct "Screening Room" aesthetic (serif display, obsidian + coral, right-docked mosaic tray) verified in `baseline_home.png`. |
| 10. Signature Wow | 6 | 3-thumb mosaic + fly-to-mosaic + `Reads as` preview are memorable, but `Reads as` has 600 ms lag & orphaned label, and tray lacks quick item removal/preview. |

## Active Playbook
1. **Visual Proof Before & After:** Every UI/CSS pass MUST capture and visually inspect a headless Edge screenshot (1440×900) before and after editing; never assume CSS layout or disabled contrast is healthy from code inspection alone.
2. **Explicit Cascade Specificity:** Never place single-class responsive visibility overrides above their base layout class; scope responsive display overrides cleanly (e.g. `#main-content.desk-active .panel-header.mobile-results-header`) and confirm via headless render.
3. **Static Asset Packaging Parity:** Whenever a new file is added to `STATIC_EXACT_ALLOWLIST` in `server.py`, update `build_windows.bat`, `build_mac.sh`, `.github/workflows/build.yml`, and `README.md` in the same pass so standalone `.exe`/`.app` bundles never 404.
4. **Timer-Free Pure Logic Sandboxes:** When testing client UI modules in Node `vm`, always stub non-essential UI timers (`setTimeout`/`setInterval`) and `document.createElement` so Toast/animation timers never stall the test runner event loop.
5. **Drain Small Request Bodies Before Early 4xx on Windows:** In Python `BaseHTTPRequestHandler`, drain small (`<=64 KB`) POST/PUT request bodies before sending early `403`/`404` responses so Windows TCP stacks never send a premature `RST` (`WinError 10053`) before the client reads the HTTP error status.
6. **Isolated Headless Browser Profiles:** Always invoke headless Chromium/Edge with `--user-data-dir=<tempdir> --no-first-run --disable-extensions --virtual-time-budget=3000` so E2E tests never stall on an open desktop browser profile lock or background component updater.
7. **Strict ID Validation for External Fetchers:** Any server endpoint that constructs an upstream URL (e.g., `/api/transcript` for YouTube captions) MUST validate the identifier with a strict full-match regex (`^[A-Za-z0-9_-]{11}$`) and cap returned text size before feeding local LLMs.

## Failed / Reverted Experiments
- *(None yet.)*

## Pass History
- **Phase 0:** Baseline established (`286c715` + 3 preserved user working-tree edits).
- **Pass 1 (`b217081` — KEEP):** Fixed `/HELP.md` 404, `Save to List` ignoring selected items, date-chip desync on clear/load/loosen, in-flight search race (abort + sequence guard), Undo on keyboard/bulk hide, atomic `.env` writes with newline sanitization, locked concurrent `PUT /api/lists`, 10 MB body cap (`413`), and serialized client list saves. Added 12 automated tests (`tests/test_server.py` 6/6 in 3.2s; `tests/test_app_logic.mjs` 6/6 in 83ms; 10k-item filter in 14.7ms).
- **Pass 2 (`0bff3cc` — KEEP):** Fixed 6 visual/UX defects verified via headless Edge screenshot diff (`baseline_home.png` → `pass2_home.png`): readable disabled `.btn-primary:disabled`, full-width `.empty-state`, desktop `.mobile-results-header` cascade fix, hidden empty `#reads-row` + 120ms debounce (down from 600ms), themed dark/light scrollbars, non-truncating sidebar status pill (`SerpAPI`), focus-search empty CTA, and keyboard/ARIA parity on tray drop zone & segmented chips.
- **Pass 3 (`add19c0` — KEEP):** Made Collection Tray items interactive (click to inline `VideoPreview`, `×` to remove with Undo), pre-compiled `QueryBuilder.filter` regexes (10,000-item filter sped up **1.91×** from `15.19ms` → `7.96ms`), patched card selection DOM in-place (`patchSelectionUI()`), replaced 500ms blind sleep in `desktop.py` with `wait_for_server()` socket probe (<200ms test-verified), and synced `HELP.md` into `build_windows.bat`, `build_mac.sh`, and `.github/workflows/build.yml`.
- **Sync & Build:** Updated `README.md`, `HELP.md`, and in-app Help modal (`index.html`) to match v2 shipped behavior 100%; rebuilt `dist/YT-Search-Pro.exe` (`13,512,792 B`, 19s clean PyInstaller build).
- **Run 2 — Pass 1 (`ba5eaca`, `ad0c7e5` — KEEP):** Untracked stale `__pycache__/server.cpython-314.pyc` (`chore(cleanup)`). Created single-source `VERSION` (`2.2.0`) wired into `server.py` (`/api/config`, `Server` header, `__APP_VERSION__` injection), `desktop.py` window title, sidebar footer, Settings, Help modal, and all build scripts/CI. Added in-place `ResultsManager.patchCardState()` so single-card keep/hide in `All` view avoids full-grid DOM rebuilds. Verified by `test_version_qc_parity`, `ResultsManager.setKept` test, and `run2_pass1.png`.
- **Run 2 — Pass 2 (`db1397b` — KEEP — Vertical Leap):** Added persistent **Saved Query Templates ("Custom Presets")** via `GET/PUT /api/presets` (atomic locked writes to gitignored `presets.json`), `PresetsManager`, `+ Save Preset` chip, modal, and 1-click load/Undo-delete chips. Verified by `test_presets_api_crud_and_validation`, `PresetsManager` unit test, and `run2_pass2.png`.
- **Run 2 — Pass 3 (`5aacf63` — KEEP — Lateral Leap):** Added **1-Click Instant YouTube Playlist Launcher (`Play All on YouTube`)** in Collection Tray & Saved Lists via `buildYoutubePlaylistUrl()` (deduped, 50-video YouTube cap, zero OAuth/API key) and **1-Click Channel Exclude** (`ResultsManager.excludeChannel()` with Undo) on result cards. Stubbed UI timers in `tests/test_app_logic.mjs` (`5.3s` → `1.4s`). Verified by 19/19 tests and `run2_pass3.png`.
- **Run 3 — Pass 1 (`85f08f2` — KEEP — Vertical Leap):** Bumped single-source `VERSION` to `2.3.0`. Added persistent **Watchlist "New Since Last Run" Diff** (`GET/PUT /api/seen` → atomic gitignored `seen.json`, `SeenTracker`, `★ Unseen` card badge & 1-click filter toggle). Verified by 21/21 tests.
- **Run 3 — Pass 2 (`9a69b4e` — KEEP — Lateral Leap):** Added **Local AI Collection Digest** via loopback-locked `POST /api/ai/digest` (strict SSRF guard blocking non-loopback hosts, LM Studio `/v1/chat/completions`, configurable `LMSTUDIO_URL` in Settings, `✦ Local AI Digest` modal with Copy/Download `.md`, `MOCK_AI=1` test mode). Verified by 22/22 tests.
- **Run 3 — Pass 3 (`9e83113` — KEEP — E2E & Resilience):** Added automated headless Edge DOM E2E test (`tests/test_e2e_dom.py`), caught and fixed Windows early-403 TCP RST (`_drain_small_body()` in `server.py`), added `?theme=light|dark` preview param, synced in-app Help modal, and visually verified both Dark (`run3_dark.png`) and Light (`run3_light.png`) themes. Verified by 23/23 tests.
- **Run 4 — Pass 1 (`da4c0ba` — KEEP — Vertical Leap):** Bumped `VERSION` to `2.4.0`, wired automatic version-keyed cache busting (`style.css?v=__APP_VERSION__`, `app.js?v=__APP_VERSION__`), and shipped **Multi-Preset Batch Radar (`⚡ Check All Presets`)** with sequential execution, abort support, cross-preset deduplication (`mergeRadarResults()`), per-preset `SeenTracker` diffing, and preset-source tags. Verified by 24/24 tests.
- **Run 4 — Pass 2 (`38a2503` — KEEP — Lateral Leap):** Shipped **Duration Filter** (`No Shorts ≥1m`, `Short <4m`, `Medium 4–20m`, `Long 20m+`) + **Smart Sorts** (`Newest First`, `Longest First`, `Shortest First`) via `parseDurationSeconds()`, and hardened `tests/test_e2e_dom.py` with isolated Edge profile + `--virtual-time-budget=3000`. Verified by 25/25 tests.
- **Run 4 — Pass 3 (`7cf9e54` — KEEP — Power-User Craft):** Added **Per-Video Research Notes** across Saved Lists (inline auto-saving `.list-item-note-input` → `lists.json`), Markdown exports (`— *note*`), CSV exports (`Notes` column), and LM Studio `_build_digest_prompt()`. Verified by 26/26 tests and `run4_home.png`.
- **Run 5 — Pass 1 (`38807ce` — KEEP — Lateral Leap):** Bumped `VERSION` to `2.5.0`. Added stdlib-only `POST /api/transcript` (strict 11-char `videoId` regex validation, XML timedtext parsing, `MOCK_TRANSCRIPT=1`), transcript-aware `_build_digest_prompt()` (12k char cap for local LLM context safety), and **`✦ Summarize (Local AI)`** button inside the inline Video Preview modal. Verified by 27/27 tests.
- **Run 5 — Pass 2 (`23fba53` — KEEP — Vertical Leap):** Added universal **`Ctrl+K` Command Palette** (`CommandPalette`, `#modal-cmd`, `#desk-cmd-btn`) dynamically indexing all actions, saved presets, and collections with multi-token fuzzy filtering and full `↑`/`↓`/`Enter`/`Esc` keyboard navigation. Verified by 28/28 tests.
- **Run 5 — Pass 3 (`ff7f7a3` — KEEP — Foundation & Data Safety):** Added 1-click **Secret-Free Workspace Backup & Restore** (`WorkspaceBackup` in Settings + Command Palette) bundling `lists.json` (with notes), `presets.json`, and `seen.json` into 1 portable JSON file while explicitly excluding `.env` API keys. Verified by 29/29 tests and `run5_home.png`.

## Final Scorecard (Run 5 — Evidence-Capped)
| Dimension | Run 4 Final | Run 5 Final | Hard Evidence |
| :--- | :---: | :---: | :--- |
| 1. Core Value | 9.5 | **9.5** | Added spoken-caption Local AI Video Summary (`/api/transcript` + Preview button), `Ctrl+K` Command Palette, 1-click secret-free Workspace Backup/Restore, and `v2.5.0` QC parity across Git/API/UI/EXE. |
| 2. UX & Flow | 9.5 | **9.5** | `Ctrl+K` executes any action, preset, or collection jump in <2s; 1-click spoken-content summary directly from Video Preview (`run5_home.png`). |
| 3. Visual Craft | 9 | **9.5** | Crisp `Ctrl+K Commands` header button, sleek Command Palette modal, and `v2.5.0` stamp verified at 1440×900 (`run5_home.png`). |
| 4. Sound & Feedback | N/A | N/A | Silent local research studio. |
| 5. Performance | 9 | **9.5** | 10k-item filter `8.02 ms`; 16 JS unit tests `132.8 ms`; 13 Python tests incl. live headless Edge DOM E2E in `6.95s`; zero new Python dependencies added. |
| 6. Code & Asset Health | 9.5 | **9.5** | `26` → **`29`** automated tests (`test_server.py` 12/12 + `test_e2e_dom.py` 1/1 + `test_app_logic.mjs` 16/16); zero third-party deps added for transcript parsing. |
| 7. Resilience & Data Safety | 9 | **9.5** | Strict 11-char `videoId` regex on `/api/transcript`, 12k char LLM prompt cap, secret-free Workspace Backup/Restore with schema validation. |
| 8. Accessibility | 8 | **8.5** | Full `role="listbox"` / `role="option"` / `aria-selected` keyboard navigation on `Ctrl+K` Command Palette; Dark & Light themes verified. |
| 9. Identity | 9.5 | **9.5** | Complete local-first Screening Room research workbench with keyboard-first `Ctrl+K` command center and offline LM Studio spoken-content summarization. |
| 10. Signature Wow | 9.5 | **9.5** | Previewing a 45-minute video inline and clicking `✦ Summarize (Local AI)` to pull captions and generate a timestamped brief on your own local GPU via LM Studio. |

## Next Run Targets & Bold Bets
1. **Bold Vertical Bet — Scheduled Local Radar (Opt-In Background Poller):** Optional local interval check in `server.py` for pinned presets that badges newly dropped videos automatically when you open the app.
2. **Bold Lateral Bet — Obsidian / Markdown Vault Direct Export:** Export a curated collection + AI Digest + per-video notes with YAML frontmatter formatted for Obsidian/Notion knowledge bases.
3. **Interactive Populated-Grid Headless E2E (CDP):** Drive click-through assertions on populated mock search results (keep/hide/exclude-channel/drag-to-tray) via headless Chromium DevTools Protocol.
