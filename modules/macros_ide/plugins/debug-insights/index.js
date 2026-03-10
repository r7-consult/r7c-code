/**
 * ADR References:
 * - ADR-051-debug-insights-dark-theme-and-scope
 * - ADR-056-debug-plugins-architecture
 *
 * Debug Insights - Module Descriptor for ModuleRegistry
 * Ensures deterministic load and right-pane integration.
 */
(function(){
  'use strict'

  // Guard against duplicate module registration in dev/hot-reload flows
  try {
    if (window.__DebugInsightsModuleRegistered) {
      window.debug?.warn?.('DebugInsights', 'Module already registered, skipping duplicate bootstrap')
      return
    }
  } catch (_) {}
  if (!window.Modules || !window.Modules.register) {
    console.error('[debug-insights] Module system not available')
    return
  }

  window.Modules.register({
    id: 'debug-insights',
    label: 'Debug Insights',
    icon: function () {
      // Simple graph/network icon to reflect embedded Code Graph reports
      return '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><circle cx="5" cy="19" r="2" fill="currentColor"/><circle cx="12" cy="5" r="2" fill="currentColor"/><circle cx="19" cy="12" r="2" fill="currentColor"/><path d="M6.5 17L10 8.5" stroke="currentColor" stroke-width="2"/><path d="M13.5 6.5L17 11" stroke="currentColor" stroke-width="2"/><path d="M7 18L17 12" stroke="currentColor" stroke-width="2"/></svg>'
    },
    views: [
      { id: 'debug-insights-pane', where: 'right-pane' }
    ],
    resources: {
      scripts: [
        // Loader pulls the integration + plugins stack
        '../../scripts/core/debug-plugins-loader.js'
      ],
      styles: []
    },
    activate: function (ctx) {},
    deactivate: function () {}
  })

  if (window.LogService && typeof window.LogService.logInfo === 'function') {
    try {
      window.LogService.logInfo('DebugInsights', 'Module descriptor registered successfully')
    } catch (_) {}
  } else {
    try {
      console.log('[debug-insights] Module descriptor registered successfully')
    } catch (_) {}
  }
  try {
    window.__DebugInsightsModuleRegistered = true
  } catch (_) {}
})()
