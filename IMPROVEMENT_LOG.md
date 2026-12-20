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

## Failed / Reverted Experiments
- *(None yet.)*

## Pass History
- **Phase 0:** Baseline established (`286c715` + 3 preserved user working-tree edits).
- **Pass 1 (`b217081` — KEEP):** Fixed `/HELP.md` 404, `Save to List` ignoring selected items, date-chip desync on clear/load/loosen, in-flight search race (abort + sequence guard), Undo on keyboard/bulk hide, atomic `.env` writes with newline sanitization, locked concurrent `PUT /api/lists`, 10 MB body cap (`413`), and serialized client list saves. Added 12 automated tests (`tests/test_server.py` 6/6 in 3.2s; `tests/test_app_logic.mjs` 6/6 in 83ms; 10k-item filter in 14.7ms).
- **Pass 2 (`0bff3cc` — KEEP):** Fixed 6 visual/UX defects verified via headless Edge screenshot diff (`baseline_home.png` → `pass2_home.png`): readable disabled `.btn-primary:disabled`, full-width `.empty-state`, desktop `.mobile-results-header` cascade fix, hidden empty `#reads-row` + 120ms debounce (down from 600ms), themed dark/light scrollbars, non-truncating sidebar status pill (`SerpAPI`), focus-search empty CTA, and keyboard/ARIA parity on tray drop zone & segmented chips.
- **Pass 3 (`add19c0` — KEEP):** Made Collection Tray items interactive (click to inline `VideoPreview`, `×` to remove with Undo), pre-compiled `QueryBuilder.filter` regexes (10,000-item filter sped up **1.91×** from `15.19ms` → `7.96ms`), patched card selection DOM in-place (`patchSelectionUI()`), replaced 500ms blind sleep in `desktop.py` with `wait_for_server()` socket probe (<200ms test-verified), and synced `HELP.md` into `build_windows.bat`, `build_mac.sh`, and `.github/workflows/build.yml`.
- **Sync & Build:** Updated `README.md`, `HELP.md`, and in-app Help modal (`index.html`) to match v2 shipped behavior 100%; rebuilt `dist/YT-Search-Pro.exe` (`13,512,792 B`, 19s clean PyInstaller build).

## Final Scorecard (Evidence-Capped)
| Dimension | Baseline | Final | Hard Evidence |
| :--- | :---: | :---: | :--- |
| 1. Core Value | 6 | 8 | `/HELP.md` 200 OK, `Save to List` handles selected items, date chips stay synced, search race eliminated, `dist/YT-Search-Pro.exe` rebuilt (`13.5 MB`) — all verified by 13/13 tests. |
| 2. UX & Flow | 5 | 8 | `baseline_home.png` → `pass3_home.png`: no orphaned `READS AS`, no duplicate desktop header, full-width empty state with focus CTA, `Reads as` 120ms (was 600ms), Undo on keyboard/bulk hide, clickable tray preview & remove. |
| 3. Visual Craft | 6 | 8 | `pass3_home.png`: themed dark/light scrollbars, readable disabled primary button, clean `SerpAPI` pill, interactive tray hover/focus controls. |
| 4. Sound & Feedback | N/A | N/A | Silent local research tool. |
| 5. Performance | 6 | 8 | 10k-item `QueryBuilder.filter`: `15.19ms` → `7.96ms` (1.91× faster); in-place `patchSelectionUI()`; `desktop.py` socket probe (<200ms vs 500ms blind sleep). |
| 6. Code & Asset Health | 4 | 8 | 0 → 13 automated tests (`test_server.py` 7/7 + `test_app_logic.mjs` 6/6); `README.md`, `HELP.md`, `build_windows.bat`, `build_mac.sh`, CI, and `YT-Search-Pro.spec` all synced (stale `crypto.js` removed). |
| 7. Resilience & Data Safety | 5 | 8 | Atomic `.env` writes + newline sanitization, `_ENV_LOCK`/`_LISTS_LOCK` (20 concurrent PUTs pass on Windows), 10 MB body cap (`413`), 10k-item round-trip, serialized client list saves, corrupt JSON 500 handling. |
| 8. Accessibility | 5 | 7 | Keyboard `Enter`/`Space` on `#tray-drop-zone`, `aria-pressed` synced on engine/date/format chips, fixed disabled primary button contrast, tray remove button keyboard focusable. |
| 9. Identity | 8 | 8 | Screening Room aesthetic preserved and sharpened (`pass3_home.png`). |
| 10. Signature Wow | 6 | 8 | Collection Tray now supports 1-click inline video preview and 1-click remove with Undo directly from the Screening Room rail. |

## Next Run Targets
1. **Live Interactive Browser E2E Harness (Playwright / CDP):** Add automated headless UI interaction tests for populated mock search results, drag-and-drop into Collection Tray, and Light/Dark theme visual regression snapshots.
2. **In-Place Card Keep/Hide Patching & Virtualized Grid:** Extend `patchSelectionUI()` pattern to single-card keep/dismiss toggles when `resultsFilter === 'all'` so rapid `J`/`K`/`A`/`X` triage never triggers full-grid image re-layout.
3. **Saved Search Presets & Rule Templates:** Let power users save their own custom Boolean query + filter templates alongside the 3 built-in starter presets, persisted locally.
