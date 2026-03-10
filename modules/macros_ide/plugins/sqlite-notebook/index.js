(function () {
  if (!window.Modules || !window.Modules.register) return

  try {
    if (window.__Plugin_sqliteNotebook_registered) {
      window.debug?.warn?.('Plugin:sqlite-notebook', 'Module already registered, skipping duplicate bootstrap')
      return
    }
    window.__Plugin_sqliteNotebook_registered = true
  } catch (_) {}

  window.Modules.register({
    id: 'sqlite-notebook',
    label: 'SQLite Notebook',
    icon: 'database',
    basePath: 'modules/macros_ide/plugins/sqlite-notebook/',
    views: [
      { id: 'sqlite-notebook-sidebar', where: 'left-sidebar' },
      { id: 'sqlite-notebook-pane', where: 'right-pane' }
    ],
    resources: {
      scripts: [
        // WASM adapter (ADR-081) – loads excel_loader_wasm.js / excel_loader.js on demand
        'client/wasm-backend-adapter.js',
        // CodeMirror editor wrapper (ADR-082)
        'client/codemirror-editor.js',
        // Backend facade (delegates to WASM)
        'client/backend-adapter.js',
        // Other client files
        'client/naming.js',
        'client/catalog.js',
        'client/duckdb-ui-client.js',
        'client/project-service.js',
        'client/workspace-store.js',
        'client/macro-generator.js',
        // Views
        'views/sidebar.js',
        'views/right-pane.js'
      ],
      styles: [
        'styles/module.css'
      ]
    },
    activate (ctx) {
      void ctx
    },
    deactivate () {}
  })
})()
