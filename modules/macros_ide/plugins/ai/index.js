(function () {
  if (!window.Modules || !window.Modules.register) return

  try {
    if (window.__Plugin_ai_registered) {
      window.debug?.warn?.('Plugin:ai', 'Module already registered, skipping duplicate bootstrap')
      return
    }
    window.__Plugin_ai_registered = true
  } catch (_) {}

  window.Modules.register({
    id: 'ai',
    label: 'AI Sputnik',
    icon: 'spark',
    views: [{ id: 'ai-right-pane', where: 'right-pane' }],
    activate: function (ctx) { void ctx },
    deactivate: function () {}
  })
})()
/**
 * ADR References:
 * - ADR-009-ai-vba-converter
 * - ADR-011-openai-integration-patterns
 * - ADR-032-plugin-ai-chat-and-settings
 * - ADR-035-ai-agent-architecture
 * - ADR-036-ai-agent-foundations
 */
