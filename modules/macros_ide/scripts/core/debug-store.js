/**
 * DebugStore — minimal pub/sub store for Debug Insights
 * Holds last analysis snapshot + UI state and plugin flags summary.
 */
;(function (root) {
  const state = {
    modelUri: null,
    codeLength: 0,
    generatedAt: 0,
    durationMs: 0,
    parsePath: 'unknown',
    analysis: { apiCalls: [], variableMap: {}, diagnostics: [] },
    // UI
    mainTab: 'settings',
    reportTab: 'coverage',
    // plugin flags summary
    plugins: {
      coverage: false,
      api: false,
      perf: false,
      linter: false
    }
  }

  const subscribers = new Set()

  function snapshot () {
    return JSON.parse(JSON.stringify(state))
  }

  function notify () {
    const snap = snapshot()
    for (const fn of subscribers) {
      try { fn(snap) } catch (e) { /* ignore */ }
    }
  }

  function setUI (partial) {
    Object.assign(state, partial)
    persistTabs()
    notify()
  }

  function persistTabs () {
    try { localStorage.setItem('debug_insights_main_tab', state.mainTab) } catch (_) {}
    try { localStorage.setItem('debug_insights_active_tab', state.reportTab) } catch (_) {}
  }

  function loadTabs () {
    try { state.mainTab = localStorage.getItem('debug_insights_main_tab') || state.mainTab } catch (_) {}
    try { state.reportTab = localStorage.getItem('debug_insights_active_tab') || state.reportTab } catch (_) {}
  }

  function updatePluginsSummary () {
    const ff = root && root.featureFlagService
    const isOn = (name) => !!(ff && typeof ff.isEnabled === 'function' && ff.isEnabled(name))
    state.plugins.coverage = isOn('code-coverage-highlighting')
    state.plugins.api = isOn('api-usage-inspector')
    state.plugins.perf = isOn('performance-estimation')
    state.plugins.linter = isOn('best-practices-linter')
  }

  function updateFromPayload (payload) {
    if (!payload || typeof payload !== 'object') return
    state.modelUri = payload.modelUri || null
    state.codeLength = typeof payload.code === 'string' ? payload.code.length : 0
    state.generatedAt = payload.generatedAt || Date.now()
    state.durationMs = payload.durationMs || 0
    state.analysis = payload.analysis || { apiCalls: [], variableMap: {}, diagnostics: [] }
    state.parsePath = (root && root.__PARSE_API_CALLS_LAST_PATH) || state.parsePath
    updatePluginsSummary()
    notify()
  }

  function subscribe (fn) {
    if (typeof fn !== 'function') return () => {}
    subscribers.add(fn)
    try { fn(snapshot()) } catch (_) {}
    return () => subscribers.delete(fn)
  }

  let __busSubscription = null
  function dispose () {
    try { if (__busSubscription && typeof __busSubscription.unsubscribe === 'function') __busSubscription.unsubscribe() } catch (_) {}
    __busSubscription = null
    try { subscribers.clear() } catch (_) {}
  }

  function init () {
    if (!__busSubscription) bootstrapBusSubscription()
  }

  // Auto subscribe to analysis:events via event bus (prefer Macros bus)
  function bootstrapBusSubscription () {
    const bus = (root && root.__MacrosEventBus)
      || (root && root.__OnlyOfficeSharedEventBus)
      || (root && root.eventBus)
    if (!bus || typeof bus.subscribe !== 'function') return
    const sub = bus.subscribe('analysis:events', (payload) => updateFromPayload(payload))
    __busSubscription = sub
  }

  loadTabs()
  updatePluginsSummary()
  setTimeout(bootstrapBusSubscription, 0)

  const DebugStore = Object.freeze({
    subscribe,
    getSnapshot: snapshot,
    setUI,
    updateFromPayload,
    refreshPlugins: updatePluginsSummary,
    dispose,
    init
  })

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = DebugStore
  }
  if (typeof root !== 'undefined') {
    root.DebugStore = DebugStore
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this))
