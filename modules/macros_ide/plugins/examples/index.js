(function () {
  if (!window.Modules || !window.Modules.register) return

	  try {
	    if (window.__Plugin_examples_registered) {
	      window.debug?.debug?.('Plugin:examples', 'Module already registered, skipping duplicate bootstrap')
	      return
	    }
	    window.__Plugin_examples_registered = true
	  } catch (_) {}

  window.Modules.register({
    id: 'examples',
    label: 'Examples',
    icon: 'book',
    views: [{ id: 'examples-sidebar', where: 'left-sidebar' }],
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
 * - ADR-028-plugin-examples-architecture
 */
