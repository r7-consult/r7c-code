(function () {
  window.ModuleViews = window.ModuleViews || {};
  try {
    if (window.ModuleViews.examples) {
      window.debug?.warn?.('ExamplesModule', 'Sidebar view already registered, skipping duplicate bootstrap');
      return;
    }
  } catch (_) {}
  // Examples sidebar boot helpers
  const sidebarUtils = window.MacroSidebarUtils || {};

  /**
   * ADR References:
   * - ADR-028-plugin-examples-architecture
   * - ADR-049-explorer-examples-height-stabilization
   */
  const { commitTreeFragment: sharedCommit, showContextMenu: sharedMenu } = sidebarUtils;
  const mountTreeFragment = typeof sharedCommit === 'function' ? sharedCommit : null;
  const presentContextMenu = typeof sharedMenu === 'function'
    ? (config) => sharedMenu(config)
    : null;
  const registerTreeSlot = typeof sidebarUtils.registerTreeSlot === 'function'
    ? sidebarUtils.registerTreeSlot
    : null;

  const STATIC_CATEGORY_ORDER = [
    'Examples',
    'Api',
    'ApiRange',
    'ApiWorksheet',
    'ApiChart',
    'ApiComment',
    'ApiWorksheetFunction',
    'ApiFont',
    'ApiCustomProperties'
  ];

  let cachedCategoryNames = null;
  let storedExpansionState = {};
  let forcedExpansionState = null;

  function getExamplesRoot(container) {
    return container?.closest?.('[data-tree-slot-container="examples"]')
      || container?.closest?.('[data-tree-slot="examples"]')
      || document.querySelector('[data-tree-slot-container="examples"]')
      || document.querySelector('[data-tree-slot="examples"]')
      || document.getElementById('examples-tree-node')
      || document.getElementById('examples-children')
      || container?.parentElement
      || document;
  }

  function escapeCategorySelector(category) {
    if (typeof window !== 'undefined' && window.CSS && typeof window.CSS.escape === 'function') {
      return window.CSS.escape(category);
    }
    return String(category).replace(/(["\\])/g, '\\$1');
  }

  function recordExamplesEvent(eventType, payload = {}) {
    try {
      const target = typeof window !== 'undefined' ? window : globalThis;
      if (!target.__ExplorerSlotMetrics || typeof target.__ExplorerSlotMetrics !== 'object') {
        target.__ExplorerSlotMetrics = { events: [] };
      } else if (!Array.isArray(target.__ExplorerSlotMetrics.events)) {
        target.__ExplorerSlotMetrics.events = [];
      }
      const events = target.__ExplorerSlotMetrics.events;
      events.push(Object.assign({
        eventType,
        source: 'examples-module',
        timestamp: new Date().toISOString()
      }, payload));
      if (events.length > 200) events.shift();
    } catch (_) {}
    try {
      window.debug?.info?.('ExamplesModule', eventType, payload);
    } catch (_) {}
  }

  function isExamplesV2Enabled () {
    try {
      if (window.featureFlagService?.isEnabled?.('EXPLORER_EXAMPLES_V2')) return true
    } catch (_) {}
    try {
      if (typeof window.ENABLE_EXPLORER_EXAMPLES_V2 === 'boolean') {
        return !!window.ENABLE_EXPLORER_EXAMPLES_V2
      }
    } catch (_) {}
    return false
  }

  // ADR-023: Custom dropdown overlay for selects inside Examples explorer
  function openExamplesSelectPicker (selectEl, hostEl, byKeyboard) {
    if (!selectEl || !hostEl) return;
    const id = `picker-${selectEl.id || selectEl.name || selectEl.className || 'examples-select'}`;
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
    picker.dataset.owner = 'examples';
    picker.style.position = 'absolute';
    picker.style.left = `${Math.max(0, rect.left - hostRect.left)}px`;
    picker.style.top = `${Math.max(0, rect.bottom - hostRect.top + 4)}px`;
    picker.style.minWidth = `${Math.max(rect.width, 200)}px`;
    picker.style.maxHeight = '240px';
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

    const buildItem = (opt) => {
      const item = document.createElement('div');
      item.setAttribute('role', 'option');
      item.tabIndex = 0;
      item.textContent = opt.textContent || opt.value;
      item.dataset.value = opt.value;
      item.style.padding = '6px 10px';
      item.style.borderRadius = '4px';
      item.style.cursor = 'pointer';
      item.style.outline = 'none';
      const isActive = selectEl.value === opt.value;
      item.style.background = isActive ? 'var(--vscode-list-focusBackground,#094771)' : 'transparent';
      item.style.color = isActive ? 'var(--vscode-list-focusForeground,#ffffff)' : 'var(--vscode-foreground,#d4d4d4)';
      item.addEventListener('mouseenter', () => {
        item.style.background = 'var(--vscode-list-hoverBackground, rgba(255,255,255,0.08))';
      });
      item.addEventListener('mouseleave', () => {
        const active = (selectEl.value === opt.value);
        item.style.background = active ? 'var(--vscode-list-focusBackground,#094771)' : 'transparent';
        item.style.color = active ? 'var(--vscode-list-focusForeground,#ffffff)' : 'var(--vscode-foreground,#d4d4d4)';
      });
      const commit = () => {
        try {
          selectEl.value = opt.value;
          const ev = new Event('change', { bubbles: true });
          selectEl.dispatchEvent(ev);
        } catch (_) {}
        try { picker.__cleanup?.(); } catch (_) {}
        try { picker.remove(); } catch (_) {}
      };
      item.addEventListener('click', commit);
      item.addEventListener('keydown', (e) => { if (e.key === 'Enter') commit(); });
      return item;
    };

    Array.from(selectEl.options || []).forEach((opt) => {
      list.appendChild(buildItem(opt));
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
    picker.__cleanup = () => {
      try { window.removeEventListener('mousedown', onOutside, true); } catch (_) {}
      try { window.removeEventListener('keydown', onKey, true); } catch (_) {}
    };
    window.addEventListener('mousedown', onOutside, true);
    window.addEventListener('keydown', onKey, true);

    if (byKeyboard) {
      const active = list.querySelector('[role="option"]');
      try { active && active.focus && active.focus(); } catch (_) {}
    }
  }

  function attachExamplesCustomPicker (selectEl, hostEl) {
    if (!selectEl || !hostEl) return;
    if (selectEl.__examplesPickerBound) return;
    selectEl.__examplesPickerBound = true;
    selectEl.addEventListener('mousedown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      openExamplesSelectPicker(selectEl, hostEl, false);
    }, true);
    selectEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') {
        e.preventDefault();
        e.stopPropagation();
        openExamplesSelectPicker(selectEl, hostEl, true);
      }
    });
  }

  function resolveExamplesArray (ctx) {
    const source = ctx?.pluginState || window.pluginState
    if (!source || typeof source.getExamples !== 'function') {
      return []
    }
    try {
      return source.getExamples() || []
    } catch (_) {
      return []
    }
  }

  function renderExamplesTreeV2 (ctx = {}) {
    const container = ctx.container
      || document.getElementById('examples-children')
      || document.querySelector('[data-tree-slot-container="examples"]');
    if (!container) return;

    const examples = resolveExamplesArray(ctx);
    const grouped = examples.reduce((acc, macro) => {
      const category = macro?.category || 'Examples';
      (acc[category] = acc[category] || []).push(macro);
      return acc;
    }, {});

    const categories = Object.keys(grouped).sort((a, b) => a.localeCompare(b));
    if (!categories.includes('Examples')) categories.unshift('Examples');

    const fragment = document.createDocumentFragment();

    // Health check summary host
    const summaryHost = document.createElement('div');
    summaryHost.id = 'examples-health-check-summary';
    fragment.appendChild(summaryHost);
    try {
      renderHealthCheckSummary(summaryHost);
    } catch (_) {}

    let index = 0;

    if (!categories.length) {
      const placeholder = document.createElement('div');
      placeholder.className = 'examples-v2-empty';
      placeholder.textContent = '— No examples available —';
      fragment.appendChild(placeholder);
    } else {
      categories.forEach((category) => {
        const macros = grouped[category] || [];
        const header = document.createElement('div');
        header.className = 'examples-v2-category';
        header.textContent = `${category} (${macros.length})`;
        fragment.appendChild(header);

        if (!macros.length) {
          const empty = document.createElement('div');
          empty.className = 'examples-v2-empty';
          empty.textContent = '— No examples available —';
          fragment.appendChild(empty);
          return;
        }

        macros.forEach((macro) => {
          const item = document.createElement('div');
          item.className = 'examples-v2-item';
          item.id = `examples-v2-item-${index}`;
          item.textContent = macro?.name || `Example ${index + 1}`;
          item.setAttribute('onclick', `window.handleExampleClick && window.handleExampleClick(${index});`);
          item.setAttribute('oncontextmenu', `window.showExampleContextMenu && window.showExampleContextMenu(${index}, event); return false;`);
          fragment.appendChild(item);
          index += 1;
        });
      });
    }

    container.replaceChildren(fragment);

    try {
      const count = document.getElementById('examples-count');
      if (count) count.textContent = examples.length;
    } catch (_) {}

    try {
      sidebarUtils.ensureNativeWheel?.(container);
    } catch (_) {}

    try {
      window.treeHostManager?.updateSlotMetadata?.('examples', {
        childCount: examples.length,
        categories: categories.length,
        lastRender: new Date().toISOString()
      });
    } catch (_) {}

    recordExamplesEvent('examples:render:v2', {
      exampleCount: examples.length,
      categoryCount: categories.length
    });
  }

  function queryCategoryHeader(root, category) {
    const escaped = escapeCategorySelector(category);
    return root.querySelector(`.examples-category-header[data-category="${escaped}"]`)
      || root.querySelector(`#category-${category}`);
  }

  function queryCategoryItems(root, category) {
    const escaped = escapeCategorySelector(category);
    return root.querySelector(`.examples-category-items[data-category="${escaped}"]`)
      || root.querySelector(`#category-items-${category}`);
  }

  function captureExpansionState(container) {
    const state = Object.create(null);
    if (!container) return state;
    const root = getExamplesRoot(container);
    const headers = root ? root.querySelectorAll('.examples-category-header') : [];
    headers.forEach(header => {
      const category = header?.dataset?.category
        || (header.id && header.id.startsWith('category-') ? header.id.slice('category-'.length) : null);
      if (!category) return;
      const items = queryCategoryItems(root, category);
      if (!items) return;
      const arrow = header.querySelector('.examples-category-arrow');
      const expanded = items.classList.contains('expanded') || items.style.display !== 'none';
      state[category] = expanded ? 'expanded' : 'collapsed';
      header.classList.remove('expanded', 'collapsed');
      header.classList.add(state[category]);
      if (arrow) {
        arrow.textContent = expanded ? '▼' : '▶';
      }
    });
    return state;
  }

  function restoreExpansionState(container, state) {
    if (!container || !state) return;
    const root = getExamplesRoot(container);
    Object.keys(state).forEach((category) => {
      const items = queryCategoryItems(root, category);
      const header = queryCategoryHeader(root, category);
      if (!items || !header) return;
      const arrow = header.querySelector('.examples-category-arrow');
      if (state[category] === 'collapsed') {
        items.classList.remove('expanded');
        items.classList.add('collapsed');
        items.style.display = 'none';
        header.classList.remove('expanded');
        header.classList.add('collapsed');
        if (arrow) arrow.textContent = '▶';
      } else {
        items.classList.remove('collapsed');
        items.classList.add('expanded');
        items.style.display = 'block';
        header.classList.remove('collapsed');
        header.classList.add('expanded');
        if (arrow) arrow.textContent = '▼';
      }
    });
  }

  function ensureStoredExpansionState() {
    if (!storedExpansionState || typeof storedExpansionState !== 'object') {
      storedExpansionState = {};
    }
    return storedExpansionState;
  }

  function getStoredValue(category) {
    const state = ensureStoredExpansionState();
    if (Object.prototype.hasOwnProperty.call(state, category)) {
      return state[category];
    }
    return null;
  }

  function setCategoryExpanded(category, shouldExpand) {
    if (!category || category === 'Examples') {
      return false;
    }
    const state = ensureStoredExpansionState();
    const next = shouldExpand ? 'expanded' : 'collapsed';
    if (state[category] === next) {
      return false;
    }
    state[category] = next;
    window.debug?.info('ExamplesModule', 'setCategoryExpanded', { category, expanded: shouldExpand });
    return true;
  }

  function isCategoryExpanded(category, fallback = true) {
    if (!category || category === 'Examples') return true;
    const stored = getStoredValue(category);
    if (stored) {
      return stored === 'expanded';
    }
    return fallback;
  }

  function getKnownCategories() {
    const categories = new Set(Object.keys(ensureStoredExpansionState()))
    const examples = window.pluginState?.getExamples?.() || []
    examples.forEach((macro) => {
      categories.add(macro?.category || 'Examples')
    })

    const root = getExamplesRoot(
      document.querySelector('[data-tree-slot-container="examples"]')
      || document.querySelector('[data-tree-slot="examples"]')
      || document.getElementById('examples-children')
    )
    if (root) {
      root.querySelectorAll('.examples-category-header').forEach((header) => {
        const category = header.dataset?.category || (header.id && header.id.startsWith('category-') ? header.id.slice('category-'.length) : null)
        if (category) categories.add(category)
      })
    }

    const result = Array.from(categories).filter((category) => category && category !== 'Examples')
    window.debug?.info('ExamplesModule', 'getKnownCategories', { count: result.length })
    return result
  }

  function toggleCategory(category) {
    const expanded = isCategoryExpanded(category);
    const changed = setCategoryExpanded(category, !expanded);
    if (changed) {
      window.debug?.info('ExamplesModule', 'toggleCategory', { category, expanded: !expanded });
    }
    return changed;
  }

  function setAllCategories(expand) {
    let changed = false;
    getKnownCategories().forEach((category) => {
      changed = setCategoryExpanded(category, expand) || changed;
    });
    if (expand) {
      ensureStoredExpansionState().Examples = 'expanded'
    } else {
      ensureStoredExpansionState().Examples = 'collapsed'
    }
    window.debug?.info('ExamplesModule', expand ? 'expandAllCategories' : 'collapseAllCategories', {
      changed,
      categories: Object.keys(storedExpansionState || {})
    });
    return changed;
  }

  /**
   * Render a lightweight Examples Health Check summary panel
   * inside the provided host element.
   */
  function renderHealthCheckSummary (container) {
    if (!container) return;
    const root = container;
    root.id = root.id || 'examples-health-check-summary';
    root.className = 'examples-health-check-summary';

    const svc = window.ExamplesHealthCheckService;
    const batch = svc && typeof svc.getCurrentBatch === 'function'
      ? svc.getCurrentBatch()
      : null;
    let history = [];
    if ((!batch || !batch.id) && svc && typeof svc.getHistory === 'function') {
      try {
        const runs = svc.getHistory() || [];
        if (Array.isArray(runs) && runs.length) {
          history = runs.slice();
        }
      } catch (_) {}
    }

    const includeLintWarnings = (window.__ExamplesHealthCheckIncludeLintWarnings !== false);
    const includeLintErrors = (window.__ExamplesHealthCheckIncludeLintErrors !== false);

    // Derive current category for optional scoped runs
    let currentCategory = null;
    try {
      const ps = window.pluginState;
      const state = ps && typeof ps.getState === 'function' ? ps.getState() : null;
      const currentIndex = state && state.examples && typeof state.examples.current === 'number'
        ? state.examples.current
        : -1;
      const examples = ps && typeof ps.getExamples === 'function' ? ps.getExamples() : [];
      if (currentIndex >= 0 && Array.isArray(examples) && examples[currentIndex]) {
        currentCategory = examples[currentIndex].category || 'Examples';
      }
    } catch (_) {}

    const scopeValue = (window.__ExamplesHealthCheckScope || 'all').toString();

    // Multi-category selection for custom scope
    let customCategories = Array.isArray(window.__ExamplesHealthCheckScopeCategories)
      ? window.__ExamplesHealthCheckScopeCategories.slice()
      : [];

    async function ensureExamplesHealthCheckSafety () {
      try {
        try {
          console.log('[ExamplesHealthCheck] safety:enter');
        } catch (_) {}

        // In developer mode, bypass the confirmation dialog entirely so that
        // automated and local test runs are not blocked by UI prompts.
        try {
          const isDevMode = typeof window !== 'undefined' &&
            window.localStorage &&
            window.localStorage.getItem('developerMode') === 'true';
          if (isDevMode) {
            console.log('[ExamplesHealthCheck] safety:dev-mode-bypass');
            window.__ExamplesHealthCheckSafetyConfirmed = true;
            return true;
          }
        } catch (_) {}

        if (window.__ExamplesHealthCheckSafetyConfirmed === true) {
          try {
            console.log('[ExamplesHealthCheck] safety:already-confirmed');
          } catch (_) {}
          return true;
        }
        let sheetCount = null;
        if (window.CurrentDocumentAPI && typeof window.CurrentDocumentAPI.getSnapshot === 'function') {
          try {
            const resp = await window.CurrentDocumentAPI.getSnapshot();
            if (resp && resp.ok && resp.snapshot && Array.isArray(resp.snapshot.sheets)) {
              sheetCount = resp.snapshot.sheets.length;
            }
          } catch (_) {}
        }
        let approxTotal = 0;
        let categoryCount = 0;
        try {
          const examples = window.pluginState?.getExamples?.() || [];
          const scope = (window.__ExamplesHealthCheckScope || 'all').toString();
          let allowed = null;
          if (scope === 'current' && currentCategory) {
            allowed = new Set([currentCategory]);
          } else if (scope === 'custom' && Array.isArray(window.__ExamplesHealthCheckScopeCategories) && window.__ExamplesHealthCheckScopeCategories.length) {
            allowed = new Set(window.__ExamplesHealthCheckScopeCategories.map(String));
          }
          const cats = new Set();
          examples.forEach(function (macro) {
            const cat = macro && macro.category ? String(macro.category) : 'Examples';
            if (allowed && !allowed.has(cat)) return;
            approxTotal += 1;
            cats.add(cat);
          });
          categoryCount = cats.size;
        } catch (_) {}

        let scopeLine = '';
        if (approxTotal > 0) {
          scopeLine = 'This will run about ' + approxTotal + ' example(s)'
            + (categoryCount > 0 ? ' across ' + categoryCount + ' categor' + (categoryCount === 1 ? 'y' : 'ies') : '')
            + '.\n';
        }

        let message = 'Examples Health Check executes macros that may write to sheets, ranges, or charts.\n'
          + scopeLine
          + 'Prefer running it in a scratch workbook or ensure you have a backup.\n\n'
          + 'Continue running Examples Health Check?';

        if (sheetCount != null && sheetCount > 1) {
          message = 'This workbook has multiple sheets and may contain real data.\n\n'
            + scopeLine
            + 'Examples Health Check executes macros that may modify the document.\n'
            + 'Prefer running it in a scratch workbook or ensure you have a backup.\n\n'
            + 'Run Examples Health Check anyway?';
        }
        try {
          console.log('[ExamplesHealthCheck] safety:show-confirm', {
            sheetCount,
            approxTotal,
            categoryCount,
            scope: (window.__ExamplesHealthCheckScope || 'all').toString()
          });
        } catch (_) {}
        const ok = typeof window.confirm === 'function' ? window.confirm(message) : true;
        try {
          console.log('[ExamplesHealthCheck] safety:result', { ok });
        } catch (_) {}
        if (!ok) return false;
        window.__ExamplesHealthCheckSafetyConfirmed = true;
        return true;
      } catch (_) {
        return true;
      }
    }

    const btnLabel = batch && batch.status === 'running'
      ? 'Cancel Health Check'
      : 'Run Health Check';

    const total = batch && typeof batch.total === 'number' ? batch.total : 0;
    const completed = batch && typeof batch.completed === 'number' ? batch.completed : 0;
    const failed = batch && typeof batch.failed === 'number' ? batch.failed : 0;
    const passed = total > 0 ? (total - failed) : 0;

    let statusText = '';
    if (!batch || !batch.id) {
      if (history && history.length) {
        const last = history[0];
        const failedLast = typeof last.failed === 'number' ? last.failed : 0;
        const totalLast = typeof last.total === 'number' ? last.total : 0;
        const outcome = last.outcome || (failedLast > 0 ? 'issues_found' : 'all_ok');
        const label = outcome === 'issues_found'
          ? (failedLast === 1 ? '1 issue' : `${failedLast} issues`)
          : 'All OK';
        statusText = `Last run: ${label} (${failedLast}/${totalLast} failed)`;
      } else {
        statusText = 'No health check run yet';
      }
    } else {
      statusText = `Status: ${batch.status}, ${completed}/${total} checked, Passed: ${passed}, Failed: ${failed}`;
    }

    const hasHistory = Array.isArray(history) && history.length > 0;
    const hasCurrentBatch = !!(batch && batch.id);
    const hasAnyRun = hasHistory || hasCurrentBatch;

    let pillText = 'Not run';
    let pillClass = '';
    if (batch && total > 0) {
      if (failed > 0) {
        pillText = failed === 1 ? '1 issue' : `${failed} issues`;
        pillClass = 'issues';
      } else {
        pillText = 'All OK';
        pillClass = 'ok';
      }
    } else if (!batch && history && history.length) {
      const last = history[0];
      const failedLast = typeof last.failed === 'number' ? last.failed : 0;
      const totalLast = typeof last.total === 'number' ? last.total : 0;
      if (failedLast > 0) {
        pillText = failedLast === 1 ? '1 issue' : `${failedLast} issues`;
        pillClass = 'issues';
      } else if (totalLast > 0) {
        pillText = 'All OK';
        pillClass = 'ok';
      }
    }

    root.innerHTML = '';
    // Default: accordion is collapsed until user expands it
    if (typeof window.__ExamplesHealthCheckCollapsed === 'undefined') {
      window.__ExamplesHealthCheckCollapsed = true;
    }
    const collapsed = window.__ExamplesHealthCheckCollapsed !== false;
    if (collapsed) {
      try { root.classList.add('collapsed'); } catch (_) {}
    } else {
      try { root.classList.remove('collapsed'); } catch (_) {}
    }

    const header = document.createElement('div');
    header.className = 'examples-health-check-header' + (collapsed ? ' collapsed' : '');
    const headerIcon = document.createElement('span');
    headerIcon.className = 'examples-health-check-header-icon';
    headerIcon.textContent = 'HC';
    header.appendChild(headerIcon);
    const headerTitle = document.createElement('span');
    headerTitle.className = 'examples-health-check-header-title';
    headerTitle.textContent = 'Examples Health Check';
    header.appendChild(headerTitle);
    const headerPill = document.createElement('span');
    headerPill.className = 'examples-health-check-header-pill' + (pillClass ? ' ' + pillClass : '');
    headerPill.textContent = pillText;
    header.appendChild(headerPill);
    const headerToggle = document.createElement('span');
    headerToggle.className = 'examples-health-check-header-toggle';
    headerToggle.textContent = collapsed ? '▶' : '▼';
    header.appendChild(headerToggle);
    header.onclick = function () {
      const next = !(window.__ExamplesHealthCheckCollapsed === true);
      window.__ExamplesHealthCheckCollapsed = next;
      try { requestExamplesRefresh('health-check-toggle'); } catch (_) {}
    };
    root.appendChild(header);

    const host = document.createElement('div');
    host.className = 'examples-health-check-body';
    if (collapsed) host.style.display = 'none';
    root.appendChild(host);

    const warning = document.createElement('div');
    warning.className = 'examples-health-check-warning';
    warning.textContent = 'Runs examples in the current document. Prefer a scratch workbook.';
    host.appendChild(warning);

    const status = document.createElement('div');
    status.className = 'examples-health-check-status';
    status.textContent = statusText;
    host.appendChild(status);

    // Optional: show last pinned audit summary (from ExamplesRunReportService)
    try {
      const reportSvc = window.ExamplesRunReportService;
      if (reportSvc && typeof reportSvc.getLatestAuditSummary === 'function') {
        const summary = reportSvc.getLatestAuditSummary();
        if (summary && summary.batchId) {
          const auditEl = document.createElement('div');
          auditEl.className = 'examples-health-check-audit-summary';
          const parts = [];
          const totalAudit = typeof summary.total === 'number' ? summary.total : null;
          const failedAudit = typeof summary.failed === 'number' ? summary.failed : null;
          if (totalAudit != null) parts.push(`total ${totalAudit}`);
          if (failedAudit != null) parts.push(`failed ${failedAudit}`);
          const suffix = parts.length ? parts.join(', ') : 'no summary';
          auditEl.textContent = `Last audit report: ${suffix}`;
          host.appendChild(auditEl);
        }
      }
    } catch (_) {}

    if (batch && total > 0) {
      const barHost = document.createElement('div');
      barHost.className = 'examples-health-check-progress';
      const bar = document.createElement('div');
      bar.className = 'examples-health-check-progress-bar';
      const pct = Math.max(0, Math.min(100, Math.round((completed / total) * 100)));
      bar.style.width = pct + '%';
      barHost.appendChild(bar);
      host.appendChild(barHost);
    }

    // Scope selector (all vs current category)
    const scopeHost = document.createElement('div');
    scopeHost.className = 'examples-health-check-scope';
    const scopeLabel = document.createElement('span');
    scopeLabel.textContent = 'Scope: ';
    scopeHost.appendChild(scopeLabel);
    const scopeSelect = document.createElement('select');
    scopeSelect.className = 'examples-health-check-scope-select';
    [['all', 'All categories']].forEach(function (opt) {
      const o = document.createElement('option');
      o.value = opt[0];
      o.textContent = opt[1];
      if (opt[0] === scopeValue) o.selected = true;
      scopeSelect.appendChild(o);
    });
    if (currentCategory) {
      const o = document.createElement('option');
      o.value = 'current';
      o.textContent = 'Current category (' + currentCategory + ')';
      if (scopeValue === 'current') o.selected = true;
      scopeSelect.appendChild(o);
    }
    // Custom multi-category scope (advanced)
    const allCategories = typeof getKnownCategories === 'function'
      ? getKnownCategories()
      : [];
    if (allCategories && allCategories.length) {
      const o = document.createElement('option');
      o.value = 'custom';
      o.textContent = 'Custom categories…';
      if (scopeValue === 'custom') o.selected = true;
      scopeSelect.appendChild(o);
    }
    scopeSelect.onchange = function () {
      window.__ExamplesHealthCheckScope = scopeSelect.value || 'all';
      try { requestExamplesRefresh('health-check-scope-change'); } catch (_) {}
    };
    scopeHost.appendChild(scopeSelect);
    host.appendChild(scopeHost);

    // ADR-023: Use custom picker overlay for scope dropdown
    try {
      const root = getExamplesRoot(host);
      if (root) attachExamplesCustomPicker(scopeSelect, root);
    } catch (_) {}

    // Advanced filters container (custom categories + lint execution flags)
    let advancedOpen = window.__ExamplesHealthCheckAdvancedOpen === true;
    const advancedToggle = document.createElement('button');
    advancedToggle.type = 'button';
    advancedToggle.className = 'examples-health-check-advanced-toggle';
    advancedToggle.textContent = advancedOpen ? 'Hide advanced filters' : 'Show advanced filters…';
    advancedToggle.onclick = function () {
      advancedOpen = !advancedOpen;
      window.__ExamplesHealthCheckAdvancedOpen = advancedOpen;
      try { requestExamplesRefresh('health-check-advanced-toggle'); } catch (_) {}
    };
    host.appendChild(advancedToggle);

    const advancedHost = document.createElement('div');
    advancedHost.className = 'examples-health-check-advanced';
    if (!advancedOpen) advancedHost.style.display = 'none';
    host.appendChild(advancedHost);

    // Custom categories multi-select when scope === 'custom'
    if (scopeValue === 'custom' && allCategories && allCategories.length) {
      const customHost = document.createElement('div');
      customHost.className = 'examples-health-check-scope-custom';
      const lbl = document.createElement('span');
      lbl.textContent = 'Categories:';
      customHost.appendChild(lbl);
      const multi = document.createElement('select');
      multi.multiple = true;
      multi.size = Math.min(6, allCategories.length);
      multi.className = 'examples-health-check-categories-select';
      allCategories.forEach(function (cat) {
        const o = document.createElement('option');
        o.value = cat;
        o.textContent = cat;
        if (customCategories.indexOf(cat) !== -1) o.selected = true;
        multi.appendChild(o);
      });
      multi.onchange = function () {
        const next = [];
        Array.prototype.forEach.call(multi.options, function (opt) {
          if (opt.selected && opt.value) next.push(opt.value);
        });
        window.__ExamplesHealthCheckScopeCategories = next;
        customCategories = next.slice();
      };
      customHost.appendChild(multi);
      advancedHost.appendChild(customHost);
    }

    const actionsHost = document.createElement('div');
    actionsHost.className = 'examples-health-check-actions';

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'examples-health-check-button';
    btn.textContent = btnLabel;
    btn.title = 'Runs examples in the current document. Prefer a scratch workbook.';
    btn.onclick = async function () {
      try {
        const svc = window.ExamplesHealthCheckService;
        if (!svc) {
          try {
            console.log('[ExamplesHealthCheck] runButton:click:no-service');
          } catch (_) {}
          return;
        }
        try {
          console.log('[ExamplesHealthCheck] runButton:click', {
            hasRunBatch: typeof svc.runBatch === 'function',
            hasGetCurrentBatch: typeof svc.getCurrentBatch === 'function'
          });
        } catch (_) {}
        const current = svc.getCurrentBatch && svc.getCurrentBatch();
        if (current && current.status === 'running') {
          svc.cancelBatch && svc.cancelBatch();
        } else if (svc.runBatch) {
          const safe = await ensureExamplesHealthCheckSafety();
          if (!safe) return;
          const opts = {
            timeoutMs: 8000,
            includeLintWarnings,
            includeLintErrors,
            mode: 'audit'
          };
          const scope = (window.__ExamplesHealthCheckScope || 'all').toString();
          if (scope === 'current' && currentCategory) {
            opts.filterCategory = currentCategory;
          } else if (scope === 'custom' && Array.isArray(customCategories) && customCategories.length) {
            opts.filterCategories = customCategories.slice();
          }
          try {
            console.log('[ExamplesHealthCheck] runButton:runBatch:request', opts);
          } catch (_) {}
          svc.runBatch(opts).then(function (batchId) {
            try {
              console.log('[ExamplesHealthCheck] runButton:runBatch:resolved', { batchId });
            } catch (_) {}
            try {
              if (batchId) {
                window.__ExamplesHealthCheckLastInteractiveBatchId = batchId;
              }
            } catch (_) {}
          }).catch(function (error) {
            try {
              console.error('[ExamplesHealthCheck] runButton:runBatch:error', error);
            } catch (_) {}
          });
        }
      } catch (_) {}
      try { requestExamplesRefresh('health-check-button'); } catch (_) {}
    };
    actionsHost.appendChild(btn);

    const reportBtn = document.createElement('button');
    reportBtn.type = 'button';
    reportBtn.className = 'examples-health-check-button secondary';
    reportBtn.textContent = 'View last audit report';
    reportBtn.title = hasAnyRun
      ? 'Open Examples Run Report for the most recent Examples Health Check run'
      : 'Run Examples Health Check at least once to enable reports';
    if (!hasAnyRun) {
      reportBtn.disabled = true;
    }
    reportBtn.onclick = function () {
      try {
        const historyCount = Array.isArray(history) ? history.length : 0
        try {
          console.log('[ExamplesHealthCheck] reportButton:click', {
            historyCount,
            hasLastInteractive: !!window.__ExamplesHealthCheckLastInteractiveBatchId
          })
        } catch (_) {}
        if (!hasAnyRun) {
          try {
            const handler = window.ErrorHandler || window.MacroErrors && window.MacroErrors.ErrorHandler;
            const msg = 'No Examples Health Check runs recorded yet. Click "Run Health Check" first.';
            if (handler && typeof handler.showUserMessage === 'function') {
              handler.showUserMessage(msg, 'info');
            } else if (typeof window.alert === 'function') {
              window.alert(msg);
            }
          } catch (_) {}
          return;
        }
        if (typeof window.openExamplesRunReport === 'function') {
          // openExamplesRunReport(null) will resolve the latest batch id internally
          window.openExamplesRunReport(null)
        } else if (typeof window.openLastAuditExamplesRunReport === 'function') {
          window.openLastAuditExamplesRunReport()
        }
      } catch (_) {}
    };
    actionsHost.appendChild(reportBtn);

    host.appendChild(actionsHost);

    // Execution options (lint)
    const execHost = document.createElement('div');
    execHost.className = 'examples-health-check-exec-options';

    const warnCheckbox = document.createElement('input');
    warnCheckbox.type = 'checkbox';
    warnCheckbox.id = 'examples-hc-include-lint-warn';
    warnCheckbox.checked = includeLintWarnings;
    warnCheckbox.onchange = function () {
      window.__ExamplesHealthCheckIncludeLintWarnings = !!warnCheckbox.checked;
      try { requestExamplesRefresh('health-check-exec-lint-warn'); } catch (_) {}
    };
    const warnLabel = document.createElement('label');
    warnLabel.htmlFor = warnCheckbox.id;
    warnLabel.textContent = 'Run macros with lint warnings';
    execHost.appendChild(warnCheckbox);
    execHost.appendChild(warnLabel);

    const errCheckbox = document.createElement('input');
    errCheckbox.type = 'checkbox';
    errCheckbox.id = 'examples-hc-include-lint-err';
    errCheckbox.checked = includeLintErrors;
    errCheckbox.onchange = function () {
      window.__ExamplesHealthCheckIncludeLintErrors = !!errCheckbox.checked;
      try { requestExamplesRefresh('health-check-exec-lint-err'); } catch (_) {}
    };
    const errLabel = document.createElement('label');
    errLabel.htmlFor = errCheckbox.id;
    errLabel.textContent = 'Run macros with lint errors';
    execHost.appendChild(errCheckbox);
    execHost.appendChild(errLabel);

    advancedHost.appendChild(execHost);

    // Bulk action: clone failing/syntax-error examples to workbench
    const hasIssues = batch && Array.isArray(batch.results) && batch.results.some(function (entry) {
      if (!entry) return false;
      const syntaxIssue = entry.syntaxStatus === 'syntax_error';
      const runtimeIssue = entry.status === 'failed';
      const lintIssue = entry.lintStatus === 'lint_error';
      return syntaxIssue || runtimeIssue || lintIssue;
    });
    if (hasIssues && typeof window.cloneExampleToWorkbench === 'function') {
      const cloneBtn = document.createElement('button');
      cloneBtn.type = 'button';
      cloneBtn.className = 'examples-health-check-button secondary';
      cloneBtn.textContent = 'Copy failing to Workbench';
      cloneBtn.onclick = function () {
        try {
          const svc = window.ExamplesHealthCheckService;
          if (!svc || typeof svc.getCurrentBatch !== 'function') return;
          const current = svc.getCurrentBatch();
          if (!current || !Array.isArray(current.results)) return;
          const examples = window.pluginState?.getExamples?.() || [];
          current.results.forEach(function (entry) {
            if (!entry) return;
            const idx = typeof entry.index === 'number' ? entry.index : -1;
            const syntaxIssue = entry.syntaxStatus === 'syntax_error';
            const runtimeIssue = entry.status === 'failed';
            const lintIssue = entry.lintStatus === 'lint_error';
            if ((syntaxIssue || runtimeIssue || lintIssue) && idx >= 0 && examples[idx]) {
              try { window.cloneExampleToWorkbench(idx); } catch (_) {}
            }
          });
        } catch (_) {}
      };
      host.appendChild(cloneBtn);
    }

    // Detailed issues list (top N syntax/runtime issues)
    if (batch && Array.isArray(batch.results) && batch.results.length) {
      // Filters state (persisted on window)
      const filterText = (window.__ExamplesHealthCheckFilterText || '').toString().toLowerCase();
      const filterStatus = (window.__ExamplesHealthCheckFilterStatus || 'all').toString();

      const selectedRaw = Array.isArray(window.__ExamplesHealthCheckSelectedIndices)
        ? window.__ExamplesHealthCheckSelectedIndices
        : [];
      const selectedSet = new Set(selectedRaw.map(function (v) { return Number(v) }));

      const issues = batch.results.filter(function (entry) {
        if (!entry) return false;
        const syntaxIssue = entry.syntaxStatus === 'syntax_error';
        const runtimeIssue = entry.status === 'failed';
        const lintIssue = entry.lintStatus === 'lint_error';
        const hasIssue = syntaxIssue || runtimeIssue || lintIssue;
        if (!hasIssue) return false;

        if (filterStatus === 'syntax' && !syntaxIssue) return false;
        if (filterStatus === 'runtime' && !runtimeIssue) return false;
        if (filterStatus === 'lint' && !lintIssue) return false;

        if (filterText) {
          const idx = typeof entry.index === 'number' ? entry.index : -1;
          const name = entry.macroName || ('Example ' + (idx + 1));
          const category = entry.folderPath || 'Examples';
          const msg = entry.syntaxRecommendation || entry.errorMessage || '';
          const label = (category + ' / ' + name).toLowerCase();
          const haystack = (label + ' ' + msg.toLowerCase());
          if (!haystack.includes(filterText)) return false;
        }

        return true;
      }).slice(0, 50);

      if (issues.length) {
        const listHeader = document.createElement('div');
        listHeader.className = 'examples-health-check-issues-header';
        listHeader.textContent = 'Issues (click row to open example):';
        host.appendChild(listHeader);

        const filtersHost = document.createElement('div');
        filtersHost.className = 'examples-health-check-filters';

        const statusSelect = document.createElement('select');
        statusSelect.className = 'examples-health-check-filter-status';
        [['all','All'],['syntax','Syntax'],['runtime','Runtime'],['lint','Lint']].forEach(function (opt) {
          const o = document.createElement('option');
          o.value = opt[0];
          o.textContent = opt[1];
          if (opt[0] === filterStatus) o.selected = true;
          statusSelect.appendChild(o);
        });
        statusSelect.onchange = function () {
          window.__ExamplesHealthCheckFilterStatus = statusSelect.value || 'all';
          try { requestExamplesRefresh('health-check-filter-status'); } catch (_) {}
        };
        filtersHost.appendChild(statusSelect);

        // ADR-023: Use custom picker overlay for status filter dropdown
        try {
          const root = getExamplesRoot(host);
          if (root) attachExamplesCustomPicker(statusSelect, root);
        } catch (_) {}

        const textInput = document.createElement('input');
        textInput.type = 'text';
        textInput.placeholder = 'Filter by name/category/message';
        textInput.className = 'examples-health-check-filter-text';
        textInput.value = window.__ExamplesHealthCheckFilterText || '';
        textInput.oninput = function () {
          window.__ExamplesHealthCheckFilterText = textInput.value || '';
          try { requestExamplesRefresh('health-check-filter-text'); } catch (_) {}
        };
        filtersHost.appendChild(textInput);

        // Bulk re-run selected button
        const rerunSelectedBtn = document.createElement('button');
        rerunSelectedBtn.type = 'button';
        rerunSelectedBtn.className = 'examples-health-check-rerun-selected';
        rerunSelectedBtn.textContent = 'Re-run selected';
        rerunSelectedBtn.onclick = function () {
          try {
            const examples = window.pluginState?.getExamples?.() || [];
            selectedSet.forEach(function (idx) {
              if (typeof idx === 'number' && idx >= 0 && examples[idx] && window.macroManager?.executeExampleMacro) {
                try { window.macroManager.executeExampleMacro(examples[idx]); } catch (_) {}
              }
            });
          } catch (_) {}
        };
        filtersHost.appendChild(rerunSelectedBtn);

        host.appendChild(filtersHost);

        const list = document.createElement('div');
        list.className = 'examples-health-check-issues';
        issues.forEach(function (entry) {
          const row = document.createElement('div');
          row.className = 'examples-health-check-issue-row';

          const idx = typeof entry.index === 'number' ? entry.index : -1;

          const headerLine = document.createElement('div');
          headerLine.className = 'examples-health-check-issue-header-line';

          const selectBox = document.createElement('input');
          selectBox.type = 'checkbox';
          selectBox.className = 'examples-health-check-issue-select';
          if (selectedSet.has(idx)) selectBox.checked = true;
          selectBox.onclick = function (ev) {
            try { ev.stopPropagation && ev.stopPropagation(); } catch (_) {}
          };
          selectBox.onchange = function () {
            if (selectBox.checked) {
              selectedSet.add(idx);
            } else {
              selectedSet.delete(idx);
            }
            window.__ExamplesHealthCheckSelectedIndices = Array.from(selectedSet);
          };
          headerLine.appendChild(selectBox);
          const name = entry.macroName || ('Example ' + (idx + 1));
          const category = entry.folderPath || 'Examples';
          const syntaxIssue = entry.syntaxStatus === 'syntax_error';
          const runtimeIssue = entry.status === 'failed';
          const lintIssue = entry.lintStatus === 'lint_error';

          let label = name;
          if (category && category !== 'Examples') {
            label = category + ' / ' + label;
          }

          const primary = document.createElement('span');
          primary.className = 'examples-health-check-issue-label';
          primary.textContent = label;
          headerLine.appendChild(primary);

          const statusSpan = document.createElement('span');
          statusSpan.className = 'examples-health-check-issue-status';
          let statusKind = 'other';
          if (syntaxIssue && runtimeIssue) {
            statusSpan.textContent = '[syntax + runtime]';
            statusKind = 'runtime';
          } else if (syntaxIssue) {
            statusSpan.textContent = '[syntax]';
            statusKind = 'syntax';
          } else if (runtimeIssue) {
            statusSpan.textContent = '[runtime]';
            statusKind = 'runtime';
          } else if (lintIssue) {
            statusSpan.textContent = '[lint]';
            statusKind = 'lint';
          } else {
            statusSpan.textContent = '[issue]';
          }
          statusSpan.dataset.kind = statusKind;
          headerLine.appendChild(statusSpan);

          row.appendChild(headerLine);

          const msgSpan = document.createElement('span');
          msgSpan.className = 'examples-health-check-issue-message';
          const msg = entry.syntaxRecommendation || entry.errorMessage || '';
          msgSpan.textContent = msg ? ' — ' + msg : '';
          row.appendChild(msgSpan);

          const actionsHost = document.createElement('span');
          actionsHost.className = 'examples-health-check-issue-actions';

          const rerunBtn = document.createElement('button');
          rerunBtn.type = 'button';
          rerunBtn.className = 'examples-health-check-rerun';
          rerunBtn.textContent = '↻';
          rerunBtn.title = 'Re-run this example macro';
          rerunBtn.onclick = function (ev) {
            try { ev.stopPropagation && ev.stopPropagation(); } catch (_) {}
            try {
              const examples = window.pluginState?.getExamples?.() || [];
              if (idx >= 0 && examples[idx] && window.macroManager?.executeExampleMacro) {
                window.macroManager.executeExampleMacro(examples[idx]);
              }
            } catch (_) {}
          };
          actionsHost.appendChild(rerunBtn);

          if (window.AgentJobs && typeof window.AgentJobs.startJob === 'function' && typeof window.cloneExampleToWorkbench === 'function') {
            const aiBtn = document.createElement('button');
            aiBtn.type = 'button';
            aiBtn.className = 'examples-health-check-ai-fix';
            aiBtn.textContent = 'AI';
            aiBtn.title = 'Ask AI to refactor/fix this example in Workbench';
            aiBtn.onclick = async function (ev) {
              try { ev.stopPropagation && ev.stopPropagation(); } catch (_) {}
              try {
                if (idx < 0) return;
                const macroName = await window.cloneExampleToWorkbench(idx);
                if (!macroName) return;
                window.AgentJobs.startJob('refactor-macro', {
                  macroName,
                  goal: 'Refactor and fix this macro based on issues found by Examples Health Check.'
                });
              } catch (_) {}
            };
            actionsHost.appendChild(aiBtn);
          }

          row.appendChild(actionsHost);

          row.onclick = function () {
            try {
              if (idx >= 0 && typeof window.handleExampleClick === 'function') {
                window.handleExampleClick(idx);
              }
            } catch (_) {}
          };

          list.appendChild(row);
        });
        host.appendChild(list);
      }

      // Optional full results view (first 200, filtered by text/status)
      const allHeader = document.createElement('div');
      allHeader.className = 'examples-health-check-issues-header examples-health-check-results-header';
      const allToggleIcon = document.createElement('span');
      allToggleIcon.textContent = window.__ExamplesHealthCheckAllResultsCollapsed === false ? '▼' : '▶';
      allToggleIcon.style.marginRight = '4px';
      const allTitle = document.createElement('span');
      allTitle.textContent = 'All results (filtered, first 200):';
      allHeader.appendChild(allToggleIcon);
      allHeader.appendChild(allTitle);
      host.appendChild(allHeader);

      const allList = document.createElement('div');
      allList.className = 'examples-health-check-results';
      const maxRows = 200;
      let count = 0;
      batch.results.forEach(function (entry) {
        if (!entry || count >= maxRows) return;
        const syntaxIssue = entry.syntaxStatus === 'syntax_error';
        const runtimeIssue = entry.status === 'failed';
        const lintIssue = entry.lintStatus === 'lint_error';
        const hasIssue = syntaxIssue || runtimeIssue || lintIssue;

        if (filterStatus === 'syntax' && !syntaxIssue) return;
        if (filterStatus === 'runtime' && !runtimeIssue) return;
        if (filterStatus === 'lint' && !lintIssue) return;

        if (filterText) {
          const idx = typeof entry.index === 'number' ? entry.index : -1;
          const name = entry.macroName || ('Example ' + (idx + 1));
          const category = entry.folderPath || 'Examples';
          const msg = entry.syntaxRecommendation || entry.errorMessage || '';
          const label = (category + ' / ' + name).toLowerCase();
          const haystack = (label + ' ' + msg.toLowerCase());
          if (!haystack.includes(filterText)) return;
        }

        const row = document.createElement('div');
        row.className = 'examples-health-check-result-row';

        const idx = typeof entry.index === 'number' ? entry.index : -1;
        const name = entry.macroName || ('Example ' + (idx + 1));
        const category = entry.folderPath || 'Examples';

        let label = name;
        if (category && category !== 'Examples') {
          label = category + ' / ' + label;
        }

        const headerLine = document.createElement('div');
        headerLine.className = 'examples-health-check-result-header';

        const primary = document.createElement('span');
        primary.className = 'examples-health-check-result-label';
        primary.textContent = label;
        headerLine.appendChild(primary);

        const statusSpan = document.createElement('span');
        statusSpan.className = 'examples-health-check-result-status';
        const parts = [];
        parts.push('syntax: ' + (entry.syntaxStatus || 'unknown'));
        parts.push('lint: ' + (entry.lintStatus || 'none'));
        parts.push('run: ' + (entry.status || 'pending'));
        statusSpan.textContent = parts.join(' | ');
        headerLine.appendChild(statusSpan);

        row.appendChild(headerLine);

        const durSpan = document.createElement('span');
        durSpan.className = 'examples-health-check-result-duration';
        const ms = typeof entry.durationMs === 'number' ? entry.durationMs : null;
        durSpan.textContent = ms != null ? (ms + ' ms') : '';
        row.appendChild(durSpan);

        row.onclick = function () {
          try {
            if (idx >= 0 && typeof window.handleExampleClick === 'function') {
              window.handleExampleClick(idx);
            }
          } catch (_) {}
        };

        allList.appendChild(row);
        count += 1;
      });

      const collapsedAll = window.__ExamplesHealthCheckAllResultsCollapsed !== false;
      if (collapsedAll) {
        allList.style.display = 'none';
      }
      allHeader.onclick = function () {
        const nextCollapsed = !(window.__ExamplesHealthCheckAllResultsCollapsed === false);
        window.__ExamplesHealthCheckAllResultsCollapsed = nextCollapsed;
        try {
          requestExamplesRefresh('health-check-all-results-toggle');
        } catch (_) {}
      };

      host.appendChild(allList);
    }
  }

  function requestExamplesRefresh (reason) {
    const context = {
      pluginState: window.pluginState,
      macroManager: window.macroManager,
      reason
    }
    forcedExpansionState = { ...ensureStoredExpansionState() }
    try {
      window.treeHostManager?.updateSlot?.('examples', context)
    } catch (error) {
      window.debug?.warn('ExamplesModule', 'treeHostManager.updateSlot failed', { reason, error: error?.message || error })
    }
    try {
      window.ModuleViews?.examples?.update?.(context)
    } catch (error) {
      window.debug?.warn('ExamplesModule', 'ModuleViews.examples.update failed', { reason, error: error?.message || error })
    }
  }

  function invalidateCachedCategories() {
    cachedCategoryNames = null;
  }

  function ensureCategories(context) {
    const manager = window.macroManager;
    if (!manager || typeof manager.getExampleCategoryNames !== 'function') {
      return Promise.resolve();
    }
    if (Array.isArray(cachedCategoryNames) && cachedCategoryNames.length) {
      return Promise.resolve();
    }
    return manager.getExampleCategoryNames()
      .then((names) => {
        if (Array.isArray(names) && names.length) {
          cachedCategoryNames = names;
          try { renderExamplesTree(context); } catch (_) {}
        }
      })
      .catch(() => {});
  }

  function getCategoryOrder(dynamic) {
    const base = Array.isArray(dynamic) && dynamic.length ? dynamic : STATIC_CATEGORY_ORDER;
    return Array.from(new Set(['Examples', ...base]));
  }

  function escapeText(value) {
    if (typeof value !== 'string') return '';
    const div = document.createElement('div');
    div.textContent = value;
    return div.textContent;
  }

  function ensureGuid(macro) {
    if (macro && !macro.guid) {
      let out = '';
      for (let a = 0; a++ < 36; out += a * 51 & 52 ? (a ^ 15 ? 8 ^ Math.random() * (a ^ 20 ? 16 : 4) : 4).toString(16) : '');
      macro.guid = out;
    }
  }

  /**
   * @param {DocumentFragment|HTMLElement} target
   * @param {Array<Object>} macros
   * @param {{ value: number }} startIndex
   */
  function appendExampleItems(target, macros, startIndex) {
    macros.forEach((macro, idx) => {
      ensureGuid(macro);
      const globalIndex = startIndex.value + idx;
      target.appendChild(createExampleTreeItem(macro, globalIndex));
    });
    startIndex.value += macros.length;
  }

  function createExampleTreeItem(macro, index) {
    const itemDiv = document.createElement('div');
    itemDiv.className = 'tree-item tree-item-macro tree-item-example';
    itemDiv.setAttribute('tabindex', '0');
    itemDiv.id = `example${index}`;
    itemDiv.setAttribute('onclick', `window.handleExampleClick && window.handleExampleClick(${index});`);
    itemDiv.setAttribute('oncontextmenu', `return window.showExampleContextMenu && window.showExampleContextMenu(${index}, event);`);
    if (macro.loading) {
      itemDiv.classList.add('tree-item-loading');
      itemDiv.setAttribute('aria-busy', 'true');
    } else if (macro.error) {
      itemDiv.classList.add('tree-item-error');
      itemDiv.setAttribute('aria-invalid', 'true');
    }

    const iconDiv = document.createElement('div');
    iconDiv.className = 'tree-item-icon example-icon';
    itemDiv.appendChild(iconDiv);

    const nameDiv = document.createElement('div');
    nameDiv.className = 'tree-item-name';
    let label = macro.name || 'Example';
    if (macro.loading) {
      label += ' (loading…)';
    } else if (macro.error) {
      label += ' (failed)';
    }
    nameDiv.textContent = escapeText(label);
    itemDiv.appendChild(nameDiv);

    if (macro.errorMessage) {
      itemDiv.setAttribute('title', macro.errorMessage);
    }

    return itemDiv;
  }

  function buildExampleMenuItems(index) {
    const handlers = [];
    const examples = window.pluginState?.getExamples?.() || [];
    const macro = typeof index === 'number' ? examples[index] : null;

    const appendGlobalActions = () => {
      const expandAll = typeof window.expandExamplesTree === 'function'
        ? () => window.expandExamplesTree()
        : null;
      const collapseAll = typeof window.collapseExamplesTree === 'function'
        ? () => window.collapseExamplesTree()
        : null;

    if (expandAll) {
      handlers.push({
        label: 'Expand All',
        action: () => {
          window.debug?.info('ExamplesContextMenu', 'Expand All command triggered');
          expandAll();
        }
      });
    }
    if (collapseAll) {
      handlers.push({
        label: 'Collapse All',
        action: () => {
          window.debug?.info('ExamplesContextMenu', 'Collapse All command triggered');
          collapseAll();
        }
      });
    }
    return handlers;
  };

    if (!macro) {
      return appendGlobalActions();
    }

    if (macro.loading) {
      handlers.push({
        label: 'Loading…',
        action: null
      });
      return appendGlobalActions();
    }

    if (macro.error) {
      handlers.push({
        label: 'Retry Load Category',
        action: () => window.macroManager?.loadExampleCategory?.(macro.category)
      });
      if (macro.errorMessage) {
        handlers.push({
          label: macro.errorMessage,
          action: null
        });
      }
      return appendGlobalActions();
    }

    if (typeof window.handleExampleClick === 'function') {
      handlers.push({
        label: 'Open Example',
        action: () => window.handleExampleClick(index)
      });
    }
    if (typeof window.runExample === 'function') {
      handlers.push({
        label: 'Run Example',
        action: () => window.runExample(index)
      });
    }
    if (typeof window.createNewMacroFromExample === 'function') {
      handlers.push({
        label: 'Copy to My Macros',
        action: () => window.createNewMacroFromExample(index)
      });
    }
    if (typeof window.cloneExampleToWorkbench === 'function') {
      handlers.push({
        label: 'Copy to Workbench',
        action: () => window.cloneExampleToWorkbench(index)
      });
    }

    return appendGlobalActions();
  }

  function handleExampleContextMenu(index, event) {
    try { event.preventDefault(); } catch (_) {}
    try { event.stopPropagation(); } catch (_) {}

    const examples = window.pluginState?.getExamples?.() || [];
    if (!examples[index]) return false;

    const items = buildExampleMenuItems(index);
    if (!items.length) return false;

    const x = (event && (event.pageX || event.clientX)) || 0;
    const y = (event && (event.pageY || event.clientY)) || 0;
    if (presentContextMenu) {
      presentContextMenu({ x, y, items });
    } else {
      items.forEach((item) => {
        if (typeof item?.action === 'function') {
          try { item.action(); } catch (error) {
            console.error('[ExamplesModule] Context menu action failed', error);
          }
        }
      });
    }
    return false;
  }

  window.showExampleContextMenu = handleExampleContextMenu;

  /**
   * @param {ModuleContext} [ctx]
   */
  function renderExamplesTree(ctx) {
    if (isExamplesV2Enabled()) {
      renderExamplesTreeV2(ctx);
      return;
    }
    try {
      const sequence = (() => {
        try {
          window.__examplesRenderSeq = (window.__examplesRenderSeq || 0) + 1;
          return window.__examplesRenderSeq;
        } catch (_) {
          return null;
        }
      })();
      recordExamplesEvent('examples:render:start', {
        sequence,
        reason: ctx?.reason || ctx?.trigger || null,
        activeView: window.activityBarManager?.getActiveView?.() || null
      });

      const ps = (ctx && ctx.pluginState) || window.pluginState;
      if (!ps) return;
      const examples = ps.getExamples() || [];
      const container = document.getElementById('examples-children');
      if (!container) return;
      const macroManager = window.macroManager;
      let byCategory = {};

      const fragment = document.createDocumentFragment();

      // Insert health check summary at top of the view
      const summaryHost = document.createElement('div');
      summaryHost.id = 'examples-health-check-summary';
      fragment.appendChild(summaryHost);
      try {
        renderHealthCheckSummary(summaryHost);
      } catch (_) {}
      if (!examples.length) {
        const loadingDiv = document.createElement('div');
        loadingDiv.className = 'tree-item';
        loadingDiv.style.cssText = 'padding: 12px; color: #666; font-style: italic;';
        loadingDiv.textContent = 'Loading examples...';
        fragment.appendChild(loadingDiv);
      } else {
        byCategory = examples.reduce((acc, macro) => {
          const category = macro.category || 'Examples';
          (acc[category] = acc[category] || []).push(macro);
          return acc;
        }, {});

        const baseOrder = getCategoryOrder(cachedCategoryNames);
        const orderedCategories = Array.from(new Set([
          ...baseOrder,
          ...Object.keys(byCategory).filter(cat => !baseOrder.includes(cat)).sort()
        ]));

        const indexRef = { value: 0 };

        orderedCategories.forEach(category => {
          const macrosForCategory = byCategory[category] || [];
          const isRoot = category === 'Examples';

          if (isRoot) {
            appendExampleItems(fragment, macrosForCategory, indexRef);
            return;
          }

          const categoryId = `category-${category}`;
          const itemsId = `category-items-${category}`;
          const isLoaded = !!(macroManager && macroManager.isCategoryLoaded && macroManager.isCategoryLoaded(category));
          const isLoading = !!(macroManager && macroManager.isCategoryLoading && macroManager.isCategoryLoading(category));

          if (isLoaded) {
            const desiredExpansion = isCategoryExpanded(category, true);
            if (getStoredValue(category) === null) {
              // persist default
              setCategoryExpanded(category, desiredExpansion);
            }
            const categoryDiv = document.createElement('div');
            categoryDiv.id = categoryId;
            categoryDiv.className = `tree-item examples-category-header ${desiredExpansion ? 'expanded' : 'collapsed'}`;
            categoryDiv.dataset.category = category;
            categoryDiv.setAttribute('onclick', `window.toggleCategoryExpand && window.toggleCategoryExpand('${category}')`);

            const arrow = document.createElement('span');
            arrow.className = 'examples-category-arrow';
            arrow.textContent = desiredExpansion ? '▼' : '▶';
            categoryDiv.appendChild(arrow);
            categoryDiv.appendChild(document.createTextNode(`${category} (${macrosForCategory.length})`));
            fragment.appendChild(categoryDiv);

            const itemsDiv = document.createElement('div');
            itemsDiv.id = itemsId;
            itemsDiv.className = `examples-category-items ${desiredExpansion ? 'expanded' : 'collapsed'}`;
            itemsDiv.dataset.category = category;
            itemsDiv.style.display = desiredExpansion ? 'block' : 'none';
            appendExampleItems(itemsDiv, macrosForCategory, indexRef);
            if (macrosForCategory.length === 0) {
              // NOTE: Even an empty category must render a placeholder so users understand that nothing was loaded.
              // Without this message, clicking an empty folder makes the Examples view look blank until the pane is reopened (tmp/q2.log regression).
              const emptyMessage = document.createElement('div');
              emptyMessage.className = 'examples-empty-message';
              emptyMessage.textContent = '— No examples available in this category —';
              itemsDiv.appendChild(emptyMessage);
            }
            fragment.appendChild(itemsDiv);
          } else if (isLoading) {
            const categoryDiv = document.createElement('div');
            categoryDiv.id = categoryId;
            categoryDiv.className = 'tree-item examples-category-loading';
            categoryDiv.dataset.category = category;

            const spinner = document.createElement('span');
            spinner.className = 'examples-category-spinner';
            spinner.textContent = '⏳';
            categoryDiv.appendChild(spinner);
            categoryDiv.appendChild(document.createTextNode(`${category} (Loading...)`));
            fragment.appendChild(categoryDiv);
          } else {
            const categoryDiv = document.createElement('div');
            categoryDiv.id = categoryId;
            categoryDiv.className = 'tree-item examples-category-load';
            categoryDiv.dataset.category = category;
            categoryDiv.setAttribute('onclick', `window.loadCategoryExamples && window.loadCategoryExamples('${category}')`);

            const arrow = document.createElement('span');
            arrow.className = 'examples-category-arrow';
            arrow.textContent = '▶';
            categoryDiv.appendChild(arrow);
            categoryDiv.appendChild(document.createTextNode(`${category} (Click to load)`));
            fragment.appendChild(categoryDiv);
          }
        });
      }

      const previousState = captureExpansionState(container);
      const handleAfterRender = () => {
        const doRestore = () => {
          const stateToRestore = forcedExpansionState && Object.keys(forcedExpansionState).length
            ? forcedExpansionState
            : (Object.keys(previousState).length ? previousState : storedExpansionState);
          restoreExpansionState(container, stateToRestore);
          storedExpansionState = captureExpansionState(container);
          forcedExpansionState = null;
          try {
            window.treeHostManager?.updateSlotMetadata?.('examples', {
              childCount: container.querySelectorAll('.tree-item').length,
              categories: Object.keys(byCategory || {}).length,
              lastRender: new Date().toISOString()
            });
          } catch (error) {
            console.warn('[ExamplesModule] Failed to push slot metadata', error?.message || error);
          }
        };

        // Request a layout pass first, then restore expansion during idle to avoid flicker
        try { window.explorerLayoutController?.requestLayout?.('examples', { reason: 'examples:after-render' }) } catch (_) {}
        const scheduleIdle = (fn) => {
          if (typeof window.requestIdleCallback === 'function') return window.requestIdleCallback(fn)
          return setTimeout(fn, 0)
        };
        const controller = window.explorerLayoutController;
        if (controller && typeof controller.onAfterLayout === 'function') {
          controller.onAfterLayout(() => scheduleIdle(doRestore))
        } else {
          requestAnimationFrame(() => scheduleIdle(doRestore))
        }
      };

      if (mountTreeFragment) {
        mountTreeFragment(container, fragment, handleAfterRender);
      } else {
        container.replaceChildren(fragment);
        handleAfterRender();
      }

      try {
        const count = document.getElementById('examples-count');
        if (count) count.textContent = examples.length;
      } catch (_) {}

      recordExamplesEvent('examples:render:complete', {
        sequence,
        exampleCount: examples.length,
        categoryCount: Object.keys(byCategory || {}).length
      });
    } catch (error) {
      console.warn('[ExamplesModule] Failed to render examples:', error?.message || error);
      recordExamplesEvent('examples:render:error', {
        message: error?.message || String(error),
        stack: error?.stack || null
      });
    }
  }

  let examplesMounted = false;

  window.ModuleViews.examples = {
    /**
     * @param {HTMLElement} container
     * @param {ModuleContext} [ctx]
     */
    mount: function(container, ctx){
      try {
        recordExamplesEvent('examples:mount', {
          containerId: container?.id || null,
          reason: ctx?.reason || null
        });
        const usingV2 = isExamplesV2Enabled();
        const node = document.getElementById('examples-tree-node');
        if (node) {
          const menuContent = document.getElementById('menu_content');
          const usingPanels = !!menuContent && menuContent.dataset.layout === 'panels';
          const controller = window.explorerLayoutController;
          if (usingPanels && controller && typeof controller.showSlot === 'function') {
            try { controller.showSlot('examples', { reason: 'module-view:mount' }); } catch (_) {}
            try {
              controller.requestLayout('examples', {
                reason: 'module-view:mount',
                panelsLayout: true
              });
            } catch (_) {}
            try { node.style.removeProperty('display'); } catch (_) {}
          } else {
            node.style.display = 'block';
          }
        }
        ensureCategories(ctx);
        if (usingV2) {
          const targetV2 = container || document.getElementById('examples-children');
          renderExamplesTreeV2({ container: targetV2, pluginState: ctx?.pluginState });
          examplesMounted = true;
          return;
        }
        renderExamplesTree(ctx);
        const target = container || document.getElementById('examples-children');
        const root = getExamplesRoot(target);
        storedExpansionState = captureExpansionState(root);
        forcedExpansionState = null;
        if (!examplesMounted) {
          try {
            const priming = window.macroManager?.primeExampleFilenames?.();
            if (priming && typeof priming.then === 'function') {
              priming.catch(() => {});
            }
          } catch (_) {}
        }
        if (examplesMounted) return;
        examplesMounted = true;
      } catch(_) {}
    },
    /**
     * @param {ModuleContext} [ctx]
     */
    update: function(ctx){
      try {
        const activeView = window.activityBarManager?.getActiveView?.()
          || window.pluginState?.getState?.()?.activityBar?.activeView
          || null;
        const controller = window.explorerLayoutController;
        const slot = controller && typeof controller.getSlot === 'function'
          ? controller.getSlot('examples')
          : null;
        const slotActive = !!(slot && slot.visible !== false && slot.panel && slot.panel.dataset?.active === 'true');
        const shouldRender = activeView === 'examples' || slotActive;

        recordExamplesEvent('examples:update', {
          reason: ctx?.reason || null,
          activeView,
          slotActive
        });

        if (!shouldRender) {
          recordExamplesEvent('examples:update:skipped', {
            reason: 'inactive-view',
            activeView,
            slotActive
          });
          return;
        }

        if (isExamplesV2Enabled()) {
          const target = document.getElementById('examples-children');
          renderExamplesTreeV2({
            container: target,
            pluginState: ctx?.pluginState
          });
          if (controller && typeof controller.requestLayout === 'function') {
            try {
              controller.requestLayout('examples', {
                reason: 'module-view:update'
              });
            } catch (_) {}
          }
          return;
        }

        ensureCategories(ctx);
        renderExamplesTree(ctx);
        if (controller && typeof controller.requestLayout === 'function') {
          try {
            controller.requestLayout('examples', {
              reason: 'module-view:update'
            });
          } catch (_) {}
        }
      } catch(_) {}
    },
    unmount: function(container){
      try {
        if (typeof document !== 'undefined' && document.querySelectorAll) {
          document.querySelectorAll('.settings-dropdown[data-owner="examples"]').forEach((picker) => {
            try { picker.__cleanup?.(); } catch (_) {}
            try { picker.remove(); } catch (_) {}
          });
        }
      } catch (_) {}
      if (isExamplesV2Enabled()) {
        examplesMounted = false;
        return;
      }
      const target = container || document.getElementById('examples-children');
      const root = getExamplesRoot(target);
      storedExpansionState = captureExpansionState(root);
      examplesMounted = false;
    },
    invalidateCache: function(){
      // NOTE: MacroManager clears the manifest cache + bumps a cache token when a category was empty (tmp/q2.log regression).
      // Keeping this snapshot in sync ensures the UI re-requests both the manifest and Markdown files without reopening the pane.
      invalidateCachedCategories();
    },
    storeExpansionState: function(container) {
        const target = container || document.getElementById('examples-children');
        const root = getExamplesRoot(target);
        storedExpansionState = captureExpansionState(root);
        window.debug?.info('ExamplesModule', 'storeExpansionState', { categories: Object.keys(storedExpansionState || {}) });
        return storedExpansionState;
    },
    toggleCategory: function(category) {
        const changed = toggleCategory(category);
        window.debug?.info('ExamplesModule', 'toggleCategory API', { category, changed });
        if (changed) {
            requestExamplesRefresh('toggle-category');
        }
        return changed;
    },
    expandAllCategories: function() {
        const changed = setAllCategories(true);
        window.debug?.info('ExamplesModule', 'expandAllCategories API', { changed });
        requestExamplesRefresh('expand-all');
        return changed;
    },
    expandAllIncludingUnloaded: async function() {
        const manager = window.macroManager;
        if (!manager || typeof manager.getExampleCategoryNames !== 'function' || typeof manager.loadExampleCategory !== 'function') {
            return this.expandAllCategories();
        }

        const categories = new Set(getKnownCategories());
        try {
            const available = await manager.getExampleCategoryNames();
            if (Array.isArray(available)) {
                available.forEach((name) => {
                    if (name && name !== 'Examples') categories.add(name);
                });
            }
        } catch (error) {
            window.debug?.warn('ExamplesModule', 'Failed to fetch example category names', { error: error?.message || error });
        }

        const toLoad = Array.from(categories).filter((category) => {
            if (!category) return false;
            try {
                return !manager.isCategoryLoaded?.(category);
            } catch (_) {
                return false;
            }
        });

        if (!toLoad.length) {
            return this.expandAllCategories();
        }

        window.debug?.info('ExamplesModule', 'expandAllIncludingUnloaded:start', { pending: toLoad });
        toLoad.forEach((category) => setCategoryExpanded(category, true));

        const loadPromises = toLoad.map((category) => {
            try {
                const result = manager.loadExampleCategory(category);
                if (result && typeof result.then === 'function') {
                    return result.catch((error) => {
                        window.debug?.warn('ExamplesModule', 'Failed to load category during expand-all', { category, error: error?.message || error });
                    });
                }
                return Promise.resolve();
            } catch (error) {
                window.debug?.warn('ExamplesModule', 'Synchronous failure loading category during expand-all', { category, error: error?.message || error });
                return Promise.resolve();
            }
        });

        await Promise.allSettled(loadPromises);
        window.debug?.info('ExamplesModule', 'expandAllIncludingUnloaded:allLoaded', { count: toLoad.length });
        return this.expandAllCategories();
    },
    collapseAllCategories: function() {
        const changed = setAllCategories(false);
        window.debug?.info('ExamplesModule', 'collapseAllCategories API', { changed });
        requestExamplesRefresh('collapse-all');
        return changed;
    },
    setCategoryExpanded: function(category, expand) {
        const changed = setCategoryExpanded(category, expand);
        window.debug?.info('ExamplesModule', 'setCategoryExpanded API', { category, expand, changed });
        if (changed) {
            requestExamplesRefresh('set-category');
        }
        return changed;
    }
  };
})();

(function registerExamplesTreeSlot() {
  if (typeof window === 'undefined') return;
  const registerTreeSlotFn = window.MacroSidebarUtils?.registerTreeSlot;
  if (typeof registerTreeSlotFn !== 'function') {
    console.warn('[ExamplesModule] Shared tree-slot helper missing; registration skipped');
    return;
  }

  const sidebarUtils = window.MacroSidebarUtils || {};
  const ensureNativeWheel = typeof sidebarUtils.ensureNativeWheel === 'function'
    ? (container) => {
        const target = container?.querySelector?.('[data-tree-slot-container="examples"]')
          || container;
        try {
          sidebarUtils.ensureNativeWheel(target);
        } catch (error) {
          console.warn('[ExamplesModule] ensureNativeWheel failed', error?.message || error);
        }
      }
    : () => {};

  const resolveExamples = (context = {}) => {
    const source = context.pluginState || window.pluginState;
    if (source && typeof source.getExamples === 'function') {
      try { return source.getExamples(); } catch (_) { return []; }
    }
    return [];
  };

  const slotFactory = () => ({
    mount: (domRefs, context) => {
      try {
          const container = domRefs?.container
          || document.querySelector('[data-tree-slot-container="examples"]')
          || document.querySelector('[data-tree-slot="examples"] [data-tree-slot-container="examples"]')
          || document.getElementById('examples-children');
        window.ModuleViews?.examples?.mount?.(container, context);
        ensureNativeWheel(container);
      } catch (error) {
        console.error('[ExamplesModule] Failed to mount examples slot', error);
      }
    },
    update: (context) => {
      try {
        window.ModuleViews?.examples?.update?.(context);
        const container = document.querySelector('[data-tree-slot-container="examples"]')
          || document.querySelector('[data-tree-slot="examples"] [data-tree-slot-container="examples"]')
          || document.getElementById('examples-children');
        ensureNativeWheel(container);
      } catch (error) {
        console.error('[ExamplesModule] Failed to update examples slot', error);
      }
    },
    unmount: (domRefs) => {
      try {
        window.ModuleViews?.examples?.unmount?.(domRefs?.container);
      } catch (error) {
        console.error('[ExamplesModule] Failed to unmount examples slot', error);
      }
    }
  });

  try {
    registerTreeSlotFn({
      id: 'examples',
      priority: 110,
      activateOnView: ['examples'],
      getPresence: (context = {}) => {
        try {
          const items = resolveExamples(context);
          return { hasContent: Array.isArray(items) && items.length > 0 };
        } catch (_) {
          return { hasContent: true };
        }
      },
      factory: slotFactory,
      afterRegister: () => {
        const updater = window.MacroSidebarUtils?.updateSlotMetadata;
        if (typeof updater === 'function') {
          updater('examples', { pluginState: window.pluginState });
        }
      }
    });
  } catch (error) {
    console.error('[ExamplesModule] Tree slot registration failed', error);
  }
})();
