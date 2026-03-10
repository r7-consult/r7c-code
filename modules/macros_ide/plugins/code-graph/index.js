/**
 * ADR References:
 * - ADR-037-code-graph-plugin
 * - ADR-099-umd-library-loading-amd-environments
 *
 * Code Graph Plugin - Module Descriptor
 * Minimal registration following examples plugin pattern (Pattern E-01)
 */
(function () {
  'use strict'

  // Safety check: ensure module system is available
  if (!window.Modules || !window.Modules.register) {
    console.error('[code-graph] Module system not available')
    return
  }

  try {
    if (window.__Plugin_codeGraph_registered) {
      window.debug?.warn?.('Plugin:code-graph', 'Module already registered, skipping duplicate bootstrap')
      return
    }
    window.__Plugin_codeGraph_registered = true
  } catch (_) {}

  // Register the code-graph module
  window.Modules.register({
    id: 'code-graph',
    label: 'Code Graph',
    icon: function () {
      // Material Design "account_tree" icon - dependency graph visualization
      return '<svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" xmlns="http://www.w3.org/2000/svg">' +
        '<path d="M22 11V3h-7v3H9V3H2v8h7V8h2v10h4v3h7v-8h-7v3h-2V8h2v3h7zM7 9H4V5h3v4zm10 6h3v4h-3v-4zm0-10h3v4h-3V5z"/>' +
        '</svg>'
    },

    views: [
      { id: 'code-graph-pane', where: 'right-pane' }
    ],

    resources: {
      scripts: [
        'lib/browser-shims.js',
        // Use the IIFE bundle so window.OnlyOfficeDependencyViz is available even when OnlyOffice AMD is present.
        'lib/onlyoffice-dependency-viz.bundle.js?v=20251103-190800',
        // TASK-103: Optional editor assists (loaded only when module is enabled)
        '../../scripts/analyzers/code-graph-analyzer.js',
        '../../scripts/ui/monaco-decoration-manager.js',
        '../../scripts/providers/hover-provider.js?v=20251027-phase2',
        '../../scripts/providers/code-lens-provider.js?v=20251027-phase2.2',
        'views/sidebar.js'
      ],
      styles: [
        'styles/module.css'
      ]
    },

    activate: function (ctx) { void ctx },
    deactivate: function () {}
  })
})()
