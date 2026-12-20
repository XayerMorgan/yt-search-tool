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

## Final Scorecard (Run 2 — Evidence-Capped)
| Dimension | Run 1 Final | Run 2 Final | Hard Evidence |
| :--- | :---: | :---: | :--- |
| 1. Core Value | 8 | **9** | Added repeatable Saved Query Templates (`presets.json`), 1-click Instant YouTube Playlists (`watch_videos`), 1-click Channel Exclude with Undo, and single-source `v2.2.0` QC badge across Git/API/UI/EXE. |
| 2. UX & Flow | 8 | **9** | 1-click preset reuse, 1-click noisy-channel muting (down from 6+ clicks), 1-click Play All from Collection Tray & Saved Lists, zero-flicker in-place keep/hide patching (`run2_pass3.png`). |
| 3. Visual Craft | 8 | **8** | Crisp `v2.2.0` mono stamp, dashed coral `+ Save Preset` chip, full-width `Play All on YouTube` tray button (`run2_pass3.png`). |
| 4. Sound & Feedback | N/A | N/A | Silent local research studio. |
| 5. Performance | 8 | **9** | In-place `patchCardState()` skips full-grid DOM rebuilds on keep/hide; 10k-item filter `<13 ms`; JS unit tests `5.3s` → `1.4s` (19/19 tests PASS). |
| 6. Code & Asset Health | 8 | **9** | 13 → 19 automated tests (`test_server.py` 9/9 + `test_app_logic.mjs` 10/10); untracked stale `__pycache__` bytecode; single-source `VERSION` bundled across Windows/macOS/CI. |
| 7. Resilience & Data Safety | 8 | **8** | Atomic locked `presets.json` writes matching `lists.json` invariants; non-destructive Undo on preset delete and channel exclude. |
| 8. Accessibility | 7 | **7** | Full `aria-label`s on preset delete, channel exclude, and Play All controls; visible `v2.2.0` QC stamp. |
| 9. Identity | 8 | **9** | Screening Room desk now bridges Boolean research → Saved Templates → Curation Tray → Instant Watch Queue. |
| 10. Signature Wow | 8 | **9** | Going from a saved Boolean template to screening results to clicking `Play All on YouTube` for an instant back-to-back playlist with zero sign-in holds up on the 100th use. |

## Next Run Targets & Bold Bets
1. **Bold Lateral Bet — Local Transcript / Chapter AI Digest (LM Studio Integration):** Leverage the user's local LM Studio endpoint (`localhost:1234`) to summarize or extract key timestamps from collected videos' captions/metadata 100% locally with zero cloud leakage.
2. **Bold Vertical Bet — Multi-Query Watchlist & Diff ("New Since Last Run"):** Run saved presets on demand and badge videos that appeared *since the previous run*, turning YT Search Pro into a local YouTube radar.
3. **Full Headless Browser E2E Suite (Playwright/CDP):** Automate click-through tests for populated mock search results, drag-and-drop into Collection Tray, and Light/Dark theme screenshot diffs.
