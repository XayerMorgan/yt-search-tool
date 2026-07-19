'use strict';

/* =====================================================
   YT Search Pro — Main Application Logic
   ===================================================== */

// ── State ──────────────────────────────────────────────
const App = {
  state: {
    panel: 'search',
    baseQuery: '',
    terms: { or: [], and: [], xand: [], xor: [], negative: [] },
    apiEngine: 'serpapi',
    maxResults: 20,
    country: 'any',
    language: 'any',
    dateRange: 'any',
    dateAfter: '',
    dateBefore: '',
    autoKeep: true,
    results: [],
    lists: {},
    settings: { serpApiKey: '', apifyToken: '', apifyActorId: 'streamers/youtube-scraper' },
    masterPassword: null,
    keysUnlocked: false,
    settingsHavePassword: false,
  }
};

// ── Utilities ──────────────────────────────────────────
const $ = id => document.getElementById(id);
const $$ = sel => document.querySelectorAll(sel);

function formatNumber(n) {
  if (!n) return '';
  const num = parseInt(n.toString().replace(/,/g, ''), 10);
  if (isNaN(num)) return n;
  if (num >= 1e9) return (num / 1e9).toFixed(1) + 'B';
  if (num >= 1e6) return (num / 1e6).toFixed(1) + 'M';
  if (num >= 1e3) return (num / 1e3).toFixed(1) + 'K';
  return num.toString();
}

function thumbFromUrl(url) {
  const m = url.match(/[?&]v=([a-zA-Z0-9_-]{11})/);
  return m ? `https://img.youtube.com/vi/${m[1]}/mqdefault.jpg` : '';
}

// ── Toast ──────────────────────────────────────────────
const Toast = {
  show(message, type = 'info', duration = 3500) {
    const icons = {
      success: `<svg viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg>`,
      error:   `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>`,
      info:    `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>`,
      warn:    `<svg viewBox="0 0 24 24"><path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`
    };
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.innerHTML = `${icons[type] || icons.info}${message}`;
    $('toast-container').appendChild(el);
    setTimeout(() => {
      el.classList.add('removing');
      el.addEventListener('animationend', () => el.remove());
    }, duration);
  }
};

// ── Navigation ─────────────────────────────────────────
const Nav = {
  init() {
    $$('.nav-item').forEach(item => {
      item.addEventListener('click', () => {
        const panel = item.dataset.panel;
        this.go(panel);
      });
    });
  },
  go(panel) {
    App.state.panel = panel;
    $$('.nav-item').forEach(i => i.classList.toggle('active', i.dataset.panel === panel));
    $$('.panel').forEach(p => p.classList.toggle('active', p.id === `panel-${panel}`));
    if (panel === 'results') ResultsManager.updateStats();
    if (panel === 'lists') ListsManager.render();
    if (panel === 'settings') SettingsManager.renderLockState();
  }
};

// ── Tag Inputs ─────────────────────────────────────────
const TagInputs = {
  ops: ['or', 'and', 'xand', 'xor', 'negative'],

  init() {
    this.ops.forEach(op => {
      const input = $(`tag-input-${op}`);
      if (!input) return;

      const handleAdd = () => {
        const val = input.value.trim().replace(/[,]+$/, '').trim();
        if (val) {
          this.addTag(op, val);
          input.value = '';
          QueryBuilder.updatePreview();
        }
      };

      input.addEventListener('keydown', e => {
        if (e.key === 'Enter' || e.key === ',') {
          e.preventDefault();
          handleAdd();
        } else if (e.key === 'Backspace' && input.value === '') {
          const terms = App.state.terms[op];
          if (terms.length > 0) {
            this.removeTag(op, terms[terms.length - 1]);
            QueryBuilder.updatePreview();
          }
        }
      });
      // Click on wrapper focuses input, but don't steal clicks from buttons
      const wrapper = input.closest('.tag-input-wrapper');
      wrapper.addEventListener('click', (e) => {
        if (!e.target.closest('.tag-add-btn') && !e.target.closest('.tag-remove')) {
          input.focus();
        }
      });

      const addBtn = wrapper.querySelector('.tag-add-btn');
      if (addBtn) {
        addBtn.addEventListener('click', (e) => {
          e.preventDefault();
          handleAdd();
          input.focus();
        });
      }
    });
  },

  addTag(op, value) {
    if (App.state.terms[op].includes(value)) return;
    App.state.terms[op].push(value);
    this.renderTags(op);
  },

  removeTag(op, value) {
    App.state.terms[op] = App.state.terms[op].filter(t => t !== value);
    this.renderTags(op);
  },

  renderTags(op) {
    const input = $(`tag-input-${op}`);
    if (!input) return;
    const wrapper = input.parentElement;
    // Remove all existing tag chips (but keep the input)
    wrapper.querySelectorAll('.tag').forEach(t => t.remove());
    // Insert fresh tag chips as direct flex siblings, before the input
    App.state.terms[op].forEach(val => {
      const tag = document.createElement('span');
      tag.className = `tag op-${op}`;
      tag.innerHTML = `${escapeHtml(val)}<button class="tag-remove" title="Remove">×</button>`;
      tag.querySelector('.tag-remove').addEventListener('click', () => {
        this.removeTag(op, val);
        QueryBuilder.updatePreview();
      });
      wrapper.insertBefore(tag, input);
    });
  },

  clearAll() {
    App.state.baseQuery = '';
    const baseInput = $('base-query-input');
    if (baseInput) baseInput.value = '';

    App.state.dateRange = 'any';
    App.state.dateAfter = '';
    App.state.dateBefore = '';
    const drs = $('date-range-select'); if(drs) drs.value = 'any';
    const cdr = $('custom-date-range'); if(cdr) cdr.style.display = 'none';
    const da = $('date-after'); if(da) da.value = '';
    const db = $('date-before'); if(db) db.value = '';

    this.ops.forEach(op => {
      App.state.terms[op] = [];
      this.renderTags(op);
    });
    QueryBuilder.updatePreview();
  }
};

function escapeHtml(str) {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// ── Query Builder ──────────────────────────────────────
const QueryBuilder = {
  build(terms) {
    const parts = [];
    if (App.state.baseQuery.trim()) parts.push(App.state.baseQuery.trim());
    
    if (terms.and.length)  parts.push(terms.and.map(t => `"${t}"`).join(' '));
    if (terms.xand.length) parts.push(terms.xand.map(t => `"${t}"`).join(' '));
    
    if (terms.or.length) {
      const orStr = terms.or.length === 1 ? `"${terms.or[0]}"` : `(${terms.or.map(t => `"${t}"`).join(' OR ')})`;
      parts.push(parts.length > 0 ? `OR ${orStr}` : orStr);
    }
    
    if (terms.xor.length) {
      const xorStr = terms.xor.length === 1 ? `"${terms.xor[0]}"` : `(${terms.xor.map(t => `"${t}"`).join(' OR ')})`;
      parts.push(parts.length > 0 ? `OR ${xorStr}` : xorStr);
    }
    
    if (terms.negative.length) parts.push(terms.negative.map(t => `-${t.includes(' ') ? `"${t}"` : t}`).join(' '));
    
    return parts.join(' ').trim();
  },

  filter(results, terms) {
    const match = (txt, t) => {
      const esc = t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(`(?:^|[^\\p{L}\\p{N}])${esc}(?:[^\\p{L}\\p{N}]|$)`, 'iu');
      return regex.test(txt);
    };

    return results.filter(r => {
      const txt = (`${r.title} ${r.channel || ''} ${r.snippet || ''}`);
      if (terms.and.length && !terms.and.every(t => match(txt, t))) return false;
      if (terms.xand.length && !terms.xand.every(t => match(txt, t))) return false;
      if (terms.xor.length) {
        const hits = terms.xor.filter(t => match(txt, t)).length;
        if (hits !== 1) return false;
      }
      if (terms.negative.length && terms.negative.some(t => match(txt, t))) return false;
      return true;
    });
  },

  updatePreview() {
    const q = this.build(App.state.terms);
    const el = $('query-preview-text');
    if (!el) return;
    if (q) {
      el.textContent = q;
      el.classList.remove('empty');
    } else {
      el.textContent = 'Add search terms above to preview your query...';
      el.classList.add('empty');
    }
  }
};

// ── API Manager ────────────────────────────────────────
const APIManager = {
  async search() {
    const terms = App.state.terms;
    let rawQuery = QueryBuilder.build(terms);
    if (!rawQuery) { Toast.show('Add at least one search term.', 'warn'); return; }

    const dateRange = App.state.dateRange;
    if (dateRange !== 'any') {
      if (dateRange === 'custom') {
        if (App.state.dateAfter) rawQuery += ` after:${App.state.dateAfter}`;
        if (App.state.dateBefore) rawQuery += ` before:${App.state.dateBefore}`;
      } else {
        const d = new Date();
        if (dateRange === '24h') d.setDate(d.getDate() - 1);
        else if (dateRange === '3d') d.setDate(d.getDate() - 3);
        else if (dateRange === '1w') d.setDate(d.getDate() - 7);
        else if (dateRange === '1m') d.setMonth(d.getMonth() - 1);
        else if (dateRange === '3m') d.setMonth(d.getMonth() - 3);
        else if (dateRange === '6m') d.setMonth(d.getMonth() - 6);
        else if (dateRange === '1y') d.setFullYear(d.getFullYear() - 1);
        const yyyy = d.getFullYear();
        const mm = String(d.getMonth() + 1).padStart(2, '0');
        const dd = String(d.getDate()).padStart(2, '0');
        rawQuery += ` after:${yyyy}-${mm}-${dd}`;
      }
    }

    // Keep in-memory keys in sync with Settings inputs (test uses inputs; search used state only)
    SettingsManager.syncKeysFromInputs();

    const engine = App.state.apiEngine;
    const { serpApiKey, apifyToken, apifyActorId } = App.state.settings;

    if (engine === 'serpapi' && !serpApiKey) {
      Toast.show('SerpAPI key not configured. Go to Settings, enter your key, and click Save Settings.', 'error'); return;
    }
    if (engine === 'apify' && !apifyToken) {
      Toast.show('Apify token not configured. Go to Settings, enter your token, and click Save Settings.', 'error'); return;
    }

    LoadingOverlay.show('Searching YouTube…');

    try {
      const raw = await (engine === 'serpapi' 
        ? this.searchSerpAPI(rawQuery) 
        : this.searchApify(rawQuery, apifyToken, apifyActorId));

      const filtered = QueryBuilder.filter(raw, terms);
      const finalResults = filtered.slice(0, App.state.maxResults);

      // Attach state
      finalResults.forEach(r => { r.kept = App.state.autoKeep ? true : null; });
      App.state.results = finalResults;

      LoadingOverlay.hide();
      Nav.go('results');
      ResultsManager.render();
      Toast.show(`Found ${filtered.length} result${filtered.length !== 1 ? 's' : ''} (${engine === 'serpapi' ? 'SerpAPI' : 'Apify'})`, 'success');
      ResultsManager.updateBadge();
    } catch (err) {
      LoadingOverlay.hide();
      console.error(err);
      Toast.show(`Search failed: ${err.message}`, 'error');
      
      const logContainer = $('error-log-container');
      const logText = $('error-log-text');
      if (logContainer && logText) {
        logContainer.style.display = 'block';
        const ts = new Date().toISOString();
        let details = `[${ts}] ERROR: ${err.name} - ${err.message}\n`;
        if (err.cause) details += `\nCause Details:\n${JSON.stringify(err.cause, null, 2)}\n`;
        else if (err.stack) details += `\nStack:\n${err.stack}\n`;
        details += `\nEngine: ${engine}`;
        details += `\nQuery: ${rawQuery}`;
        logText.value = details;
      }
    }
  },

  async fetchWithProxy(url, options = {}) {
    let directError;
    try {
      const res = await fetch(url, options);
      return res;
    } catch (err) {
      directError = err;
      console.warn('Direct fetch failed (CORS?), trying proxy...', err);

      let proxyRes;
      try {
        const proxyUrl = `http://localhost:8042/proxy?url=${encodeURIComponent(url)}`;
        proxyRes = await fetch(proxyUrl, options);
      } catch (proxyErr) {
        // Network-level failure → proxy server is likely not running
        const finalErr = new Error(
          'Could not reach the local proxy server (localhost:8042). ' +
          'Make sure server.py is running: python3 server.py'
        );
        finalErr.cause = { direct: directError.stack || directError.message, proxy: proxyErr.stack || proxyErr.message };
        throw finalErr;
      }

      // Proxy connected but reported its own failure (not an upstream API error)
      if (proxyRes.status === 502) {
        const body = await proxyRes.json().catch(() => ({}));
        throw new Error(`Proxy could not reach the API: ${body.error || 'upstream unreachable'}`);
      }
      if (proxyRes.status === 500) {
        const body = await proxyRes.json().catch(() => ({}));
        throw new Error(`Proxy internal error: ${body.error || 'unknown'}`);
      }

      // Any other status (including upstream 4xx/5xx) — let the caller handle it
      return proxyRes;
    }
  },

  async searchSerpAPI(query) {
    const params = new URLSearchParams({
      engine: 'youtube',
      search_query: query,
      api_key: App.state.settings.serpApiKey
    });
    if (App.state.country !== 'any') params.append('gl', App.state.country);
    if (App.state.language !== 'any') params.append('hl', App.state.language);

    const url = `https://serpapi.com/search.json?${params}`;
    const res = await this.fetchWithProxy(url);
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || `SerpAPI HTTP ${res.status}`);
    }
    const data = await res.json();
    const videos = data.video_results || [];
    return videos.map(v => {
      const url = v.link || '';
      return {
        id: url.match(/[?&]v=([^&]+)/)?.[1] || Math.random().toString(36).slice(2),
        title:   v.title || 'Untitled',
        url,
        thumbnail: v.thumbnail?.static || v.thumbnail?.rich || thumbFromUrl(url),
        channel:   v.channel?.name || '',
        channelIcon: v.channel?.icon || '',
        duration:  v.length || '',
        views:     v.views != null ? String(v.views) : '',
        likes:     v.likes != null ? String(v.likes) : '',
        publishedDate: v.published_date || '',
        snippet:   v.description || '',
        kept: App.state.autoKeep ? true : null
      };
    });
  },

  async searchApify(query, token, actorId) {
    const actor = actorId || 'streamers/youtube-scraper';
    const url = `https://api.apify.com/v2/acts/${encodeURIComponent(actor)}/run-sync-get-dataset-items?token=${token}&clean=true&timeout=60`;
    const body = {
      searchQuery: query,
      maxResults: Math.max(App.state.maxResults, 50),
      maxItems: Math.max(App.state.maxResults, 50),
      queries: [query]
    };
    if (App.state.language !== 'any') {
      body.language = App.state.language;
      body.hl = App.state.language;
    }
    if (App.state.country !== 'any') {
      body.countryCode = App.state.country;
      body.gl = App.state.country;
    }
    const res = await this.fetchWithProxy(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    if (!res.ok) {
      let errMsg = `Apify HTTP ${res.status}`;
      try {
        const errBody = await res.json();
        // Apify can nest the message at different depths
        errMsg = errBody?.error?.message
          || errBody?.message
          || (typeof errBody === 'string' ? errBody : errMsg);
      } catch (_) { /* non-JSON body — keep default */ }

      // Surface a clear, actionable message for the monthly limit case
      if (/monthly usage hard limit/i.test(errMsg) || res.status === 402) {
        throw new Error(
          'Apify monthly usage limit reached. ' +
          'Switch to SerpAPI in Settings, or upgrade your Apify plan at apify.com.'
        );
      }
      throw new Error(errMsg);
    }
    const data = await res.json();
    const items = Array.isArray(data) ? data : (data.items || []);
    return items.map(v => {
      const id  = v.id || v.videoId || '';
      const url = v.url || (id ? `https://www.youtube.com/watch?v=${id}` : '');
      return {
        id:       id || Math.random().toString(36).slice(2),
        title:    v.title || 'Untitled',
        url,
        thumbnail: v.thumbnailUrl || v.thumbnail || thumbFromUrl(url),
        channel:   v.channelName || v.author || '',
        channelIcon: v.channelUrl || '',
        duration:  v.duration || '',
        views:     v.viewCount != null ? String(v.viewCount) : '',
        likes:     v.likes != null ? String(v.likes) : '',
        publishedDate: v.uploadDate || v.publishedAt || '',
        snippet:   v.description || v.text || '',
        kept: App.state.autoKeep ? true : null
      };
    });
  }
};

// ── Loading Overlay ────────────────────────────────────
const LoadingOverlay = {
  show(msg = 'Loading…') {
    $('loading-overlay').classList.add('active');
    $('loading-text').textContent = msg;
  },
  hide() { $('loading-overlay').classList.remove('active'); }
};

// ── Results Manager ────────────────────────────────────
const ResultsManager = {
  render() {
    const grid = $('results-grid');
    grid.innerHTML = '';
    if (!App.state.results.length) {
      grid.innerHTML = `<div class="empty-state">
        <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg>
        <h3>No results yet</h3>
        <p>Run a search from the Search tab to see YouTube results here.</p>
      </div>`;
      return;
    }
    App.state.results.forEach(r => grid.appendChild(this.buildCard(r)));
    this.updateStats();
  },

  buildCard(result) {
    const card = document.createElement('div');
    card.className = `result-card${result.kept === true ? ' kept' : result.kept === false ? ' dismissed' : ''}`;
    card.dataset.id = result.id;

    const stats = [
      result.views   ? `<span class="result-stat"><svg viewBox="0 0 24 24"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>${formatNumber(result.views)} views</span>` : '',
      result.likes   ? `<span class="result-stat" title="Likes"><svg viewBox="0 0 24 24"><path d="M14 9V5a3 3 0 0 0-3-3l-4 9v11h11.28a2 2 0 0 0 2-1.7l1.38-9a2 2 0 0 0-2-2.3zM7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3"/></svg>${formatNumber(result.likes)}</span>` : '',
      result.publishedDate ? `<span class="result-stat"><svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>${result.publishedDate}</span>` : ''
    ].filter(Boolean).join('');

    card.innerHTML = `
      <div class="result-thumb">
        <img src="${escapeHtml(result.thumbnail)}" alt="" loading="lazy" onerror="this.src='data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 160 90%22><rect width=%22160%22 height=%2290%22 fill=%22%231a1a2e%22/><text x=%2280%22 y=%2250%22 text-anchor=%22middle%22 fill=%22%23555%22 font-size=%2212%22>No preview</text></svg>'">
        ${result.duration ? `<span class="result-duration">${escapeHtml(result.duration)}</span>` : ''}
      </div>
      <div class="result-info">
        <div class="result-title" title="${escapeHtml(result.title)}">${escapeHtml(result.title)}</div>
        <div class="result-meta">
          ${result.channel ? `<span class="result-channel"><svg viewBox="0 0 24 24"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path><circle cx="12" cy="7" r="4"></circle></svg>${escapeHtml(result.channel)}</span>` : ''}
          ${stats}
        </div>
        ${result.snippet ? `<div class="result-snippet">${escapeHtml(result.snippet)}</div>` : ''}
        <div class="result-url">${escapeHtml(result.url)}</div>
      </div>
      <div class="result-actions">
        <button class="btn btn-green btn-keep" title="Keep this result">
          <svg viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg>Keep
        </button>
        <button class="btn btn-rose btn-dismiss" title="Dismiss this result">
          <svg viewBox="0 0 24 24"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>Dismiss
        </button>
        <a href="${escapeHtml(result.url)}" target="_blank" rel="noopener" class="btn btn-ghost" title="Open on YouTube">
          <svg viewBox="0 0 24 24"><path d="M18 13v6a2 2 0 01-2 2H5a2 2 0 01-2-2V8a2 2 0 012-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>Open
        </a>
      </div>`;

    card.querySelector('.btn-keep').addEventListener('click', () => this.setKept(result.id, true));
    card.querySelector('.btn-dismiss').addEventListener('click', () => this.setKept(result.id, false));
    return card;
  },

  setKept(id, kept) {
    const result = App.state.results.find(r => r.id === id);
    if (!result) return;
    result.kept = kept;
    const card = $('results-grid').querySelector(`[data-id="${id}"]`);
    if (card) {
      card.classList.toggle('kept', kept === true);
      card.classList.toggle('dismissed', kept === false);
    }
    this.updateStats();
    this.updateBadge();
  },

  keepAll() {
    App.state.results.forEach(r => { r.kept = true; });
    this.render();
    this.updateBadge();
    Toast.show('All results kept!', 'success');
  },

  dismissAll() {
    App.state.results.forEach(r => { r.kept = false; });
    this.render();
    this.updateBadge();
    Toast.show('All results dismissed.', 'info');
  },

  updateStats() {
    const total   = App.state.results.length;
    const kept    = App.state.results.filter(r => r.kept === true).length;
    const pending = App.state.results.filter(r => r.kept === null).length;
    const el = $('results-stats');
    if (el) el.innerHTML = `<strong>${total}</strong> results · <strong>${kept}</strong> kept · <strong>${pending}</strong> pending`;
  },

  updateBadge() {
    const kept = App.state.results.filter(r => r.kept === true).length;
    const badge = $('nav-badge-results');
    if (!badge) return;
    if (kept > 0) { badge.textContent = kept; badge.classList.add('visible'); }
    else { badge.classList.remove('visible'); }
  },

  getKeptResults() { return App.state.results.filter(r => r.kept === true); },

  openUrlModal() {
    const kept = this.getKeptResults();
    if (!kept.length) { Toast.show('No kept results yet. Keep some results first.', 'warn'); return; }
    const urls = kept.map(r => r.url).join('\n');
    $('url-output-textarea').value = urls;
    $('url-count-label').textContent = `${kept.length} URL${kept.length !== 1 ? 's' : ''}`;
    ModalManager.open('modal-urls');
  }
};

// ── Lists Manager ──────────────────────────────────────
const ListsManager = {
  STORAGE_KEY: 'yt_search_lists',

  load() {
    try {
      const raw = localStorage.getItem(this.STORAGE_KEY);
      App.state.lists = raw ? JSON.parse(raw) : {};
    } catch { App.state.lists = {}; }
  },

  save() {
    localStorage.setItem(this.STORAGE_KEY, JSON.stringify(App.state.lists));
  },

  createList(name) {
    if (!name.trim()) return false;
    if (App.state.lists[name]) { Toast.show('A list with that name already exists.', 'warn'); return false; }
    App.state.lists[name] = [];
    this.save();
    return true;
  },

  addItems(listName, items) {
    if (!App.state.lists[listName]) App.state.lists[listName] = [];
    const existUrls = new Set(App.state.lists[listName].map(i => i.url));
    const newItems = items.filter(i => !existUrls.has(i.url));
    App.state.lists[listName].push(...newItems.map(i => ({
      url: i.url, title: i.title, thumbnail: i.thumbnail, channel: i.channel
    })));
    this.save();
    return newItems.length;
  },

  deleteItem(listName, url) {
    if (!App.state.lists[listName]) return;
    App.state.lists[listName] = App.state.lists[listName].filter(i => i.url !== url);
    this.save();
    this.render();
  },

  renameList(oldName, newName) {
    if (!newName.trim() || oldName === newName) return false;
    if (App.state.lists[newName]) { Toast.show('Name already taken.', 'warn'); return false; }
    App.state.lists[newName] = App.state.lists[oldName];
    delete App.state.lists[oldName];
    this.save();
    return true;
  },

  deleteList(name) {
    if (!confirm(`Delete the list "${name}"? This cannot be undone.`)) return;
    delete App.state.lists[name];
    this.save();
    this.render();
    Toast.show(`List "${name}" deleted.`, 'info');
  },

  render() {
    const container = $('lists-container');
    const names = Object.keys(App.state.lists);
    if (!names.length) {
      container.innerHTML = `<div class="empty-state">
        <svg viewBox="0 0 24 24"><path d="M19 21l-7-5-7 5V5a2 2 0 012-2h10a2 2 0 012 2z"/></svg>
        <h3>No saved lists</h3>
        <p>Keep results from a search, then save them to a named list for future reference.</p>
      </div>`;
      return;
    }
    container.innerHTML = '';
    names.forEach(name => container.appendChild(this.buildAccordion(name)));
  },

  buildAccordion(name) {
    const items = App.state.lists[name] || [];
    const div = document.createElement('div');
    div.className = 'list-accordion';
    div.innerHTML = `
      <div class="list-accordion-header">
        <svg class="list-accordion-icon" viewBox="0 0 24 24"><polyline points="9 18 15 12 9 6"/></svg>
        <span class="list-name-text" data-list="${escapeHtml(name)}">${escapeHtml(name)}</span>
        <span class="list-count">${items.length} item${items.length !== 1 ? 's' : ''}</span>
        <div class="list-header-actions">
          <button class="btn-icon btn-rename" title="Rename list"><svg viewBox="0 0 24 24"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/></svg></button>
          <button class="btn-icon danger btn-delete-list" title="Delete list"><svg viewBox="0 0 24 24"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a1 1 0 011-1h4a1 1 0 011 1v2"/></svg></button>
        </div>
      </div>
      <div class="list-accordion-body">
        <div class="list-body-toolbar">
          <button class="btn btn-blue btn-export-list" data-list="${escapeHtml(name)}">
            <svg viewBox="0 0 24 24"><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>Export URLs
          </button>
        </div>
        <div class="list-items">
          ${items.length ? items.map(item => this.buildListItem(name, item)).join('') : '<div class="list-empty">No items in this list.</div>'}
        </div>
      </div>`;

    // Toggle
    div.querySelector('.list-accordion-header').addEventListener('click', e => {
      if (e.target.closest('.btn-icon') || e.target.closest('.inline-edit-input')) return;
      div.classList.toggle('open');
    });

    // Rename
    div.querySelector('.btn-rename').addEventListener('click', e => {
      e.stopPropagation();
      const nameSpan = div.querySelector('.list-name-text');
      const input = document.createElement('input');
      input.className = 'inline-edit-input';
      input.value = name;
      nameSpan.replaceWith(input);
      input.focus();
      input.select();
      const finish = () => {
        const newName = input.value.trim();
        if (newName && newName !== name && this.renameList(name, newName)) {
          Toast.show(`Renamed to "${newName}".`, 'success');
          this.render();
        } else {
          input.replaceWith(nameSpan);
        }
      };
      input.addEventListener('blur', finish);
      input.addEventListener('keydown', e2 => { if (e2.key === 'Enter') finish(); if (e2.key === 'Escape') input.replaceWith(nameSpan); });
    });

    // Delete list
    div.querySelector('.btn-delete-list').addEventListener('click', e => {
      e.stopPropagation();
      this.deleteList(name);
    });

    // Export
    div.querySelector('.btn-export-list').addEventListener('click', () => this.openExportModal(name));

    // Delete item buttons
    div.querySelectorAll('.btn-delete-item').forEach(btn => {
      btn.addEventListener('click', e => {
        e.stopPropagation();
        this.deleteItem(name, btn.dataset.url);
      });
    });

    return div;
  },

  buildListItem(listName, item) {
    return `<div class="list-item">
      <div class="list-item-thumb">
        <img src="${escapeHtml(item.thumbnail || thumbFromUrl(item.url) || '')}" alt="" loading="lazy" onerror="this.style.display='none'">
      </div>
      <div class="list-item-info">
        <div class="list-item-title" title="${escapeHtml(item.title)}">${escapeHtml(item.title || item.url)}</div>
        <div class="list-item-url">${escapeHtml(item.url)}</div>
      </div>
      <a href="${escapeHtml(item.url)}" target="_blank" rel="noopener" class="btn-icon" title="Open"><svg viewBox="0 0 24 24"><path d="M18 13v6a2 2 0 01-2 2H5a2 2 0 01-2-2V8a2 2 0 012-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg></a>
      <button class="btn-icon danger btn-delete-item" data-url="${escapeHtml(item.url)}" title="Remove from list"><svg viewBox="0 0 24 24"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>
    </div>`;
  },

  openExportModal(name) {
    const items = App.state.lists[name] || [];
    if (!items.length) { Toast.show('This list is empty.', 'warn'); return; }
    const urls = items.map(i => i.url).join('\n');
    $('url-output-textarea').value = urls;
    $('url-count-label').textContent = `${items.length} URL${items.length !== 1 ? 's' : ''} from "${name}"`;
    ModalManager.open('modal-urls');
  },

  openSaveModal() {
    const kept = ResultsManager.getKeptResults();
    if (!kept.length) { Toast.show('No kept results to save. Keep some results first.', 'warn'); return; }
    // Populate list selector
    const sel = $('save-list-select');
    const names = Object.keys(App.state.lists);
    sel.innerHTML = `<option value="">— Create new list —</option>` +
      names.map(n => `<option value="${escapeHtml(n)}">${escapeHtml(n)}</option>`).join('');
    $('new-list-name-row').style.display = 'none';
    $('save-items-count').textContent = `${kept.length} kept result${kept.length !== 1 ? 's' : ''}`;
    ModalManager.open('modal-save-list');
  }
};

// ── Settings Manager ───────────────────────────────────
const SettingsManager = {
  STORAGE_KEYS_KEY: 'yt_enc_keys',
  STORAGE_PLAIN_KEY: 'yt_plain_settings',

  async init() {
    App.state.settingsHavePassword = CryptoManager.hasPassword();
    // Load plaintext (non-sensitive) settings
    try {
      const plain = JSON.parse(localStorage.getItem(this.STORAGE_PLAIN_KEY) || '{}');
      App.state.settings.apifyActorId = plain.apifyActorId || 'streamers/youtube-scraper';
      
      // Auto-migrate the bad legacy default out of localStorage
      if (App.state.settings.apifyActorId === 'apify/youtube-scraper') {
        App.state.settings.apifyActorId = 'streamers/youtube-scraper';
        plain.apifyActorId = 'streamers/youtube-scraper';
        localStorage.setItem(this.STORAGE_PLAIN_KEY, JSON.stringify(plain));
      }
    } catch {}

    // Sync UI defaults
    if ($('actor-id-input')) $('actor-id-input').value = App.state.settings.apifyActorId;

    // If password exists, prompt unlock at startup
    if (App.state.settingsHavePassword && localStorage.getItem(this.STORAGE_KEYS_KEY)) {
      setTimeout(() => PasswordModal.show('unlock'), 400);
    }
  },

  /** Copy key fields from the Settings form into App.state (does not persist). */
  syncKeysFromInputs() {
    const serp = $('serpapi-key-input');
    const apify = $('apify-token-input');
    const actor = $('actor-id-input');
    if (serp) {
      const v = serp.value.trim();
      if (v) App.state.settings.serpApiKey = v;
    }
    if (apify) {
      const v = apify.value.trim();
      if (v) App.state.settings.apifyToken = v;
    }
    if (actor) {
      const v = actor.value.trim();
      if (v) App.state.settings.apifyActorId = v;
    }
    this.updateKeyStatuses();
  },

  async save(options = {}) {
    const silent = !!options.silent;
    if (!App.state.keysUnlocked && !App.state.masterPassword) {
      if (!silent) Toast.show('Enter your master password first to save API keys.', 'warn');
      return false;
    }

    this.syncKeysFromInputs();
    const serpKey   = App.state.settings.serpApiKey || '';
    const apifyTok  = App.state.settings.apifyToken || '';
    const actorId   = App.state.settings.apifyActorId || 'streamers/youtube-scraper';

    const password = App.state.masterPassword;
    if (!password) {
      if (!silent) Toast.show('Master password missing. Unlock settings, then save.', 'warn');
      return false;
    }

    try {
      // Set password if not yet set
      if (!CryptoManager.hasPassword()) {
        await CryptoManager.setMasterPassword(password);
      }
      const encData = await CryptoManager.encrypt(password, JSON.stringify({ serpApiKey: serpKey, apifyToken: apifyTok }));
      localStorage.setItem(this.STORAGE_KEYS_KEY, encData);
      localStorage.setItem(this.STORAGE_PLAIN_KEY, JSON.stringify({ apifyActorId: actorId }));
      App.state.keysUnlocked = true;
      App.state.settingsHavePassword = true;
      this.renderLockState();
      this.updateKeyStatuses();
      if (!silent) Toast.show('Settings saved and encrypted.', 'success');
      return true;
    } catch (err) {
      if (!silent) Toast.show('Failed to save settings: ' + err.message, 'error');
      return false;
    }
  },

  async unlock(password) {
    const encData = localStorage.getItem(this.STORAGE_KEYS_KEY);
    if (!encData) {
      // No keys stored yet; just set the password and unlock
      App.state.masterPassword = password;
      App.state.keysUnlocked = true;
      this.renderLockState();
      Toast.show('Password set. Enter your API keys and save.', 'info');
      Nav.go('settings');
      return true;
    }
    try {
      const verified = await CryptoManager.verifyPassword(password);
      if (!verified) return false;
      const plain = await CryptoManager.decrypt(password, encData);
      const keys  = JSON.parse(plain);
      App.state.settings.serpApiKey = keys.serpApiKey || '';
      App.state.settings.apifyToken = keys.apifyToken || '';
      App.state.masterPassword = password;
      App.state.keysUnlocked  = true;
      this.populateKeyFields();
      this.renderLockState();
      Toast.show('API keys unlocked.', 'success');
      return true;
    } catch { return false; }
  },

  lock() {
    App.state.masterPassword = null;
    App.state.keysUnlocked   = false;
    App.state.settings.serpApiKey = '';
    App.state.settings.apifyToken = '';
    this.clearKeyFields();
    this.renderLockState();
    Toast.show('Settings locked.', 'info');
  },

  populateKeyFields() {
    const s = $('serpapi-key-input');
    const a = $('apify-token-input');
    if (s) s.value = App.state.settings.serpApiKey;
    if (a) a.value = App.state.settings.apifyToken;
    this.updateKeyStatuses();
  },

  clearKeyFields() {
    const s = $('serpapi-key-input');
    const a = $('apify-token-input');
    if (s) s.value = '';
    if (a) a.value = '';
    this.updateKeyStatuses();
  },

  updateKeyStatuses() {
    const sStatus = $('serpapi-key-status');
    const aStatus = $('apify-token-status');
    if (sStatus) {
      const set = !!App.state.settings.serpApiKey;
      sStatus.textContent = set ? '✓ Configured' : 'Not set';
      sStatus.className = `key-status ${set ? 'set' : 'unset'}`;
    }
    if (aStatus) {
      const set = !!App.state.settings.apifyToken;
      aStatus.textContent = set ? '✓ Configured' : 'Not set';
      aStatus.className = `key-status ${set ? 'set' : 'unset'}`;
    }
  },

  renderLockState() {
    const banner = $('settings-lock-banner');
    const lockBtn = $('settings-lock-btn');
    const unlockBtn = $('settings-unlock-btn');
    const saveBtn = $('settings-save-btn');
    const keysSection = $('settings-keys-section');

    const unlocked = App.state.keysUnlocked;
    if (banner) {
      banner.className = `settings-lock-banner ${unlocked ? 'unlocked' : 'locked'}`;
      if (!unlocked) banner.style.cursor = 'pointer';
      else banner.style.cursor = 'default';
      
      banner.innerHTML = unlocked
        ? `<svg viewBox="0 0 24 24"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0110 0v4"/></svg><span class="banner-msg">API keys are <strong>unlocked</strong> and accessible in memory.</span>`
        : `<svg viewBox="0 0 24 24"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0110 0"/></svg><span class="banner-msg">${CryptoManager.hasPassword() ? 'API keys are <strong>locked</strong>. Click here to unlock.' : 'No master password set. <strong>Click anywhere here to set one and unlock.</strong>'}</span>`;
    }

    if (lockBtn) lockBtn.style.display = unlocked ? 'inline-flex' : 'none';
    if (unlockBtn) {
      unlockBtn.style.display = unlocked ? 'none' : 'inline-flex';
      if (!CryptoManager.hasPassword()) {
        unlockBtn.innerHTML = '<svg viewBox="0 0 24 24"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0110 0v4"/></svg>Set Master Password';
        unlockBtn.classList.add('btn-primary');
        unlockBtn.classList.remove('btn-ghost');
      } else {
        unlockBtn.innerHTML = '<svg viewBox="0 0 24 24"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0110 0v4"/></svg>Unlock';
        unlockBtn.classList.remove('btn-primary');
        unlockBtn.classList.add('btn-ghost');
      }
    }
    
    if (saveBtn) saveBtn.disabled = !unlocked;

    if (keysSection) {
      keysSection.style.opacity = unlocked ? '1' : '0.45';
      
      if (!unlocked) {
        keysSection.style.cursor = 'pointer';
        keysSection.onclick = (e) => {
          if (!App.state.keysUnlocked) PasswordModal.show(CryptoManager.hasPassword() ? 'unlock' : 'set');
        };
      } else {
        keysSection.style.cursor = 'default';
        keysSection.onclick = null;
      }
    }
  },

  disableInputs(disabled) {
    const inputs = ['serpapi-key-input', 'apify-token-input', 'actor-id-input'];
    inputs.forEach(id => {
      const el = $(id);
      if (el) el.disabled = disabled;
    });
  },

  async testConnection(engine) {
    const resultEl = $(`${engine}-test-result`);
    resultEl.className = 'test-result';
    resultEl.textContent = 'Testing...';
    resultEl.style.display = 'block';

    if (engine === 'serpapi') {
      const key = $('serpapi-key-input').value.trim();
      if (!key) { resultEl.textContent = '✗ No API key entered.'; resultEl.className = 'test-result error'; return; }
      try {
        const res = await APIManager.fetchWithProxy(`https://serpapi.com/account.json?api_key=${key}`);
        const data = await res.json();
        if (data.account_email) {
          // Sync + persist so Search uses the same key that just tested OK
          App.state.settings.serpApiKey = key;
          this.updateKeyStatuses();
          const saved = await this.save({ silent: true });
          resultEl.textContent = `✓ Valid! Account: ${data.account_email} (${data.searches_left ?? '?'} searches left)${saved ? ' — saved for search.' : ' — click Save Settings to keep it.'}`;
          resultEl.className = 'test-result success';
        } else {
          resultEl.textContent = '✗ Invalid key: ' + (data.error || 'unknown error');
          resultEl.className = 'test-result error';
        }
      } catch (e) { resultEl.textContent = '✗ Network error: ' + e.message; resultEl.className = 'test-result error'; }
    } else {
      const tok = $('apify-token-input').value.trim();
      if (!tok) { resultEl.textContent = '✗ No token entered.'; resultEl.className = 'test-result error'; return; }
      try {
        const res = await APIManager.fetchWithProxy(`https://api.apify.com/v2/users/me?token=${tok}`);
        const data = await res.json();
        if (data.data?.username) {
          App.state.settings.apifyToken = tok;
          this.updateKeyStatuses();
          const saved = await this.save({ silent: true });
          resultEl.textContent = `✓ Valid! Apify user: ${data.data.username}${saved ? ' — saved for search.' : ' — click Save Settings to keep it.'}`;
          resultEl.className = 'test-result success';
        } else {
          resultEl.textContent = '✗ Invalid token.';
          resultEl.className = 'test-result error';
        }
      } catch (e) { resultEl.textContent = '✗ Network error: ' + e.message; resultEl.className = 'test-result error'; }
    }
  }
};

// ── Password Modal ─────────────────────────────────────
const PasswordModal = {
  mode: 'unlock', // 'unlock' | 'set'

  show(mode) {
    this.mode = mode;
    $('pw-modal-title').textContent = mode === 'set' ? 'Set Master Password' : 'Unlock API Keys';
    $('pw-modal-desc').textContent  = mode === 'set'
      ? 'Create a master password to encrypt your API keys. You will need this every time you open the app.'
      : 'Enter your master password to unlock your API keys.';
    $('pw-confirm-row').style.display = mode === 'set' ? 'flex' : 'none';
    $('pw-input').value = '';
    $('pw-confirm-input').value = '';
    $('pw-error').textContent = '';
    ModalManager.open('modal-password');
    setTimeout(() => $('pw-input').focus(), 100);
  },

  async submit() {
    const pw  = $('pw-input').value;
    const pw2 = $('pw-confirm-input').value;
    const err = $('pw-error');

    if (!pw) { err.textContent = 'Password cannot be empty.'; return; }

    if (this.mode === 'set') {
      if (pw !== pw2) { err.textContent = 'Passwords do not match.'; return; }
      if (pw.length < 8) { err.textContent = 'Password must be at least 8 characters.'; return; }
      App.state.masterPassword = pw;
      App.state.keysUnlocked = true;
      await CryptoManager.setMasterPassword(pw);
      App.state.settingsHavePassword = true;
      SettingsManager.renderLockState();
      ModalManager.close('modal-password');
      Toast.show('Master password set. Enter your API keys and save.', 'success');
      Nav.go('settings');
    } else {
      const ok = await SettingsManager.unlock(pw);
      if (!ok) { err.textContent = 'Incorrect password. Please try again.'; return; }
      ModalManager.close('modal-password');
    }
  }
};

// ── Modal Manager ──────────────────────────────────────
const ModalManager = {
  open(id) {
    $(id).classList.add('active');
    document.body.style.overflow = 'hidden';
  },
  close(id) {
    $(id).classList.remove('active');
    document.body.style.overflow = '';
  }
};

// ── Clipboard ──────────────────────────────────────────
async function copyToClipboard(text) {
  try {
    await navigator.clipboard.writeText(text);
    Toast.show('Copied to clipboard!', 'success');
  } catch {
    // Fallback for insecure contexts
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity  = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
    Toast.show('Copied to clipboard!', 'success');
  }
}

// ── Show/Hide password toggle ──────────────────────────
function setupEyeToggle(inputId, btnId) {
  const input = $(inputId);
  const btn   = $(btnId);
  if (!input || !btn) return;
  btn.addEventListener('click', () => {
    const show = input.type === 'password';
    input.type  = show ? 'text' : 'password';
    btn.querySelector('svg').innerHTML = show
      ? `<path d="M17.94 17.94A10.07 10.07 0 0112 20c-7 0-11-8-11-8a18.45 18.45 0 015.06-5.94M9.9 4.24A9.12 9.12 0 0112 4c7 0 11 8 11 8a18.5 18.5 0 01-2.16 3.19m-6.72-1.07a3 3 0 11-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/>`
      : `<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>`;
  });
}

// ── Initialization ─────────────────────────────────────
document.addEventListener('DOMContentLoaded', async () => {
  // Init navigation
  Nav.init();

  // App level UI
  $('nav-help')?.addEventListener('click', () => {
    ModalManager.open('modal-help');
  });

  // Init other search options
  const drs = $('date-range-select');
  const cdr = $('custom-date-range');
  if (drs) {
    drs.addEventListener('change', () => {
      App.state.dateRange = drs.value;
      if (drs.value === 'custom') cdr.style.display = 'flex';
      else cdr.style.display = 'none';
    });
  }
  const da = $('date-after');
  if (da) da.addEventListener('change', () => { App.state.dateAfter = da.value; });
  const db = $('date-before');
  if (db) db.addEventListener('change', () => { App.state.dateBefore = db.value; });

  const autoKeep = $('auto-keep-checkbox');
  if (autoKeep) autoKeep.addEventListener('change', () => { App.state.autoKeep = autoKeep.checked; });

  // Init tag inputs
  TagInputs.init();

  // Init base query input
  const baseInput = $('base-query-input');
  if (baseInput) {
    baseInput.addEventListener('input', e => {
      App.state.baseQuery = e.target.value;
      QueryBuilder.updatePreview();
    });
  }

  QueryBuilder.updatePreview();

  // Init eye toggles
  setupEyeToggle('serpapi-key-input', 'serpapi-eye-btn');
  setupEyeToggle('apify-token-input', 'apify-eye-btn');
  setupEyeToggle('pw-input', 'pw-eye-btn');

  // Load lists from localStorage
  ListsManager.load();

  // Load settings
  await SettingsManager.init();
  SettingsManager.renderLockState();

  // API engine selector
  const engSel = $('api-engine-select');
  if (engSel) {
    engSel.value = App.state.apiEngine;
    engSel.addEventListener('change', () => { App.state.apiEngine = engSel.value; });
  }

  // Max results
  const maxEl = $('max-results-input');
  if (maxEl) {
    maxEl.value = App.state.maxResults;
    maxEl.addEventListener('change', () => { App.state.maxResults = Math.max(1, parseInt(maxEl.value) || 20); });
  }

  // Country / language
  const ctry = $('country-select');
  if (ctry) ctry.addEventListener('change', () => { App.state.country = ctry.value; });
  const lang = $('language-select');
  if (lang) lang.addEventListener('change', () => { 
    App.state.language = lang.value; 
    
    // Auto-populate strict language filters
    if (lang.value === 'en') {
      const stopWords = ['el', 'la', 'los', 'las', 'de', 'guía', 'español', 'espanhol', 'português', 'br', 'pt'];
      let added = false;
      stopWords.forEach(w => {
        if (!App.state.terms.negative.includes(w)) {
          TagInputs.addTag('negative', w);
          added = true;
        }
      });
      if (added) Toast.show('Added foreign language strict filters to Negative tags', 'info');
    }
  });

  // Search button
  $('search-btn')?.addEventListener('click', () => APIManager.search());

  // Results panel buttons
  $('keep-all-btn')?.addEventListener('click', () => ResultsManager.keepAll());
  $('dismiss-all-btn')?.addEventListener('click', () => ResultsManager.dismissAll());
  $('copy-urls-btn')?.addEventListener('click', () => ResultsManager.openUrlModal());
  $('save-to-list-btn')?.addEventListener('click', () => ListsManager.openSaveModal());

  const copyErrBtn = $('copy-error-btn');
  if (copyErrBtn) {
    copyErrBtn.addEventListener('click', () => {
      const logText = $('error-log-text');
      if (logText) {
        logText.select();
        document.execCommand('copy');
        Toast.show('Error log copied to clipboard', 'success');
      }
    });
  }

  // Also hide error log when initiating a new search
  $('search-btn')?.addEventListener('click', () => {
    const log = $('error-log-container');
    if (log) log.style.display = 'none';
  });

  // URL output modal
  $('copy-urls-final-btn')?.addEventListener('click', () => copyToClipboard($('url-output-textarea').value));
  $('modal-urls-close')?.addEventListener('click', () => ModalManager.close('modal-urls'));
  $('modal-urls')?.addEventListener('click', e => { if (e.target === $('modal-urls')) ModalManager.close('modal-urls'); });

  // Password modal
  $('pw-submit-btn')?.addEventListener('click', () => PasswordModal.submit());
  $('pw-input')?.addEventListener('keydown', e => { if (e.key === 'Enter') PasswordModal.submit(); });
  $('pw-confirm-input')?.addEventListener('keydown', e => { if (e.key === 'Enter') PasswordModal.submit(); });
  $('modal-password')?.addEventListener('click', e => { if (e.target === $('modal-password')) ModalManager.close('modal-password'); });

  // Save list modal
  $('save-list-select')?.addEventListener('change', e => {
    $('new-list-name-row').style.display = e.target.value === '' ? 'flex' : 'none';
  });
  $('save-list-confirm-btn')?.addEventListener('click', async () => {
    let listName = $('save-list-select').value;
    if (!listName) {
      listName = $('new-list-name-input').value.trim();
      if (!listName) { Toast.show('Enter a list name.', 'warn'); return; }
      if (!ListsManager.createList(listName)) return;
    }
    const kept = ResultsManager.getKeptResults();
    const added = ListsManager.addItems(listName, kept);
    ModalManager.close('modal-save-list');
    Toast.show(`Added ${added} new item${added !== 1 ? 's' : ''} to "${listName}".`, 'success');
  });
  $('save-list-cancel-btn')?.addEventListener('click', () => ModalManager.close('modal-save-list'));
  $('modal-save-list')?.addEventListener('click', e => { if (e.target === $('modal-save-list')) ModalManager.close('modal-save-list'); });

  // Create list button (lists panel)
  $('create-list-btn')?.addEventListener('click', () => {
    const name = prompt('Enter a name for the new list:');
    if (name && ListsManager.createList(name.trim())) {
      ListsManager.render();
      Toast.show(`List "${name.trim()}" created.`, 'success');
    }
  });

  // Settings buttons
  $('settings-save-btn')?.addEventListener('click', () => SettingsManager.save());
  $('settings-lock-btn')?.addEventListener('click', () => {
    if (confirm('Lock settings? Your API keys will be cleared from memory.')) SettingsManager.lock();
  });
  $('settings-unlock-btn')?.addEventListener('click', () => {
    if (CryptoManager.hasPassword()) PasswordModal.show('unlock');
    else PasswordModal.show('set');
  });
  $('settings-lock-banner')?.addEventListener('click', () => {
    if (!App.state.keysUnlocked) {
      PasswordModal.show(CryptoManager.hasPassword() ? 'unlock' : 'set');
    }
  });
  $('settings-reset-btn')?.addEventListener('click', () => {
    if (confirm('Reset all settings and clear encrypted keys? This cannot be undone.')) {
      CryptoManager.clearAll();
      App.state.settings = { serpApiKey: '', apifyToken: '', apifyActorId: 'streamers/youtube-scraper' };
      App.state.masterPassword = null;
      App.state.keysUnlocked = false;
      App.state.settingsHavePassword = false;
      SettingsManager.clearKeyFields();
      SettingsManager.renderLockState();
      Toast.show('Settings reset.', 'info');
    }
  });
  $('serpapi-test-btn')?.addEventListener('click', () => SettingsManager.testConnection('serpapi'));
  $('apify-test-btn')?.addEventListener('click',   () => SettingsManager.testConnection('apify'));

  // Actor ID
  $('actor-id-input')?.addEventListener('change', e => { App.state.settings.apifyActorId = e.target.value.trim(); });

  // Keyboard: Escape closes modals
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      ['modal-urls', 'modal-save-list'].forEach(id => ModalManager.close(id));
    }
  });

  // Render initial results empty state
  ResultsManager.render();
});
