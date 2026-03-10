/**
 * ADR References:
 * - ADR-029-plugin-global-search
 * - ADR-068-macro-text-search-ai-tool-and-panel
 *
 * @fileoverview Search plugin descriptor
 * @description Registers the Search sidebar module and wires resources for
 *              the VSCode-like global search panel.
 */

(function () {
  if (typeof window === 'undefined') return
  if (!window.Modules || typeof window.Modules.register !== 'function') return

  try {
    if (window.__Plugin_search_registered) {
      window.debug?.warn?.('Plugin:search', 'Module already registered, skipping duplicate bootstrap')
      return
    }
    window.__Plugin_search_registered = true
  } catch (_) {}

  const descriptor = {
    id: 'search',
    label: 'Search',
    resources: {
      styles: ['styles/module.css', 'styles/search.css'],
      scripts: ['views/search-sidebar.js']
    },
    views: [
      {
        id: 'search',
        where: 'left-sidebar',
        type: 'module',
        showFilter: false
      }
    ]
  }

  try {
    window.Modules.register(descriptor)
  } catch (_) {}
})()
