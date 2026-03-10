(function () {
  'use strict';

  /**
   * ADR References:
   * - ADR-041-logging-registry-and-rate-limiting
   * - ADR-043-log-viewer-checkpoint-mode
   */

  const LEVELS = ['ALL', 'ERROR', 'WARN', 'INFO', 'DEBUG', 'TRACE'];
  const LEVEL_WEIGHT = {
    TRACE: 0,
    DEBUG: 1,
    INFO: 2,
    WARN: 3,
    ERROR: 4,
    FATAL: 5
  };
  const MAX_ENTRIES = 5000;
  const MAX_DISPLAY = 500;
  const DEFAULT_CHECKPOINT_SIZE = 20;
  const PREF_STORAGE_KEY = 'macros_log_viewer_prefs_v1';

  window.ModuleViews = window.ModuleViews || {};
  try {
    if (window.ModuleViews.logs || window.ModuleViews['logs-sidebar']) {
      window.debug?.warn?.('LogsModule', 'Sidebar view already registered, skipping duplicate bootstrap');
      return;
    }
  } catch (_) {}
  window.LogsModule = window.LogsModule || {};

  function debounce(fn, delay) {
    let timer = null;
    return function debounced(...args) {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => fn.apply(this, args), delay);
    };
  }

  function formatTimestamp(ts) {
    try {
      const date = new Date(ts);
      return date.toTimeString().split(' ')[0];
    } catch (_) {
      return '00:00:00';
    }
  }

  function formatArgs(args) {
    const items = Array.isArray(args) ? args : (args === undefined ? [] : [args]);
    return items.map((entry) => {
      if (entry instanceof Error) {
        return entry.stack || `${entry.name || 'Error'}: ${entry.message}`;
      }
      if (entry && typeof entry === 'object') {
        try { return JSON.stringify(entry, null, 2); } catch (_) { return String(entry); }
      }
      return String(entry);
    }).join(' ');
  }

  function buildDetail(args) {
    const items = Array.isArray(args) ? args : [];
    const details = [];
    items.forEach((value) => {
      if (value instanceof Error) {
        details.push(value.stack || `${value.name || 'Error'}: ${value.message}`);
      } else if (value && typeof value === 'object') {
        try { details.push(JSON.stringify(value, null, 2)); } catch (_) { details.push(String(value)); }
      }
    });
    return details.length ? details.join('\n\n') : null;
  }

  function loadPrefs() {
    try {
      const stored = localStorage.getItem(PREF_STORAGE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (parsed && typeof parsed === 'object') {
          return {
            search: parsed.search || '',
            searchLevel: String(parsed.searchLevel || 'ALL').toUpperCase(),
            searchCategory: parsed.searchCategory || 'all'
          };
        }
      }
    } catch (_) {}
    return {
      search: '',
      searchLevel: 'ALL',
      searchCategory: 'all'
    };
  }

  function savePrefs(prefs) {
    try {
      localStorage.setItem(PREF_STORAGE_KEY, JSON.stringify({
        search: prefs.search,
        searchLevel: prefs.searchLevel,
        searchCategory: prefs.searchCategory
      }));
    } catch (_) {}
  }

  function clampCheckpointSize(value) {
    const num = Number(value);
    if (!Number.isFinite(num)) return DEFAULT_CHECKPOINT_SIZE;
    const floored = Math.floor(num);
    if (floored < 1) return 1;
    if (floored > MAX_DISPLAY) return MAX_DISPLAY;
    return floored;
  }

  function readCheckpointSize() {
    try {
      const settingsStore = window.SettingsStore;
      if (settingsStore && typeof settingsStore.getState === 'function') {
        const snapshot = settingsStore.getState();
        if (snapshot && Object.prototype.hasOwnProperty.call(snapshot, 'logCheckpointSize')) {
          return clampCheckpointSize(snapshot.logCheckpointSize);
        }
      }
    } catch (_) {}
    return DEFAULT_CHECKPOINT_SIZE;
  }

  function createStore() {
    const entries = [];
    const listeners = new Set();
    const knownCategories = new Set(['default', 'captured-console']);

    const initialCategories = typeof window.LoggingRegistry?.getKnownCategories === 'function'
      ? window.LoggingRegistry.getKnownCategories()
      : [];
    initialCategories.forEach((cat) => knownCategories.add(cat));

    let filterLevel = 'ALL';
    let minWeight = -Infinity;
    let filterCategory = 'all';
    let searchTerm = '';
    let initialized = false;
    let retryTimer = null;
    let subscription = null;
    let hub = null;
    let sequence = 0;
    let lastSnapshot = {
      entries: [],
      total: 0,
      categories: Array.from(knownCategories),
      filters: {
        level: filterLevel,
        category: filterCategory,
        search: searchTerm
      }
    };

    function updateThreshold() {
      minWeight = filterLevel === 'ALL' ? -Infinity : (LEVEL_WEIGHT[filterLevel] ?? -Infinity);
    }

    function normalizeEvent(event) {
      if (!event) return null;
      const levelName = String(event.level || event.levelName || 'INFO').toUpperCase();
      const weight = LEVEL_WEIGHT[levelName] ?? LEVEL_WEIGHT.INFO;
      const category = event.category || 'default';
      const timestamp = typeof event.timestamp === 'number' ? event.timestamp : Date.now();
      const args = Array.isArray(event.data) ? event.data : (event.data !== undefined ? [event.data] : []);
      const message = formatArgs(args);
      const detail = buildDetail(args);
      return {
        id: ++sequence,
        timestamp,
        level: levelName,
        weight,
        category,
        message,
        detail,
        searchBlob: `${category} ${message} ${detail || ''}`.toLowerCase()
      };
    }

    function matches(entry) {
      if (entry.weight < minWeight) return false;
      if (filterCategory !== 'all' && entry.category !== filterCategory) return false;
      if (searchTerm && !entry.searchBlob.includes(searchTerm)) return false;
      return true;
    }

    function snapshot() {
      const filtered = entries.filter(matches);
      const visible = filtered.length > MAX_DISPLAY
        ? filtered.slice(filtered.length - MAX_DISPLAY)
        : filtered.slice();
      return {
        entries: visible,
        total: entries.length,
        categories: Array.from(knownCategories).sort((a, b) => a.localeCompare(b)),
        filters: {
          level: filterLevel,
          category: filterCategory,
          search: searchTerm
        }
      };
    }

    function notify() {
      lastSnapshot = snapshot();
      listeners.forEach((handler) => {
        try { handler(lastSnapshot); } catch (_) {}
      });
    }

    function handleEvent(event) {
      const entry = normalizeEvent(event);
      if (!entry) return;
      entries.push(entry);
      knownCategories.add(entry.category);
      if (entries.length > MAX_ENTRIES) {
        entries.splice(0, entries.length - MAX_ENTRIES);
      }
      notify();
    }

    function attemptInit() {
      hub = window.LogService || window.log4js;
      if (!hub || typeof hub.onLog !== 'function') {
        retryTimer = setTimeout(attemptInit, 500);
        return;
      }
      if (retryTimer) {
        clearTimeout(retryTimer);
        retryTimer = null;
      }
      initialized = true;
      try {
        subscription = hub.onLog(handleEvent);
      } catch (error) {
        console.error('[LogViewerStore] Failed to subscribe to logging hub', error);
      }
      try {
        const buffered = typeof hub.consumeBufferedLogs === 'function'
          ? hub.consumeBufferedLogs()
          : [];
        if (Array.isArray(buffered)) {
          buffered.forEach(handleEvent);
        }
      } catch (error) {
        console.warn('[LogViewerStore] Failed to consume buffered logs', error);
      }
    }

    return {
      init() {
        if (initialized) return;
        updateThreshold();
        attemptInit();
      },
      subscribe(handler) {
        if (typeof handler !== 'function') return () => {};
        listeners.add(handler);
        try { handler(lastSnapshot); } catch (_) {}
        return () => listeners.delete(handler);
      },
      setLevel(level) {
        const upper = typeof level === 'string' ? level.toUpperCase() : 'ALL';
        filterLevel = LEVELS.includes(upper) ? upper : 'ALL';
        updateThreshold();
        notify();
      },
      setCategory(category) {
        if (!category || category === 'all') {
          filterCategory = 'all';
        } else {
          filterCategory = category;
        }
        notify();
      },
      setSearch(value) {
        searchTerm = (value || '').toLowerCase();
        notify();
      },
      getFilters() {
        return {
          level: filterLevel,
          category: filterCategory,
          search: searchTerm
        };
      },
      getKnownCategories() {
        return Array.from(knownCategories).sort((a, b) => a.localeCompare(b));
      },
      getSnapshot() {
        return {
          entries: lastSnapshot.entries.slice(),
          total: lastSnapshot.total,
          categories: [...lastSnapshot.categories],
          filters: { ...lastSnapshot.filters }
        };
      },
      getEntriesRaw() {
        return entries.slice();
      },
      clear() {
        entries.length = 0;
        notify();
      },
      getExportPayload(options = {}) {
        const filteredOnly = options.filteredOnly !== false;
        if (filteredOnly) {
          return lastSnapshot.entries.slice();
        }
        return entries.slice();
      },
      dispose() {
        if (retryTimer) {
          try { clearTimeout(retryTimer); } catch (_) {}
          retryTimer = null;
        }
        if (subscription && typeof subscription === 'function') {
          try { subscription(); } catch (_) {}
        }
        subscription = null;
        hub = null;
        listeners.clear();
        entries.length = 0;
        initialized = false;
        lastSnapshot = {
          entries: [],
          total: 0,
          categories: Array.from(knownCategories),
          filters: {
            level: filterLevel,
            category: filterCategory,
            search: searchTerm
          }
        };
      }
    };
  }

const store = createStore();
store.init();

try {
  if (typeof window !== 'undefined') {
    const previous = window.__logsStoreDebug;
    if (previous && previous !== store && typeof previous.dispose === 'function') {
      try { previous.dispose(); } catch (_) {}
    }
    window.__logsStoreDebug = store;
  }
} catch (_) {}

try {
  if (!window.__LogsViewerListenersBound) {
    const getStore = () => {
      try { return window.__logsStoreDebug || null; } catch (_) { return null; }
    };

    window.addEventListener('logs-viewer:clear', () => {
      try { getStore()?.clear?.(); } catch (_) {}
    });
    window.addEventListener('logs-viewer:copy-visible', (event) => {
      const live = getStore();
      const payload = Array.isArray(event?.detail?.entries) && event.detail.entries.length
        ? event.detail.entries
        : (live?.getSnapshot?.().entries || []);
      if (!payload.length) return;
      let serialized = '';
      try {
        serialized = payload.map((entry) => {
          const message = entry.detail
            ? `${entry.message}\n${entry.detail}`
            : entry.message;
          // Category removed from exported lines
          return `[${formatTimestamp(entry.timestamp)}] ${entry.level} ${message}`;
        }).join('\n');
      } catch (_) {}
      if (!serialized) return;
      try {
        const sharedBuffer = window.navigator?.clipboard;
        if (sharedBuffer && sharedBuffer.writeText) {
          sharedBuffer.writeText(serialized).catch(() => {});
        }
      } catch (_) {}
      if (typeof window.setSharedBuffer === 'function') {
        try { window.setSharedBuffer(serialized); } catch (_) {}
      } else {
        window.sharedClipboard = serialized;
      }
    });
    window.__LogsViewerListenersBound = true;
  }
} catch (_) {}

  function createSelect(options, defaultValue) {
    const select = document.createElement('select');
    select.className = 'log-viewer-select';
    options.forEach((option) => {
      const opt = document.createElement('option');
      opt.value = option.value;
      opt.textContent = option.label;
      select.appendChild(opt);
    });
    if (defaultValue !== undefined) {
      select.value = defaultValue;
    }
    return select;
  }

  // ADR-023: Simple custom picker overlay for dropdowns in Logs view (Linux-safe)
  function attachCustomPicker(selectEl, hostEl) {
    if (!selectEl || !hostEl) return;
    if (selectEl.__customPickerBound) return;
    selectEl.__customPickerBound = true;

    const openPicker = (byKeyboard = false) => {
      const id = `picker-${selectEl.id || 'logs-level-select'}`;
      const existing = document.getElementById(id);
      if (existing) {
        try { existing.__cleanup?.(); } catch (_) {}
        try { existing.remove(); } catch (_) {}
      }
      const hostRect = hostEl.getBoundingClientRect();
      const rect = selectEl.getBoundingClientRect();
      const picker = document.createElement('div');
      picker.id = id;
      picker.className = 'settings-dropdown';
      picker.dataset.owner = 'logs';
      picker.style.position = 'absolute';
      picker.style.left = `${Math.max(0, rect.left - hostRect.left)}px`;
      picker.style.top = `${Math.max(0, rect.bottom - hostRect.top + 4)}px`;
      picker.style.minWidth = `${Math.max(rect.width, 180)}px`;
      picker.style.maxHeight = '220px';
      picker.style.overflowY = 'auto';
      picker.style.background = 'var(--color-bg-primary, #1f1f1f)';
      picker.style.color = 'var(--color-text-primary, #d4d4d4)';
      picker.style.border = '1px solid var(--color-border-default, #3c3c3c)';
      picker.style.borderRadius = '6px';
      picker.style.boxShadow = '0 8px 24px rgba(0,0,0,0.4)';
      picker.style.zIndex = '3000';
      picker.style.padding = '4px';
      const list = document.createElement('div');
      list.setAttribute('role', 'listbox');
      list.style.display = 'flex';
      list.style.flexDirection = 'column';
      list.style.gap = '2px';
      picker.appendChild(list);

      Array.from(selectEl.options || []).forEach((opt) => {
        const item = document.createElement('div');
        item.setAttribute('role', 'option');
        item.tabIndex = 0;
        item.textContent = opt.textContent || opt.value;
        item.dataset.value = opt.value;
        item.style.padding = '6px 10px';
        item.style.borderRadius = '4px';
        item.style.cursor = 'pointer';
        item.style.outline = 'none';
        const commit = () => {
          try { selectEl.value = opt.value; selectEl.dispatchEvent(new Event('change', { bubbles: true })); } catch (_) {}
          try { picker.__cleanup?.(); } catch (_) {}
          try { picker.remove(); } catch (_) {}
        };
        item.addEventListener('click', commit);
        item.addEventListener('keydown', (e) => { if (e.key === 'Enter') commit(); });
        list.appendChild(item);
      });

      hostEl.appendChild(picker);
      const onOutside = (e) => {
        if (!picker.contains(e.target)) {
          try { picker.__cleanup?.(); } catch (_) {}
          try { picker.remove(); } catch (_) {}
        }
      };
      const onKey = (e) => {
        if (e.key === 'Escape') {
          try { picker.__cleanup?.(); } catch (_) {}
          try { picker.remove(); } catch (_) {}
        }
      };
      window.addEventListener('mousedown', onOutside, true);
      window.addEventListener('keydown', onKey, true);
      picker.__cleanup = () => {
        try { window.removeEventListener('mousedown', onOutside, true); } catch (_) {}
        try { window.removeEventListener('keydown', onKey, true); } catch (_) {}
      };
      if (byKeyboard) {
        const first = list.querySelector('[role="option"]');
        try { first && first.focus && first.focus(); } catch (_) {}
      }
    };

    selectEl.addEventListener('mousedown', (e) => { e.preventDefault(); e.stopPropagation(); openPicker(false); }, true);
    selectEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') {
        e.preventDefault(); e.stopPropagation(); openPicker(true);
      }
    });
  }

  function ensureLayout(domRefs) {
    const node = ((domRefs && domRefs.root) ? domRefs.root : document.getElementById('logs-tree-node')) || null;
    if (!node) return null;

    node.id = 'logs-tree-node';
    node.classList.add('tree-node');
    const menuContent = document.getElementById('menu_content');
    const usingPanels = !!menuContent && menuContent.dataset.layout === 'panels';
    const controller = window.explorerLayoutController;

    let container = (domRefs && domRefs.container) ? domRefs.container : node.querySelector('#logs-children');
    if (!container) {
      container = document.createElement('div');
      container.id = 'logs-children';
      node.appendChild(container);
    }
    container.classList.add('tree-node-children');
    if (controller && usingPanels) {
      try {
        controller.requestLayout('logs', { reason: 'logs:ensure-layout' });
      } catch (_) {}
      ['display', 'flex', 'flex-direction', 'min-height', 'width'].forEach((prop) => {
        try { node.style.removeProperty(prop); } catch (_) {}
        try { container.style.removeProperty(prop); } catch (_) {}
      });
      try { node.style.removeProperty('flex'); } catch (_) {}
    } else {
      node.style.display = 'flex';
      node.style.flexDirection = 'column';
      node.style.flex = '1 1 auto';
      node.style.minHeight = '0';
      node.style.width = '100%';

      container.style.display = 'flex';
      container.style.flexDirection = 'column';
      container.style.flex = '1 1 auto';
      container.style.minHeight = '0';
      container.style.width = '100%';
    }

    let root = container.querySelector('.log-viewer-root');
    if (!root) {
      container.innerHTML = '';
      root = document.createElement('div');
      root.className = 'log-viewer-root';
      container.appendChild(root);
    }

    if (!root.dataset.initialized) {
      root.dataset.initialized = 'true';
      root.innerHTML = '';

      const header = document.createElement('div');
      header.className = 'log-viewer-header';

      const titleWrap = document.createElement('div');
      titleWrap.className = 'log-viewer-title';
      const title = document.createElement('span');
      title.textContent = 'Logs';
      const count = document.createElement('span');
      count.className = 'log-viewer-count';
      count.textContent = '0';
      titleWrap.appendChild(title);
      titleWrap.appendChild(count);
      header.appendChild(titleWrap);

      const summary = document.createElement('div');
      summary.className = 'log-viewer-summary';
      summary.textContent = 'Waiting for events…';
      header.appendChild(summary);

      const searchPane = document.createElement('div');
      searchPane.className = 'log-viewer-pane search-pane active';

      const searchControls = document.createElement('div');
      searchControls.className = 'log-viewer-search-controls';

      const searchForm = document.createElement('div');
      searchForm.className = 'log-viewer-search-grid';

      const searchInputLabel = document.createElement('label');
      searchInputLabel.className = 'log-viewer-search';
      searchInputLabel.textContent = 'Search';
      const searchInput = document.createElement('input');
      searchInput.type = 'search';
      searchInput.placeholder = 'Find messages…';
      searchInputLabel.appendChild(searchInput);

      const searchLevelLabel = document.createElement('label');
      searchLevelLabel.className = 'log-viewer-field';
      searchLevelLabel.textContent = 'Level';
      const searchLevelSelect = createSelect(
        LEVELS.map((level) => ({
          value: level,
          label: level === 'ALL' ? 'All levels' : level
        })), 'ALL');
      searchLevelLabel.appendChild(searchLevelSelect);
      // Attach ADR-023 picker to Level dropdown
      try { attachCustomPicker(searchLevelSelect, root); } catch (_) {}

      // Category filter removed: show only time, level, message in rows
      const searchCategorySelect = null;

      const searchActions = document.createElement('div');
      searchActions.className = 'log-viewer-search-actions';
      const searchCheckpointButton = document.createElement('button');
      searchCheckpointButton.type = 'button';
      searchCheckpointButton.className = 'log-viewer-button secondary';
      searchCheckpointButton.textContent = 'Checkpoint';
      searchCheckpointButton.setAttribute('aria-pressed', 'false');
      const searchButton = document.createElement('button');
      searchButton.type = 'button';
      searchButton.className = 'log-viewer-button primary';
      searchButton.textContent = 'Search';
      searchActions.appendChild(searchCheckpointButton);
      searchActions.appendChild(searchButton);

      searchForm.appendChild(searchInputLabel);
      searchForm.appendChild(searchLevelLabel);
      searchControls.appendChild(searchForm);
      searchControls.appendChild(searchActions);

      const searchList = document.createElement('div');
      searchList.className = 'log-viewer-list search';
      searchList.tabIndex = 0;
      const searchRows = document.createElement('div');
      searchRows.className = 'log-viewer-rows';
      searchList.appendChild(searchRows);
      const searchEmpty = document.createElement('div');
      searchEmpty.className = 'log-viewer-empty';
      searchEmpty.textContent = 'Waiting for log events…';
      searchList.appendChild(searchEmpty);

      const searchFooter = document.createElement('div');
      searchFooter.className = 'log-viewer-footer';
      const searchStatus = document.createElement('div');
      searchStatus.className = 'log-viewer-footer-left';
      searchFooter.appendChild(searchStatus);

      searchPane.appendChild(searchControls);
      searchPane.appendChild(searchList);
      searchPane.appendChild(searchFooter);

      root.appendChild(header);
      root.appendChild(searchPane);

      root._logViewerElements = {
        root,
        headerCount: count,
        summary,
        search: {
          pane: searchPane,
          input: searchInput,
          levelSelect: searchLevelSelect,
          categorySelect: searchCategorySelect,
          button: searchButton,
          checkpointButton: searchCheckpointButton,
          list: searchList,
          rows: searchRows,
          empty: searchEmpty,
          status: searchStatus
        }
      };
    }

    return root._logViewerElements || null;
  }

  function buildRowsFragment(entries) {
    const fragment = document.createDocumentFragment();
    entries.forEach((entry) => {
      const row = document.createElement('div');
      row.className = `log-viewer-row level-${entry.level.toLowerCase()}`;

      const time = document.createElement('span');
      time.className = 'log-viewer-time';
      time.textContent = formatTimestamp(entry.timestamp);

      const level = document.createElement('span');
      level.className = 'log-viewer-level';
      level.textContent = entry.level;

      const message = document.createElement('span');
      message.className = 'log-viewer-message';
      message.textContent = entry.detail ? `${entry.message}\n${entry.detail}` : entry.message;

      row.appendChild(time);
      row.appendChild(level);
      row.appendChild(message);
      fragment.appendChild(row);
    });
    return fragment;
  }

  function renderSearch(results, searchState, elements, layoutElements, totalEntries, mode = 'search', checkpointSize = DEFAULT_CHECKPOINT_SIZE) {
    if (!elements || !layoutElements) return;
    const { rows, empty, list, status } = elements;
    const isCheckpoint = mode === 'checkpoint';
    const clampedCheckpoint = clampCheckpointSize(checkpointSize);
    const targetCount = Math.min(clampedCheckpoint, totalEntries);

    rows.innerHTML = '';
    if (!results.length) {
      if (isCheckpoint) {
        empty.textContent = totalEntries
          ? 'No recent log events.'
          : 'Waiting for log events…';
      } else if (searchState.query) {
        empty.textContent = 'No log events matched the current search.';
      } else if (totalEntries) {
        empty.textContent = 'No events match the current filters.';
      } else {
        empty.textContent = 'Waiting for log events…';
      }
      empty.style.display = 'flex';
    } else {
      empty.style.display = 'none';
      rows.appendChild(buildRowsFragment(results));
    }

    const filterPieces = [];
    if (searchState.query) filterPieces.push(`Query: "${searchState.query}"`);
    if (searchState.level && searchState.level !== 'ALL') filterPieces.push(`Level: ${searchState.level}`);
    if (searchState.category && searchState.category !== 'all') filterPieces.push(`Category: ${searchState.category}`);
    const hasFilters = filterPieces.length > 0;
    const filterSummary = hasFilters ? filterPieces.join(' • ') : '';
    const filterSuffix = hasFilters ? ` • ${filterSummary}` : '';

    let statusMessage = '';
    if (isCheckpoint) {
      if (!totalEntries) {
        statusMessage = 'No log events available.';
      } else if (!results.length) {
        statusMessage = 'No recent log events.';
      } else {
        const latest = results[results.length - 1];
        const stamp = latest ? formatTimestamp(latest.timestamp) : '';
        const configured = clampedCheckpoint;
        const visible = targetCount || results.length;
        statusMessage = `Checkpoint • Showing ${results.length} of ${visible} events`
          + (configured ? ` (size ${configured})` : '')
          + (stamp ? ` • Updated ${stamp}` : '');
      }
    } else {
      const suffix = hasFilters ? ` • ${filterSummary}` : '';
      statusMessage = `${results.length} result${results.length === 1 ? '' : 's'}${suffix}`;
    }
    status.textContent = statusMessage;

    if (layoutElements.headerCount) {
      layoutElements.headerCount.textContent = totalEntries > 999 ? '999+' : String(totalEntries);
    }
    if (layoutElements.summary) {
      if (!totalEntries) {
        layoutElements.summary.textContent = 'Waiting for events…';
      } else if (isCheckpoint) {
        layoutElements.summary.textContent = targetCount
          ? `Showing last ${targetCount} of ${totalEntries} events`
          : 'No recent log events';
      } else if (!results.length) {
        layoutElements.summary.textContent = hasFilters
          ? 'No events match the current filters'
          : 'Waiting for events…';
      } else {
        layoutElements.summary.textContent = `Showing ${results.length} of ${totalEntries} events${filterSuffix}`;
      }
    }

    requestAnimationFrame(() => {
      list.scrollTop = isCheckpoint ? list.scrollHeight : 0;
    });
  }

  function updateSelectOptions(select, categories, selected) {
    if (!select) return;
    const desired = ['all', ...categories];
    const existing = Array.from(select.options).map((option) => option.value);
    const needsUpdate = desired.length !== existing.length
      || desired.some((value, index) => value !== existing[index]);
    if (needsUpdate) {
      select.innerHTML = '';
      desired.forEach((category) => {
        const option = document.createElement('option');
        option.value = category;
        option.textContent = category === 'all' ? 'All categories' : category;
        select.appendChild(option);
      });
    }
    if (!desired.includes(selected)) {
      select.value = 'all';
    } else {
      select.value = selected;
    }
  }

  function createView() {
    const prefs = loadPrefs();
    const state = {
      unsubscribe: null,
      elements: null,
      settingsUnsubscribe: null,
      // Default to checkpoint mode
      mode: 'checkpoint',
      checkpointSize: readCheckpointSize(),
      search: {
        query: prefs.search || '',
        level: prefs.searchLevel || 'ALL',
        category: prefs.searchCategory || 'all',
        results: []
      }
    };

    function applyPrefs(elements) {
      if (!elements) return;
      elements.search.input.value = state.search.query;
      elements.search.levelSelect.value = LEVELS.includes(state.search.level) ? state.search.level : 'ALL';
      if (elements.search.categorySelect) {
        elements.search.categorySelect.value = state.search.category || 'all';
      } else {
        state.search.category = 'all';
      }
    }

    function updateModeControls(elements) {
      if (!elements) return;
      const { checkpointButton } = elements.search || {};
      if (!checkpointButton) return;
      const isCheckpoint = state.mode === 'checkpoint';
      checkpointButton.classList.toggle('active', isCheckpoint);
      checkpointButton.setAttribute('aria-pressed', isCheckpoint ? 'true' : 'false');
    }

    function executeSearch(fromInputs) {
      if (!state.elements) return;
      state.mode = 'search';
      const { search } = state.elements;
      const queryValue = (search.input.value || '').trim().toLowerCase();
      const levelValue = search.levelSelect.value || 'ALL';
      const categoryValue = search.categorySelect ? (search.categorySelect.value || 'all') : 'all';

      state.search.query = queryValue;
      state.search.level = levelValue;
      state.search.category = categoryValue;

      if (fromInputs) {
        prefs.search = state.search.query;
        prefs.searchLevel = state.search.level;
        prefs.searchCategory = state.search.category;
        savePrefs(prefs);
      }

      const rawEntries = store.getEntriesRaw();
      const results = rawEntries.filter((entry) => {
        if (state.search.level !== 'ALL' && entry.level !== state.search.level) return false;
        if (state.search.category !== 'all' && entry.category !== state.search.category) return false;
        if (state.search.query && !entry.searchBlob.includes(state.search.query)) return false;
        return true;
      });
      const trimmed = results.length > MAX_DISPLAY ? results.slice(results.length - MAX_DISPLAY) : results.slice();
      state.search.results = trimmed;
      renderSearch(trimmed, state.search, search, state.elements, rawEntries.length, 'search', state.checkpointSize);
      updateModeControls(state.elements);
      try {
        window.logsModule = window.logsModule || {};
        window.logsModule.getCurrentSnapshot = () => store.getSnapshot();
      } catch (_) {}
    }

    function refreshCheckpoint() {
      if (!state.elements) return;
      const rawEntries = store.getEntriesRaw();
      const total = rawEntries.length;
      const clamped = clampCheckpointSize(state.checkpointSize);
      const count = total > clamped ? clamped : total;
      const start = count > 0 ? total - count : total;
      const tail = rawEntries.slice(start);
      state.search.results = tail;
      renderSearch(tail, state.search, state.elements.search, state.elements, total, 'checkpoint', state.checkpointSize);
      updateModeControls(state.elements);
    }

    function showCheckpoint() {
      state.mode = 'checkpoint';
      refreshCheckpoint();
    }

    function subscribeToSettings() {
      const settingsStore = window.SettingsStore;
      if (!settingsStore || typeof settingsStore.subscribe !== 'function') {
        return;
      }
      if (state.settingsUnsubscribe) {
        try { state.settingsUnsubscribe(); } catch (_) {}
        state.settingsUnsubscribe = null;
      }
      state.settingsUnsubscribe = settingsStore.subscribe((snapshot) => {
        const nextSize = clampCheckpointSize(snapshot?.logCheckpointSize);
        if (nextSize !== state.checkpointSize) {
          state.checkpointSize = nextSize;
          if (state.mode === 'checkpoint') {
            refreshCheckpoint();
          } else {
            updateModeControls(state.elements);
          }
        }
      });
    }

    function attachEventHandlers(elements) {
      if (!elements) return;
      const { search } = elements;
      if (search.pane.dataset.handlersAttached === 'true') return;
      search.pane.dataset.handlersAttached = 'true';

      const triggerSearch = () => executeSearch(true);
      search.button.addEventListener('click', triggerSearch);
      search.input.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          triggerSearch();
        }
      });
      search.levelSelect.addEventListener('change', triggerSearch);
      if (search.categorySelect) {
        search.categorySelect.addEventListener('change', triggerSearch);
      }

      search.checkpointButton.addEventListener('click', showCheckpoint);
    }

    function mount(domRefs) {
      state.elements = ensureLayout(domRefs);
      if (!state.elements) return;

      applyPrefs(state.elements);
      const initialSnapshot = store.getSnapshot();
      // Category filter removed
      if (state.elements.search.categorySelect) {
        updateSelectOptions(
          state.elements.search.categorySelect,
          initialSnapshot.categories,
          state.search.category
        );
        state.search.category = state.elements.search.categorySelect.value || 'all';
      } else {
        state.search.category = 'all';
      }
      attachEventHandlers(state.elements);
      state.checkpointSize = readCheckpointSize();
      subscribeToSettings();
      if (state.mode === 'checkpoint') {
        showCheckpoint();
      } else {
        executeSearch(false);
      }

      if (state.unsubscribe) {
        try { state.unsubscribe(); } catch (_) {}
        state.unsubscribe = null;
      }

      state.unsubscribe = store.subscribe((payload) => {
        if (state.elements.search.categorySelect) {
          updateSelectOptions(state.elements.search.categorySelect, payload.categories, state.search.category);
          state.search.category = state.elements.search.categorySelect.value || 'all';
        } else {
          state.search.category = 'all';
        }
        if (state.mode === 'checkpoint') {
          refreshCheckpoint();
        } else {
          executeSearch(false);
        }
      });
    }

    function unmount() {
      if (state.unsubscribe) {
        try { state.unsubscribe(); } catch (_) {}
        state.unsubscribe = null;
      }
      if (state.settingsUnsubscribe) {
        try { state.settingsUnsubscribe(); } catch (_) {}
        state.settingsUnsubscribe = null;
      }
      try {
        if (typeof document !== 'undefined' && document.querySelectorAll) {
          document.querySelectorAll('.settings-dropdown[data-owner="logs"]').forEach((picker) => {
            try { picker.__cleanup?.(); } catch (_) {}
            try { picker.remove(); } catch (_) {}
          });
        }
      } catch (_) {}
    }

    return {
      mount,
      update() {},
      unmount
    };
  }

  const logViewerView = createView();
  window.ModuleViews.logs = logViewerView;
  window.ModuleViews['logs-sidebar'] = logViewerView;

  window.LogsModule.ensureSidebar = function ensureSidebar() {
    return { sidebarOutput: null, toolbar: null };
  };
  window.LogsModule.setToolbarVisible = function noop() {};
  window.LogsModule.positionToolbar = function noop() {};

  function isLogsModuleEnabled() {
    const registry = window.ModuleRegistry;
    if (!registry || typeof registry.isEnabled !== 'function') return true;
    try {
      return !!registry.isEnabled('logs');
    } catch (_) {
      return true;
    }
  }

  function notifyTreeHost() {
    try {
      window.treeHostManager?.updateSlot?.('logs', {
        pluginState: window.pluginState
      });
    } catch (_) {}
  }

  function createModulesChangedHandle() {
    let started = false;

    const start = () => {
      if (started) return;
      started = true;
      try { window.addEventListener('modules:changed', notifyTreeHost); } catch (_) {}
      try { window.__LogsSlotModuleChangedBound = true; } catch (_) {}
    };

    const dispose = () => {
      if (!started) return;
      started = false;
      try { window.removeEventListener('modules:changed', notifyTreeHost); } catch (_) {}
      try { window.__LogsSlotModuleChangedBound = false; } catch (_) {}
    };

    return { start, dispose };
  }

  try { window.__LogsSlotModuleChangedHandle?.dispose?.(); } catch (_) {}
  window.__LogsSlotModuleChangedHandle = createModulesChangedHandle();
  try { window.__LogsSlotModuleChangedHandle.start(); } catch (_) {}

  (function registerLogTreeSlot() {
    if (typeof window === 'undefined') return;
    const registry = window.treeRegistry || window.resolveSharedTreeRegistry?.();
    if (!registry || typeof registry.register !== 'function') return;
    if (typeof registry.getDescriptor === 'function' && registry.getDescriptor('logs')) return;

    try {
      registry.register({
        id: 'logs',
        priority: 90,
        requiresData: false,
        activateOnView: ['logs'],
        getPresence: () => ({ hasContent: isLogsModuleEnabled() }),
        factory: () => ({
          mount: (domRefs, context) => {
            try {
              if (!isLogsModuleEnabled()) return;
              window.ModuleViews?.logs?.mount?.(domRefs?.container, context);
            } catch (error) {
              console.error('[LogsModule] Failed to mount logs slot', error);
            }
          },
          update: (context) => {
            try {
              if (!isLogsModuleEnabled()) return;
              window.ModuleViews?.logs?.update?.(context);
            } catch (error) {
              console.error('[LogsModule] Failed to update logs slot', error);
            }
          },
          unmount: (domRefs) => {
            try {
              window.ModuleViews?.logs?.unmount?.(domRefs?.container);
            } catch (error) {
              console.error('[LogsModule] Failed to unmount logs slot', error);
            }
          }
        })
      });
      notifyTreeHost();
    } catch (error) {
      console.error('[LogsModule] Tree slot registration failed', error);
    }
  })();
})();
