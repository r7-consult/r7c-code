(function () {
  if (!window.Modules || !window.Modules.register) return

	  try {
	    if (window.__Plugin_logs_registered) {
	      window.debug?.debug?.('Plugin:logs', 'Module already registered, skipping duplicate bootstrap')
	      return
	    }
	    window.__Plugin_logs_registered = true
	  } catch (_) {}

  window.Modules.register({
    id: 'logs',
    label: 'Logs',
    icon: 'terminal',
    views: [{ id: 'logs-sidebar', where: 'left-sidebar', type: 'module', showFilter: false }],
    resources: {
      scripts: ['views/sidebar.js'],
      styles: ['styles/module.css']
    },
    activate: function (ctx) { void ctx },
    deactivate: function () {}
  })
})()
/**
 * ADR References:
 * - ADR-041-logging-registry-and-rate-limiting
 * - ADR-043-log-viewer-checkpoint-mode
 */
