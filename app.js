'use strict';

/* =====================================================
   YT Search Pro — Main Application Logic
   Privacy-first, local-first YouTube Boolean Studio
   ===================================================== */

// ── State ──────────────────────────────────────────────
const App = {
  state: {
    panel: 'search',
    theme: 'dark',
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
    lastQuerySummary: '',
    lastSearchTerms: [],
    results: [],
    resultsFilter: 'all', // all | kept | pending | dismissed
    resultsSearch: '',
    resultsSort: 'relevance',
    resultsView: 'list', // list | grid
    focusedResultIdx: -1,
    lists: {},
    openLists: new Set(),
    listsFilter: '',
    lastSavedList: '',
    history: [],
    settings: {
      serpApiKey: '',
      apifyToken: '',
      apifyActorId: 'streamers/youtube-scraper'
    },
    prefs: {
      defaultEngine: 'serpapi',
      defaultMaxResults: 20,
      defaultAutoKeep: true
    },
    serverOnline: false,
    activeAbortController: null
  }
};

// ── Utilities ──────────────────────────────────────────
const $ = id => document.getElementById(id);
const $$ = sel => document.querySelectorAll(sel);

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function parseNumericStat(val) {
  if (val == null || val === '') return 0;
  const s = String(val).trim().toUpperCase().replace(/,/g, '');
  const match = s.match(/^([\d.]+)\s*([KMB])?/);
  if (!match) return 0;
  const num = parseFloat(match[1]);
  const mult = match[2] === 'B' ? 1e9 : match[2] === 'M' ? 1e6 : match[2] === 'K' ? 1e3 : 1;
  return isNaN(num) ? 0 : num * mult;
}

function formatNumber(n) {
  if (!n && n !== 0) return '';
  const num = parseNumericStat(n);
  if (!num) return String(n);
  if (num >= 1e9) return (num / 1e9).toFixed(1) + 'B';
  if (num >= 1e6) return (num / 1e6).toFixed(1) + 'M';
  if (num >= 1e3) return (num / 1e3).toFixed(1) + 'K';
  return Math.round(num).toLocaleString();
}

function extractVideoId(url) {
  if (!url) return '';
  const m = String(url).match(/(?:[?&]v=|youtu\.be\/|\/shorts\/|\/embed\/)([a-zA-Z0-9_-]{11})/);
  return m ? m[1] : '';
}

function thumbFromUrl(url) {
  const id = extractVideoId(url);
  return id ? `https://img.youtube.com/vi/${id}/mqdefault.jpg` : '';
}

function highlightText(text, terms) {
  const safe = escapeHtml(text || '');
  if (!terms || !terms.length) return safe;
  const cleaned = [...new Set(terms.map(t => t.trim()).filter(t => t.length >= 2))];
  if (!cleaned.length) return safe;
  const pattern = cleaned
    .sort((a, b) => b.length - a.length)
    .map(t => escapeHtml(t).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('|');
  try {
    return safe.replace(new RegExp(`(${pattern})`, 'gi'), '<mark class="hl">$1</mark>');
  } catch {
    return safe;
  }
}

function isEditableElement(el) {
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
}

// ── Theme Manager ──────────────────────────────────────
const ThemeManager = {
  STORAGE_KEY: 'yt_theme',

  init() {
    const saved = localStorage.getItem(this.STORAGE_KEY);
    const theme = saved === 'light' || saved === 'dark' ? saved : 'dark';
    this.apply(theme, false);

    $('theme-toggle-btn')?.addEventListener('click', () => {
      this.apply(App.state.theme === 'dark' ? 'light' : 'dark', true);
    });
  },

  apply(theme, persist = true) {
    App.state.theme = theme;
    document.documentElement.setAttribute('data-theme', theme);
    if (persist) localStorage.setItem(this.STORAGE_KEY, theme);

    const sun = $('theme-icon-sun');
    const moon = $('theme-icon-moon');
    const btn = $('theme-toggle-btn');
    if (sun && moon) {
      sun.style.display = theme === 'dark' ? 'block' : 'none';
      moon.style.display = theme === 'light' ? 'block' : 'none';
    }
    if (btn) {
      const next = theme === 'dark' ? 'light' : 'dark';
      btn.setAttribute('aria-label', `Switch to ${next} theme`);
      btn.title = `Switch to ${next} theme`;
    }
  }
};

// ── Toast (with optional Undo action) ──────────────────
const Toast = {
  show(message, type = 'info', duration = 3600, action = null) {
    const icons = {
      success: `<svg viewBox="0 0 24 24" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>`,
      error:   `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>`,
      info:    `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>`,
      warn:    `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`
    };
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.innerHTML = `${icons[type] || icons.info}<span class="toast-msg">${escapeHtml(message)}</span>`;

    let dismissed = false;
    const removeToast = () => {
      if (dismissed) return;
      dismissed = true;
      el.classList.add('removing');
      setTimeout(() => el.remove(), 220);
    };

    if (action && action.label && typeof action.onClick === 'function') {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'toast-action';
      btn.textContent = action.label;
      btn.addEventListener('click', () => {
        action.onClick();
        removeToast();
      });
      el.appendChild(btn);
    }

    $('toast-container')?.appendChild(el);
    setTimeout(removeToast, action ? Math.max(duration, 5000) : duration);
  }
};

// ── Modal Manager (Accessible focus & Escape) ──────────
const ModalManager = {
  stack: [],
  lastFocus: null,

  open(id, initialFocusEl = null) {
    const modal = $(id);
    if (!modal) return;
    if (!this.stack.length) {
      this.lastFocus = document.activeElement;
    }
    if (!this.stack.includes(id)) this.stack.push(id);
    modal.classList.add('active');
    modal.setAttribute('aria-hidden', 'false');

    requestAnimationFrame(() => {
      const target = initialFocusEl || modal.querySelector('input:not([type="hidden"]), select, textarea, button:not(.modal-close)');
      target?.focus();
    });
  },

  close(id) {
    const modal = $(id);
    if (!modal || !modal.classList.contains('active')) return;
    modal.classList.remove('active');
    modal.setAttribute('aria-hidden', 'true');
    this.stack = this.stack.filter(x => x !== id);

    // Stop embedded video playback if closing preview
    if (id === 'modal-preview') {
      const wrap = $('video-embed-wrap');
      if (wrap) wrap.innerHTML = '';
    }

    if (!this.stack.length && this.lastFocus && typeof this.lastFocus.focus === 'function') {
      this.lastFocus.focus();
      this.lastFocus = null;
    }
  },

  closeTop() {
    if (!this.stack.length) return false;
    const top = this.stack[this.stack.length - 1];
    this.close(top);
    return true;
  },

  init() {
    $$('[data-close-modal]').forEach(btn => {
      btn.addEventListener('click', () => this.close(btn.dataset.closeModal));
    });
    $$('.modal-overlay').forEach(overlay => {
      overlay.addEventListener('click', e => {
        if (e.target === overlay) this.close(overlay.id);
      });
    });
  }
};

// ── Confirm Modal Helper (replaces window.confirm) ─────
const ConfirmDialog = {
  _onConfirm: null,

  init() {
    $('confirm-modal-ok-btn')?.addEventListener('click', () => {
      const cb = this._onConfirm;
      this._onConfirm = null;
      ModalManager.close('modal-confirm');
      if (typeof cb === 'function') cb();
    });
  },

  open({ title = 'Confirm Action', message = 'Are you sure?', confirmLabel = 'Confirm', onConfirm }) {
    $('confirm-modal-title').textContent = title;
    $('confirm-modal-message').textContent = message;
    $('confirm-modal-ok-btn').textContent = confirmLabel;
    this._onConfirm = onConfirm;
    ModalManager.open('modal-confirm', $('confirm-modal-ok-btn'));
  }
};

// ── Navigation ─────────────────────────────────────────
const Nav = {
  init() {
    $$('.nav-item[data-panel]').forEach(item => {
      item.addEventListener('click', () => {
        const panel = item.dataset.panel;
        if (panel) this.go(panel);
      });
    });

    $('nav-help')?.addEventListener('click', () => ModalManager.open('modal-help'));
    $('footer-engine-status')?.addEventListener('click', () => this.go('settings'));
    $('goto-settings-btn')?.addEventListener('click', () => this.go('settings'));
    $('refine-search-btn')?.addEventListener('click', () => {
      this.go('search');
      $('base-query-input')?.focus();
    });
  },

  go(panel) {
    if (!panel || !$(`panel-${panel}`)) return;
    App.state.panel = panel;
    $$('.nav-item[data-panel]').forEach(i => {
      const active = i.dataset.panel === panel;
      i.classList.toggle('active', active);
      if (active) i.setAttribute('aria-current', 'page');
      else i.removeAttribute('aria-current');
    });
    $$('.panel').forEach(p => p.classList.toggle('active', p.id === `panel-${panel}`));

    if (panel === 'search') SettingsManager.updateReadinessUI();
    if (panel === 'results') ResultsManager.updateStats();
    if (panel === 'lists') ListsManager.render();
    if (panel === 'settings') SettingsManager.updateKeyStatuses();
  }
};

// ── Tag Inputs ─────────────────────────────────────────
const TagInputs = {
  ops: ['or', 'and', 'xand', 'xor', 'negative'],

  init() {
    this.ops.forEach(op => {
      const input = $(`tag-input-${op}`);
      if (!input) return;

      const commitRaw = (rawText) => {
        const parts = rawText.split(/[,\n\r]+/).map(s => s.trim()).filter(Boolean);
        let changed = false;
        parts.forEach(p => {
          if (this.addTag(op, p)) changed = true;
        });
        input.value = '';
        if (changed) QueryBuilder.updatePreview();
      };

      const handleAdd = () => {
        if (input.value.trim()) commitRaw(input.value);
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

      // Auto-commit uncommitted text on blur so terms are never lost
      input.addEventListener('blur', () => {
        if (input.value.trim()) handleAdd();
      });

      // Split pasted comma/newline lists into chips
      input.addEventListener('paste', e => {
        const text = (e.clipboardData || window.clipboardData)?.getData('text') || '';
        if (/[,\n\r]/.test(text)) {
          e.preventDefault();
          commitRaw(text);
        }
      });

      const wrapper = input.closest('.tag-input-wrapper');
      wrapper?.addEventListener('click', e => {
        if (!e.target.closest('.tag-add-btn') && !e.target.closest('.tag-remove')) {
          input.focus();
        }
      });

      wrapper?.querySelector('.tag-add-btn')?.addEventListener('click', e => {
        e.preventDefault();
        handleAdd();
        input.focus();
      });

      // Per-operator clear button
      document.querySelector(`[data-clear-op="${op}"]`)?.addEventListener('click', () => {
        App.state.terms[op] = [];
        this.renderTags(op);
        QueryBuilder.updatePreview();
      });
    });
  },

  commitAllPending() {
    let changed = false;
    this.ops.forEach(op => {
      const input = $(`tag-input-${op}`);
      if (input && input.value.trim()) {
        const parts = input.value.split(/[,\n\r]+/).map(s => s.trim()).filter(Boolean);
        parts.forEach(p => { if (this.addTag(op, p)) changed = true; });
        input.value = '';
      }
    });
    if (changed) QueryBuilder.updatePreview();
  },

  addTag(op, value) {
    const clean = value.trim();
    if (!clean) return false;
    const exists = App.state.terms[op].some(t => t.toLowerCase() === clean.toLowerCase());
    if (exists) return false;
    App.state.terms[op].push(clean);
    this.renderTags(op);
    return true;
  },

  removeTag(op, value) {
    App.state.terms[op] = App.state.terms[op].filter(t => t !== value);
    this.renderTags(op);
  },

  renderTags(op) {
    const input = $(`tag-input-${op}`);
    if (!input) return;
    const wrapper = input.parentElement;
    wrapper.querySelectorAll('.tag').forEach(t => t.remove());

    App.state.terms[op].forEach(val => {
      const tag = document.createElement('span');
      tag.className = `tag op-${op}`;
      tag.innerHTML = `<span>${escapeHtml(val)}</span><button type="button" class="tag-remove" aria-label="Remove ${escapeHtml(val)}" title="Remove">×</button>`;
      tag.querySelector('.tag-remove').addEventListener('click', () => {
        this.removeTag(op, val);
        QueryBuilder.updatePreview();
      });
      wrapper.insertBefore(tag, input);
    });

    const clearBtn = document.querySelector(`[data-clear-op="${op}"]`);
    if (clearBtn) clearBtn.hidden = App.state.terms[op].length === 0;
  },

  clearAll() {
    App.state.baseQuery = '';
    const baseInput = $('base-query-input');
    if (baseInput) baseInput.value = '';
    if ($('base-query-clear')) $('base-query-clear').hidden = true;

    App.state.dateRange = 'any';
    App.state.dateAfter = '';
    App.state.dateBefore = '';
    App.state.country = 'any';
    App.state.language = 'any';

    if ($('date-range-select')) $('date-range-select').value = 'any';
    if ($('custom-date-range')) $('custom-date-range').hidden = true;
    if ($('date-after')) $('date-after').value = '';
    if ($('date-before')) $('date-before').value = '';
    if ($('date-range-error')) $('date-range-error').hidden = true;
    if ($('country-select')) $('country-select').value = 'any';
    if ($('language-select')) $('language-select').value = 'any';
    if ($('add-non-english-btn')) $('add-non-english-btn').hidden = true;
    if ($('error-log-container')) $('error-log-container').hidden = true;

    this.ops.forEach(op => {
      App.state.terms[op] = [];
      const inp = $(`tag-input-${op}`);
      if (inp) inp.value = '';
      this.renderTags(op);
    });
    QueryBuilder.updatePreview();
    Toast.show('Search builder cleared.', 'info', 2200);
  }
};

// ── Query Builder & History ────────────────────────────
const QueryBuilder = {
  HISTORY_KEY: 'yt_search_history',
  PRESETS: {
    'ai-tools': {
      baseQuery: 'local AI coding assistant',
      terms: { or: ['LM Studio', 'Ollama'], and: ['workflow'], xand: [], xor: [], negative: ['sponsored', 'ad'] }
    },
    'tutorials': {
      baseQuery: 'python backend tutorial',
      terms: { or: [], and: [], xand: ['python'], xor: ['FastAPI', 'Django'], negative: ['shorts'] }
    },
    'reviews': {
      baseQuery: 'mirrorless camera review',
      terms: { or: ['Sony', 'Fujifilm'], and: ['4K'], xand: [], xor: [], negative: ['sponsored', 'unboxing'] }
    }
  },

  getDateClauses() {
    const clauses = [];
    const dateRange = App.state.dateRange;
    if (dateRange === 'any') return clauses;

    if (dateRange === 'custom') {
      if (App.state.dateAfter) clauses.push(`after:${App.state.dateAfter}`);
      if (App.state.dateBefore) clauses.push(`before:${App.state.dateBefore}`);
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
      clauses.push(`after:${yyyy}-${mm}-${dd}`);
    }
    return clauses;
  },

  validateDates() {
    const errEl = $('date-range-error');
    if (App.state.dateRange === 'custom' && App.state.dateAfter && App.state.dateBefore) {
      if (App.state.dateAfter > App.state.dateBefore) {
        if (errEl) {
          errEl.textContent = '"Uploaded After" date must be earlier than "Uploaded Before" date.';
          errEl.hidden = false;
        }
        return false;
      }
    }
    if (errEl) errEl.hidden = true;
    return true;
  },

  buildSegments(terms) {
    const segs = [];
    const base = App.state.baseQuery.trim();
    if (base) segs.push({ type: 'base', text: base });

    if (terms.and.length) {
      segs.push({ type: 'and', text: terms.and.map(t => `"${t}"`).join(' ') });
    }
    if (terms.xand.length) {
      segs.push({ type: 'xand', text: terms.xand.map(t => `"${t}"`).join(' ') });
    }
    if (terms.or.length) {
      const orStr = terms.or.length === 1 ? `"${terms.or[0]}"` : `(${terms.or.map(t => `"${t}"`).join(' OR ')})`;
      segs.push({ type: 'or', text: segs.length > 0 ? `OR ${orStr}` : orStr });
    }
    if (terms.xor.length) {
      const xorStr = terms.xor.length === 1 ? `"${terms.xor[0]}"` : `(${terms.xor.map(t => `"${t}"`).join(' OR ')})`;
      segs.push({ type: 'xor', text: segs.length > 0 ? `OR ${xorStr}` : xorStr });
    }
    if (terms.negative.length) {
      segs.push({
        type: 'neg',
        text: terms.negative.map(t => `-${t.includes(' ') ? `"${t}"` : t}`).join(' ')
      });
    }
    const dateClauses = this.getDateClauses();
    if (dateClauses.length && segs.length > 0) {
      segs.push({ type: 'date', text: dateClauses.join(' ') });
    }
    return segs;
  },

  build(terms, includeDates = true) {
    const segs = this.buildSegments(terms).filter(s => includeDates || s.type !== 'date');
    return segs.map(s => s.text).join(' ').trim();
  },

  filter(results, terms) {
    const match = (txt, t) => {
      const esc = t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(`(?:^|[^\\p{L}\\p{N}])${esc}(?:[^\\p{L}\\p{N}]|$)`, 'iu');
      return regex.test(txt);
    };

    return results.filter(r => {
      const txt = `${r.title} ${r.channel || ''} ${r.snippet || ''}`;
      // XAND: strict client-side AND (distinct from YouTube-side AND)
      if (terms.xand.length && !terms.xand.every(t => match(txt, t))) return false;
      // XOR: strict client-side exclusive OR (exactly 1 match)
      if (terms.xor.length) {
        const hits = terms.xor.filter(t => match(txt, t)).length;
        if (hits !== 1) return false;
      }
      // NOT: exclude matching results locally as well
      if (terms.negative.length && terms.negative.some(t => match(txt, t))) return false;
      return true;
    });
  },

  updatePreview() {
    this.validateDates();
    const segs = this.buildSegments(App.state.terms);
    const el = $('query-preview-text');
    const copyBtn = $('copy-query-btn');
    const metaEl = $('query-preview-meta');
    if (!el) return;

    if (segs.length) {
      el.innerHTML = segs
        .map(s => `<span class="q-tok-${s.type}">${escapeHtml(s.text)}</span>`)
        .join(' ');
      el.classList.remove('empty');
      if (copyBtn) copyBtn.disabled = false;
    } else {
      el.textContent = 'Add a base query or operator terms above to preview your search…';
      el.classList.add('empty');
      if (copyBtn) copyBtn.disabled = true;
    }

    if (metaEl) {
      const pills = [];
      if (App.state.terms.xand.length) {
        pills.push(`<span class="meta-pill purple">Local XAND: ${App.state.terms.xand.length}</span>`);
      }
      if (App.state.terms.xor.length) {
        pills.push(`<span class="meta-pill orange">Local XOR: ${App.state.terms.xor.length}</span>`);
      }
      if (App.state.country !== 'any') pills.push(`<span class="meta-pill">GL: ${App.state.country.toUpperCase()}</span>`);
      if (App.state.language !== 'any') pills.push(`<span class="meta-pill">HL: ${App.state.language}</span>`);
      metaEl.innerHTML = pills.join('');
    }
  },

  applyPreset(key) {
    const preset = this.PRESETS[key];
    if (!preset) return;
    this.loadSnapshot({
      baseQuery: preset.baseQuery,
      terms: preset.terms,
      dateRange: 'any',
      country: App.state.country,
      language: App.state.language
    });
    Toast.show('Loaded example query — tweak it or click Search YouTube.', 'info', 2800);
  },

  loadSnapshot(snap) {
    App.state.baseQuery = snap.baseQuery || '';
    const baseInput = $('base-query-input');
    if (baseInput) baseInput.value = App.state.baseQuery;
    if ($('base-query-clear')) $('base-query-clear').hidden = !App.state.baseQuery;

    TagInputs.ops.forEach(op => {
      App.state.terms[op] = Array.isArray(snap.terms?.[op]) ? [...snap.terms[op]] : [];
      TagInputs.renderTags(op);
    });

    if (snap.dateRange) {
      App.state.dateRange = snap.dateRange;
      if ($('date-range-select')) $('date-range-select').value = snap.dateRange;
      if ($('custom-date-range')) $('custom-date-range').hidden = snap.dateRange !== 'custom';
    }
    this.updatePreview();
  },

  loadHistory() {
    try {
      const raw = localStorage.getItem(this.HISTORY_KEY);
      App.state.history = raw ? JSON.parse(raw) : [];
    } catch {
      App.state.history = [];
    }
    this.renderHistory();
  },

  recordHistory(queryString) {
    const entry = {
      label: queryString,
      baseQuery: App.state.baseQuery,
      terms: JSON.parse(JSON.stringify(App.state.terms)),
      dateRange: App.state.dateRange,
      ts: Date.now()
    };
    App.state.history = [entry, ...App.state.history.filter(h => h.label !== queryString)].slice(0, 8);
    localStorage.setItem(this.HISTORY_KEY, JSON.stringify(App.state.history));
    this.renderHistory();
  },

  clearHistory() {
    App.state.history = [];
    localStorage.removeItem(this.HISTORY_KEY);
    this.renderHistory();
  },

  renderHistory() {
    const bar = $('recent-searches-bar');
    const list = $('recent-chips-list');
    if (!bar || !list) return;

    if (!App.state.history.length) {
      bar.hidden = true;
      return;
    }
    bar.hidden = false;
    list.innerHTML = '';
    App.state.history.forEach(item => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'quick-chip';
      btn.textContent = item.label;
      btn.title = `Restore query: ${item.label}`;
      btn.addEventListener('click', () => {
        this.loadSnapshot(item);
        Toast.show('Restored query from history.', 'info', 2000);
      });
      list.appendChild(btn);
    });
  }
};

// ── Loading Overlay (with timer & Cancel) ──────────────
const LoadingOverlay = {
  _timer: null,
  _startTs: 0,

  show(msg = 'Searching YouTube…') {
    const el = $('loading-overlay');
    if (!el) return;
    $('loading-text').textContent = msg;
    this._startTs = Date.now();
    $('loading-subtext').textContent = '0s elapsed';
    clearInterval(this._timer);
    this._timer = setInterval(() => {
      const sec = Math.floor((Date.now() - this._startTs) / 1000);
      $('loading-subtext').textContent = `${sec}s elapsed`;
    }, 500);
    el.classList.add('active');
    el.setAttribute('aria-hidden', 'false');
    $('cancel-search-btn')?.focus();
  },

  hide() {
    clearInterval(this._timer);
    const el = $('loading-overlay');
    if (!el) return;
    el.classList.remove('active');
    el.setAttribute('aria-hidden', 'true');
  }
};

// ── API Manager ────────────────────────────────────────
const APIManager = {
  async search() {
    TagInputs.commitAllPending();

    if (!QueryBuilder.validateDates()) {
      Toast.show('Please fix the custom date range before searching.', 'warn');
      return;
    }

    const terms = App.state.terms;
    const rawQuery = QueryBuilder.build(terms, true);
    if (!rawQuery) {
      Toast.show('Enter a base query or add at least one search term.', 'warn');
      $('base-query-input')?.focus();
      return;
    }

    SettingsManager.syncKeysFromInputs();

    const engine = App.state.apiEngine;
    const { serpApiKey, apifyToken, apifyActorId } = App.state.settings;

    if (engine === 'serpapi' && !serpApiKey) {
      Toast.show('SerpAPI key is not configured yet.', 'error', 4500, {
        label: 'Open Settings',
        onClick: () => Nav.go('settings')
      });
      return;
    }
    if (engine === 'apify' && !apifyToken) {
      Toast.show('Apify API token is not configured yet.', 'error', 4500, {
        label: 'Open Settings',
        onClick: () => Nav.go('settings')
      });
      return;
    }

    if ($('error-log-container')) $('error-log-container').hidden = true;

    const controller = new AbortController();
    App.state.activeAbortController = controller;
    const engineLabel = engine === 'serpapi' ? 'SerpAPI' : 'Apify';
    LoadingOverlay.show(`Searching YouTube via ${engineLabel}…`);

    try {
      const raw = await (engine === 'serpapi'
        ? this.searchSerpAPI(rawQuery, controller.signal)
        : this.searchApify(rawQuery, apifyToken, apifyActorId, controller.signal));

      const filtered = QueryBuilder.filter(raw, terms);
      const finalResults = filtered.slice(0, App.state.maxResults);

      finalResults.forEach((r, idx) => {
        r.kept = App.state.autoKeep ? true : null;
        r._order = idx;
      });

      App.state.results = finalResults;
      App.state.resultsFilter = 'all';
      App.state.resultsSearch = '';
      App.state.focusedResultIdx = -1;
      App.state.lastQuerySummary = rawQuery;
      App.state.lastSearchTerms = [
        ...App.state.baseQuery.trim().split(/\s+/).filter(Boolean),
        ...terms.and,
        ...terms.xand,
        ...terms.or,
        ...terms.xor
      ];

      QueryBuilder.recordHistory(rawQuery);
      LoadingOverlay.hide();
      App.state.activeAbortController = null;

      if ($('results-filter-input')) $('results-filter-input').value = '';
      if ($('results-query-subtitle')) {
        const dropped = raw.length - filtered.length;
        const filterNote = dropped > 0 ? ` · ${dropped} filtered locally` : '';
        $('results-query-subtitle').textContent = `Query: ${rawQuery} (${engineLabel}${filterNote})`;
      }

      ResultsManager.setFilterTab('all', false);
      Nav.go('results');
      ResultsManager.render();
      ResultsManager.updateBadge();
      Toast.show(`Found ${finalResults.length} video${finalResults.length !== 1 ? 's' : ''} via ${engineLabel}.`, 'success');
    } catch (err) {
      LoadingOverlay.hide();
      App.state.activeAbortController = null;

      if (err.name === 'AbortError') {
        Toast.show('Search cancelled.', 'info');
        return;
      }

      console.error(err);
      Toast.show(`Search failed: ${err.message}`, 'error', 5000);

      const logContainer = $('error-log-container');
      const logText = $('error-log-text');
      if (logContainer && logText) {
        logContainer.hidden = false;
        const ts = new Date().toISOString();
        let details = `[${ts}] ERROR: ${err.name} - ${err.message}\n`;
        if (err.cause) details += `\nCause Details:\n${JSON.stringify(err.cause, null, 2)}\n`;
        else if (err.stack) details += `\nStack:\n${err.stack}\n`;
        details += `\nEngine: ${engine}\nQuery: ${rawQuery}`;
        logText.value = details;
      }
    }
  },

  cancelActive() {
    if (App.state.activeAbortController) {
      App.state.activeAbortController.abort();
      App.state.activeAbortController = null;
    }
  },

  async fetchWithProxy(url, options = {}) {
    let directError;
    try {
      const res = await fetch(url, options);
      return res;
    } catch (err) {
      if (err.name === 'AbortError') throw err;
      directError = err;

      let proxyRes;
      try {
        const proxyUrl = `http://localhost:8042/proxy?url=${encodeURIComponent(url)}`;
        proxyRes = await fetch(proxyUrl, options);
      } catch (proxyErr) {
        if (proxyErr.name === 'AbortError') throw proxyErr;
        const finalErr = new Error(
          'Could not reach local proxy server (localhost:8042). Start it with: python server.py'
        );
        finalErr.cause = { direct: directError.message, proxy: proxyErr.message };
        throw finalErr;
      }

      if (proxyRes.status === 502) {
        const body = await proxyRes.json().catch(() => ({}));
        throw new Error(`Proxy could not reach the API: ${body.error || 'upstream unreachable'}`);
      }
      if (proxyRes.status === 500) {
        const body = await proxyRes.json().catch(() => ({}));
        throw new Error(`Proxy internal error: ${body.error || 'unknown'}`);
      }
      return proxyRes;
    }
  },

  async searchSerpAPI(query, signal) {
    const params = new URLSearchParams({
      engine: 'youtube',
      search_query: query,
      api_key: App.state.settings.serpApiKey
    });
    if (App.state.country !== 'any') params.append('gl', App.state.country);
    if (App.state.language !== 'any') params.append('hl', App.state.language);

    const url = `https://serpapi.com/search.json?${params}`;
    const res = await this.fetchWithProxy(url, { signal });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || `SerpAPI HTTP ${res.status}`);
    }
    const data = await res.json();
    const videos = data.video_results || [];
    return videos.map(v => {
      const link = v.link || '';
      return {
        id: extractVideoId(link) || Math.random().toString(36).slice(2),
        title: v.title || 'Untitled',
        url: link,
        thumbnail: v.thumbnail?.static || v.thumbnail?.rich || thumbFromUrl(link),
        channel: v.channel?.name || '',
        duration: v.length || '',
        views: v.views != null ? String(v.views) : '',
        likes: v.likes != null ? String(v.likes) : '',
        publishedDate: v.published_date || '',
        snippet: v.description || '',
        kept: App.state.autoKeep ? true : null
      };
    });
  },

  async searchApify(query, token, actorId, signal) {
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
      body: JSON.stringify(body),
      signal
    });
    if (!res.ok) {
      let errMsg = `Apify HTTP ${res.status}`;
      try {
        const errBody = await res.json();
        errMsg = errBody?.error?.message || errBody?.message || (typeof errBody === 'string' ? errBody : errMsg);
      } catch {}

      if (/monthly usage hard limit/i.test(errMsg) || res.status === 402) {
        throw new Error('Apify monthly usage limit reached. Switch to SerpAPI in Settings or upgrade your Apify plan.');
      }
      throw new Error(errMsg);
    }
    const data = await res.json();
    const items = Array.isArray(data) ? data : (data.items || []);
    return items.map(v => {
      const id = v.id || v.videoId || '';
      const link = v.url || (id ? `https://www.youtube.com/watch?v=${id}` : '');
      return {
        id: id || extractVideoId(link) || Math.random().toString(36).slice(2),
        title: v.title || 'Untitled',
        url: link,
        thumbnail: v.thumbnailUrl || v.thumbnail || thumbFromUrl(link),
        channel: v.channelName || v.author || '',
        duration: v.duration || '',
        views: v.viewCount != null ? String(v.viewCount) : '',
        likes: v.likes != null ? String(v.likes) : '',
        publishedDate: v.uploadDate || v.publishedAt || '',
        snippet: v.description || v.text || '',
        kept: App.state.autoKeep ? true : null
      };
    });
  }
};

// ── Export Manager (Plain URLs / Markdown / CSV / Download) ──
const ExportManager = {
  items: [],
  sourceName: 'youtube-results',
  format: 'urls',

  init() {
    $$('[data-export-format]').forEach(tab => {
      tab.addEventListener('click', () => {
        this.format = tab.dataset.exportFormat;
        $$('[data-export-format]').forEach(t => {
          const active = t === tab;
          t.classList.toggle('active', active);
          t.setAttribute('aria-selected', String(active));
        });
        this.renderOutput();
      });
    });

    $('url-output-textarea')?.addEventListener('click', e => e.target.select());
    $('copy-urls-final-btn')?.addEventListener('click', () => {
      copyToClipboard($('url-output-textarea').value);
    });
    $('download-urls-btn')?.addEventListener('click', () => this.download());
  },

  open(items, sourceLabel = 'kept results', fileBase = 'youtube-urls') {
    if (!items.length) {
      Toast.show('No items to export yet.', 'warn');
      return;
    }
    this.items = items;
    this.sourceName = fileBase.toLowerCase().replace(/[^a-z0-9-_]+/g, '-').replace(/^-|-$/g, '') || 'youtube-urls';
    $('url-count-label').textContent = `${items.length} item${items.length !== 1 ? 's' : ''} (${sourceLabel})`;
    this.renderOutput();
    ModalManager.open('modal-urls', $('copy-urls-final-btn'));
  },

  formatContent() {
    if (this.format === 'markdown') {
      return this.items.map(i => `- [${(i.title || i.url).replace(/[\[\]]/g, '')}](${i.url})`).join('\n');
    }
    if (this.format === 'csv') {
      const esc = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const header = 'Title,Channel,Views,Published,URL';
      const rows = this.items.map(i =>
        [i.title || '', i.channel || '', i.views || '', i.publishedDate || '', i.url || ''].map(esc).join(',')
      );
      return [header, ...rows].join('\n');
    }
    return this.items.map(i => i.url).join('\n');
  },

  renderOutput() {
    $('url-output-textarea').value = this.formatContent();
  },

  download() {
    const ext = this.format === 'csv' ? 'csv' : this.format === 'markdown' ? 'md' : 'txt';
    const mime = this.format === 'csv' ? 'text/csv;charset=utf-8' : 'text/plain;charset=utf-8';
    const blob = new Blob([this.formatContent()], { type: mime });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${this.sourceName}.${ext}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(a.href);
    Toast.show(`Downloaded ${this.sourceName}.${ext}`, 'success');
  }
};

// ── Video Preview Modal ────────────────────────────────
const VideoPreview = {
  currentResultId: null,

  init() {
    $('preview-keep-btn')?.addEventListener('click', () => {
      if (this.currentResultId) {
        ResultsManager.setKept(this.currentResultId, true);
        ModalManager.close('modal-preview');
      }
    });
    $('preview-dismiss-btn')?.addEventListener('click', () => {
      if (this.currentResultId) {
        ResultsManager.setKept(this.currentResultId, false, true);
        ModalManager.close('modal-preview');
      }
    });
  },

  open(result) {
    const videoId = extractVideoId(result.url) || (result.id?.length === 11 ? result.id : '');
    if (!videoId) {
      window.open(result.url, '_blank', 'noopener,noreferrer');
      return;
    }
    this.currentResultId = result.id;
    $('preview-modal-title').textContent = result.title || 'Video Preview';
    $('preview-open-yt-btn').href = result.url;
    $('video-embed-wrap').innerHTML = `<iframe
      src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(videoId)}?autoplay=1&rel=0"
      title="${escapeHtml(result.title || 'YouTube video preview')}"
      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
      allowfullscreen></iframe>`;

    const metaBits = [
      result.channel ? `Channel: ${result.channel}` : '',
      result.views ? `${formatNumber(result.views)} views` : '',
      result.publishedDate ? result.publishedDate : ''
    ].filter(Boolean);
    $('preview-meta-bar').textContent = metaBits.join('  ·  ');

    ModalManager.open('modal-preview');
  }
};

// ── Results Manager ────────────────────────────────────
const ResultsManager = {
  init() {
    $$('#results-status-tabs .seg-tab').forEach(tab => {
      tab.addEventListener('click', () => this.setFilterTab(tab.dataset.filter, true));
    });

    $('results-filter-input')?.addEventListener('input', e => {
      App.state.resultsSearch = e.target.value.trim().toLowerCase();
      App.state.focusedResultIdx = -1;
      this.render();
    });

    $('results-sort-select')?.addEventListener('change', e => {
      App.state.resultsSort = e.target.value;
      this.render();
    });

    $$('.view-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        App.state.resultsView = btn.dataset.view;
        $$('.view-btn').forEach(b => {
          const active = b === btn;
          b.classList.toggle('active', active);
          b.setAttribute('aria-pressed', String(active));
        });
        const grid = $('results-grid');
        grid.classList.toggle('results-grid-view', App.state.resultsView === 'grid');
        grid.classList.toggle('results-list-view', App.state.resultsView === 'list');
      });
    });

    $('keep-all-btn')?.addEventListener('click', () => this.keepVisible());
    $('dismiss-all-btn')?.addEventListener('click', () => this.dismissVisible());
    $('copy-urls-btn')?.addEventListener('click', () => {
      ExportManager.open(this.getKeptResults(), 'kept results', App.state.baseQuery || 'youtube-kept');
    });
    $('save-to-list-btn')?.addEventListener('click', () => ListsManager.openSaveModal());
  },

  setFilterTab(filter, shouldRender = true) {
    App.state.resultsFilter = filter;
    App.state.focusedResultIdx = -1;
    $$('#results-status-tabs .seg-tab').forEach(t => {
      const active = t.dataset.filter === filter;
      t.classList.toggle('active', active);
      t.setAttribute('aria-selected', String(active));
    });
    if (shouldRender) this.render();
  },

  getVisibleResults() {
    let list = [...App.state.results];
    const f = App.state.resultsFilter;
    if (f === 'kept') list = list.filter(r => r.kept === true);
    else if (f === 'pending') list = list.filter(r => r.kept === null);
    else if (f === 'dismissed') list = list.filter(r => r.kept === false);

    const q = App.state.resultsSearch;
    if (q) {
      list = list.filter(r =>
        `${r.title} ${r.channel} ${r.snippet}`.toLowerCase().includes(q)
      );
    }

    const sort = App.state.resultsSort;
    if (sort === 'views-desc') {
      list.sort((a, b) => parseNumericStat(b.views) - parseNumericStat(a.views));
    } else if (sort === 'likes-desc') {
      list.sort((a, b) => parseNumericStat(b.likes) - parseNumericStat(a.likes));
    } else if (sort === 'title-asc') {
      list.sort((a, b) => (a.title || '').localeCompare(b.title || ''));
    } else {
      list.sort((a, b) => (a._order ?? 0) - (b._order ?? 0));
    }
    return list;
  },

  render() {
    const grid = $('results-grid');
    if (!grid) return;
    grid.innerHTML = '';

    this.updateStats();

    if (!App.state.results.length) {
      grid.innerHTML = `<div class="empty-state">
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg>
        <h3>No search results yet</h3>
        <p>Build a boolean query in the Search tab to start curating YouTube videos.</p>
        <button type="button" class="btn btn-primary" id="empty-go-search-btn">Go to Search Builder</button>
      </div>`;
      $('empty-go-search-btn')?.addEventListener('click', () => Nav.go('search'));
      return;
    }

    const visible = this.getVisibleResults();
    if (!visible.length) {
      grid.innerHTML = `<div class="empty-state">
        <svg viewBox="0 0 24 24" aria-hidden="true"><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/></svg>
        <h3>No matching videos in this view</h3>
        <p>Try switching status tabs or clearing your quick filter.</p>
        <button type="button" class="btn btn-ghost" id="empty-reset-filter-btn">Show All Results</button>
      </div>`;
      $('empty-reset-filter-btn')?.addEventListener('click', () => {
        App.state.resultsSearch = '';
        if ($('results-filter-input')) $('results-filter-input').value = '';
        this.setFilterTab('all', true);
      });
      return;
    }

    const frag = document.createDocumentFragment();
    visible.forEach((r, idx) => frag.appendChild(this.buildCard(r, idx)));
    grid.appendChild(frag);
  },

  buildCard(result, idx) {
    const card = document.createElement('article');
    card.className = `result-card${result.kept === true ? ' kept' : result.kept === false ? ' dismissed' : ''}${idx === App.state.focusedResultIdx ? ' keyboard-focused' : ''}`;
    card.dataset.id = result.id;

    const stats = [
      result.views ? `<span class="result-stat"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>${escapeHtml(formatNumber(result.views))} views</span>` : '',
      result.likes ? `<span class="result-stat" title="Likes"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 9V5a3 3 0 0 0-3-3l-4 9v11h11.28a2 2 0 0 0 2-1.7l1.38-9a2 2 0 0 0-2-2.3zM7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3"/></svg>${escapeHtml(formatNumber(result.likes))}</span>` : '',
      result.publishedDate ? `<span class="result-stat"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>${escapeHtml(result.publishedDate)}</span>` : ''
    ].filter(Boolean).join('');

    const isKept = result.kept === true;
    const isDismissed = result.kept === false;

    card.innerHTML = `
      <button type="button" class="result-thumb" title="Preview video inline" aria-label="Preview ${escapeHtml(result.title)}">
        <img src="${escapeHtml(result.thumbnail)}" alt="" loading="lazy" onerror="this.src='data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 192 108%22><rect width=%22192%22 height=%22108%22 fill=%22%231c2036%22/><text x=%2296%22 y=%2258%22 text-anchor=%22middle%22 fill=%22%238f99b8%22 font-size=%2213%22 font-family=%22sans-serif%22>No preview</text></svg>'">
        <span class="thumb-play-badge" aria-hidden="true"><span class="thumb-play-circle"><svg viewBox="0 0 24 24"><polygon points="6 4 20 12 6 20 6 4"/></svg></span></span>
        ${result.duration ? `<span class="result-duration">${escapeHtml(result.duration)}</span>` : ''}
      </button>
      <div class="result-info">
        <div class="result-title-row">
          <a href="${escapeHtml(result.url)}" target="_blank" rel="noopener noreferrer" class="result-title" title="${escapeHtml(result.title)}">${highlightText(result.title, App.state.lastSearchTerms)}</a>
        </div>
        <div class="result-meta">
          ${result.channel ? `<span class="result-channel"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>${escapeHtml(result.channel)}</span>` : ''}
          ${stats}
        </div>
        ${result.snippet ? `<div class="result-snippet">${highlightText(result.snippet, App.state.lastSearchTerms)}</div>` : ''}
        <div class="result-url">${escapeHtml(result.url)}</div>
      </div>
      <div class="result-actions">
        <button type="button" class="btn btn-green btn-keep${isKept ? ' active-state' : ''}" aria-pressed="${isKept}" title="${isKept ? 'Click to unmark as kept' : 'Keep this video'}">
          <svg viewBox="0 0 24 24" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>${isKept ? 'Kept' : 'Keep'}
        </button>
        <button type="button" class="btn btn-rose btn-dismiss" aria-pressed="${isDismissed}" title="${isDismissed ? 'Restore video' : 'Dismiss this video'}">
          <svg viewBox="0 0 24 24" aria-hidden="true">${isDismissed ? '<polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 102.13-9.36L1 10"/>' : '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>'}</svg>${isDismissed ? 'Restore' : 'Dismiss'}
        </button>
        <div class="result-action-row">
          <button type="button" class="btn-icon btn-copy-one" title="Copy video URL" aria-label="Copy video URL">
            <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"/></svg>
          </button>
          <a href="${escapeHtml(result.url)}" target="_blank" rel="noopener noreferrer" class="btn-icon" title="Open on YouTube" aria-label="Open on YouTube">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 13v6a2 2 0 01-2 2H5a2 2 0 01-2-2V8a2 2 0 012-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>
          </a>
        </div>
      </div>`;

    card.querySelector('.result-thumb').addEventListener('click', () => VideoPreview.open(result));
    card.querySelector('.btn-keep').addEventListener('click', () => {
      this.setKept(result.id, result.kept === true ? null : true);
    });
    card.querySelector('.btn-dismiss').addEventListener('click', () => {
      if (result.kept === false) this.setKept(result.id, null);
      else this.setKept(result.id, false, true);
    });
    card.querySelector('.btn-copy-one').addEventListener('click', () => copyToClipboard(result.url));
    return card;
  },

  setKept(id, kept, offerUndo = false) {
    const result = App.state.results.find(r => r.id === id);
    if (!result) return;
    const prev = result.kept;
    result.kept = kept;
    this.render();
    this.updateBadge();

    if (offerUndo && kept === false) {
      Toast.show('Video dismissed.', 'info', 4500, {
        label: 'Undo',
        onClick: () => {
          result.kept = prev;
          this.render();
          this.updateBadge();
        }
      });
    }
  },

  keepVisible() {
    const visible = this.getVisibleResults();
    visible.forEach(r => { r.kept = true; });
    this.render();
    this.updateBadge();
    Toast.show(`Marked ${visible.length} video${visible.length !== 1 ? 's' : ''} as kept.`, 'success');
  },

  dismissVisible() {
    const visible = this.getVisibleResults();
    const prevStates = visible.map(r => [r, r.kept]);
    visible.forEach(r => { r.kept = false; });
    this.render();
    this.updateBadge();
    Toast.show(`Dismissed ${visible.length} video${visible.length !== 1 ? 's' : ''}.`, 'info', 5000, {
      label: 'Undo',
      onClick: () => {
        prevStates.forEach(([r, st]) => { r.kept = st; });
        this.render();
        this.updateBadge();
      }
    });
  },

  updateStats() {
    const total = App.state.results.length;
    const kept = App.state.results.filter(r => r.kept === true).length;
    const pending = App.state.results.filter(r => r.kept === null).length;
    const dismissed = App.state.results.filter(r => r.kept === false).length;

    if ($('count-all')) $('count-all').textContent = total;
    if ($('count-kept')) $('count-kept').textContent = kept;
    if ($('count-pending')) $('count-pending').textContent = pending;
    if ($('count-dismissed')) $('count-dismissed').textContent = dismissed;

    const el = $('results-stats');
    if (el) {
      el.innerHTML = total
        ? `<strong>${total}</strong> total · <strong>${kept}</strong> kept · <strong>${pending}</strong> pending · <strong>${dismissed}</strong> dismissed`
        : 'Run a search to see results.';
    }

    if ($('keep-all-btn')) $('keep-all-btn').disabled = total === 0;
    if ($('dismiss-all-btn')) $('dismiss-all-btn').disabled = total === 0;
    if ($('copy-urls-btn')) $('copy-urls-btn').disabled = kept === 0;
    if ($('save-to-list-btn')) $('save-to-list-btn').disabled = kept === 0;
    if ($('export-kept-count')) $('export-kept-count').textContent = kept ? `(${kept})` : '';
  },

  updateBadge() {
    const kept = App.state.results.filter(r => r.kept === true).length;
    const badge = $('nav-badge-results');
    if (!badge) return;
    if (kept > 0) {
      badge.textContent = kept;
      badge.classList.add('visible');
    } else {
      badge.classList.remove('visible');
    }
  },

  getKeptResults() {
    return App.state.results.filter(r => r.kept === true);
  },

  handleKeyboard(key) {
    const visible = this.getVisibleResults();
    if (!visible.length) return;

    if (key === 'j') {
      App.state.focusedResultIdx = Math.min(visible.length - 1, App.state.focusedResultIdx + 1);
      this.syncFocusHighlight();
    } else if (key === 'k') {
      App.state.focusedResultIdx = Math.max(0, App.state.focusedResultIdx - 1);
      this.syncFocusHighlight();
    } else if (App.state.focusedResultIdx >= 0 && App.state.focusedResultIdx < visible.length) {
      const target = visible[App.state.focusedResultIdx];
      if (key === 'a') this.setKept(target.id, true);
      else if (key === 'x' || key === 'd') this.setKept(target.id, false, true);
      else if (key === 'p') VideoPreview.open(target);
      else if (key === 'o') window.open(target.url, '_blank', 'noopener,noreferrer');
    }
  },

  syncFocusHighlight() {
    const cards = $$('#results-grid .result-card');
    cards.forEach((c, i) => c.classList.toggle('keyboard-focused', i === App.state.focusedResultIdx));
    const focused = cards[App.state.focusedResultIdx];
    focused?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
};

// ── Lists Manager ──────────────────────────────────────
const ListsManager = {
  STORAGE_KEY: 'yt_search_lists',

  init() {
    $('lists-search-input')?.addEventListener('input', e => {
      App.state.listsFilter = e.target.value.trim().toLowerCase();
      this.render();
    });

    $('create-list-btn')?.addEventListener('click', () => {
      $('create-list-name-input').value = '';
      $('create-list-urls-input').value = '';
      ModalManager.open('modal-create-list', $('create-list-name-input'));
    });

    const submitCreate = () => {
      const name = $('create-list-name-input').value.trim();
      if (!name) {
        Toast.show('Please enter a list name.', 'warn');
        $('create-list-name-input').focus();
        return;
      }
      if (!this.createList(name)) return;

      const rawUrls = $('create-list-urls-input').value
        .split(/[\n\r]+/)
        .map(s => s.trim())
        .filter(s => /^https?:\/\//i.test(s));

      if (rawUrls.length) {
        this.addItems(name, rawUrls.map(url => ({
          url,
          title: url,
          thumbnail: thumbFromUrl(url),
          channel: ''
        })));
      }
      App.state.openLists.add(name);
      ModalManager.close('modal-create-list');
      this.render();
      Toast.show(`List "${name}" created${rawUrls.length ? ` with ${rawUrls.length} URL${rawUrls.length !== 1 ? 's' : ''}` : ''}.`, 'success');
    };

    $('create-list-confirm-btn')?.addEventListener('click', submitCreate);
    $('create-list-name-input')?.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); submitCreate(); }
    });

    // Save-to-List modal controls
    $('save-list-select')?.addEventListener('change', e => {
      const isNew = e.target.value === '';
      $('new-list-name-row').style.display = isNew ? 'flex' : 'none';
      if (isNew) $('new-list-name-input')?.focus();
    });

    const submitSave = () => {
      let listName = $('save-list-select').value;
      if (!listName) {
        listName = $('new-list-name-input').value.trim();
        if (!listName) {
          Toast.show('Enter a name for the new list.', 'warn');
          $('new-list-name-input').focus();
          return;
        }
        if (!this.createList(listName)) return;
      }
      const kept = ResultsManager.getKeptResults();
      const added = this.addItems(listName, kept);
      App.state.lastSavedList = listName;
      App.state.openLists.add(listName);
      ModalManager.close('modal-save-list');
      const dupes = kept.length - added;
      Toast.show(
        `Saved ${added} new video${added !== 1 ? 's' : ''} to "${listName}"${dupes > 0 ? ` (${dupes} already in list)` : ''}.`,
        'success'
      );
    };

    $('save-list-confirm-btn')?.addEventListener('click', submitSave);
    $('new-list-name-input')?.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); submitSave(); }
    });
  },

  load() {
    try {
      const raw = localStorage.getItem(this.STORAGE_KEY);
      App.state.lists = raw ? JSON.parse(raw) : {};
    } catch {
      App.state.lists = {};
    }
    this.updateBadge();
  },

  save() {
    localStorage.setItem(this.STORAGE_KEY, JSON.stringify(App.state.lists));
    this.updateBadge();
  },

  updateBadge() {
    const count = Object.keys(App.state.lists).length;
    const badge = $('nav-badge-lists');
    if (!badge) return;
    if (count > 0) {
      badge.textContent = count;
      badge.classList.add('visible');
    } else {
      badge.classList.remove('visible');
    }
  },

  createList(name) {
    const clean = name.trim();
    if (!clean) return false;
    if (App.state.lists[clean]) {
      Toast.show('A list with that name already exists.', 'warn');
      return false;
    }
    App.state.lists[clean] = [];
    this.save();
    return true;
  },

  addItems(listName, items) {
    if (!App.state.lists[listName]) App.state.lists[listName] = [];
    const existUrls = new Set(App.state.lists[listName].map(i => i.url));
    const newItems = items.filter(i => i.url && !existUrls.has(i.url));
    App.state.lists[listName].push(...newItems.map(i => ({
      url: i.url,
      title: i.title || i.url,
      thumbnail: i.thumbnail || thumbFromUrl(i.url),
      channel: i.channel || '',
      views: i.views || '',
      publishedDate: i.publishedDate || ''
    })));
    this.save();
    return newItems.length;
  },

  deleteItem(listName, url) {
    const list = App.state.lists[listName];
    if (!list) return;
    const idx = list.findIndex(i => i.url === url);
    if (idx === -1) return;
    const [removed] = list.splice(idx, 1);
    this.save();
    this.render();

    Toast.show('Removed video from list.', 'info', 4800, {
      label: 'Undo',
      onClick: () => {
        if (!App.state.lists[listName]) App.state.lists[listName] = [];
        App.state.lists[listName].splice(idx, 0, removed);
        this.save();
        this.render();
      }
    });
  },

  renameList(oldName, newName) {
    const clean = newName.trim();
    if (!clean || oldName === clean) return false;
    if (App.state.lists[clean]) {
      Toast.show('A list with that name already exists.', 'warn');
      return false;
    }
    App.state.lists[clean] = App.state.lists[oldName];
    delete App.state.lists[oldName];
    if (App.state.openLists.has(oldName)) {
      App.state.openLists.delete(oldName);
      App.state.openLists.add(clean);
    }
    this.save();
    return true;
  },

  deleteList(name) {
    const count = (App.state.lists[name] || []).length;
    ConfirmDialog.open({
      title: 'Delete Saved List',
      message: `Delete "${name}" (${count} saved video${count !== 1 ? 's' : ''})? This cannot be undone.`,
      confirmLabel: 'Delete List',
      onConfirm: () => {
        delete App.state.lists[name];
        App.state.openLists.delete(name);
        this.save();
        this.render();
        Toast.show(`List "${name}" deleted.`, 'info');
      }
    });
  },

  render() {
    const container = $('lists-container');
    const filterBar = $('lists-filter-bar');
    const pillsEl = $('lists-meta-pills');
    if (!container) return;

    const allNames = Object.keys(App.state.lists);
    const totalVideos = allNames.reduce((sum, n) => sum + (App.state.lists[n]?.length || 0), 0);

    if (filterBar) filterBar.hidden = allNames.length === 0;
    if (pillsEl) {
      pillsEl.innerHTML = `<span class="meta-pill">${allNames.length} list${allNames.length !== 1 ? 's' : ''}</span>
        <span class="meta-pill">${totalVideos} total video${totalVideos !== 1 ? 's' : ''}</span>`;
    }

    if (!allNames.length) {
      container.innerHTML = `<div class="empty-state">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 21l-7-5-7 5V5a2 2 0 012-2h10a2 2 0 012 2z"/></svg>
        <h3>No saved lists yet</h3>
        <p>Keep videos from Search Results and save them into organized collections, or create a new list right now.</p>
        <button type="button" class="btn btn-primary" id="empty-create-list-btn">Create First List</button>
      </div>`;
      $('empty-create-list-btn')?.addEventListener('click', () => $('create-list-btn')?.click());
      return;
    }

    const q = App.state.listsFilter;
    const filteredNames = q
      ? allNames.filter(name =>
          name.toLowerCase().includes(q) ||
          (App.state.lists[name] || []).some(i => `${i.title} ${i.url} ${i.channel}`.toLowerCase().includes(q))
        )
      : allNames;

    if (!filteredNames.length) {
      container.innerHTML = `<div class="empty-state">
        <h3>No lists match "${escapeHtml(q)}"</h3>
        <p>Try a different search keyword.</p>
      </div>`;
      return;
    }

    container.innerHTML = '';
    filteredNames.forEach(name => container.appendChild(this.buildAccordion(name, q)));
  },

  buildAccordion(name, filterText = '') {
    const allItems = App.state.lists[name] || [];
    const items = filterText && !name.toLowerCase().includes(filterText)
      ? allItems.filter(i => `${i.title} ${i.url} ${i.channel}`.toLowerCase().includes(filterText))
      : allItems;
    const isOpen = App.state.openLists.has(name) || !!filterText;

    const div = document.createElement('div');
    div.className = `list-accordion${isOpen ? ' open' : ''}`;
    div.innerHTML = `
      <div class="list-accordion-header">
        <button type="button" class="list-accordion-toggle" aria-expanded="${isOpen}">
          <svg class="list-accordion-icon" viewBox="0 0 24 24" aria-hidden="true"><polyline points="9 18 15 12 9 6"/></svg>
          <span class="list-name-text">${escapeHtml(name)}</span>
          <span class="list-count">${allItems.length} item${allItems.length !== 1 ? 's' : ''}</span>
        </button>
        <div class="list-header-actions">
          <button type="button" class="btn-icon btn-quick-copy" title="Copy all URLs" aria-label="Copy all URLs from ${escapeHtml(name)}" ${allItems.length ? '' : 'disabled'}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"/></svg>
          </button>
          <button type="button" class="btn-icon btn-rename" title="Rename list" aria-label="Rename ${escapeHtml(name)}">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
          </button>
          <button type="button" class="btn-icon danger btn-delete-list" title="Delete list" aria-label="Delete ${escapeHtml(name)}">
            <svg viewBox="0 0 24 24" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a1 1 0 011-1h4a1 1 0 011 1v2"/></svg>
          </button>
        </div>
      </div>
      <div class="list-accordion-body">
        <div class="list-body-toolbar">
          <button type="button" class="btn btn-blue btn-sm btn-export-list" ${allItems.length ? '' : 'disabled'}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>
            Export / Download
          </button>
        </div>
        <div class="list-items">
          ${items.length ? items.map(item => this.buildListItem(item)).join('') : '<div class="list-empty">No items in this list yet.</div>'}
        </div>
      </div>`;

    const toggleBtn = div.querySelector('.list-accordion-toggle');
    toggleBtn.addEventListener('click', () => {
      const nowOpen = div.classList.toggle('open');
      toggleBtn.setAttribute('aria-expanded', String(nowOpen));
      if (nowOpen) App.state.openLists.add(name);
      else App.state.openLists.delete(name);
    });

    div.querySelector('.btn-quick-copy').addEventListener('click', () => {
      copyToClipboard(allItems.map(i => i.url).join('\n'));
    });

    div.querySelector('.btn-rename').addEventListener('click', () => {
      const nameSpan = div.querySelector('.list-name-text');
      const input = document.createElement('input');
      input.type = 'text';
      input.className = 'inline-edit-input';
      input.value = name;
      input.setAttribute('aria-label', 'New list name');
      nameSpan.replaceWith(input);
      input.focus();
      input.select();

      let done = false;
      const finish = (commit) => {
        if (done) return;
        done = true;
        const newName = input.value.trim();
        if (commit && newName && newName !== name && this.renameList(name, newName)) {
          Toast.show(`Renamed to "${newName}".`, 'success');
          this.render();
        } else {
          input.replaceWith(nameSpan);
        }
      };
      input.addEventListener('click', e => e.stopPropagation());
      input.addEventListener('blur', () => finish(true));
      input.addEventListener('keydown', e => {
        if (e.key === 'Enter') { e.preventDefault(); finish(true); }
        if (e.key === 'Escape') { e.preventDefault(); finish(false); }
      });
    });

    div.querySelector('.btn-delete-list').addEventListener('click', () => this.deleteList(name));
    div.querySelector('.btn-export-list').addEventListener('click', () => {
      ExportManager.open(allItems, `list "${name}"`, name);
    });

    div.querySelectorAll('.btn-delete-item').forEach(btn => {
      btn.addEventListener('click', () => this.deleteItem(name, btn.dataset.url));
    });

    return div;
  },

  buildListItem(item) {
    return `<div class="list-item">
      <div class="list-item-thumb">
        <img src="${escapeHtml(item.thumbnail || thumbFromUrl(item.url) || '')}" alt="" loading="lazy" onerror="this.style.display='none'">
      </div>
      <div class="list-item-info">
        <div class="list-item-title" title="${escapeHtml(item.title)}">${escapeHtml(item.title || item.url)}</div>
        <div class="list-item-url">${escapeHtml(item.url)}</div>
      </div>
      <a href="${escapeHtml(item.url)}" target="_blank" rel="noopener noreferrer" class="btn-icon" title="Open on YouTube" aria-label="Open on YouTube">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 13v6a2 2 0 01-2 2H5a2 2 0 01-2-2V8a2 2 0 012-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>
      </a>
      <button type="button" class="btn-icon danger btn-delete-item" data-url="${escapeHtml(item.url)}" title="Remove from list" aria-label="Remove video from list">
        <svg viewBox="0 0 24 24" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
      </button>
    </div>`;
  },

  openSaveModal() {
    const kept = ResultsManager.getKeptResults();
    if (!kept.length) {
      Toast.show('No kept results to save. Mark some videos as Kept first.', 'warn');
      return;
    }
    const sel = $('save-list-select');
    const names = Object.keys(App.state.lists);
    sel.innerHTML = `<option value="">— Create new list —</option>` +
      names.map(n => `<option value="${escapeHtml(n)}">${escapeHtml(n)} (${App.state.lists[n].length})</option>`).join('');

    // Pre-select last saved list if it still exists; otherwise show New List input immediately!
    if (App.state.lastSavedList && App.state.lists[App.state.lastSavedList]) {
      sel.value = App.state.lastSavedList;
    } else if (names.length === 1) {
      sel.value = names[0];
    } else {
      sel.value = '';
    }

    const creatingNew = sel.value === '';
    $('new-list-name-row').style.display = creatingNew ? 'flex' : 'none';
    $('new-list-name-input').value = '';
    $('save-items-count').textContent = `${kept.length} kept result${kept.length !== 1 ? 's' : ''}`;
    ModalManager.open('modal-save-list', creatingNew ? $('new-list-name-input') : sel);
  }
};

// ── Settings Manager ───────────────────────────────────
const SettingsManager = {
  STORAGE_KEYS_KEY: 'yt_keys',
  STORAGE_PLAIN_KEY: 'yt_plain_settings',
  STORAGE_PREFS_KEY: 'yt_user_prefs',

  async init() {
    // Load default search preferences
    try {
      const prefs = JSON.parse(localStorage.getItem(this.STORAGE_PREFS_KEY) || '{}');
      if (prefs.defaultEngine) App.state.prefs.defaultEngine = prefs.defaultEngine;
      if (prefs.defaultMaxResults) App.state.prefs.defaultMaxResults = prefs.defaultMaxResults;
      if (typeof prefs.defaultAutoKeep === 'boolean') App.state.prefs.defaultAutoKeep = prefs.defaultAutoKeep;
    } catch {}

    App.state.apiEngine = App.state.prefs.defaultEngine;
    App.state.maxResults = App.state.prefs.defaultMaxResults;
    App.state.autoKeep = App.state.prefs.defaultAutoKeep;

    // Load plain settings
    try {
      const plain = JSON.parse(localStorage.getItem(this.STORAGE_PLAIN_KEY) || '{}');
      App.state.settings.apifyActorId = plain.apifyActorId || 'streamers/youtube-scraper';
      if (App.state.settings.apifyActorId === 'apify/youtube-scraper') {
        App.state.settings.apifyActorId = 'streamers/youtube-scraper';
        plain.apifyActorId = 'streamers/youtube-scraper';
        localStorage.setItem(this.STORAGE_PLAIN_KEY, JSON.stringify(plain));
      }
    } catch {}

    // Load keys from localStorage
    try {
      const saved = JSON.parse(localStorage.getItem(this.STORAGE_KEYS_KEY) || '{}');
      if (saved.serpApiKey) App.state.settings.serpApiKey = saved.serpApiKey;
      if (saved.apifyToken) App.state.settings.apifyToken = saved.apifyToken;
    } catch {}

    // Check local server .env config
    try {
      const res = await fetch('/api/config');
      if (res.ok) {
        App.state.serverOnline = true;
        const cfg = await res.json();
        if (cfg.serpApiKey && !App.state.settings.serpApiKey) App.state.settings.serpApiKey = cfg.serpApiKey;
        if (cfg.apifyToken && !App.state.settings.apifyToken) App.state.settings.apifyToken = cfg.apifyToken;
        if (cfg.apifyActorId) App.state.settings.apifyActorId = cfg.apifyActorId;
      }
    } catch {
      App.state.serverOnline = false;
    }

    this.renderServerStatus();
    this.populateFields();
    this.updateKeyStatuses();
  },

  renderServerStatus() {
    const banner = $('server-sync-banner');
    const title = $('server-sync-title');
    const desc = $('server-sync-desc');
    if (!banner || !title || !desc) return;

    if (App.state.serverOnline) {
      banner.className = 'callout callout-success';
      title.textContent = 'Local proxy & .env sync connected';
      desc.textContent = 'Running on localhost:8042 — API keys automatically sync with your local .env file.';
    } else {
      banner.className = 'callout callout-info';
      title.textContent = 'Browser-only mode';
      desc.textContent = 'Keys are saved in local browser storage. Run "python server.py" to enable the CORS proxy and .env sync.';
    }
  },

  populateFields() {
    if ($('serpapi-key-input')) $('serpapi-key-input').value = App.state.settings.serpApiKey || '';
    if ($('apify-token-input')) $('apify-token-input').value = App.state.settings.apifyToken || '';
    if ($('actor-id-input')) $('actor-id-input').value = App.state.settings.apifyActorId || 'streamers/youtube-scraper';

    if ($('pref-default-engine')) $('pref-default-engine').value = App.state.prefs.defaultEngine;
    if ($('pref-default-max')) $('pref-default-max').value = App.state.prefs.defaultMaxResults;
    if ($('pref-default-autokeep')) $('pref-default-autokeep').checked = App.state.prefs.defaultAutoKeep;
    if ($('pref-autokeep-label')) $('pref-autokeep-label').textContent = App.state.prefs.defaultAutoKeep ? 'On' : 'Off';

    // Sync Search panel controls with prefs on startup
    if ($('api-engine-select')) $('api-engine-select').value = App.state.apiEngine;
    if ($('max-results-input')) $('max-results-input').value = App.state.maxResults;
    if ($('auto-keep-checkbox')) $('auto-keep-checkbox').checked = App.state.autoKeep;
    if ($('auto-keep-label')) $('auto-keep-label').textContent = App.state.autoKeep ? 'On' : 'Off';
  },

  syncKeysFromInputs() {
    const serp = $('serpapi-key-input');
    const apify = $('apify-token-input');
    const actor = $('actor-id-input');
    if (serp) App.state.settings.serpApiKey = serp.value.trim();
    if (apify) App.state.settings.apifyToken = apify.value.trim();
    if (actor) App.state.settings.apifyActorId = actor.value.trim() || 'streamers/youtube-scraper';

    if ($('pref-default-engine')) App.state.prefs.defaultEngine = $('pref-default-engine').value;
    if ($('pref-default-max')) App.state.prefs.defaultMaxResults = Math.max(1, Math.min(100, parseInt($('pref-default-max').value, 10) || 20));
    if ($('pref-default-autokeep')) App.state.prefs.defaultAutoKeep = $('pref-default-autokeep').checked;

    this.updateKeyStatuses();
  },

  async save(options = {}) {
    const silent = !!options.silent;
    this.syncKeysFromInputs();
    const { serpApiKey, apifyToken, apifyActorId } = App.state.settings;

    try {
      localStorage.setItem(this.STORAGE_KEYS_KEY, JSON.stringify({ serpApiKey, apifyToken }));
      localStorage.setItem(this.STORAGE_PLAIN_KEY, JSON.stringify({ apifyActorId }));
      localStorage.setItem(this.STORAGE_PREFS_KEY, JSON.stringify(App.state.prefs));

      if (App.state.serverOnline) {
        try {
          await fetch('/api/config', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ serpApiKey, apifyToken, apifyActorId })
          });
        } catch {}
      }

      this.updateKeyStatuses();
      if (!silent) Toast.show('Settings saved locally.', 'success');
      return true;
    } catch (err) {
      if (!silent) Toast.show('Failed to save settings: ' + err.message, 'error');
      return false;
    }
  },

  updateKeyStatuses() {
    const hasSerp = !!App.state.settings.serpApiKey;
    const hasApify = !!App.state.settings.apifyToken;

    const sStatus = $('serpapi-key-status');
    if (sStatus) {
      sStatus.textContent = hasSerp ? '✓ Configured' : 'Not set';
      sStatus.className = `key-status ${hasSerp ? 'set' : 'unset'}`;
    }
    const aStatus = $('apify-token-status');
    if (aStatus) {
      aStatus.textContent = hasApify ? '✓ Configured' : 'Not set';
      aStatus.className = `key-status ${hasApify ? 'set' : 'unset'}`;
    }

    this.updateReadinessUI();
  },

  updateReadinessUI() {
    const engine = App.state.apiEngine;
    const hasSerp = !!App.state.settings.serpApiKey;
    const hasApify = !!App.state.settings.apifyToken;
    const activeReady = engine === 'serpapi' ? hasSerp : hasApify;

    // Sidebar status pill
    const dot = $('footer-status-dot');
    const text = $('footer-status-text');
    if (dot && text) {
      if (activeReady) {
        dot.className = 'status-dot ready';
        text.textContent = engine === 'serpapi' ? 'SerpAPI Ready' : 'Apify Ready';
      } else if (hasSerp || hasApify) {
        dot.className = 'status-dot unset';
        text.textContent = `${engine === 'serpapi' ? 'SerpAPI' : 'Apify'} key missing`;
      } else {
        dot.className = 'status-dot unset';
        text.textContent = 'Add API Key';
      }
    }

    // Inline warning callout on Search panel
    const warn = $('api-key-warning');
    if (warn) {
      warn.hidden = activeReady;
      if (!activeReady) {
        const providerName = engine === 'serpapi' ? 'SerpAPI' : 'Apify';
        const altName = engine === 'serpapi' ? 'Apify' : 'SerpAPI';
        const altReady = engine === 'serpapi' ? hasApify : hasSerp;
        $('api-key-warning-title').textContent = `${providerName} key not configured`;
        $('api-key-warning-msg').textContent = altReady
          ? `Add a ${providerName} key in Settings, or switch API Engine below to ${altName} (already configured).`
          : `Add your ${providerName} key in Settings to run live YouTube searches.`;
      }
    }
  },

  async testConnection(engine) {
    const resultEl = $(`${engine}-test-result`);
    const btn = $(`${engine}-test-btn`);
    if (!resultEl) return;

    resultEl.className = 'test-result loading';
    resultEl.textContent = 'Testing connection…';
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Testing…';
    }

    const restoreBtn = () => {
      if (btn) {
        btn.disabled = false;
        btn.textContent = 'Test Connection';
      }
    };

    if (engine === 'serpapi') {
      const key = $('serpapi-key-input').value.trim();
      if (!key) {
        resultEl.textContent = '✗ Enter a SerpAPI key first.';
        resultEl.className = 'test-result error';
        restoreBtn();
        return;
      }
      try {
        const res = await APIManager.fetchWithProxy(`https://serpapi.com/account.json?api_key=${encodeURIComponent(key)}`);
        const data = await res.json();
        if (data.account_email) {
          App.state.settings.serpApiKey = key;
          await this.save({ silent: true });
          resultEl.textContent = `✓ Connected as ${data.account_email} (${data.searches_left ?? '?'} searches left) — saved.`;
          resultEl.className = 'test-result success';
        } else {
          resultEl.textContent = `✗ Invalid key: ${data.error || 'authentication failed'}`;
          resultEl.className = 'test-result error';
        }
      } catch (e) {
        resultEl.textContent = `✗ Connection failed: ${e.message}`;
        resultEl.className = 'test-result error';
      } finally {
        restoreBtn();
      }
    } else {
      const tok = $('apify-token-input').value.trim();
      if (!tok) {
        resultEl.textContent = '✗ Enter an Apify token first.';
        resultEl.className = 'test-result error';
        restoreBtn();
        return;
      }
      try {
        const res = await APIManager.fetchWithProxy(`https://api.apify.com/v2/users/me?token=${encodeURIComponent(tok)}`);
        const data = await res.json();
        if (data.data?.username) {
          App.state.settings.apifyToken = tok;
          await this.save({ silent: true });
          resultEl.textContent = `✓ Connected as Apify user "${data.data.username}" — saved.`;
          resultEl.className = 'test-result success';
        } else {
          resultEl.textContent = '✗ Invalid Apify token.';
          resultEl.className = 'test-result error';
        }
      } catch (e) {
        resultEl.textContent = `✗ Connection failed: ${e.message}`;
        resultEl.className = 'test-result error';
      } finally {
        restoreBtn();
      }
    }
  }
};

// ── Clipboard ──────────────────────────────────────────
async function copyToClipboard(text) {
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    Toast.show('Copied to clipboard!', 'success', 2400);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
    Toast.show('Copied to clipboard!', 'success', 2400);
  }
}

// ── Password Eye Toggle ────────────────────────────────
function setupEyeToggle(inputId, btnId, labelName) {
  const input = $(inputId);
  const btn = $(btnId);
  if (!input || !btn) return;
  btn.addEventListener('click', () => {
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    btn.setAttribute('aria-pressed', String(show));
    btn.setAttribute('aria-label', `${show ? 'Hide' : 'Show'} ${labelName}`);
    btn.querySelector('svg').innerHTML = show
      ? `<path d="M17.94 17.94A10.07 10.07 0 0112 20c-7 0-11-8-11-8a18.45 18.45 0 015.06-5.94M9.9 4.24A9.12 9.12 0 0112 4c7 0 11 8 11 8a18.5 18.5 0 01-2.16 3.19m-6.72-1.07a3 3 0 11-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/>`
      : `<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>`;
  });
}

// ── Initialization ─────────────────────────────────────
document.addEventListener('DOMContentLoaded', async () => {
  ThemeManager.init();
  ModalManager.init();
  ConfirmDialog.init();
  Nav.init();
  TagInputs.init();
  ExportManager.init();
  VideoPreview.init();
  ResultsManager.init();
  ListsManager.init();

  // Base query input & Enter-to-search
  const baseInput = $('base-query-input');
  const baseClear = $('base-query-clear');
  if (baseInput) {
    baseInput.addEventListener('input', e => {
      App.state.baseQuery = e.target.value;
      if (baseClear) baseClear.hidden = !App.state.baseQuery;
      QueryBuilder.updatePreview();
    });
    baseInput.addEventListener('keydown', e => {
      if (e.key === 'Enter') {
        e.preventDefault();
        APIManager.search();
      }
    });
  }
  baseClear?.addEventListener('click', () => {
    App.state.baseQuery = '';
    if (baseInput) {
      baseInput.value = '';
      baseInput.focus();
    }
    baseClear.hidden = true;
    QueryBuilder.updatePreview();
  });

  // Starter presets & recent history
  $$('[data-preset]').forEach(btn => {
    btn.addEventListener('click', () => QueryBuilder.applyPreset(btn.dataset.preset));
  });
  $('clear-history-btn')?.addEventListener('click', () => QueryBuilder.clearHistory());
  $('clear-all-btn')?.addEventListener('click', () => TagInputs.clearAll());
  $('copy-query-btn')?.addEventListener('click', () => {
    const q = QueryBuilder.build(App.state.terms, true);
    if (q) copyToClipboard(q);
  });

  // Date range options (live preview sync!)
  const drs = $('date-range-select');
  const cdr = $('custom-date-range');
  drs?.addEventListener('change', () => {
    App.state.dateRange = drs.value;
    if (cdr) cdr.hidden = drs.value !== 'custom';
    QueryBuilder.updatePreview();
  });
  $('date-after')?.addEventListener('change', e => {
    App.state.dateAfter = e.target.value;
    QueryBuilder.updatePreview();
  });
  $('date-before')?.addEventListener('change', e => {
    App.state.dateBefore = e.target.value;
    QueryBuilder.updatePreview();
  });

  // Auto-keep toggle
  $('auto-keep-checkbox')?.addEventListener('change', e => {
    App.state.autoKeep = e.target.checked;
    if ($('auto-keep-label')) $('auto-keep-label').textContent = e.target.checked ? 'On' : 'Off';
  });
  $('pref-default-autokeep')?.addEventListener('change', e => {
    if ($('pref-autokeep-label')) $('pref-autokeep-label').textContent = e.target.checked ? 'On' : 'Off';
  });

  // Engine / max results / country / language
  $('api-engine-select')?.addEventListener('change', e => {
    App.state.apiEngine = e.target.value;
    SettingsManager.updateReadinessUI();
  });
  $('max-results-input')?.addEventListener('change', e => {
    App.state.maxResults = Math.max(1, Math.min(100, parseInt(e.target.value, 10) || 20));
    e.target.value = App.state.maxResults;
  });
  $('country-select')?.addEventListener('change', e => {
    App.state.country = e.target.value;
    QueryBuilder.updatePreview();
  });
  $('language-select')?.addEventListener('change', e => {
    App.state.language = e.target.value;
    // Show explicit opt-in helper instead of silently polluting NOT tags
    const helper = $('add-non-english-btn');
    if (helper) helper.hidden = e.target.value !== 'en';
    QueryBuilder.updatePreview();
  });
  $('add-non-english-btn')?.addEventListener('click', () => {
    const terms = ['español', 'espanhol', 'português', 'guía', 'tutorial español'];
    let added = 0;
    terms.forEach(w => { if (TagInputs.addTag('negative', w)) added++; });
    if (added) {
      QueryBuilder.updatePreview();
      Toast.show(`Added ${added} non-English exclusion terms to NOT.`, 'info');
    } else {
      Toast.show('Non-English exclusion terms are already added.', 'info');
    }
  });

  // Search & Cancel & Error Log
  $('search-btn')?.addEventListener('click', () => APIManager.search());
  $('cancel-search-btn')?.addEventListener('click', () => APIManager.cancelActive());
  $('copy-error-btn')?.addEventListener('click', () => copyToClipboard($('error-log-text')?.value || ''));
  $('dismiss-error-btn')?.addEventListener('click', () => {
    if ($('error-log-container')) $('error-log-container').hidden = true;
  });

  // Settings actions & eye toggles
  setupEyeToggle('serpapi-key-input', 'serpapi-eye-btn', 'SerpAPI key');
  setupEyeToggle('apify-token-input', 'apify-eye-btn', 'Apify token');

  $('settings-save-btn')?.addEventListener('click', () => SettingsManager.save());
  $('settings-reset-btn')?.addEventListener('click', () => {
    ConfirmDialog.open({
      title: 'Clear API Keys',
      message: 'Remove your saved SerpAPI key and Apify token from browser storage and local .env?',
      confirmLabel: 'Clear Keys',
      onConfirm: async () => {
        localStorage.removeItem(SettingsManager.STORAGE_KEYS_KEY);
        App.state.settings.serpApiKey = '';
        App.state.settings.apifyToken = '';
        if ($('serpapi-key-input')) $('serpapi-key-input').value = '';
        if ($('apify-token-input')) $('apify-token-input').value = '';
        SettingsManager.updateKeyStatuses();
        if (App.state.serverOnline) {
          try {
            await fetch('/api/config', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                serpApiKey: '',
                apifyToken: '',
                apifyActorId: App.state.settings.apifyActorId
              })
            });
          } catch {}
        }
        Toast.show('API keys cleared.', 'info');
      }
    });
  });

  $('serpapi-test-btn')?.addEventListener('click', () => SettingsManager.testConnection('serpapi'));
  $('apify-test-btn')?.addEventListener('click', () => SettingsManager.testConnection('apify'));
  $('actor-id-input')?.addEventListener('change', e => {
    App.state.settings.apifyActorId = e.target.value.trim() || 'streamers/youtube-scraper';
  });

  // Global keyboard shortcuts
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      if (ModalManager.closeTop()) return;
      if (App.state.activeAbortController) APIManager.cancelActive();
      return;
    }

    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && App.state.panel === 'search' && !ModalManager.stack.length) {
      e.preventDefault();
      APIManager.search();
      return;
    }

    if (ModalManager.stack.length || isEditableElement(document.activeElement)) return;

    if (e.key === '?') {
      e.preventDefault();
      ModalManager.open('modal-help');
    } else if (e.key === '1') {
      Nav.go('search');
    } else if (e.key === '2') {
      Nav.go('results');
    } else if (e.key === '3') {
      Nav.go('lists');
    } else if (e.key === '4') {
      Nav.go('settings');
    } else if (App.state.panel === 'results') {
      const lower = e.key.toLowerCase();
      if (['j', 'k', 'a', 'x', 'd', 'p', 'o'].includes(lower)) {
        e.preventDefault();
        ResultsManager.handleKeyboard(lower);
      }
    }
  });

  // Load persisted data
  ListsManager.load();
  QueryBuilder.loadHistory();
  await SettingsManager.init();
  QueryBuilder.updatePreview();
  ResultsManager.render();
});
