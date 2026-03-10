(function(root) {
  /**
   * ADR References:
   * - ADR-020-macro-tree-explorer
   * - ADR-048-explorer-scroll-infrastructure
   */

  class ExplorerStore {
    constructor(options = {}) {
      this.#pluginState = options.pluginState || null
      this.#consoleManager = options.consoleManager || null
    }

    getState() {
      if (!this.#pluginState || typeof this.#pluginState.getState !== 'function') return null
      return this.#pluginState.getState()
    }

    getUserMacros() {
      if (!this.#pluginState || typeof this.#pluginState.getUserMacros !== 'function') return []
      return this.#pluginState.getUserMacros()
    }

    getExamples() {
      if (!this.#pluginState || typeof this.#pluginState.getExamples !== 'function') return []
      return this.#pluginState.getExamples()
    }

    getImportedMacros() {
      if (!this.#pluginState || typeof this.#pluginState.getImportedMacros !== 'function') return []
      return this.#pluginState.getImportedMacros()
    }

    getLogsBuffer() {
      if (!this.#consoleManager || typeof this.#consoleManager.getBufferedLogs !== 'function') return []
      const buffer = this.#consoleManager.getBufferedLogs()
      return Array.isArray(buffer) ? buffer : []
    }

    getSlotSnapshot(slotId) {
      switch (slotId) {
        case 'macros':
          return {
            macros: this.getUserMacros(),
            imported: this.getImportedMacros()
          }
        case 'examples':
          return {
            examples: this.getExamples()
          }
        case 'external-scripts':
        case 'external-scripts-macros':
          return {
            imported: this.getImportedMacros()
          }
        case 'logs':
          return {
            logs: this.getLogsBuffer()
          }
        default:
          return {
            state: this.getState()
          }
      }
    }

    setConsoleManager(instance) {
      this.#consoleManager = instance || null
    }

    #pluginState
    #consoleManager
  }

  if (typeof root !== 'undefined') {
    root.ExplorerStore = ExplorerStore
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = ExplorerStore
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this))
