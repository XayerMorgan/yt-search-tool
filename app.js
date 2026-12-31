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
    autoKeep: false,
    lastQuerySummary: '',
    lastSearchTerms: [],
    hasSearched: false,
    keyNeedsAttention: false,
    lastError: null,
    lastRuleBreakdown: null,
    results: [],
    resultsFilter: 'all', // all | kept | pending | dismissed
    unseenOnly: false,
    resultsDuration: 'any', // any | no-shorts | short | medium | long
    resultsSearch: '',
    resultsSort: 'relevance',
    resultsView: 'grid', // list | grid
    focusedResultIdx: -1,
    selected: new Set(),
    lastClickedIdx: -1,
    activeTrayList: '',
    trayExportFormat: 'urls',
    lists: {},
    openLists: new Set(),
    listsFilter: '',
    lastSavedList: '',
    history: [],
    savedPresets: [],
    seenByQuery: {},
    settings: {
      serpConfigured: false,
      apifyConfigured: false,
      apifyActorId: 'streamers/youtube-scraper',
      lmStudioUrl: 'http://127.0.0.1:1234'
    },
    prefs: {
      defaultEngine: 'serpapi',
      defaultMaxResults: 20,
      defaultAutoKeep: false
    },
    serverOnline: false,
    activeAbortController: null
  }
};

function getAppToken() {
  return document.querySelector('meta[name="app-token"]')?.content || '';
}

async function apiFetch(url, options = {}) {
  const method = (options.method || 'GET').toUpperCase();
  const headers = new Headers(options.headers || {});
  if (method === 'POST' || method === 'PUT') {
    const token = getAppToken();
    if (token) headers.set('X-App-Token', token);
  }
  return fetch(url, { ...options, method, headers });
}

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

function parseDurationSeconds(val) {
  if (val == null || val === '') return -1;
  if (typeof val === 'number' && Number.isFinite(val)) return Math.max(0, Math.round(val));
  const s = String(val).trim();
  if (!s || /^live$/i.test(s)) return -1;
  if (/^shorts?$/i.test(s)) return 30;
  const parts = s.split(':').map(p => Number(p.trim()));
  if (parts.length < 2 || parts.length > 3 || parts.some(n => !Number.isFinite(n) || n < 0)) return -1;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0] * 3600 + parts[1] * 60 + parts[2];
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

function buildYoutubePlaylistUrl(items, maxVideos = 50) {
  const ids = [];
  const seen = new Set();
  for (const item of (items || [])) {
    const id = extractVideoId(item?.url || '') || (typeof item?.id === 'string' && /^[a-zA-Z0-9_-]{11}$/.test(item.id) ? item.id : '');
    if (id && !seen.has(id)) {
      seen.add(id);
      ids.push(id);
      if (ids.length >= maxVideos) break;
    }
  }
  if (!ids.length) return { url: '', count: 0, truncated: false };
  const totalUnique = new Set(
    (items || []).map(i => extractVideoId(i?.url || '') || (typeof i?.id === 'string' && /^[a-zA-Z0-9_-]{11}$/.test(i.id) ? i.id : '')).filter(Boolean)
  ).size;
  return {
    url: `https://www.youtube.com/watch_videos?video_ids=${ids.join(',')}`,
    count: ids.length,
    truncated: totalUnique > maxVideos
  };
}

function openYoutubePlaylist(items, label = 'collection') {
  const pl = buildYoutubePlaylistUrl(items, 50);
  if (!pl.url) {
    Toast.show(`No playable YouTube video IDs in ${label}.`, 'warn');
    return false;
  }
  window.open(pl.url, '_blank', 'noopener,noreferrer');
  Toast.show(
    pl.truncated
      ? `Opened instant YouTube playlist (first ${pl.count} videos — YouTube anonymous playlist limit).`
      : `Opened ${pl.count} video${pl.count !== 1 ? 's' : ''} as an instant YouTube playlist.`,
    'success'
  );
  return true;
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
    const regex = new RegExp(`(^|[^\\p{L}\\p{N}])(${pattern})(?=[^\\p{L}\\p{N}]|$)`, 'giu');
    return safe.replace(regex, '$1<mark class="hl">$2</mark>');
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
    const paramTheme = new URLSearchParams(window.location.search).get('theme');
    const saved = localStorage.getItem(this.STORAGE_KEY);
    const theme = (paramTheme === 'light' || paramTheme === 'dark')
      ? paramTheme
      : (saved === 'light' || saved === 'dark' ? saved : 'dark');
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

    document.addEventListener('keydown', e => {
      if (e.key !== 'Tab' || !this.stack.length) return;
      const modal = $(this.stack[this.stack.length - 1]);
      if (!modal) return;
      const focusables = [...modal.querySelectorAll(
        'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      )].filter(el => el.offsetParent !== null);
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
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
    const mainEl = $('main-content');
    if (mainEl) mainEl.classList.toggle('desk-active', panel === 'search' || panel === 'results');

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
    this.renderComposerChips();
  },

  renderComposerChips() {
    const container = $('composer-rule-chips');
    if (!container) return;
    container.innerHTML = '';
    const labels = { and: 'MUST', or: 'ANY', negative: 'NOT', xand: 'XAND', xor: 'XOR' };
    ['and', 'or', 'negative', 'xand', 'xor'].forEach(op => {
      const terms = App.state.terms[op] || [];
      if (!terms.length) return;
      const chip = document.createElement('div');
      chip.className = `rule-chip role-${op}`;
      chip.innerHTML = `<span class="rule-role">${labels[op]}</span><span>${escapeHtml(terms.join(' / '))}</span><button type="button" class="rule-chip-x" aria-label="Clear ${labels[op]} terms">×</button>`;
      chip.addEventListener('click', e => {
        if (e.target.closest('.rule-chip-x')) return;
        const pop = $('rule-popover');
        if (pop) {
          pop.hidden = false;
          $('composer-add-rule-btn')?.setAttribute('aria-expanded', 'true');
          $(`tag-input-${op}`)?.focus();
        }
      });
      chip.querySelector('.rule-chip-x').addEventListener('click', e => {
        e.stopPropagation();
        App.state.terms[op] = [];
        this.renderTags(op);
        QueryBuilder.updatePreview();
      });
      container.appendChild(chip);
    });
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
    QueryBuilder.syncDateChips();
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

  _readsTimer: null,

  syncDateChips() {
    const val = App.state.dateRange || 'any';
    $$('[data-date-btn]').forEach(b => {
      const active = b.dataset.dateBtn === val;
      b.classList.toggle('active', active);
      b.setAttribute('aria-pressed', String(active));
    });
  },

  getDateBounds() {
    const dateRange = App.state.dateRange;
    if (dateRange === 'any') return { after: null, before: null, label: '' };
    if (dateRange === 'custom') {
      const after = App.state.dateAfter ? new Date(App.state.dateAfter + 'T00:00:00') : null;
      const before = App.state.dateBefore ? new Date(App.state.dateBefore + 'T23:59:59') : null;
      const parts = [];
      if (App.state.dateAfter) parts.push(`after ${App.state.dateAfter}`);
      if (App.state.dateBefore) parts.push(`before ${App.state.dateBefore}`);
      return { after, before, label: parts.join(' and ') };
    }
    const d = new Date();
    const labels = {
      '24h': 'last 24 hours',
      '3d': 'last 3 days',
      '1w': 'past week',
      '1m': 'past month',
      '3m': 'past 3 months',
      '6m': 'past 6 months',
      '1y': 'past year'
    };
    if (dateRange === '24h') d.setDate(d.getDate() - 1);
    else if (dateRange === '3d') d.setDate(d.getDate() - 3);
    else if (dateRange === '1w') d.setDate(d.getDate() - 7);
    else if (dateRange === '1m') d.setMonth(d.getMonth() - 1);
    else if (dateRange === '3m') d.setMonth(d.getMonth() - 3);
    else if (dateRange === '6m') d.setMonth(d.getMonth() - 6);
    else if (dateRange === '1y') d.setFullYear(d.getFullYear() - 1);
    return { after: d, before: null, label: labels[dateRange] || '' };
  },

  parsePublishedDate(str) {
    if (!str) return null;
    const s = String(str).trim();
    if (!s) return null;
    const rel = s.match(/(\d+)\s+(second|minute|hour|day|week|month|year)s?\s+ago/i);
    if (rel) {
      const n = parseInt(rel[1], 10);
      const unit = rel[2].toLowerCase();
      const d = new Date();
      if (unit === 'second') d.setSeconds(d.getSeconds() - n);
      else if (unit === 'minute') d.setMinutes(d.getMinutes() - n);
      else if (unit === 'hour') d.setHours(d.getHours() - n);
      else if (unit === 'day') d.setDate(d.getDate() - n);
      else if (unit === 'week') d.setDate(d.getDate() - n * 7);
      else if (unit === 'month') d.setMonth(d.getMonth() - n);
      else if (unit === 'year') d.setFullYear(d.getFullYear() - n);
      return d;
    }
    const parsed = new Date(s);
    return isNaN(parsed.getTime()) ? null : parsed;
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
    if (terms.or.length) {
      const orStr = terms.or.length === 1
        ? `"${terms.or[0]}"`
        : `(${terms.or.map(t => `"${t}"`).join(' OR ')})`;
      segs.push({ type: 'or', text: orStr });
    }
    if (terms.xor.length) {
      const xorStr = terms.xor.length === 1
        ? `"${terms.xor[0]}"`
        : `(${terms.xor.map(t => `"${t}"`).join(' OR ')})`;
      segs.push({ type: 'xor', text: xorStr });
    }
    if (terms.negative.length) {
      segs.push({
        type: 'neg',
        text: terms.negative.map(t => `-${t.includes(' ') ? `"${t}"` : t}`).join(' ')
      });
    }
    return segs;
  },

  build(terms) {
    return this.buildSegments(terms).map(s => s.text).join(' ').trim();
  },

  describe(terms) {
    const base = App.state.baseQuery.trim();
    const parts = [];
    if (base) {
      parts.push(`Videos about <b>${escapeHtml(base)}</b>`);
    } else if (terms.and.length || terms.or.length || terms.xand.length || terms.xor.length || terms.negative.length) {
      parts.push('Videos');
    } else {
      return '';
    }

    const must = [...terms.and, ...terms.xand];
    if (must.length) {
      parts.push(`that mention ${must.map(t => `<b class="m">${escapeHtml(t)}</b>`).join(' and ')}`);
    }
    if (terms.or.length) {
      parts.push(`with ${terms.or.map(t => `<b class="a">${escapeHtml(t)}</b>`).join(' or ')}`);
    }
    if (terms.xor.length) {
      parts.push(`matching exactly one of ${terms.xor.map(t => `<b class="x">${escapeHtml(t)}</b>`).join(' / ')}`);
    }
    if (terms.negative.length) {
      parts.push(`without ${terms.negative.map(t => `<b class="n">${escapeHtml(t)}</b>`).join(' or ')}`);
    }
    const { label } = this.getDateBounds();
    if (label) {
      parts.push(`uploaded in the <b>${escapeHtml(label)}</b> (checked locally)`);
    }
    return parts.join(', ').replace(', that mention', ' that mention') + '.';
  },

  filter(results, terms) {
    const compile = list => (list || []).map(t => {
      const esc = t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp(`(?:^|[^\\p{L}\\p{N}])${esc}(?:[^\\p{L}\\p{N}]|$)`, 'iu');
    });
    const xandRx = compile(terms.xand);
    const xorRx = compile(terms.xor);
    const negRx = compile(terms.negative);

    const { after, before } = this.getDateBounds();
    const droppedBy = { xand: 0, xor: 0, negative: 0, date: 0 };
    let dateUnknownCount = 0;

    const items = results.filter(r => {
      const txt = `${r.title} ${r.channel || ''} ${r.snippet || ''}`;
      if (xandRx.length && !xandRx.every(rx => rx.test(txt))) {
        droppedBy.xand++;
        return false;
      }
      if (xorRx.length) {
        let hits = 0;
        for (let i = 0; i < xorRx.length; i++) {
          if (xorRx[i].test(txt)) {
            hits++;
            if (hits > 1) break;
          }
        }
        if (hits !== 1) {
          droppedBy.xor++;
          return false;
        }
      }
      if (negRx.length && negRx.some(rx => rx.test(txt))) {
        droppedBy.negative++;
        return false;
      }
      if (after || before) {
        const dt = this.parsePublishedDate(r.publishedDate);
        if (!dt) {
          dateUnknownCount++;
        } else {
          if (after && dt < after) {
            droppedBy.date++;
            return false;
          }
          if (before && dt > before) {
            droppedBy.date++;
            return false;
          }
        }
      }
      return true;
    });

    return { items, totalRaw: results.length, droppedBy, dateUnknownCount };
  },

  updatePreview() {
    this.validateDates();
    const segs = this.buildSegments(App.state.terms);
    const el = $('query-preview-text');
    const readsEl = $('query-reads');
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

    const readsRow = $('reads-row');
    if (readsEl) {
      const readsHtml = this.describe(App.state.terms);
      clearTimeout(this._readsTimer);
      if (!readsHtml) {
        readsEl.innerHTML = '';
        readsEl.hidden = true;
        if (readsRow) readsRow.hidden = true;
      } else {
        this._readsTimer = setTimeout(() => {
          readsEl.innerHTML = readsHtml;
          readsEl.hidden = false;
          if (readsRow) readsRow.hidden = false;
        }, 120);
      }
    }

    if (metaEl) {
      const pills = [];
      if (App.state.terms.xand.length) {
        pills.push(`<span class="meta-pill purple">Local XAND: ${App.state.terms.xand.length}</span>`);
      }
      if (App.state.terms.xor.length) {
        pills.push(`<span class="meta-pill orange">Local XOR: ${App.state.terms.xor.length}</span>`);
      }
      if (App.state.dateRange !== 'any') {
        pills.push(`<span class="meta-pill">Local Date</span>`);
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
      dateAfter: '',
      dateBefore: '',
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
      this.syncDateChips();
      if ($('custom-date-range')) $('custom-date-range').hidden = snap.dateRange !== 'custom';
    }
    if (typeof snap.dateAfter === 'string') {
      App.state.dateAfter = snap.dateAfter;
      if ($('date-after')) $('date-after').value = snap.dateAfter;
    }
    if (typeof snap.dateBefore === 'string') {
      App.state.dateBefore = snap.dateBefore;
      if ($('date-before')) $('date-before').value = snap.dateBefore;
    }
    if (snap.country) {
      App.state.country = snap.country;
      if ($('country-select')) $('country-select').value = snap.country;
    }
    if (snap.language) {
      App.state.language = snap.language;
      if ($('language-select')) $('language-select').value = snap.language;
    }
    if (snap.maxResults) {
      App.state.maxResults = snap.maxResults;
      if ($('max-results-input')) $('max-results-input').value = snap.maxResults;
    }
    if (snap.engine) {
      App.state.apiEngine = snap.engine;
      if ($('api-engine-select')) $('api-engine-select').value = snap.engine;
      SettingsManager.updateReadinessUI();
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

  recordHistory(queryString, resultsSnapshot = null) {
    const entry = {
      label: queryString,
      baseQuery: App.state.baseQuery,
      terms: JSON.parse(JSON.stringify(App.state.terms)),
      dateRange: App.state.dateRange,
      dateAfter: App.state.dateAfter,
      dateBefore: App.state.dateBefore,
      country: App.state.country,
      language: App.state.language,
      maxResults: App.state.maxResults,
      engine: App.state.apiEngine,
      results: Array.isArray(resultsSnapshot) ? resultsSnapshot.slice(0, 50) : null,
      ts: Date.now()
    };
    App.state.history = [entry, ...App.state.history.filter(h => h.label !== queryString)].slice(0, 8);
    // Keep stored result snapshots only on the 5 most recent entries
    App.state.history.forEach((h, idx) => {
      if (idx >= 5) delete h.results;
    });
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

    const withResults = App.state.history.find(h => Array.isArray(h.results) && h.results.length > 0);
    if (withResults) {
      const prevBtn = document.createElement('button');
      prevBtn.type = 'button';
      prevBtn.className = 'quick-chip';
      prevBtn.textContent = `Previous results (${withResults.results.length})`;
      prevBtn.title = `Restore saved results for: ${withResults.label}`;
      prevBtn.addEventListener('click', () => {
        this.loadSnapshot(withResults);
        App.state.results = JSON.parse(JSON.stringify(withResults.results));
        App.state.hasSearched = true;
        App.state.lastQuerySummary = withResults.label;
        ResultsManager.setFilterTab('all', false);
        Nav.go('results');
        ResultsManager.render();
        ResultsManager.updateBadge();
        Toast.show('Restored previous results.', 'info', 2200);
      });
      list.appendChild(prevBtn);
    }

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

// ── Watchlist Seen Tracker ("New Since Last Run") ──────
const SeenTracker = {
  STORAGE_KEY: 'yt_seen_by_query',
  MAX_QUERIES: 150,
  MAX_IDS_PER_QUERY: 300,

  normalizeKey(queryStr) {
    return String(queryStr || '').trim().toLowerCase().replace(/\s+/g, ' ');
  },

  async load() {
    let localObj = {};
    try {
      const raw = localStorage.getItem(this.STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) localObj = parsed;
    } catch {}
    try {
      const res = await apiFetch('/api/seen');
      if (res.ok) {
        const serverObj = await res.json();
        if (serverObj && typeof serverObj === 'object' && !Array.isArray(serverObj) && Object.keys(serverObj).length > 0) {
          App.state.seenByQuery = serverObj;
          localStorage.setItem(this.STORAGE_KEY, JSON.stringify(serverObj));
          return;
        }
      }
    } catch {}
    App.state.seenByQuery = localObj;
  },

  annotateAndRecord(queryStr, results) {
    const key = this.normalizeKey(queryStr);
    if (!key || !Array.isArray(results)) return { isRepeat: false, unseenCount: 0 };
    const prevList = App.state.seenByQuery[key];
    const isRepeat = Array.isArray(prevList) && prevList.length > 0;
    const prevSet = new Set(isRepeat ? prevList : []);

    let unseenCount = 0;
    const merged = [...prevSet];
    for (const r of results) {
      const vid = extractVideoId(r.url) || r.id || '';
      if (!vid) {
        r._isUnseen = false;
        continue;
      }
      if (isRepeat && !prevSet.has(vid)) {
        r._isUnseen = true;
        unseenCount++;
      } else {
        r._isUnseen = false;
      }
      if (!prevSet.has(vid)) {
        prevSet.add(vid);
        merged.push(vid);
      }
    }

    App.state.seenByQuery[key] = merged.slice(-this.MAX_IDS_PER_QUERY);
    const keys = Object.keys(App.state.seenByQuery);
    if (keys.length > this.MAX_QUERIES) {
      delete App.state.seenByQuery[keys[0]];
    }
    this.persist();
    return { isRepeat, unseenCount };
  },

  persist() {
    try {
      localStorage.setItem(this.STORAGE_KEY, JSON.stringify(App.state.seenByQuery));
    } catch {}
    apiFetch('/api/seen', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(App.state.seenByQuery)
    }).catch(() => {});
  }
};

// ── Saved Query Presets Manager (Vertical Leap) ────────
const PresetsManager = {
  STORAGE_KEY: 'yt_saved_presets',
  _saveInFlight: false,
  _saveQueued: false,

  init() {
    $('save-preset-btn')?.addEventListener('click', () => {
      TagInputs.commitAllPending();
      const rawQuery = QueryBuilder.build(App.state.terms);
      const hasLocalOnly = App.state.terms.xand.length > 0 || App.state.terms.xor.length > 0 || App.state.dateRange !== 'any';
      if (!rawQuery && !hasLocalOnly) {
        Toast.show('Build a query or add rules before saving a preset.', 'warn');
        $('base-query-input')?.focus();
        return;
      }
      const inp = $('preset-name-input');
      if (inp) inp.value = App.state.baseQuery.trim() || rawQuery.slice(0, 42);
      ModalManager.open('modal-save-preset', inp);
      inp?.select();
    });

    const submitPreset = () => {
      const inp = $('preset-name-input');
      const name = inp?.value.trim() || '';
      if (!name) {
        Toast.show('Enter a name for this preset.', 'warn');
        inp?.focus();
        return;
      }
      this.saveCurrent(name);
      ModalManager.close('modal-save-preset');
      Toast.show(`Saved preset "${name}".`, 'success');
    };

    $('save-preset-confirm-btn')?.addEventListener('click', submitPreset);
    $('preset-name-input')?.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); submitPreset(); }
    });
    $('check-all-presets-btn')?.addEventListener('click', () => this.runAllRadar());
  },

  mergeRadarResults(batches) {
    const seenIds = new Set();
    const merged = [];
    for (const batch of (batches || [])) {
      const presetName = batch?.presetName || '';
      for (const item of (batch?.items || [])) {
        const key = extractVideoId(item?.url || '') || item?.id || item?.url || '';
        if (!key || seenIds.has(key)) continue;
        seenIds.add(key);
        merged.push({ ...item, _presetName: presetName, _order: merged.length });
      }
    }
    return merged;
  },

  async runAllRadar() {
    const presets = App.state.savedPresets || [];
    if (!presets.length) {
      Toast.show('Save at least one query preset first.', 'warn');
      return;
    }
    if (App.state.activeAbortController) {
      App.state.activeAbortController.abort();
      App.state.activeAbortController = null;
    }
    const controller = new AbortController();
    App.state.activeAbortController = controller;
    App.state.lastError = null;
    App.state.lastRuleBreakdown = null;

    const batches = [];
    let totalUnseen = 0;
    let totalRaw = 0;

    try {
      for (let i = 0; i < presets.length; i++) {
        const p = presets[i];
        const engine = p.engine || App.state.apiEngine || 'serpapi';
        LoadingOverlay.show(`Radar (${i + 1}/${presets.length}): ${p.name}…`);

        // Temporarily build query & filter using preset's snapshot
        const prevBase = App.state.baseQuery;
        const prevDateRange = App.state.dateRange;
        const prevAfter = App.state.dateAfter;
        const prevBefore = App.state.dateBefore;
        App.state.baseQuery = p.baseQuery || '';
        App.state.dateRange = p.dateRange || 'any';
        App.state.dateAfter = p.dateAfter || '';
        App.state.dateBefore = p.dateBefore || '';
        const pTerms = {
          or: Array.isArray(p.terms?.or) ? p.terms.or : [],
          and: Array.isArray(p.terms?.and) ? p.terms.and : [],
          xand: Array.isArray(p.terms?.xand) ? p.terms.xand : [],
          xor: Array.isArray(p.terms?.xor) ? p.terms.xor : [],
          negative: Array.isArray(p.terms?.negative) ? p.terms.negative : []
        };
        const rawQuery = QueryBuilder.build(pTerms);

        try {
          if (!rawQuery) continue;
          const res = await apiFetch('/api/search', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              engine,
              query: rawQuery,
              gl: p.country || 'any',
              hl: p.language || 'any',
              max: p.maxResults || 20
            }),
            signal: controller.signal
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok || data.error) continue;
          const raw = Array.isArray(data.raw) ? data.raw : [];
          totalRaw += raw.length;
          const filtered = QueryBuilder.filter(raw, pTerms).items.slice(0, p.maxResults || 20);
          const diff = SeenTracker.annotateAndRecord(rawQuery, filtered);
          if (diff.isRepeat) totalUnseen += diff.unseenCount;
          filtered.forEach(r => { r.kept = App.state.autoKeep ? true : null; });
          batches.push({ presetName: p.name, items: filtered });
        } finally {
          App.state.baseQuery = prevBase;
          App.state.dateRange = prevDateRange;
          App.state.dateAfter = prevAfter;
          App.state.dateBefore = prevBefore;
        }
      }

      const combined = this.mergeRadarResults(batches);
      App.state.results = combined;
      App.state.hasSearched = true;
      App.state.unseenOnly = false;
      App.state.resultsFilter = 'all';
      App.state.resultsSearch = '';
      App.state.focusedResultIdx = -1;
      App.state.lastQuerySummary = `Radar: ${presets.length} presets`;

      LoadingOverlay.hide();
      App.state.activeAbortController = null;
      if ($('results-query-subtitle')) {
        $('results-query-subtitle').textContent = `Radar across ${presets.length} presets (${combined.length} unique videos from ${totalRaw} raw)`;
      }
      ResultsManager.setFilterTab('all', false);
      Nav.go('results');
      ResultsManager.render();
      ResultsManager.updateBadge();
      Toast.show(
        `Radar complete: ${combined.length} unique video${combined.length !== 1 ? 's' : ''}${totalUnseen > 0 ? ` (${totalUnseen} unseen)` : ''}.`,
        'success'
      );
    } catch (err) {
      LoadingOverlay.hide();
      App.state.activeAbortController = null;
      if (err.name === 'AbortError') {
        Toast.show('Preset radar cancelled.', 'info');
        return;
      }
      Toast.show(`Preset radar failed: ${err.message}`, 'error');
    }
  },

  buildCurrentSnapshot(name) {
    return {
      name: String(name || '').trim(),
      baseQuery: App.state.baseQuery,
      terms: JSON.parse(JSON.stringify(App.state.terms)),
      dateRange: App.state.dateRange,
      dateAfter: App.state.dateAfter,
      dateBefore: App.state.dateBefore,
      country: App.state.country,
      language: App.state.language,
      maxResults: App.state.maxResults,
      engine: App.state.apiEngine,
      updatedAt: Date.now()
    };
  },

  saveCurrent(name) {
    const clean = String(name || '').trim();
    if (!clean) return false;
    const snap = this.buildCurrentSnapshot(clean);
    const idx = App.state.savedPresets.findIndex(p => p.name.toLowerCase() === clean.toLowerCase());
    if (idx >= 0) App.state.savedPresets[idx] = snap;
    else App.state.savedPresets.unshift(snap);
    this.persist();
    this.render();
    return true;
  },

  deletePreset(name) {
    const idx = App.state.savedPresets.findIndex(p => p.name === name);
    if (idx === -1) return;
    const [removed] = App.state.savedPresets.splice(idx, 1);
    this.persist();
    this.render();
    Toast.show(`Deleted preset "${name}".`, 'info', 4800, {
      label: 'Undo',
      onClick: () => {
        App.state.savedPresets.splice(idx, 0, removed);
        this.persist();
        this.render();
      }
    });
  },

  async load() {
    let localArr = [];
    try {
      const raw = localStorage.getItem(this.STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      if (Array.isArray(parsed)) localArr = parsed;
    } catch {}

    try {
      const res = await apiFetch('/api/presets');
      if (res.ok) {
        const serverArr = await res.json();
        if (Array.isArray(serverArr) && serverArr.length > 0) {
          App.state.savedPresets = serverArr;
          localStorage.setItem(this.STORAGE_KEY, JSON.stringify(serverArr));
        } else if (localArr.length > 0) {
          App.state.savedPresets = localArr;
          this._flushToServer();
        } else {
          App.state.savedPresets = [];
        }
      } else {
        App.state.savedPresets = localArr;
      }
    } catch {
      App.state.savedPresets = localArr;
    }
    this.render();
  },

  persist() {
    localStorage.setItem(this.STORAGE_KEY, JSON.stringify(App.state.savedPresets));
    this._flushToServer();
  },

  async _flushToServer() {
    if (this._saveInFlight) {
      this._saveQueued = true;
      return;
    }
    this._saveInFlight = true;
    try {
      do {
        this._saveQueued = false;
        await apiFetch('/api/presets', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(App.state.savedPresets)
        });
      } while (this._saveQueued);
    } catch {
      // localStorage already holds latest state
    } finally {
      this._saveInFlight = false;
    }
  },

  render() {
    const bar = $('saved-presets-bar');
    const list = $('saved-presets-list');
    const radarBtn = $('check-all-presets-btn');
    if (!bar || !list) return;
    if (!App.state.savedPresets.length) {
      bar.hidden = true;
      if (radarBtn) radarBtn.hidden = true;
      list.innerHTML = '';
      return;
    }
    bar.hidden = false;
    if (radarBtn) radarBtn.hidden = App.state.savedPresets.length < 2;
    list.innerHTML = '';
    App.state.savedPresets.forEach(preset => {
      const wrap = document.createElement('span');
      wrap.className = 'saved-preset-chip';
      const loadBtn = document.createElement('button');
      loadBtn.type = 'button';
      loadBtn.className = 'quick-chip';
      loadBtn.textContent = preset.name;
      loadBtn.title = `Load saved preset: ${preset.name}`;
      loadBtn.addEventListener('click', () => {
        QueryBuilder.loadSnapshot(preset);
        Toast.show(`Loaded preset "${preset.name}".`, 'info', 2200);
      });
      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'saved-preset-delete';
      delBtn.textContent = '×';
      delBtn.title = `Delete preset "${preset.name}"`;
      delBtn.setAttribute('aria-label', `Delete preset ${preset.name}`);
      delBtn.addEventListener('click', () => this.deletePreset(preset.name));
      wrap.appendChild(loadBtn);
      wrap.appendChild(delBtn);
      list.appendChild(wrap);
    });
  }
};

// ── Loading Strip & Skeleton Grid (non-blocking) ───────
const LoadingOverlay = {
  _timer: null,
  _startTs: 0,

  show(msg = 'Searching YouTube…') {
    const el = $('loading-overlay');
    if (el) {
      $('loading-text').textContent = msg;
      this._startTs = Date.now();
      $('loading-subtext').textContent = '0s elapsed';
      clearInterval(this._timer);
      this._timer = setInterval(() => {
        const sec = Math.floor((Date.now() - this._startTs) / 1000);
        $('loading-subtext').textContent = `${sec}s elapsed`;
      }, 500);
      el.hidden = false;
      el.setAttribute('aria-hidden', 'false');
    }
    const skel = $('skeleton-grid');
    if (skel) {
      skel.innerHTML = Array.from({ length: 6 }, () =>
        '<div class="skeleton-card"><div class="skeleton-thumb"></div><div class="skeleton-line"></div><div class="skeleton-line short"></div></div>'
      ).join('');
      skel.hidden = false;
    }
  },

  hide() {
    clearInterval(this._timer);
    const el = $('loading-overlay');
    if (el) {
      el.hidden = true;
      el.setAttribute('aria-hidden', 'true');
    }
    const skel = $('skeleton-grid');
    if (skel) {
      skel.hidden = true;
      skel.innerHTML = '';
    }
  }
};

// ── API Manager ────────────────────────────────────────
const APIManager = {
  _searchSeq: 0,

  mapError(errPayload, status, engineLabel) {
    const kind = errPayload?.kind || (status === 401 || status === 403 ? 'auth' : status === 402 ? 'quota' : status === 429 ? 'rate' : status >= 500 ? 'upstream' : 'network');
    let title = `${engineLabel} request failed`;
    let message = errPayload?.message || `HTTP ${status || 'error'}`;
    if (kind === 'auth') {
      title = `${engineLabel} rejected the key`;
      message = errPayload?.message || `Your ${engineLabel} key was rejected or is missing.`;
    } else if (kind === 'quota') {
      title = `${engineLabel} monthly limit reached`;
    } else if (kind === 'rate') {
      title = 'Too many requests, try again in a minute';
    } else if (kind === 'network') {
      title = "Can't reach the local server";
      message = 'Make sure python3 server.py is running on 127.0.0.1:8042.';
    }
    return {
      kind,
      status: status || 0,
      title,
      message,
      details: errPayload?.details || errPayload?.message || ''
    };
  },

  async search() {
    TagInputs.commitAllPending();

    if (!QueryBuilder.validateDates()) {
      Toast.show('Please fix the custom date range before searching.', 'warn');
      return;
    }

    const terms = App.state.terms;
    const rawQuery = QueryBuilder.build(terms);
    if (!rawQuery) {
      Toast.show('Enter a base query or add at least one search term.', 'warn');
      $('base-query-input')?.focus();
      return;
    }

    const engine = App.state.apiEngine;
    const engineLabel = engine === 'serpapi' ? 'SerpAPI' : 'Apify';
    if ($('error-log-container')) $('error-log-container').hidden = true;
    App.state.lastError = null;
    App.state.lastRuleBreakdown = null;

    // Abort any prior in-flight search to prevent out-of-order response races
    if (App.state.activeAbortController) {
      App.state.activeAbortController.abort();
      App.state.activeAbortController = null;
    }
    const seq = ++this._searchSeq;
    const controller = new AbortController();
    App.state.activeAbortController = controller;
    LoadingOverlay.show(`Searching YouTube via ${engineLabel}…`);

    try {
      const res = await apiFetch('/api/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          engine,
          query: rawQuery,
          gl: App.state.country,
          hl: App.state.language,
          max: App.state.maxResults
        }),
        signal: controller.signal
      });

      if (seq !== this._searchSeq) return;
      const data = await res.json().catch(() => ({}));
      if (seq !== this._searchSeq) return;
      if (!res.ok || data.error) {
        const mapped = this.mapError(data.error, res.status, engineLabel);
        if (mapped.kind === 'auth') {
          App.state.keyNeedsAttention = true;
          SettingsManager.updateReadinessUI();
        }
        App.state.lastError = mapped;
        App.state.hasSearched = true;
        LoadingOverlay.hide();
        App.state.activeAbortController = null;
        Nav.go('results');
        ResultsManager.render();
        Toast.show(mapped.title, 'error', 5000);
        return;
      }

      App.state.keyNeedsAttention = false;
      SettingsManager.updateReadinessUI();

      const raw = Array.isArray(data.raw) ? data.raw : [];
      const filterRes = QueryBuilder.filter(raw, terms);
      const finalResults = filterRes.items.slice(0, App.state.maxResults);

      finalResults.forEach((r, idx) => {
        r.kept = App.state.autoKeep ? true : null;
        r._order = idx;
      });

      const seenDiff = SeenTracker.annotateAndRecord(rawQuery, finalResults);
      App.state.unseenOnly = false;
      App.state.results = finalResults;
      App.state.hasSearched = true;
      App.state.lastRuleBreakdown = {
        totalRaw: filterRes.totalRaw,
        droppedBy: filterRes.droppedBy,
        dateUnknownCount: filterRes.dateUnknownCount
      };
      App.state.resultsFilter = 'all';
      App.state.resultsSearch = '';
      App.state.focusedResultIdx = -1;
      App.state.lastQuerySummary = rawQuery;
      App.state.lastSearchTerms = [
        ...terms.and,
        ...terms.xand,
        ...terms.or,
        ...terms.xor
      ];

      QueryBuilder.recordHistory(rawQuery, finalResults);
      LoadingOverlay.hide();
      App.state.activeAbortController = null;

      if ($('results-filter-input')) $('results-filter-input').value = '';
      if ($('results-query-subtitle')) {
        const dropped = raw.length - filterRes.items.length;
        const filterNote = dropped > 0 ? ` · ${dropped} filtered locally` : '';
        const unkNote = filterRes.dateUnknownCount > 0 ? ` · ${filterRes.dateUnknownCount} date unknown` : '';
        $('results-query-subtitle').textContent = `Query: ${rawQuery} (${engineLabel}${filterNote}${unkNote})`;
      }

      ResultsManager.setFilterTab('all', false);
      Nav.go('results');
      ResultsManager.render();
      ResultsManager.updateBadge();
      if (finalResults.length === 0) {
        Toast.show(`No videos matched all your rules (${raw.length} raw from ${engineLabel}).`, 'warn');
      } else {
        const diffNote = seenDiff.isRepeat ? ` (${seenDiff.unseenCount} new since last run)` : '';
        Toast.show(`Found ${finalResults.length} video${finalResults.length !== 1 ? 's' : ''} via ${engineLabel}${diffNote}.`, 'success');
      }
    } catch (err) {
      if (seq !== this._searchSeq) return;
      LoadingOverlay.hide();
      App.state.activeAbortController = null;

      if (err.name === 'AbortError') {
        Toast.show('Search cancelled.', 'info');
        return;
      }

      const mapped = this.mapError({ kind: 'network', message: err.message, details: err.stack }, 0, engineLabel);
      App.state.lastError = mapped;
      ResultsManager.render();
      Toast.show(mapped.title, 'error', 5000);
    }
  },

  cancelActive() {
    if (App.state.activeAbortController) {
      App.state.activeAbortController.abort();
      App.state.activeAbortController = null;
    }
  }
};

// ── Local AI Digest Manager (LM Studio) ───────────────
const AIDigestManager = {
  lastName: 'collection',
  lastMarkdown: '',

  init() {
    $('ai-digest-copy-btn')?.addEventListener('click', () => {
      if (this.lastMarkdown) copyToClipboard(this.lastMarkdown);
    });
    $('ai-digest-download-btn')?.addEventListener('click', () => {
      if (!this.lastMarkdown) return;
      const base = (this.lastName || 'collection').toLowerCase().replace(/[^a-z0-9-_]+/g, '-').replace(/^-|-$/g, '') || 'collection';
      const blob = new Blob([this.lastMarkdown], { type: 'text/markdown;charset=utf-8' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `${base}-digest.md`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(a.href);
      Toast.show(`Downloaded ${base}-digest.md`, 'success');
    });
  },

  async run(listName, items, options = {}) {
    if (!items || !items.length) {
      Toast.show('Add at least one video before generating a digest.', 'warn');
      return;
    }
    this.lastName = listName || 'Collection';
    this.lastMarkdown = '';
    const titleEl = $('ai-digest-title');
    const statusEl = $('ai-digest-status');
    const modelEl = $('ai-digest-model');
    const outEl = $('ai-digest-output');
    const copyBtn = $('ai-digest-copy-btn');
    const dlBtn = $('ai-digest-download-btn');

    if (titleEl) titleEl.textContent = `✦ Local AI Digest — ${this.lastName}`;
    if (statusEl) statusEl.textContent = options.transcript
      ? `Summarizing spoken transcript via LM Studio (${App.state.settings.lmStudioUrl})…`
      : `Summarizing ${items.length} video${items.length !== 1 ? 's' : ''} via LM Studio (${App.state.settings.lmStudioUrl})…`;
    if (modelEl) { modelEl.hidden = true; modelEl.textContent = ''; }
    if (outEl) outEl.value = 'Generating local research brief…';
    if (copyBtn) copyBtn.disabled = true;
    if (dlBtn) dlBtn.disabled = true;

    ModalManager.open('modal-ai-digest');

    try {
      const res = await apiFetch('/api/ai/digest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          listName: this.lastName,
          items: items.slice(0, 40),
          transcript: options.transcript || '',
          lmStudioUrl: App.state.settings.lmStudioUrl
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.error) {
        const msg = data.error?.message || `HTTP ${res.status}`;
        if (statusEl) statusEl.textContent = 'LM Studio unavailable';
        if (outEl) outEl.value = `Could not generate local digest.\n\n${msg}\n\nTip: Open LM Studio → Developer / Local Server → Start Server (default http://127.0.0.1:1234), load any model, and try again.`;
        return;
      }
      this.lastMarkdown = data.digest || '';
      if (statusEl) statusEl.textContent = `Generated 100% locally (${items.length} video${items.length !== 1 ? 's' : ''})`;
      if (modelEl && data.model) {
        modelEl.textContent = data.model;
        modelEl.hidden = false;
      }
      if (outEl) outEl.value = this.lastMarkdown;
      if (copyBtn) copyBtn.disabled = !this.lastMarkdown;
      if (dlBtn) dlBtn.disabled = !this.lastMarkdown;
    } catch (err) {
      if (statusEl) statusEl.textContent = 'Local server error';
      if (outEl) outEl.value = `Failed to reach local server: ${err.message}`;
    }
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
      return this.items.map(i => {
        const title = (i.title || i.url).replace(/[\[\]]/g, '');
        const note = (i.note || '').trim();
        return `- [${title}](${i.url})${note ? ` — *${note}*` : ''}`;
      }).join('\n');
    }
    if (this.format === 'csv') {
      const esc = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const header = 'Title,Channel,Views,Published,URL,Notes';
      const rows = this.items.map(i =>
        [i.title || '', i.channel || '', i.views || '', i.publishedDate || '', i.url || '', i.note || ''].map(esc).join(',')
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
  currentResult: null,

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
    $('preview-ai-summary-btn')?.addEventListener('click', async () => {
      if (!this.currentResult) return;
      const item = this.currentResult;
      const vid = extractVideoId(item.url) || item.id || '';
      const btn = $('preview-ai-summary-btn');
      if (btn) { btn.disabled = true; btn.textContent = 'Fetching captions…'; }
      let transcript = '';
      try {
        const res = await apiFetch('/api/transcript', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ videoId: vid, url: item.url })
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.transcript) transcript = data.transcript;
      } catch {} finally {
        if (btn) { btn.disabled = false; btn.textContent = '✦ Summarize (Local AI)'; }
      }
      ModalManager.close('modal-preview');
      AIDigestManager.run(item.title || 'Video', [item], { transcript });
    });
  },

  open(result) {
    const videoId = extractVideoId(result.url) || (result.id?.length === 11 ? result.id : '');
    if (!videoId) {
      window.open(result.url, '_blank', 'noopener,noreferrer');
      return;
    }
    this.currentResultId = result.id;
    this.currentResult = result;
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

    $('unseen-only-btn')?.addEventListener('click', () => {
      App.state.unseenOnly = !App.state.unseenOnly;
      const btn = $('unseen-only-btn');
      btn?.classList.toggle('active', App.state.unseenOnly);
      btn?.setAttribute('aria-pressed', String(App.state.unseenOnly));
      App.state.focusedResultIdx = -1;
      this.render();
    });

    $('results-filter-input')?.addEventListener('input', e => {
      App.state.resultsSearch = e.target.value.trim().toLowerCase();
      App.state.focusedResultIdx = -1;
      this.render();
    });

    $('results-duration-select')?.addEventListener('change', e => {
      App.state.resultsDuration = e.target.value;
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
    if (App.state.unseenOnly) list = list.filter(r => r._isUnseen === true);

    const dur = App.state.resultsDuration;
    if (dur && dur !== 'any') {
      list = list.filter(r => {
        const isShortsUrl = /\/shorts\//i.test(r.url || '');
        const sec = parseDurationSeconds(r.duration);
        if (dur === 'no-shorts') return !isShortsUrl && (sec === -1 || sec >= 60);
        if (sec < 0) return false;
        if (dur === 'short') return sec < 240;
        if (dur === 'medium') return sec >= 240 && sec <= 1200;
        if (dur === 'long') return sec > 1200;
        return true;
      });
    }

    const q = App.state.resultsSearch;
    if (q) {
      list = list.filter(r =>
        `${r.title} ${r.channel} ${r.snippet}`.toLowerCase().includes(q)
      );
    }

    const sort = App.state.resultsSort;
    if (sort === 'date-desc') {
      list.sort((a, b) => {
        const da = QueryBuilder.parsePublishedDate(a.publishedDate)?.getTime() || 0;
        const db = QueryBuilder.parsePublishedDate(b.publishedDate)?.getTime() || 0;
        return db - da;
      });
    } else if (sort === 'views-desc') {
      list.sort((a, b) => parseNumericStat(b.views) - parseNumericStat(a.views));
    } else if (sort === 'likes-desc') {
      list.sort((a, b) => parseNumericStat(b.likes) - parseNumericStat(a.likes));
    } else if (sort === 'duration-desc') {
      list.sort((a, b) => parseDurationSeconds(b.duration) - parseDurationSeconds(a.duration));
    } else if (sort === 'duration-asc') {
      list.sort((a, b) => {
        const sa = parseDurationSeconds(a.duration);
        const sb = parseDurationSeconds(b.duration);
        return (sa < 0 ? 1e9 : sa) - (sb < 0 ? 1e9 : sb);
      });
    } else if (sort === 'title-asc') {
      list.sort((a, b) => (a.title || '').localeCompare(b.title || ''));
    } else {
      list.sort((a, b) => (a._order ?? 0) - (b._order ?? 0));
    }
    return list;
  },

  renderBannerArea() {
    const area = $('results-banner-area');
    if (!area) return;
    area.innerHTML = '';

    if (App.state.lastError) {
      const err = App.state.lastError;
      const altEngine = App.state.apiEngine === 'serpapi' ? 'Apify' : 'SerpAPI';
      const card = document.createElement('div');
      card.className = 'callout callout-warn';
      card.setAttribute('role', 'alert');
      card.innerHTML = `
        <div class="callout-body">
          <strong>${escapeHtml(err.title)}</strong>
          <span>${escapeHtml(err.message)}</span>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;">
            <button type="button" class="btn btn-sm btn-primary" id="err-update-key-btn">Update key</button>
            <button type="button" class="btn btn-sm btn-ghost" id="err-switch-engine-btn">Switch to ${altEngine}</button>
            <button type="button" class="btn btn-sm btn-ghost" id="err-copy-details-btn">Copy details</button>
          </div>
          ${err.details ? `<details style="margin-top:8px;"><summary>Technical details</summary><pre style="white-space:pre-wrap;font-size:12px;margin-top:4px;">${escapeHtml(err.details)}</pre></details>` : ''}
        </div>`;
      area.appendChild(card);
      $('err-update-key-btn')?.addEventListener('click', () => Nav.go('settings'));
      $('err-switch-engine-btn')?.addEventListener('click', () => {
        const next = App.state.apiEngine === 'serpapi' ? 'apify' : 'serpapi';
        App.state.apiEngine = next;
        if ($('api-engine-select')) $('api-engine-select').value = next;
        SettingsManager.updateReadinessUI();
        Toast.show(`Switched engine to ${altEngine}.`, 'info');
      });
      $('err-copy-details-btn')?.addEventListener('click', () => {
        copyToClipboard(`${err.title}\n${err.message}\n${err.details || ''}`);
      });
      return;
    }

    const activeReady = App.state.apiEngine === 'serpapi'
      ? App.state.settings.serpConfigured
      : App.state.settings.apifyConfigured;
    if (!App.state.hasSearched && !activeReady) {
      const card = document.createElement('div');
      card.className = 'callout callout-info';
      card.innerHTML = `
        <div class="callout-body">
          <strong>Connect a search engine</strong>
          <span>Paste a SerpAPI key or Apify token to run live searches, or use MOCK_SEARCH=1 for offline testing.</span>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;">
            <input type="password" class="form-input" id="quick-connect-key" placeholder="Paste ${App.state.apiEngine === 'serpapi' ? 'SerpAPI key' : 'Apify token'}…" style="max-width:280px;height:36px;">
            <button type="button" class="btn btn-sm btn-primary" id="quick-connect-save-btn">Test &amp; save</button>
          </div>
        </div>`;
      area.appendChild(card);
      $('quick-connect-save-btn')?.addEventListener('click', async () => {
        const key = $('quick-connect-key')?.value.trim();
        if (!key) { Toast.show('Paste a key first.', 'warn'); return; }
        const engine = App.state.apiEngine;
        const res = await apiFetch('/api/test', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ engine, apiKey: key })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || data.error) {
          Toast.show(data.error?.message || 'Key test failed.', 'error');
          return;
        }
        const payload = engine === 'serpapi' ? { serpApiKey: key } : { apifyToken: key };
        await apiFetch('/api/config', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        await SettingsManager.refreshConfig();
        this.renderBannerArea();
        Toast.show('Connected and saved!', 'success');
      });
    }
  },

  render() {
    const grid = $('results-grid');
    if (!grid) return;
    grid.innerHTML = '';

    this.renderBannerArea();
    this.updateStats();

    if (!App.state.results.length) {
      if (App.state.hasSearched && App.state.lastRuleBreakdown) {
        const b = App.state.lastRuleBreakdown;
        const parts = [];
        if (b.droppedBy.xand) parts.push(`${b.droppedBy.xand} by XAND`);
        if (b.droppedBy.xor) parts.push(`${b.droppedBy.xor} by XOR`);
        if (b.droppedBy.negative) parts.push(`${b.droppedBy.negative} by NOT`);
        if (b.droppedBy.date) parts.push(`${b.droppedBy.date} by upload date`);

        const chips = [];
        if (App.state.terms.xand.length) chips.push({ op: 'xand', label: `Remove XAND (${App.state.terms.xand.length})` });
        if (App.state.terms.xor.length) chips.push({ op: 'xor', label: `Remove XOR (${App.state.terms.xor.length})` });
        if (App.state.terms.negative.length) chips.push({ op: 'negative', label: `Remove NOT (${App.state.terms.negative.length})` });
        if (App.state.dateRange !== 'any') chips.push({ op: 'date', label: 'Clear upload date' });

        grid.innerHTML = `<div class="empty-state">
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg>
          <h3>No videos matched all your rules</h3>
          <p>Engine returned ${b.totalRaw} video${b.totalRaw !== 1 ? 's' : ''}${parts.length ? ` (removed: ${parts.join(', ')})` : ''}.</p>
          <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:center;margin-top:10px;">
            ${chips.map(c => `<button type="button" class="btn btn-sm btn-ghost loosen-rule-btn" data-loosen="${c.op}">${escapeHtml(c.label)}</button>`).join('')}
          </div>
        </div>`;
        grid.querySelectorAll('.loosen-rule-btn').forEach(btn => {
          btn.addEventListener('click', () => {
            const op = btn.dataset.loosen;
            if (op === 'date') {
              App.state.dateRange = 'any';
              if ($('date-range-select')) $('date-range-select').value = 'any';
              QueryBuilder.syncDateChips();
              if ($('custom-date-range')) $('custom-date-range').hidden = true;
            } else {
              App.state.terms[op] = [];
              TagInputs.renderTags(op);
            }
            QueryBuilder.updatePreview();
            APIManager.search();
          });
        });
        return;
      }

      grid.innerHTML = `<div class="empty-state">
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg>
        <h3>Ready to screen YouTube</h3>
        <p>Type a query above, press <kbd>/</kbd> to focus search, or pick one of the starter examples to start curating.</p>
        <button type="button" class="btn btn-primary" id="empty-go-search-btn">Focus Search Bar</button>
      </div>`;
      $('empty-go-search-btn')?.addEventListener('click', () => {
        Nav.go('search');
        const inp = $('base-query-input');
        inp?.focus();
        inp?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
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
        App.state.resultsDuration = 'any';
        App.state.unseenOnly = false;
        if ($('results-filter-input')) $('results-filter-input').value = '';
        if ($('results-duration-select')) $('results-duration-select').value = 'any';
        this.setFilterTab('all', true);
      });
      return;
    }

    const frag = document.createDocumentFragment();
    visible.forEach((r, idx) => frag.appendChild(this.buildCard(r, idx, visible)));
    grid.appendChild(frag);
    this.updateSelectionBar();
  },

  isRecentVideo(publishedDate) {
    const dt = QueryBuilder.parsePublishedDate(publishedDate);
    if (!dt) return false;
    return (Date.now() - dt.getTime()) <= 7 * 24 * 60 * 60 * 1000;
  },

  toggleSelect(id, idx, shiftKey = false, visible = null) {
    const list = visible || this.getVisibleResults();
    if (shiftKey && App.state.lastClickedIdx >= 0 && App.state.lastClickedIdx < list.length) {
      const start = Math.min(App.state.lastClickedIdx, idx);
      const end = Math.max(App.state.lastClickedIdx, idx);
      const targetState = !App.state.selected.has(id);
      for (let i = start; i <= end; i++) {
        if (targetState) App.state.selected.add(list[i].id);
        else App.state.selected.delete(list[i].id);
      }
    } else {
      if (App.state.selected.has(id)) App.state.selected.delete(id);
      else App.state.selected.add(id);
    }
    App.state.lastClickedIdx = idx;
    this.patchSelectionUI();
  },

  patchSelectionUI() {
    $$('#results-grid .result-card').forEach(card => {
      const isSelected = App.state.selected.has(card.dataset.id);
      card.classList.toggle('selected', isSelected);
      const chk = card.querySelector('.card-select-check');
      if (chk) {
        chk.setAttribute('aria-checked', String(isSelected));
        chk.innerHTML = isSelected
          ? '<svg viewBox="0 0 24 24" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>'
          : '';
      }
    });
    this.updateStats();
  },

  buildCard(result, idx, visible) {
    const card = document.createElement('article');
    const isKept = result.kept === true;
    const isDismissed = result.kept === false;
    const isSelected = App.state.selected.has(result.id);
    const activeIdx = App.state.focusedResultIdx >= 0 ? App.state.focusedResultIdx : 0;

    card.className = `result-card${isKept ? ' kept' : isDismissed ? ' dismissed' : ''}${isSelected ? ' selected' : ''}${idx === App.state.focusedResultIdx ? ' keyboard-focused' : ''}`;
    card.dataset.id = result.id;
    card.tabIndex = idx === activeIdx ? 0 : -1;
    card.draggable = true;

    const initial = (result.channel || '?').trim().charAt(0).toUpperCase() || '?';
    const metaParts = [
      result._presetName ? `<span class="meta-pill">${escapeHtml(result._presetName)}</span>` : '',
      result.channel ? escapeHtml(result.channel) : '',
      result.views ? `${escapeHtml(formatNumber(result.views))} views` : '',
      result.publishedDate ? escapeHtml(result.publishedDate) : ''
    ].filter(Boolean).join(' · ');

    card.innerHTML = `
      <div class="result-thumb-wrap">
        <button type="button" class="card-select-check" role="checkbox" aria-checked="${isSelected}" aria-label="Select ${escapeHtml(result.title)}">
          ${isSelected ? '<svg viewBox="0 0 24 24" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>' : ''}
        </button>
        ${isKept ? '<span class="kept-glass-badge">✓ Kept</span>' : ''}
        ${result._isUnseen ? '<span class="unseen-badge">★ Unseen</span>' : ''}
        ${this.isRecentVideo(result.publishedDate) ? '<span class="new-badge">New</span>' : ''}
        <button type="button" class="result-thumb" title="Preview video inline" aria-label="Preview ${escapeHtml(result.title)}">
          <img src="${escapeHtml(result.thumbnail)}" alt="" loading="lazy" onerror="this.src='data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 320 180%22><rect width=%22320%22 height=%22180%22 fill=%22%231c2036%22/><text x=%22160%22 y=%2295%22 text-anchor=%22middle%22 fill=%22%238f99b8%22 font-size=%2214%22 font-family=%22sans-serif%22>No preview</text></svg>'">
          <span class="thumb-play-badge" aria-hidden="true"><span class="thumb-play-circle"><svg viewBox="0 0 24 24"><polygon points="6 4 20 12 6 20 6 4"/></svg></span></span>
        </button>
        ${result.duration ? `<span class="result-duration">${escapeHtml(result.duration)}</span>` : ''}
      </div>
      <div class="result-info">
        <a href="${escapeHtml(result.url)}" target="_blank" rel="noopener noreferrer" class="result-title" title="${escapeHtml(result.title)}">${highlightText(result.title, App.state.lastSearchTerms)}</a>
        <div class="result-meta">
          <span class="channel-avatar" aria-hidden="true">${escapeHtml(initial)}</span>
          <span>${metaParts}</span>
        </div>
        <div class="result-hover-actions">
          <button type="button" class="btn-icon btn-keep${isKept ? ' active' : ''}" aria-pressed="${isKept}" title="${isKept ? 'Unmark kept' : 'Keep'}" aria-label="Keep video">
            <svg viewBox="0 0 24 24" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>
          </button>
          <button type="button" class="btn-icon btn-dismiss${isDismissed ? ' active' : ''}" aria-pressed="${isDismissed}" title="${isDismissed ? 'Restore' : 'Hide'}" aria-label="Hide video">
            <svg viewBox="0 0 24 24" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button>
          <button type="button" class="btn-icon btn-copy-one" title="Copy video URL" aria-label="Copy video URL">
            <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"/></svg>
          </button>
          ${result.channel ? `<button type="button" class="btn-icon btn-exclude-channel" title="Exclude channel “${escapeHtml(result.channel)}”" aria-label="Exclude channel ${escapeHtml(result.channel)}">
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="4.93" y1="4.93" x2="19.07" y2="19.07"/></svg>
          </button>` : ''}
          <a href="${escapeHtml(result.url)}" target="_blank" rel="noopener noreferrer" class="btn-icon" title="Open on YouTube" aria-label="Open on YouTube">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 13v6a2 2 0 01-2 2H5a2 2 0 01-2-2V8a2 2 0 012-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>
          </a>
        </div>
      </div>`;

    card.addEventListener('dragstart', e => {
      e.dataTransfer?.setData('text/plain', result.id);
    });
    card.querySelector('.card-select-check').addEventListener('click', e => {
      e.stopPropagation();
      this.toggleSelect(result.id, idx, e.shiftKey, visible);
    });
    card.querySelector('.result-thumb').addEventListener('click', () => VideoPreview.open(result));
    card.querySelector('.btn-keep').addEventListener('click', () => {
      this.setKept(result.id, result.kept === true ? null : true);
    });
    card.querySelector('.btn-dismiss').addEventListener('click', () => {
      if (result.kept === false) this.setKept(result.id, null);
      else this.setKept(result.id, false, true);
    });
    card.querySelector('.btn-copy-one').addEventListener('click', () => copyToClipboard(result.url));
    card.querySelector('.btn-exclude-channel')?.addEventListener('click', () => {
      this.excludeChannel(result.channel);
    });
    return card;
  },

  excludeChannel(channelName) {
    const clean = String(channelName || '').trim();
    if (!clean) return 0;
    const addedTag = TagInputs.addTag('negative', clean);
    if (addedTag) QueryBuilder.updatePreview();

    const lower = clean.toLowerCase();
    const affected = App.state.results.filter(r => (r.channel || '').trim().toLowerCase() === lower && r.kept !== false);
    const prevStates = affected.map(r => [r, r.kept]);
    affected.forEach(r => {
      r.kept = false;
      App.state.selected.delete(r.id);
    });
    this.render();
    this.updateBadge();

    Toast.show(
      `Excluded channel "${clean}" (${affected.length} video${affected.length !== 1 ? 's' : ''} hidden).`,
      'info',
      5000,
      {
        label: 'Undo',
        onClick: () => {
          if (addedTag) {
            TagInputs.removeTag('negative', clean);
            QueryBuilder.updatePreview();
          }
          prevStates.forEach(([r, st]) => { r.kept = st; });
          this.render();
          this.updateBadge();
        }
      }
    );
    return affected.length;
  },

  patchCardState(id) {
    const result = App.state.results.find(r => r.id === id);
    if (!result) return false;
    const card = document.querySelector(`#results-grid .result-card[data-id="${CSS.escape(id)}"]`);
    if (!card) return false;
    const isKept = result.kept === true;
    const isDismissed = result.kept === false;
    card.classList.toggle('kept', isKept);
    card.classList.toggle('dismissed', isDismissed);

    const thumbWrap = card.querySelector('.result-thumb-wrap');
    if (thumbWrap) {
      let badge = thumbWrap.querySelector('.kept-glass-badge');
      if (isKept && !badge) {
        badge = document.createElement('span');
        badge.className = 'kept-glass-badge';
        badge.textContent = '✓ Kept';
        thumbWrap.appendChild(badge);
      } else if (!isKept && badge) {
        badge.remove();
      }
    }

    const keepBtn = card.querySelector('.btn-keep');
    if (keepBtn) {
      keepBtn.classList.toggle('active', isKept);
      keepBtn.setAttribute('aria-pressed', String(isKept));
      keepBtn.title = isKept ? 'Unmark kept' : 'Keep';
    }
    const dismissBtn = card.querySelector('.btn-dismiss');
    if (dismissBtn) {
      dismissBtn.classList.toggle('active', isDismissed);
      dismissBtn.setAttribute('aria-pressed', String(isDismissed));
      dismissBtn.title = isDismissed ? 'Restore' : 'Hide';
    }
    return true;
  },

  setKept(id, kept, offerUndo = false) {
    const result = App.state.results.find(r => r.id === id);
    if (!result) return;
    const prev = result.kept;
    result.kept = kept;
    const syncUI = () => {
      if (App.state.resultsFilter === 'all' && this.patchCardState(id)) {
        this.updateStats();
      } else {
        this.render();
      }
      this.updateBadge();
    };
    syncUI();

    if (offerUndo && kept === false) {
      Toast.show('Video dismissed.', 'info', 4500, {
        label: 'Undo',
        onClick: () => {
          result.kept = prev;
          syncUI();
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
    const unseen = App.state.results.filter(r => r._isUnseen === true).length;
    const selectedCount = App.state.selected.size;

    if ($('count-all')) $('count-all').textContent = total;
    if ($('count-kept')) $('count-kept').textContent = kept;
    if ($('count-pending')) $('count-pending').textContent = pending;
    if ($('count-dismissed')) $('count-dismissed').textContent = dismissed;
    const unseenBtn = $('unseen-only-btn');
    if (unseenBtn) {
      unseenBtn.hidden = unseen === 0;
      unseenBtn.classList.toggle('active', App.state.unseenOnly && unseen > 0);
      unseenBtn.setAttribute('aria-pressed', String(App.state.unseenOnly && unseen > 0));
      if ($('count-unseen')) $('count-unseen').textContent = unseen;
    }

    const el = $('results-stats');
    if (el) {
      if (!total) {
        el.textContent = 'Run a search to see results.';
      } else {
        const parts = [`<strong>${total}</strong> video${total !== 1 ? 's' : ''}`];
        const b = App.state.lastRuleBreakdown;
        if (b?.droppedBy) {
          const d = b.droppedBy;
          if (d.negative) parts.push(`${d.negative} hidden by your NOT rule`);
          if (d.xand) parts.push(`${d.xand} by XAND`);
          if (d.xor) parts.push(`${d.xor} by XOR`);
          if (d.date) parts.push(`${d.date} by date`);
        }
        if (kept) parts.push(`<strong>${kept}</strong> kept`);
        if (selectedCount) parts.push(`<strong>${selectedCount}</strong> selected`);
        el.innerHTML = parts.join(' · ');
      }
    }

    if ($('keep-all-btn')) $('keep-all-btn').disabled = total === 0;
    if ($('dismiss-all-btn')) $('dismiss-all-btn').disabled = total === 0;
    if ($('copy-urls-btn')) $('copy-urls-btn').disabled = kept === 0;
    if ($('save-to-list-btn')) $('save-to-list-btn').disabled = kept === 0 && selectedCount === 0;
    if ($('export-kept-count')) $('export-kept-count').textContent = kept ? `(${kept})` : '';

    this.updateSelectionBar();
  },

  updateSelectionBar() {
    const bar = $('selection-bar');
    const visible = this.getVisibleResults();
    const selAll = $('select-all-results');
    if (selAll) {
      const visSel = visible.filter(r => App.state.selected.has(r.id)).length;
      selAll.checked = visible.length > 0 && visSel === visible.length;
      selAll.indeterminate = visSel > 0 && visSel < visible.length;
    }
    if (!bar) return;

    const selectedItems = App.state.results.filter(r => App.state.selected.has(r.id));
    if (!selectedItems.length) {
      bar.hidden = true;
      return;
    }
    bar.hidden = false;
    $('selection-count').textContent = `${selectedItems.length} selected`;
    $('sel-active-list-name').textContent = CollectionTray.getActiveListName() || 'New List';
    const thumbs = $('selection-thumbs');
    if (thumbs) {
      thumbs.innerHTML = selectedItems.slice(0, 3).map(i => `<img src="${escapeHtml(i.thumbnail)}" alt="">`).join('');
    }
  },

  clearSelection() {
    if (!App.state.selected.size) return;
    App.state.selected.clear();
    this.patchSelectionUI();
  },

  getActionItems() {
    if (App.state.selected.size > 0) {
      return App.state.results.filter(r => App.state.selected.has(r.id));
    }
    const visible = this.getVisibleResults();
    if (App.state.focusedResultIdx >= 0 && App.state.focusedResultIdx < visible.length) {
      return [visible[App.state.focusedResultIdx]];
    }
    return [];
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

  getItemsToSave() {
    if (App.state.selected.size > 0) {
      return {
        items: App.state.results.filter(r => App.state.selected.has(r.id)),
        source: 'selected'
      };
    }
    return {
      items: this.getKeptResults(),
      source: 'kept'
    };
  },

  hideItemsWithUndo(items) {
    if (!items.length) return;
    const prevStates = items.map(r => [r, r.kept]);
    items.forEach(item => { item.kept = false; });
    App.state.selected.clear();
    this.render();
    this.updateBadge();
    Toast.show(`Hidden ${items.length} video${items.length !== 1 ? 's' : ''}.`, 'info', 4800, {
      label: 'Undo',
      onClick: () => {
        prevStates.forEach(([r, st]) => { r.kept = st; });
        this.render();
        this.updateBadge();
      }
    });
  },

  handleKeyboard(key) {
    const visible = this.getVisibleResults();
    if (!visible.length) return;

    if (key === 'j') {
      App.state.focusedResultIdx = Math.min(visible.length - 1, App.state.focusedResultIdx + 1);
      this.syncFocusHighlight(true);
    } else if (key === 'k') {
      App.state.focusedResultIdx = Math.max(0, App.state.focusedResultIdx - 1);
      this.syncFocusHighlight(true);
    } else if (key === ' ') {
      const idx = App.state.focusedResultIdx >= 0 ? App.state.focusedResultIdx : 0;
      if (visible[idx]) this.toggleSelect(visible[idx].id, idx, false, visible);
    } else if (key === 'a') {
      const items = this.getActionItems();
      if (items.length) CollectionTray.addItemsToActive(items);
    } else if (key === 'x' || key === 'd') {
      const items = this.getActionItems();
      this.hideItemsWithUndo(items);
    } else if (App.state.focusedResultIdx >= 0 && App.state.focusedResultIdx < visible.length) {
      const target = visible[App.state.focusedResultIdx];
      if (key === 'p') VideoPreview.open(target);
      else if (key === 'o') window.open(target.url, '_blank', 'noopener,noreferrer');
    }
  },

  syncFocusHighlight(moveRealFocus = false) {
    const cards = $$('#results-grid .result-card');
    cards.forEach((c, i) => {
      const active = i === App.state.focusedResultIdx;
      c.classList.toggle('keyboard-focused', active);
      c.tabIndex = active ? 0 : -1;
    });
    const focused = cards[App.state.focusedResultIdx];
    if (focused) {
      if (moveRealFocus) focused.focus({ preventScroll: true });
      focused.scrollIntoView({ block: 'nearest' });
    }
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
      const { items: toSave, source } = ResultsManager.getItemsToSave();
      const added = this.addItems(listName, toSave);
      if (source === 'selected') {
        toSave.forEach(i => { i.kept = true; });
        App.state.selected.clear();
        ResultsManager.render();
        ResultsManager.updateBadge();
      }
      App.state.lastSavedList = listName;
      App.state.openLists.add(listName);
      ModalManager.close('modal-save-list');
      const dupes = toSave.length - added;
      Toast.show(
        `Saved ${added} new video${added !== 1 ? 's' : ''} to "${listName}"${dupes > 0 ? ` (${dupes} already in list)` : ''}.`,
        'success'
      );
    };

    $('save-list-confirm-btn')?.addEventListener('click', submitSave);
    $('new-list-name-input')?.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); submitSave(); }
    });

    $('export-all-lists-btn')?.addEventListener('click', () => this.exportAllLists());
    $('import-lists-btn')?.addEventListener('click', () => $('import-lists-input')?.click());
    $('import-lists-input')?.addEventListener('change', e => this.importListsFile(e));
  },

  _toServerArray(listsObj) {
    return Object.entries(listsObj).map(([name, items]) => ({ name, items }));
  },

  _fromServerArray(arr) {
    const obj = {};
    if (Array.isArray(arr)) {
      arr.forEach(entry => {
        if (entry && entry.name && Array.isArray(entry.items)) {
          obj[entry.name] = entry.items;
        }
      });
    }
    return obj;
  },

  async load() {
    let localObj = {};
    try {
      const raw = localStorage.getItem(this.STORAGE_KEY);
      localObj = raw ? JSON.parse(raw) : {};
    } catch {
      localObj = {};
    }

    try {
      const res = await apiFetch('/api/lists');
      if (res.ok) {
        const serverArr = await res.json();
        if (Array.isArray(serverArr) && serverArr.length > 0) {
          App.state.lists = this._fromServerArray(serverArr);
          localStorage.setItem(this.STORAGE_KEY, JSON.stringify(App.state.lists));
        } else if (Object.keys(localObj).length > 0) {
          // One-time migration from localStorage to server lists.json
          App.state.lists = localObj;
          await apiFetch('/api/lists', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(this._toServerArray(localObj))
          });
        } else {
          App.state.lists = {};
        }
      } else {
        App.state.lists = localObj;
      }
    } catch {
      App.state.lists = localObj;
    }

    this.updateBadge();
    this.render();
  },

  _saveInFlight: false,
  _saveQueued: false,

  save() {
    localStorage.setItem(this.STORAGE_KEY, JSON.stringify(App.state.lists));
    this.updateBadge();
    if (typeof CollectionTray !== 'undefined') CollectionTray.render();
    this._flushToServer();
  },

  async _flushToServer() {
    if (this._saveInFlight) {
      this._saveQueued = true;
      return;
    }
    this._saveInFlight = true;
    try {
      do {
        this._saveQueued = false;
        const payload = JSON.stringify(this._toServerArray(App.state.lists));
        await apiFetch('/api/lists', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: payload
        });
      } while (this._saveQueued);
    } catch {
      // localStorage already holds latest state
    } finally {
      this._saveInFlight = false;
    }
  },

  exportAllLists() {
    const names = Object.keys(App.state.lists);
    if (!names.length) {
      Toast.show('No saved lists to export.', 'warn');
      return;
    }
    const payload = JSON.stringify(this._toServerArray(App.state.lists), null, 2);
    const blob = new Blob([payload], { type: 'application/json;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'yt-search-lists.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(a.href);
    Toast.show(`Exported ${names.length} list${names.length !== 1 ? 's' : ''}.`, 'success');
  },

  async importListsFile(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const imported = Array.isArray(parsed)
        ? this._fromServerArray(parsed)
        : (parsed && typeof parsed === 'object' ? parsed : {});
      let addedCount = 0;
      Object.entries(imported).forEach(([name, items]) => {
        if (!Array.isArray(items)) return;
        if (!App.state.lists[name]) App.state.lists[name] = [];
        const exist = new Set(App.state.lists[name].map(i => i.url));
        items.forEach(item => {
          if (item?.url && !exist.has(item.url)) {
            exist.add(item.url);
            App.state.lists[name].push(item);
            addedCount++;
          }
        });
      });
      this.save();
      this.render();
      Toast.show(`Imported lists (${addedCount} new video${addedCount !== 1 ? 's' : ''} merged).`, 'success');
    } catch (err) {
      Toast.show('Failed to import lists JSON: ' + err.message, 'error');
    } finally {
      e.target.value = '';
    }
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
      publishedDate: i.publishedDate || '',
      note: i.note || ''
    })));
    this.save();
    return newItems.length;
  },

  setItemNote(listName, url, note) {
    const list = App.state.lists[listName];
    if (!list) return false;
    const item = list.find(i => i.url === url);
    if (!item) return false;
    const clean = String(note || '').trim();
    if ((item.note || '') === clean) return false;
    item.note = clean;
    this.save();
    return true;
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
          <button type="button" class="btn btn-primary btn-sm btn-play-list" ${allItems.length ? '' : 'disabled'}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><polygon points="6 4 20 12 6 20 6 4"/></svg>
            Play All on YouTube
          </button>
          <button type="button" class="btn btn-ghost btn-sm btn-ai-digest-list" ${allItems.length ? '' : 'disabled'}>
            ✦ Local AI Digest
          </button>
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
    div.querySelector('.btn-play-list').addEventListener('click', () => {
      openYoutubePlaylist(allItems, `list "${name}"`);
    });
    div.querySelector('.btn-ai-digest-list').addEventListener('click', () => {
      AIDigestManager.run(name, allItems);
    });
    div.querySelector('.btn-export-list').addEventListener('click', () => {
      ExportManager.open(allItems, `list "${name}"`, name);
    });

    div.querySelectorAll('.btn-delete-item').forEach(btn => {
      btn.addEventListener('click', () => this.deleteItem(name, btn.dataset.url));
    });
    div.querySelectorAll('.list-item-note-input').forEach(inp => {
      const commitNote = () => {
        if (this.setItemNote(name, inp.dataset.url, inp.value)) {
          Toast.show('Saved note.', 'info', 1600);
        }
      };
      inp.addEventListener('blur', commitNote);
      inp.addEventListener('keydown', e => {
        if (e.key === 'Enter') { e.preventDefault(); inp.blur(); }
      });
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
        <input type="text" class="list-item-note-input" data-url="${escapeHtml(item.url)}" value="${escapeHtml(item.note || '')}" placeholder="Add a research note…" aria-label="Note for ${escapeHtml(item.title || item.url)}">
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
    const { items: toSave, source } = ResultsManager.getItemsToSave();
    if (!toSave.length) {
      Toast.show('No kept or selected results to save. Select or keep videos first.', 'warn');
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
    const kindLabel = source === 'selected' ? 'selected video' : 'kept result';
    $('save-items-count').textContent = `${toSave.length} ${kindLabel}${toSave.length !== 1 ? 's' : ''}`;
    ModalManager.open('modal-save-list', creatingNew ? $('new-list-name-input') : sel);
  }
};

// ── Settings Manager ───────────────────────────────────
const SettingsManager = {
  STORAGE_KEYS_KEY: 'yt_keys',
  STORAGE_PLAIN_KEY: 'yt_plain_settings',
  STORAGE_PREFS_KEY: 'yt_user_prefs',

  async init() {
    // Load default search preferences (defaultAutoKeep = false for new installs)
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
    } catch {}

    // Migrate any legacy yt_keys to server .env once, then delete from localStorage
    let legacyKeys = null;
    try {
      const rawLegacy = localStorage.getItem(this.STORAGE_KEYS_KEY);
      if (rawLegacy) {
        const parsed = JSON.parse(rawLegacy);
        if (parsed?.serpApiKey || parsed?.apifyToken) legacyKeys = parsed;
      }
    } catch {}

    await this.refreshConfig();

    if (legacyKeys && App.state.serverOnline) {
      const migrateBody = {};
      if (legacyKeys.serpApiKey && !App.state.settings.serpConfigured) migrateBody.serpApiKey = legacyKeys.serpApiKey;
      if (legacyKeys.apifyToken && !App.state.settings.apifyConfigured) migrateBody.apifyToken = legacyKeys.apifyToken;
      if (Object.keys(migrateBody).length) {
        try {
          await apiFetch('/api/config', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(migrateBody)
          });
          await this.refreshConfig();
        } catch {}
      }
    }
    localStorage.removeItem(this.STORAGE_KEYS_KEY);

    this.renderServerStatus();
    this.populateFields();
    this.updateKeyStatuses();
  },

  async refreshConfig() {
    try {
      const res = await apiFetch('/api/config');
      if (res.ok) {
        App.state.serverOnline = true;
        const cfg = await res.json();
        App.state.settings.serpConfigured = !!cfg.serpConfigured;
        App.state.settings.apifyConfigured = !!cfg.apifyConfigured;
        if (cfg.apifyActorId) App.state.settings.apifyActorId = cfg.apifyActorId;
        if (cfg.lmStudioUrl) App.state.settings.lmStudioUrl = cfg.lmStudioUrl;
      }
    } catch {
      App.state.serverOnline = false;
    }
  },

  renderServerStatus() {
    const banner = $('server-sync-banner');
    const title = $('server-sync-title');
    const desc = $('server-sync-desc');
    if (!banner || !title || !desc) return;

    if (App.state.serverOnline) {
      banner.className = 'callout callout-success';
      title.textContent = 'Local proxy & .env sync connected';
      desc.textContent = 'Running on 127.0.0.1:8042 — API keys are stored only in your local .env file (never in browser storage).';
    } else {
      banner.className = 'callout callout-info';
      title.textContent = 'Local server offline';
      desc.textContent = 'Run "python3 server.py" to connect to your local .env and search engines.';
    }
  },

  populateFields() {
    const serpInput = $('serpapi-key-input');
    const apifyInput = $('apify-token-input');
    if (serpInput) {
      serpInput.value = '';
      serpInput.placeholder = App.state.settings.serpConfigured ? 'Configured (leave blank to keep)' : 'Paste your SerpAPI key…';
    }
    if (apifyInput) {
      apifyInput.value = '';
      apifyInput.placeholder = App.state.settings.apifyConfigured ? 'Configured (leave blank to keep)' : 'Paste your Apify token…';
    }
    if ($('actor-id-input')) $('actor-id-input').value = App.state.settings.apifyActorId || 'streamers/youtube-scraper';
    if ($('lmstudio-url-input')) $('lmstudio-url-input').value = App.state.settings.lmStudioUrl || 'http://127.0.0.1:1234';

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
    const actor = $('actor-id-input');
    if (actor) App.state.settings.apifyActorId = actor.value.trim() || 'streamers/youtube-scraper';
    const lm = $('lmstudio-url-input');
    if (lm) App.state.settings.lmStudioUrl = lm.value.trim() || 'http://127.0.0.1:1234';

    if ($('pref-default-engine')) App.state.prefs.defaultEngine = $('pref-default-engine').value;
    if ($('pref-default-max')) App.state.prefs.defaultMaxResults = Math.max(1, Math.min(100, parseInt($('pref-default-max').value, 10) || 20));
    if ($('pref-default-autokeep')) App.state.prefs.defaultAutoKeep = $('pref-default-autokeep').checked;

    this.updateKeyStatuses();
  },

  async save(options = {}) {
    const silent = !!options.silent;
    this.syncKeysFromInputs();
    const { apifyActorId, lmStudioUrl } = App.state.settings;

    // Also update current session with saved prefs
    App.state.apiEngine = App.state.prefs.defaultEngine;
    App.state.maxResults = App.state.prefs.defaultMaxResults;
    App.state.autoKeep = App.state.prefs.defaultAutoKeep;
    if ($('api-engine-select')) $('api-engine-select').value = App.state.apiEngine;
    if ($('max-results-input')) $('max-results-input').value = App.state.maxResults;
    if ($('auto-keep-checkbox')) $('auto-keep-checkbox').checked = App.state.autoKeep;
    if ($('auto-keep-label')) $('auto-keep-label').textContent = App.state.autoKeep ? 'On' : 'Off';

    const serpVal = $('serpapi-key-input')?.value.trim() || '';
    const apifyVal = $('apify-token-input')?.value.trim() || '';
    const body = { apifyActorId, lmStudioUrl };
    if (serpVal) body.serpApiKey = serpVal;
    if (apifyVal) body.apifyToken = apifyVal;

    try {
      localStorage.setItem(this.STORAGE_PLAIN_KEY, JSON.stringify({ apifyActorId }));
      localStorage.setItem(this.STORAGE_PREFS_KEY, JSON.stringify(App.state.prefs));

      if (App.state.serverOnline) {
        const res = await apiFetch('/api/config', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body)
        });
        if (res.ok) {
          const cfg = await res.json();
          App.state.settings.serpConfigured = !!cfg.serpConfigured;
          App.state.settings.apifyConfigured = !!cfg.apifyConfigured;
          App.state.keyNeedsAttention = false;
        }
      }

      this.populateFields();
      this.updateKeyStatuses();
      if (!silent) Toast.show('Settings saved locally.', 'success');
      return true;
    } catch (err) {
      if (!silent) Toast.show('Failed to save settings: ' + err.message, 'error');
      return false;
    }
  },

  updateKeyStatuses() {
    const hasSerp = !!App.state.settings.serpConfigured;
    const hasApify = !!App.state.settings.apifyConfigured;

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
    const engineLabel = engine === 'serpapi' ? 'SerpAPI' : 'Apify';
    const hasSerp = !!App.state.settings.serpConfigured;
    const hasApify = !!App.state.settings.apifyConfigured;
    const activeReady = engine === 'serpapi' ? hasSerp : hasApify;

    // Sidebar status pill + Segmented engine dots
    const dot = $('footer-status-dot');
    const text = $('footer-status-text');
    const serpDot = $('seg-serp-dot');
    const apifyDot = $('seg-apify-dot');
    if (serpDot) serpDot.className = `status-dot ${hasSerp && !(App.state.keyNeedsAttention && engine === 'serpapi') ? 'ready' : 'unset'}`;
    if (apifyDot) apifyDot.className = `status-dot ${hasApify && !(App.state.keyNeedsAttention && engine === 'apify') ? 'ready' : 'unset'}`;
    $$('[data-engine-btn]').forEach(btn => {
      const isAct = btn.dataset.engineBtn === engine;
      btn.classList.toggle('active', isAct);
      btn.setAttribute('aria-pressed', String(isAct));
    });

    const pillBtn = $('footer-engine-status');
    if (dot && text) {
      let fullStatus = '';
      if (App.state.keyNeedsAttention) {
        dot.className = 'status-dot unset';
        text.textContent = 'Fix Key';
        fullStatus = `${engineLabel} key needs attention — click to open Settings`;
      } else if (activeReady) {
        dot.className = 'status-dot ready';
        text.textContent = engineLabel;
        fullStatus = `${engineLabel} Ready — click to open Settings`;
      } else if (hasSerp || hasApify) {
        dot.className = 'status-dot unset';
        text.textContent = 'No Key';
        fullStatus = `${engineLabel} key missing — click to open Settings`;
      } else {
        dot.className = 'status-dot unset';
        text.textContent = 'Add Key';
        fullStatus = 'Add API Key in Settings';
      }
      if (pillBtn) {
        pillBtn.title = fullStatus;
        pillBtn.setAttribute('aria-label', fullStatus);
      }
    }

    // Inline warning callout on Search panel
    const warn = $('api-key-warning');
    if (warn) {
      warn.hidden = activeReady && !App.state.keyNeedsAttention;
      if (!activeReady || App.state.keyNeedsAttention) {
        const altName = engine === 'serpapi' ? 'Apify' : 'SerpAPI';
        const altReady = engine === 'serpapi' ? hasApify : hasSerp;
        $('api-key-warning-title').textContent = App.state.keyNeedsAttention
          ? `${engineLabel} · key needs attention`
          : `${engineLabel} key not configured`;
        $('api-key-warning-msg').textContent = altReady
          ? `Update your ${engineLabel} key in Settings, or switch API Engine below to ${altName} (already configured).`
          : `Add your ${engineLabel} key in Settings to run live YouTube searches.`;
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

    const typedKey = $(engine === 'serpapi' ? 'serpapi-key-input' : 'apify-token-input')?.value.trim() || '';
    try {
      const res = await apiFetch('/api/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ engine, apiKey: typedKey })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
        if (typedKey) {
          const cfgBody = engine === 'serpapi' ? { serpApiKey: typedKey } : { apifyToken: typedKey };
          await apiFetch('/api/config', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(cfgBody)
          });
          await this.refreshConfig();
          this.populateFields();
        }
        App.state.keyNeedsAttention = false;
        this.updateKeyStatuses();
        const leftNote = data.searchesLeft != null ? ` (${data.searchesLeft} searches left)` : '';
        resultEl.textContent = `✓ Connected as ${data.account}${leftNote}.`;
        resultEl.className = 'test-result success';
      } else {
        App.state.keyNeedsAttention = true;
        this.updateReadinessUI();
        resultEl.textContent = `✗ ${data.error?.message || 'Connection failed'}`;
        resultEl.className = 'test-result error';
      }
    } catch (e) {
      resultEl.textContent = `✗ Connection failed: ${e.message}`;
      resultEl.className = 'test-result error';
    } finally {
      restoreBtn();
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

// ── Workspace Backup & Restore (Lists + Presets + Seen) ──
const WorkspaceBackup = {
  init() {
    $('workspace-export-btn')?.addEventListener('click', () => this.exportBackup());
    $('workspace-import-btn')?.addEventListener('click', () => $('workspace-import-input')?.click());
    $('workspace-import-input')?.addEventListener('change', e => this.importBackupFile(e));
  },

  buildBundle() {
    const version = document.querySelector('meta[name="app-version"]')?.content || '2.5.0';
    return {
      schema: 'yt-search-pro-workspace-v1',
      version,
      exportedAt: new Date().toISOString(),
      lists: ListsManager._toServerArray(App.state.lists || {}),
      presets: Array.isArray(App.state.savedPresets) ? App.state.savedPresets : [],
      seenByQuery: App.state.seenByQuery || {}
    };
  },

  mergeBundle(bundle) {
    if (!bundle || typeof bundle !== 'object') throw new Error('Invalid workspace backup format.');
    let addedVideos = 0;
    let addedPresets = 0;
    let mergedQueries = 0;

    if (Array.isArray(bundle.lists)) {
      const incoming = ListsManager._fromServerArray(bundle.lists);
      Object.entries(incoming).forEach(([name, items]) => {
        if (!Array.isArray(items)) return;
        if (!App.state.lists[name]) App.state.lists[name] = [];
        const exist = new Set(App.state.lists[name].map(i => i.url));
        items.forEach(item => {
          if (item?.url && !exist.has(item.url)) {
            exist.add(item.url);
            App.state.lists[name].push(item);
            addedVideos++;
          }
        });
      });
      ListsManager.save();
      ListsManager.render();
    }

    if (Array.isArray(bundle.presets)) {
      const existNames = new Set((App.state.savedPresets || []).map(p => String(p.name || '').toLowerCase()));
      bundle.presets.forEach(p => {
        const cleanName = String(p?.name || '').trim();
        if (cleanName && !existNames.has(cleanName.toLowerCase())) {
          existNames.add(cleanName.toLowerCase());
          App.state.savedPresets.push(p);
          addedPresets++;
        }
      });
      PresetsManager.persist();
      PresetsManager.render();
    }

    if (bundle.seenByQuery && typeof bundle.seenByQuery === 'object' && !Array.isArray(bundle.seenByQuery)) {
      Object.entries(bundle.seenByQuery).forEach(([qKey, ids]) => {
        if (!Array.isArray(ids)) return;
        const cur = new Set(Array.isArray(App.state.seenByQuery[qKey]) ? App.state.seenByQuery[qKey] : []);
        const before = cur.size;
        ids.forEach(id => { if (typeof id === 'string' && id) cur.add(id); });
        App.state.seenByQuery[qKey] = [...cur].slice(-SeenTracker.MAX_IDS_PER_QUERY);
        if (cur.size > before) mergedQueries++;
      });
      SeenTracker.persist();
    }

    return { addedVideos, addedPresets, mergedQueries };
  },

  exportBackup() {
    const bundle = this.buildBundle();
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `yt-search-pro-workspace-v${bundle.version}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(a.href);
    Toast.show(`Exported workspace backup (${bundle.lists.length} lists, ${bundle.presets.length} presets).`, 'success');
  },

  async importBackupFile(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      const stats = this.mergeBundle(parsed);
      Toast.show(
        `Restored workspace: +${stats.addedVideos} video${stats.addedVideos !== 1 ? 's' : ''}, +${stats.addedPresets} preset${stats.addedPresets !== 1 ? 's' : ''}.`,
        'success'
      );
    } catch (err) {
      Toast.show('Failed to restore workspace backup: ' + err.message, 'error');
    } finally {
      e.target.value = '';
    }
  }
};

// ── Command Palette (Ctrl+K) ──────────────────────────
const CommandPalette = {
  items: [],
  activeIdx: 0,

  init() {
    $('desk-cmd-btn')?.addEventListener('click', () => this.open());
    const inp = $('cmd-palette-input');
    inp?.addEventListener('input', () => {
      this.activeIdx = 0;
      this.render(inp.value);
    });
    inp?.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (this.items.length) {
          this.activeIdx = (this.activeIdx + 1) % this.items.length;
          this.syncActive();
        }
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (this.items.length) {
          this.activeIdx = (this.activeIdx - 1 + this.items.length) % this.items.length;
          this.syncActive();
        }
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const chosen = this.items[this.activeIdx];
        if (chosen) this.execute(chosen);
      }
    });
  },

  buildCommands() {
    const cmds = [
      { id: 'act-search', label: 'Focus Search Bar', category: 'Action', keywords: 'search query find', run: () => { Nav.go('search'); $('base-query-input')?.focus(); } },
      { id: 'act-radar', label: '⚡ Check All Saved Presets (Batch Radar)', category: 'Action', keywords: 'radar presets batch check all', run: () => PresetsManager.runAllRadar() },
      { id: 'act-play', label: '▷ Play Active Collection on YouTube', category: 'Action', keywords: 'play playlist queue youtube', run: () => $('tray-play-all-btn')?.click() },
      { id: 'act-digest', label: '✦ Local AI Digest (LM Studio)', category: 'Action', keywords: 'ai digest summarize lm studio local', run: () => $('tray-ai-digest-btn')?.click() },
      { id: 'act-noshorts', label: 'Filter: No Shorts (≥1m)', category: 'Filter', keywords: 'shorts duration filter length', run: () => { App.state.resultsDuration = 'no-shorts'; if ($('results-duration-select')) $('results-duration-select').value = 'no-shorts'; ResultsManager.render(); Toast.show('Filtered out Shorts (<1m).', 'info', 2000); } },
      { id: 'act-long', label: 'Filter: Long Videos (20m+)', category: 'Filter', keywords: 'long deep dive duration 20m', run: () => { App.state.resultsDuration = 'long'; if ($('results-duration-select')) $('results-duration-select').value = 'long'; ResultsManager.render(); Toast.show('Showing Long videos (20m+).', 'info', 2000); } },
      { id: 'act-theme', label: `Switch to ${App.state.theme === 'dark' ? 'Light' : 'Dark'} Theme`, category: 'Theme', keywords: 'theme dark light appearance', run: () => ThemeManager.apply(App.state.theme === 'dark' ? 'light' : 'dark', true) },
      { id: 'act-lists', label: 'Open Saved Lists', category: 'Navigate', keywords: 'lists collections saved', run: () => Nav.go('lists') },
      { id: 'act-backup', label: 'Export Full Workspace Backup (JSON)', category: 'Action', keywords: 'backup export workspace lists presets', run: () => WorkspaceBackup.exportBackup() },
      { id: 'act-settings', label: 'Open Settings & API Keys', category: 'Navigate', keywords: 'settings keys serpapi apify lm studio', run: () => Nav.go('settings') },
      { id: 'act-help', label: 'Open Help & Shortcuts', category: 'Navigate', keywords: 'help shortcuts docs guide', run: () => ModalManager.open('modal-help') }
    ];

    (App.state.savedPresets || []).forEach(p => {
      cmds.push({
        id: `preset-${p.name}`,
        label: `Load Preset: ${p.name}`,
        category: 'Preset',
        keywords: `${p.name} ${p.baseQuery || ''}`,
        run: () => {
          QueryBuilder.loadSnapshot(p);
          Nav.go('search');
          Toast.show(`Loaded preset "${p.name}".`, 'info', 2000);
        }
      });
    });

    Object.keys(App.state.lists || {}).forEach(name => {
      cmds.push({
        id: `list-${name}`,
        label: `Switch Collection: ${name} (${App.state.lists[name].length})`,
        category: 'Collection',
        keywords: `${name} collection list`,
        run: () => {
          App.state.activeTrayList = name;
          CollectionTray.render();
          ResultsManager.updateSelectionBar();
          Toast.show(`Active collection: "${name}".`, 'info', 2000);
        }
      });
    });

    return cmds;
  },

  filterCommands(commands, query) {
    const q = String(query || '').trim().toLowerCase();
    if (!q) return commands;
    const tokens = q.split(/\s+/).filter(Boolean);
    return commands.filter(c => {
      const hay = `${c.label} ${c.category} ${c.keywords || ''}`.toLowerCase();
      return tokens.every(t => hay.includes(t));
    });
  },

  open() {
    const inp = $('cmd-palette-input');
    if (inp) inp.value = '';
    this.activeIdx = 0;
    this.render('');
    ModalManager.open('modal-cmd', inp);
  },

  render(query = '') {
    const listEl = $('cmd-palette-list');
    if (!listEl) return;
    this.items = this.filterCommands(this.buildCommands(), query);
    listEl.innerHTML = '';
    if (!this.items.length) {
      listEl.innerHTML = '<div class="cmd-empty">No matching commands.</div>';
      return;
    }
    this.items.forEach((cmd, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `cmd-item${idx === this.activeIdx ? ' active' : ''}`;
      btn.setAttribute('role', 'option');
      btn.setAttribute('aria-selected', String(idx === this.activeIdx));
      btn.innerHTML = `<span>${escapeHtml(cmd.label)}</span><span class="cmd-item-cat">${escapeHtml(cmd.category)}</span>`;
      btn.addEventListener('click', () => this.execute(cmd));
      listEl.appendChild(btn);
    });
  },

  syncActive() {
    const btns = $$('#cmd-palette-list .cmd-item');
    btns.forEach((b, i) => {
      const act = i === this.activeIdx;
      b.classList.toggle('active', act);
      b.setAttribute('aria-selected', String(act));
      if (act) b.scrollIntoView({ block: 'nearest' });
    });
  },

  execute(cmd) {
    ModalManager.close('modal-cmd');
    if (typeof cmd?.run === 'function') cmd.run();
  }
};

// ── Collection Tray (Concept A) ───────────────────────
const CollectionTray = {
  _justAddedUrls: new Set(),

  init() {
    $('tray-collapse-btn')?.addEventListener('click', () => {
      const app = $('app');
      if (!app) return;
      if (window.innerWidth < 1280) {
        app.classList.toggle('tray-force-open');
      } else {
        app.classList.toggle('tray-collapsed');
      }
    });

    $('tray-new-list-btn')?.addEventListener('click', () => {
      $('create-list-name-input').value = '';
      $('create-list-urls-input').value = '';
      ModalManager.open('modal-create-list', $('create-list-name-input'));
    });

    $('tray-list-select')?.addEventListener('change', e => {
      if (e.target.value === '__new__') {
        $('tray-new-list-btn')?.click();
        this.render();
        return;
      }
      App.state.activeTrayList = e.target.value;
      this.render();
      ResultsManager.updateSelectionBar();
    });

    const dz = $('tray-drop-zone');
    if (dz) {
      dz.addEventListener('dragover', e => {
        e.preventDefault();
        dz.classList.add('drag-over');
      });
      dz.addEventListener('dragleave', () => dz.classList.remove('drag-over'));
      dz.addEventListener('drop', e => {
        e.preventDefault();
        dz.classList.remove('drag-over');
        const id = e.dataTransfer?.getData('text/plain');
        const items = App.state.selected.size > 0
          ? App.state.results.filter(r => App.state.selected.has(r.id))
          : App.state.results.filter(r => r.id === id);
        if (items.length) this.addItemsToActive(items);
      });
      const triggerDropClick = () => {
        const items = ResultsManager.getActionItems();
        if (items.length) this.addItemsToActive(items);
        else Toast.show('Select one or more videos first, then press A or click here.', 'info');
      };
      dz.addEventListener('click', triggerDropClick);
      dz.addEventListener('keydown', e => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          triggerDropClick();
        }
      });
    }

    $$('[data-tray-format]').forEach(btn => {
      btn.addEventListener('click', () => {
        App.state.trayExportFormat = btn.dataset.trayFormat;
        $$('[data-tray-format]').forEach(b => {
          const isAct = b === btn;
          b.classList.toggle('active', isAct);
          b.setAttribute('aria-pressed', String(isAct));
        });
      });
    });

    $('tray-export-copy-btn')?.addEventListener('click', () => {
      const items = this.getActiveItems();
      if (!items.length) { Toast.show('Active list is empty.', 'warn'); return; }
      ExportManager.items = items;
      ExportManager.format = App.state.trayExportFormat;
      copyToClipboard(ExportManager.formatContent());
    });

    $('tray-export-download-btn')?.addEventListener('click', () => {
      const name = this.getActiveListName() || 'youtube-collection';
      const items = this.getActiveItems();
      if (!items.length) { Toast.show('Active list is empty.', 'warn'); return; }
      ExportManager.items = items;
      ExportManager.format = App.state.trayExportFormat;
      ExportManager.sourceName = name.toLowerCase().replace(/[^a-z0-9-_]+/g, '-') || 'youtube-collection';
      ExportManager.download();
    });

    $('tray-play-all-btn')?.addEventListener('click', () => {
      const name = this.getActiveListName() || 'collection';
      const items = this.getActiveItems();
      if (!items.length) { Toast.show('Active list is empty.', 'warn'); return; }
      openYoutubePlaylist(items, `list "${name}"`);
    });

    $('tray-ai-digest-btn')?.addEventListener('click', () => {
      const name = this.getActiveListName() || 'collection';
      const items = this.getActiveItems();
      if (!items.length) { Toast.show('Active list is empty.', 'warn'); return; }
      AIDigestManager.run(name, items);
    });
  },

  getActiveListName() {
    const names = Object.keys(App.state.lists);
    if (App.state.activeTrayList && App.state.lists[App.state.activeTrayList]) {
      return App.state.activeTrayList;
    }
    if (names.length) {
      App.state.activeTrayList = names[0];
      return names[0];
    }
    return '';
  },

  getActiveItems() {
    const name = this.getActiveListName();
    return name ? (App.state.lists[name] || []) : [];
  },

  flyThumbToMosaic(resultId) {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const cardImg = document.querySelector(`.result-card[data-id="${CSS.escape(resultId)}"] .result-thumb img`);
    const mosaic = $('tray-mosaic');
    if (!cardImg || !mosaic) return;
    const srcRect = cardImg.getBoundingClientRect();
    const dstRect = mosaic.getBoundingClientRect();
    if (!srcRect.width || !dstRect.width) return;

    const ghost = document.createElement('img');
    ghost.src = cardImg.src;
    ghost.className = 'fly-thumb-ghost';
    ghost.style.left = `${srcRect.left}px`;
    ghost.style.top = `${srcRect.top}px`;
    ghost.style.width = `${srcRect.width}px`;
    ghost.style.height = `${srcRect.height}px`;
    document.body.appendChild(ghost);

    requestAnimationFrame(() => {
      const dx = dstRect.left + dstRect.width / 2 - (srcRect.left + srcRect.width / 2);
      const dy = dstRect.top + dstRect.height / 2 - (srcRect.top + srcRect.height / 2);
      ghost.style.transform = `translate(${dx}px, ${dy}px) scale(0.35)`;
      ghost.style.opacity = '0';
    });
    setTimeout(() => ghost.remove(), 340);
  },

  addItemsToActive(items) {
    if (!items.length) return;
    let name = this.getActiveListName();
    if (!name) {
      name = App.state.baseQuery.trim() || 'Saved Picks';
      ListsManager.createList(name);
      App.state.activeTrayList = name;
    }
    const added = ListsManager.addItems(name, items);
    items.forEach(i => {
      i.kept = true;
      this._justAddedUrls.add(i.url);
    });
    this.flyThumbToMosaic(items[0].id);
    App.state.selected.clear();
    ResultsManager.render();
    ResultsManager.updateBadge();
    this.render();
    setTimeout(() => {
      this._justAddedUrls.clear();
      this.render();
    }, 1200);
    const dupes = items.length - added;
    Toast.show(
      `Added ${added} video${added !== 1 ? 's' : ''} to "${name}"${dupes > 0 ? ` (${dupes} already in list)` : ''}.`,
      'success'
    );
  },

  render() {
    const sel = $('tray-list-select');
    const mosaic = $('tray-mosaic');
    const recent = $('tray-recent-items');
    const expLabel = $('tray-export-count');
    if (!sel || !mosaic || !recent) return;

    const names = Object.keys(App.state.lists);
    const active = this.getActiveListName();
    sel.innerHTML = names.length
      ? names.map(n => `<option value="${escapeHtml(n)}">${escapeHtml(n)} (${App.state.lists[n].length})</option>`).join('') +
        `<option value="__new__">+ Create new list…</option>`
      : `<option value="">No lists yet — click + New</option>`;
    if (active) sel.value = active;

    const items = this.getActiveItems();
    if (expLabel) expLabel.textContent = `EXPORT ${items.length} VIDEO${items.length !== 1 ? 'S' : ''}`;
    if ($('tray-play-all-btn')) $('tray-play-all-btn').disabled = items.length === 0;
    if ($('tray-ai-digest-btn')) $('tray-ai-digest-btn').disabled = items.length === 0;

    const latestAll = [...items].reverse();
    const thumbs = latestAll.slice(0, 3);
    mosaic.innerHTML = thumbs.length
      ? thumbs.map((i, idx) => `<img class="${idx === 0 ? 'mosaic-main' : ''}" src="${escapeHtml(i.thumbnail || thumbFromUrl(i.url) || '')}" alt="">`).join('')
      : '<div class="tray-mosaic-empty">Add videos to preview mosaic</div>';

    const latest = latestAll.slice(0, 5);
    recent.innerHTML = '';
    latest.forEach(item => {
      const row = document.createElement('div');
      row.className = `tray-item${this._justAddedUrls.has(item.url) ? ' just-added' : ''}`;
      row.innerHTML = `
        <button type="button" class="tray-item-open" title="Preview ${escapeHtml(item.title || item.url)}">
          <img src="${escapeHtml(item.thumbnail || thumbFromUrl(item.url) || '')}" alt="" loading="lazy">
          <span class="tray-item-title">${escapeHtml(item.title || item.url)}</span>
        </button>
        <button type="button" class="tray-item-remove" title="Remove from ${escapeHtml(active)}" aria-label="Remove ${escapeHtml(item.title || item.url)} from ${escapeHtml(active)}">×</button>`;
      row.querySelector('.tray-item-open').addEventListener('click', () => {
        VideoPreview.open({
          id: extractVideoId(item.url),
          title: item.title,
          url: item.url,
          channel: item.channel || '',
          views: item.views || '',
          publishedDate: item.publishedDate || ''
        });
      });
      row.querySelector('.tray-item-remove').addEventListener('click', e => {
        e.stopPropagation();
        if (active) ListsManager.deleteItem(active, item.url);
      });
      recent.appendChild(row);
    });
  }
};

// ── Initialization ─────────────────────────────────────
document.addEventListener('DOMContentLoaded', async () => {
  ThemeManager.init();
  ModalManager.init();
  ConfirmDialog.init();
  Nav.init();
  TagInputs.init();
  ExportManager.init();
  AIDigestManager.init();
  VideoPreview.init();
  ResultsManager.init();
  ListsManager.init();
  PresetsManager.init();
  CollectionTray.init();
  WorkspaceBackup.init();
  CommandPalette.init();

  // Concept A: Desk mode default + Composer Popover + Segmented Controls + Selection Bar
  $('main-content')?.classList.add('desk-active');

  $('focus-search-btn')?.addEventListener('click', () => $('base-query-input')?.focus());
  $('desk-shortcuts-btn')?.addEventListener('click', () => ModalManager.open('modal-help'));

  const ruleBtn = $('composer-add-rule-btn');
  const rulePop = $('rule-popover');
  ruleBtn?.addEventListener('click', () => {
    if (!rulePop) return;
    const open = rulePop.hidden;
    rulePop.hidden = !open;
    ruleBtn.setAttribute('aria-expanded', String(open));
    if (open) $('tag-input-and')?.focus();
  });
  $('rule-popover-close')?.addEventListener('click', () => {
    if (rulePop) rulePop.hidden = true;
    ruleBtn?.setAttribute('aria-expanded', 'false');
  });

  $('show-syntax-btn')?.addEventListener('click', () => {
    const row = $('syntax-row');
    if (!row) return;
    row.hidden = !row.hidden;
    $('show-syntax-btn').textContent = row.hidden ? 'Show syntax' : 'Hide syntax';
  });

  $$('[data-engine-btn]').forEach(btn => {
    btn.addEventListener('click', () => {
      const eng = btn.dataset.engineBtn;
      App.state.apiEngine = eng;
      if ($('api-engine-select')) $('api-engine-select').value = eng;
      SettingsManager.updateReadinessUI();
    });
  });

  $$('[data-date-btn]').forEach(btn => {
    btn.addEventListener('click', () => {
      const val = btn.dataset.dateBtn;
      App.state.dateRange = val;
      if ($('date-range-select')) $('date-range-select').value = val;
      QueryBuilder.syncDateChips();
      if ($('custom-date-range')) $('custom-date-range').hidden = val !== 'custom';
      QueryBuilder.updatePreview();
    });
  });

  $('select-all-results')?.addEventListener('change', e => {
    const visible = ResultsManager.getVisibleResults();
    if (e.target.checked) visible.forEach(r => App.state.selected.add(r.id));
    else visible.forEach(r => App.state.selected.delete(r.id));
    ResultsManager.patchSelectionUI();
  });
  $('sel-add-btn')?.addEventListener('click', () => {
    const items = ResultsManager.getActionItems();
    if (items.length) CollectionTray.addItemsToActive(items);
  });
  $('sel-keep-btn')?.addEventListener('click', () => {
    ResultsManager.getActionItems().forEach(i => { i.kept = true; });
    App.state.selected.clear();
    ResultsManager.render();
    ResultsManager.updateBadge();
  });
  $('sel-hide-btn')?.addEventListener('click', () => {
    ResultsManager.hideItemsWithUndo(ResultsManager.getActionItems());
  });
  $('sel-copy-btn')?.addEventListener('click', () => {
    const urls = ResultsManager.getActionItems().map(i => i.url).join('\n');
    if (urls) copyToClipboard(urls);
  });
  $('sel-clear-btn')?.addEventListener('click', () => ResultsManager.clearSelection());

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
    QueryBuilder.syncDateChips();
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
        if ($('serpapi-key-input')) $('serpapi-key-input').value = '';
        if ($('apify-token-input')) $('apify-token-input').value = '';
        if (App.state.serverOnline) {
          try {
            await apiFetch('/api/config', {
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
        App.state.settings.serpConfigured = false;
        App.state.settings.apifyConfigured = false;
        App.state.keyNeedsAttention = false;
        SettingsManager.populateFields();
        SettingsManager.updateKeyStatuses();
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
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      if (ModalManager.stack.includes('modal-cmd')) ModalManager.close('modal-cmd');
      else CommandPalette.open();
      return;
    }

    if (e.key === 'Escape') {
      if (ModalManager.closeTop()) return;
      if ($('rule-popover') && !$('rule-popover').hidden) {
        $('rule-popover').hidden = true;
        $('composer-add-rule-btn')?.setAttribute('aria-expanded', 'false');
        return;
      }
      if (App.state.selected.size > 0) {
        ResultsManager.clearSelection();
        return;
      }
      if (App.state.activeAbortController) APIManager.cancelActive();
      return;
    }

    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && (App.state.panel === 'search' || App.state.panel === 'results') && !ModalManager.stack.length) {
      e.preventDefault();
      APIManager.search();
      return;
    }

    if (ModalManager.stack.length || isEditableElement(document.activeElement)) return;

    if (e.key === '/') {
      e.preventDefault();
      $('base-query-input')?.focus();
    } else if (e.key === '?') {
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
    } else if (App.state.panel === 'results' || App.state.panel === 'search') {
      const lower = e.key.toLowerCase();
      if (e.key === ' ') {
        e.preventDefault();
        ResultsManager.handleKeyboard(' ');
      } else if (['j', 'k', 'a', 'x', 'd', 'p', 'o'].includes(lower)) {
        e.preventDefault();
        ResultsManager.handleKeyboard(lower);
      }
    }
  });

  // Load persisted data
  await ListsManager.load();
  await PresetsManager.load();
  await SeenTracker.load();
  QueryBuilder.loadHistory();
  await SettingsManager.init();
  QueryBuilder.updatePreview();
  ResultsManager.render();
  CollectionTray.render();
});
