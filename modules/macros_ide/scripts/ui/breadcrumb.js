(function () {
  if (typeof window !== 'undefined' && window.__BreadcrumbHandle) {
    try { window.__BreadcrumbHandle.start() } catch (_) {}
    return
  }

  const state = {
    started: false,
    domReadyBound: false,
    domReadyHandler: null,
    subscriptions: []
  }

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function getActiveContext() {
    try {
      const ps = window.pluginState; if (!ps) return null;
      const st = ps.getState();
      switch (st.currentMode) {
        case 1: { // user macros
          const idx = st.userMacros.current;
          const item = ps.getUserMacros()?.[idx];
          if (!item) return null;
          return { type: 'user', path: ['Macros', item.name], index: idx };
        }
        case 4: { // examples
          const idx = st.examples?.current ?? -1;
          const item = ps.getExamples()?.[idx];
          if (!item) return null;
          return { type: 'example', path: ['Examples', item.category || 'Category', item.name], index: idx };
        }
        case 2: { // external vba
          const idx = st.importedMacros?.current ?? -1;
          const arr = ps.getImportedMacrosByType('external-vba') || [];
          const it = arr[idx]; if (!it) return null;
          return { type: 'external-vba', path: ['External Scripts', 'VBA', it.fileName || 'External', it.name], index: idx };
        }
        case 3: { // document js
          const idx = st.importedMacros?.current ?? -1;
          const arr = ps.getImportedMacrosByType('document-js') || [];
          const it = arr[idx]; if (!it) return null;
          return { type: 'document-js', path: ['Document JS', it.name], index: idx };
        }
        case 5: { // external js
          const idx = st.importedMacros?.current ?? -1;
          const arr = ps.getImportedMacrosByType('external-js') || [];
          const it = arr[idx]; if (!it) return null;
          return { type: 'external-js', path: ['External Scripts', 'JavaScript', it.fileName || 'External', it.name], index: idx };
        }
        default:
          return null;
      }
    } catch(_) { return null; }
  }

  function navigate(segIndex, ctx) {
    try {
      // Root navigation by type
      if (segIndex === 0) {
        const vmap = { 'user':'macros', 'example':'examples', 'external-vba':'external-scripts', 'document-js':'external-scripts', 'external-js':'external-scripts' };
        const view = vmap[ctx.type];
        if (view && window.activityBarManager?.setActiveView) window.activityBarManager.setActiveView(view);
        return;
      }
      // Leaf navigation
      const last = ctx.path.length - 1;
      if (segIndex === last) {
        switch (ctx.type) {
          case 'user': window.onItemClick?.(ctx.index, true); break;
          case 'example': window.handleExampleClick?.(ctx.index); break;
          case 'external-vba': window.viewExternalVBAMacro?.(ctx.index); break;
          case 'document-js': window.viewDocumentJSMacro?.(ctx.index); break;
          case 'external-js': window.viewExternalJSMacro?.(ctx.index); break;
        }
        return;
      }
      // Intermediate: best effort – expand relevant sections
      if (ctx.type === 'external-vba' && window.macroTreeManager?.revealExternalVBASection) {
        window.macroTreeManager.revealExternalVBASection();
      }
      // For other types, rely on current Explorer state (future: add reveal helpers)
    } catch(_) {}
  }

  function render() {
    const host = document.getElementById('vscode-breadcrumb');
    if (!host) return;
    window.TestId?.setTestId?.(host, 'editor-breadcrumb');
    host.innerHTML = '';
    const ctx = getActiveContext();
    if (!ctx) return;
    ctx.path.forEach((label, i) => {
      const cls = 'crumb' + (i === 0 ? ' root' : '') + ' ellipsis';
      const c = el('span', cls, label);
      const key = window.TestId?.toKebab?.(label) || 'item';
      window.TestId?.setTestId?.(c, `editor-breadcrumb-item-${i}-${key}`);
      c.addEventListener('click', () => navigate(i, ctx));
      host.appendChild(c);
      if (i < ctx.path.length - 1) {
        const sep = el('span', 'sep', '›');
        window.TestId?.setTestId?.(sep, `editor-breadcrumb-separator-${i}`);
        host.appendChild(sep);
      }
    });
  }

  function resolveEventBus () {
    const root = typeof window !== 'undefined'
      ? window
      : (typeof globalThis !== 'undefined' ? globalThis : null)
    if (!root) return null
    return root.__OnlyOfficeSharedEventBus || root.__MacrosEventBus || root.eventBus || null
  }

  function attachEventBusSubscriptions () {
    if (state.subscriptions.length) return
    const bus = resolveEventBus()
    if (!bus || typeof bus.subscribe !== 'function') return

    try {
      state.subscriptions.push(bus.subscribe('ui:macro:selected', render, { priority: 15 }))
    } catch (_) {}

    try {
      state.subscriptions.push(bus.subscribe('state:changed', (payload) => {
        const changed = payload?.changedKeys || []
        if (changed.includes('currentMode') || changed.includes('userMacros')) {
          render()
        }
      }, { priority: 5 }))
    } catch (_) {}
  }

  function detachEventBusSubscriptions () {
    while (state.subscriptions.length) {
      const sub = state.subscriptions.pop()
      try { sub?.unsubscribe?.() } catch (_) {}
    }
  }

  function exportGlobals (api) {
    if (typeof window === 'undefined') return
    try { window.breadcrumb = api } catch (_) {}
  }

  function start () {
    exportGlobals(api)
    attachEventBusSubscriptions()

    if (state.started) {
      render()
      return
    }

    state.started = true
    if (typeof document !== 'undefined' && document.readyState === 'loading') {
      if (!state.domReadyBound) {
        state.domReadyBound = true
        state.domReadyHandler = () => {
          state.domReadyBound = false
          state.domReadyHandler = null
          render()
        }
        try { document.addEventListener('DOMContentLoaded', state.domReadyHandler, { once: true }) } catch (_) {}
      }
      return
    }

    render()
  }

  function stop () {
    state.started = false
    if (state.domReadyHandler && typeof document !== 'undefined') {
      try { document.removeEventListener('DOMContentLoaded', state.domReadyHandler) } catch (_) {}
      state.domReadyHandler = null
      state.domReadyBound = false
    }
    detachEventBusSubscriptions()
  }

  function dispose () {
    stop()
    try { window.breadcrumb = null } catch (_) {}
  }

  const api = { render, update: render, start, stop, dispose }

  try {
    if (typeof window !== 'undefined') {
      window.__BreadcrumbHandle = { start, stop, dispose, api }
    }
  } catch (_) {}

  try { start() } catch (_) {}
})();
