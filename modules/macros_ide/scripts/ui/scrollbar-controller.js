/**
 * ADR References:
 * - ADR-040-explorer-scrollbar-visibility
 * - ADR-048-explorer-scroll-infrastructure
 *
 * TASK-116-PART-10 + TASK-117: Scrollbar Controller (deprecated)
 *
 * This was a JavaScript-based scrollbar hiding workaround. It conflicts with the
 * current VS Code scrollbar styling and ExplorerScrollManager behaviour and is
 * intentionally disabled in `index.html`.
 *
 * Keep a no-op shim for backward compatibility; prefer CSS + ExplorerScrollManager.
 *
 * @history
 * - 2025-10-31: Created - TASK-116-PART-10: JavaScript scrollbar control
 * - 2025-10-31: Fixed - TASK-117: Added #menu_content (parent container) - THIS was showing the visible scrollbar
 * - 2025-11-02: Updated - Allow native scrollbars for macros/examples/external panes; controller now scopes to shared wrappers only
 */

class ScrollbarController {
  initialize () {}

  dispose () {}
}

// Export for global access
if (typeof window !== 'undefined') {
  window.ScrollbarController = ScrollbarController
}
