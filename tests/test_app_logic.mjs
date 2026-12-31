import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

function loadAppSandbox() {
  const code = fs.readFileSync(new URL('../app.js', import.meta.url), 'utf8');
  const storage = new Map();
  const sandbox = {
    console,
    setTimeout: () => 0,
    clearTimeout: () => {},
    setInterval: () => 0,
    clearInterval: () => {},
    Date,
    RegExp,
    JSON,
    Math,
    Set,
    Map,
    Array,
    Object,
    String,
    Number,
    Boolean,
    URL,
    Blob,
    Headers: class Headers { constructor() {} set() {} },
    localStorage: {
      getItem: k => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v)),
      removeItem: k => storage.delete(k)
    },
    window: {
      innerWidth: 1440,
      matchMedia: () => ({ matches: false })
    },
    document: {
      documentElement: { setAttribute() {} },
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      createElement: () => ({
        className: '',
        innerHTML: '',
        textContent: '',
        classList: { add() {}, remove() {}, toggle() {} },
        appendChild() {},
        addEventListener() {},
        remove() {}
      }),
      addEventListener: () => {}
    },
    requestAnimationFrame: fn => fn()
  };
  vm.createContext(sandbox);
  vm.runInContext(
    code + '\n;this.__EXPORTS = { App, QueryBuilder, ExportManager, ResultsManager, ListsManager, PresetsManager, SeenTracker, CommandPalette, WorkspaceBackup, buildYoutubePlaylistUrl, parseNumericStat, parseDurationSeconds, formatNumber, extractVideoId, escapeHtml, highlightText };',
    sandbox
  );
  return sandbox.__EXPORTS;
}

test('QueryBuilder.build formats AND, OR, XOR, and NOT segments accurately', () => {
  const { App, QueryBuilder } = loadAppSandbox();
  App.state.baseQuery = 'local AI';
  const q = QueryBuilder.build({
    and: ['workflow', 'privacy'],
    or: ['LM Studio', 'Ollama'],
    xand: ['gguf'],
    xor: ['FastAPI', 'Django'],
    negative: ['sponsored', 'short clip']
  });
  assert.equal(q, 'local AI "workflow" "privacy" ("LM Studio" OR "Ollama") ("FastAPI" OR "Django") -sponsored -"short clip"');
});

test('QueryBuilder.filter enforces XAND, XOR, NOT, Unicode boundaries, and date bounds', () => {
  const { App, QueryBuilder } = loadAppSandbox();
  App.state.dateRange = '1w';
  const raw = [
    { id: '1', title: 'Python FastAPI Guide', channel: 'Dev', snippet: 'Clean workflow', publishedDate: '2 days ago' },
    { id: '2', title: 'Python FastAPI vs Django', channel: 'Dev', snippet: 'Both frameworks', publishedDate: '2 days ago' },
    { id: '3', title: 'Python Django Sponsored', channel: 'Dev', snippet: 'Paid promo', publishedDate: '2 days ago' },
    { id: '4', title: 'Python Django Deep Dive', channel: 'Dev', snippet: 'Old video', publishedDate: '3 months ago' },
    { id: '5', title: 'Pythonic Django Intro', channel: 'Dev', snippet: 'Substring only', publishedDate: '1 day ago' }
  ];
  const res = QueryBuilder.filter(raw, {
    and: [],
    or: [],
    xand: ['python'],
    xor: ['FastAPI', 'Django'],
    negative: ['sponsored']
  });
  assert.equal(res.items.length, 1);
  assert.equal(res.items[0].id, '1');
  assert.equal(res.droppedBy.xor, 1);
  assert.equal(res.droppedBy.negative, 1);
  assert.equal(res.droppedBy.date, 1);
  assert.equal(res.droppedBy.xand, 1);
});

test('QueryBuilder.filter handles 10,000 items within 250ms', () => {
  const { App, QueryBuilder } = loadAppSandbox();
  App.state.dateRange = 'any';
  const raw = Array.from({ length: 10000 }, (_, i) => ({
    id: `v${i}`,
    title: i % 2 === 0 ? `Python FastAPI tutorial ${i}` : `Rust Axum tutorial ${i}`,
    channel: 'BenchChannel',
    snippet: i % 10 === 0 ? 'sponsored review' : 'clean walkthrough',
    publishedDate: '3 days ago'
  }));
  const t0 = performance.now();
  const res = QueryBuilder.filter(raw, {
    and: [],
    or: [],
    xand: ['python'],
    xor: ['FastAPI', 'Django'],
    negative: ['sponsored']
  });
  const elapsedMs = performance.now() - t0;
  assert.equal(res.items.length, 4000);
  assert.ok(elapsedMs < 250, `10k filter took ${elapsedMs.toFixed(1)}ms (>250ms)`);
});

test('ResultsManager.getItemsToSave prefers selected items over kept items', () => {
  const { App, ResultsManager } = loadAppSandbox();
  App.state.results = [
    { id: 'a', kept: true, url: 'https://youtu.be/aaaaaaaaaaa' },
    { id: 'b', kept: null, url: 'https://youtu.be/bbbbbbbbbbb' },
    { id: 'c', kept: false, url: 'https://youtu.be/ccccccccccc' }
  ];
  App.state.selected = new Set(['b', 'c']);
  const sel = ResultsManager.getItemsToSave();
  assert.equal(sel.source, 'selected');
  assert.deepEqual(sel.items.map(i => i.id), ['b', 'c']);

  App.state.selected.clear();
  const kept = ResultsManager.getItemsToSave();
  assert.equal(kept.source, 'kept');
  assert.deepEqual(kept.items.map(i => i.id), ['a']);
});

test('ExportManager formats URLs, Markdown, and CSV with escaping and notes', () => {
  const { ExportManager } = loadAppSandbox();
  ExportManager.items = [
    { title: 'Hello [World], "Test"', channel: 'Ch,1', views: '1200', publishedDate: '1 day ago', url: 'https://youtu.be/dQw4w9WgXcQ', note: 'Key benchmark at 08:20' }
  ];
  ExportManager.format = 'urls';
  assert.equal(ExportManager.formatContent(), 'https://youtu.be/dQw4w9WgXcQ');

  ExportManager.format = 'markdown';
  assert.equal(ExportManager.formatContent(), '- [Hello World, "Test"](https://youtu.be/dQw4w9WgXcQ) — *Key benchmark at 08:20*');

  ExportManager.format = 'csv';
  const csv = ExportManager.formatContent();
  assert.ok(csv.startsWith('Title,Channel,Views,Published,URL,Notes\n'));
  assert.ok(csv.includes('"Hello [World], ""Test"""'));
  assert.ok(csv.includes('"Key benchmark at 08:20"'));
});

test('parseNumericStat and extractVideoId handle edge cases', () => {
  const { parseNumericStat, extractVideoId } = loadAppSandbox();
  assert.equal(parseNumericStat('1.5M'), 1500000);
  assert.equal(parseNumericStat('12,345'), 12345);
  assert.equal(parseNumericStat(''), 0);
  assert.equal(extractVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10s'), 'dQw4w9WgXcQ');
  assert.equal(extractVideoId('https://youtu.be/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(extractVideoId('https://www.youtube.com/shorts/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(extractVideoId('not-a-url'), '');
});

test('ResultsManager.setKept patches in-place in all-filter view without full render', () => {
  const { App, ResultsManager } = loadAppSandbox();
  App.state.resultsFilter = 'all';
  App.state.results = [{ id: 'vid1', kept: null, url: 'https://youtu.be/aaaaaaaaaaa' }];
  let renderCalls = 0;
  let patchCalls = 0;
  ResultsManager.render = () => { renderCalls++; };
  ResultsManager.patchCardState = () => { patchCalls++; return true; };
  ResultsManager.setKept('vid1', true);
  assert.equal(App.state.results[0].kept, true);
  assert.equal(patchCalls, 1);
  assert.equal(renderCalls, 0);
});

test('PresetsManager saves, updates, and deletes query templates', () => {
  const { App, PresetsManager } = loadAppSandbox();
  PresetsManager._flushToServer = async () => {};
  App.state.baseQuery = 'local llm';
  App.state.terms.and = ['workflow'];
  App.state.dateRange = '1w';

  assert.equal(PresetsManager.saveCurrent('Weekly AI'), true);
  assert.equal(App.state.savedPresets.length, 1);
  assert.equal(App.state.savedPresets[0].dateRange, '1w');

  // Case-insensitive overwrite keeps count at 1
  App.state.dateRange = '1m';
  assert.equal(PresetsManager.saveCurrent('weekly ai'), true);
  assert.equal(App.state.savedPresets.length, 1);
  assert.equal(App.state.savedPresets[0].dateRange, '1m');

  PresetsManager.deletePreset('weekly ai');
  assert.equal(App.state.savedPresets.length, 0);
});

test('buildYoutubePlaylistUrl deduplicates IDs and respects 50-video YouTube cap', () => {
  const { buildYoutubePlaylistUrl } = loadAppSandbox();
  assert.equal(buildYoutubePlaylistUrl([]).url, '');

  const dupes = [
    { url: 'https://www.youtube.com/watch?v=aaaaaaaaaaa' },
    { url: 'https://youtu.be/aaaaaaaaaaa' },
    { url: 'https://www.youtube.com/shorts/bbbbbbbbbbb' }
  ];
  const pl = buildYoutubePlaylistUrl(dupes);
  assert.equal(pl.count, 2);
  assert.equal(pl.truncated, false);
  assert.equal(pl.url, 'https://www.youtube.com/watch_videos?video_ids=aaaaaaaaaaa,bbbbbbbbbbb');

  const sixty = Array.from({ length: 60 }, (_, i) => ({
    url: `https://youtu.be/vid${String(i).padStart(8, '0')}`
  }));
  const capped = buildYoutubePlaylistUrl(sixty);
  assert.equal(capped.count, 50);
  assert.equal(capped.truncated, true);
});

test('ResultsManager.excludeChannel adds NOT tag and hides all videos from that channel', () => {
  const { App, ResultsManager } = loadAppSandbox();
  App.state.results = [
    { id: '1', channel: 'SpamTube', kept: null, url: 'https://youtu.be/aaaaaaaaaaa' },
    { id: '2', channel: 'spamtube', kept: true, url: 'https://youtu.be/bbbbbbbbbbb' },
    { id: '3', channel: 'GoodDev', kept: null, url: 'https://youtu.be/ccccccccccc' }
  ];
  App.state.selected = new Set(['1', '3']);
  const count = ResultsManager.excludeChannel('SpamTube');
  assert.equal(count, 2);
  assert.ok(App.state.terms.negative.includes('SpamTube'));
  assert.equal(App.state.results[0].kept, false);
  assert.equal(App.state.results[1].kept, false);
  assert.equal(App.state.results[2].kept, null);
  assert.equal(App.state.selected.has('1'), false);
  assert.equal(App.state.selected.has('3'), true);
});

test('SeenTracker flags only newly discovered videos on repeat runs', () => {
  const { App, SeenTracker, ResultsManager } = loadAppSandbox();
  SeenTracker.persist = () => {};

  const run1 = [
    { id: 'v1', url: 'https://youtu.be/aaaaaaaaaaa', kept: null },
    { id: 'v2', url: 'https://youtu.be/bbbbbbbbbbb', kept: null }
  ];
  const diff1 = SeenTracker.annotateAndRecord('Local   AI', run1);
  assert.equal(diff1.isRepeat, false);
  assert.equal(diff1.unseenCount, 0);
  assert.equal(run1[0]._isUnseen, false);

  const run2 = [
    { id: 'v1', url: 'https://youtu.be/aaaaaaaaaaa', kept: null },
    { id: 'v3', url: 'https://youtu.be/ccccccccccc', kept: null }
  ];
  const diff2 = SeenTracker.annotateAndRecord('local ai', run2);
  assert.equal(diff2.isRepeat, true);
  assert.equal(diff2.unseenCount, 1);
  assert.equal(run2[0]._isUnseen, false);
  assert.equal(run2[1]._isUnseen, true);

  App.state.results = run2;
  App.state.unseenOnly = true;
  assert.deepEqual(Array.from(ResultsManager.getVisibleResults().map(r => r.id)), ['v3']);
});

test('PresetsManager.mergeRadarResults deduplicates across presets and tags presetName', () => {
  const { PresetsManager } = loadAppSandbox();
  const merged = PresetsManager.mergeRadarResults([
    {
      presetName: 'Local AI',
      items: [
        { id: '1', url: 'https://youtu.be/aaaaaaaaaaa', title: 'A' },
        { id: '2', url: 'https://youtu.be/bbbbbbbbbbb', title: 'B' }
      ]
    },
    {
      presetName: 'Python',
      items: [
        { id: '3', url: 'https://www.youtube.com/watch?v=bbbbbbbbbbb', title: 'B dup' },
        { id: '4', url: 'https://youtu.be/ccccccccccc', title: 'C' }
      ]
    }
  ]);
  assert.equal(merged.length, 3);
  assert.deepEqual(Array.from(merged.map(m => m._presetName)), ['Local AI', 'Local AI', 'Python']);
});

test('parseDurationSeconds and ResultsManager duration filter + date/duration sorts', () => {
  const { App, ResultsManager, parseDurationSeconds } = loadAppSandbox();
  assert.equal(parseDurationSeconds('0:45'), 45);
  assert.equal(parseDurationSeconds('12:34'), 754);
  assert.equal(parseDurationSeconds('1:02:05'), 3725);
  assert.equal(parseDurationSeconds('LIVE'), -1);

  App.state.results = [
    { id: 'short1', url: 'https://www.youtube.com/shorts/aaaaaaaaaaa', duration: '0:40', publishedDate: '1 day ago', kept: null, _order: 0 },
    { id: 'med1', url: 'https://youtu.be/bbbbbbbbbbb', duration: '10:00', publishedDate: '5 days ago', kept: null, _order: 1 },
    { id: 'long1', url: 'https://youtu.be/ccccccccccc', duration: '45:00', publishedDate: '2 days ago', kept: null, _order: 2 }
  ];

  App.state.resultsDuration = 'no-shorts';
  assert.deepEqual(Array.from(ResultsManager.getVisibleResults().map(r => r.id)), ['med1', 'long1']);

  App.state.resultsDuration = 'long';
  assert.deepEqual(Array.from(ResultsManager.getVisibleResults().map(r => r.id)), ['long1']);

  App.state.resultsDuration = 'any';
  App.state.resultsSort = 'duration-desc';
  assert.deepEqual(Array.from(ResultsManager.getVisibleResults().map(r => r.id)), ['long1', 'med1', 'short1']);

  App.state.resultsSort = 'date-desc';
  assert.deepEqual(Array.from(ResultsManager.getVisibleResults().map(r => r.id)), ['short1', 'long1', 'med1']);
});

test('ListsManager.setItemNote updates note and triggers save', () => {
  const { App, ListsManager } = loadAppSandbox();
  ListsManager._flushToServer = async () => {};
  App.state.lists = {
    Research: [{ url: 'https://youtu.be/aaaaaaaaaaa', title: 'Demo', note: '' }]
  };
  assert.equal(ListsManager.setItemNote('Research', 'https://youtu.be/aaaaaaaaaaa', '  Great intro  '), true);
  assert.equal(App.state.lists.Research[0].note, 'Great intro');
  assert.equal(ListsManager.setItemNote('Research', 'https://youtu.be/aaaaaaaaaaa', 'Great intro'), false);
});

test('CommandPalette builds and filters commands across actions, presets, and collections', () => {
  const { App, CommandPalette } = loadAppSandbox();
  App.state.savedPresets = [{ name: 'Weekly AI', baseQuery: 'local llm' }];
  App.state.lists = { Polti: [{ url: 'https://youtu.be/aaaaaaaaaaa' }] };

  const all = CommandPalette.buildCommands();
  assert.ok(all.some(c => c.id === 'preset-Weekly AI'));
  assert.ok(all.some(c => c.id === 'list-Polti'));

  const filtered = CommandPalette.filterCommands(all, 'polti');
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].id, 'list-Polti');

  const multiToken = CommandPalette.filterCommands(all, 'ai digest');
  assert.ok(multiToken.some(c => c.id === 'act-digest'));
});

test('WorkspaceBackup builds secret-free bundle and merges lists, presets, and seen history', () => {
  const { App, WorkspaceBackup, ListsManager, PresetsManager, SeenTracker } = loadAppSandbox();
  ListsManager._flushToServer = async () => {};
  PresetsManager._flushToServer = async () => {};
  SeenTracker.persist = () => {};

  App.state.lists = { Alpha: [{ url: 'https://youtu.be/aaaaaaaaaaa', title: 'A', note: 'keep me' }] };
  App.state.savedPresets = [{ name: 'P1', baseQuery: 'llm' }];
  App.state.seenByQuery = { llm: ['aaaaaaaaaaa'] };

  const bundle = WorkspaceBackup.buildBundle();
  assert.equal(bundle.schema, 'yt-search-pro-workspace-v1');
  assert.equal('serpApiKey' in bundle, false);
  assert.equal('apifyToken' in bundle, false);
  assert.equal(bundle.lists.length, 1);

  const stats = WorkspaceBackup.mergeBundle({
    lists: [{ name: 'Alpha', items: [{ url: 'https://youtu.be/bbbbbbbbbbb', title: 'B', note: 'restored note' }] }],
    presets: [{ name: 'P2', baseQuery: 'python' }],
    seenByQuery: { llm: ['bbbbbbbbbbb'] }
  });
  assert.equal(stats.addedVideos, 1);
  assert.equal(stats.addedPresets, 1);
  assert.equal(stats.mergedQueries, 1);
  assert.equal(App.state.lists.Alpha.length, 2);
  assert.equal(App.state.lists.Alpha[1].note, 'restored note');
  assert.throws(() => WorkspaceBackup.mergeBundle(null));
});
