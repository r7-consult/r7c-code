/**
 * ADR References:
 * - ADR-029-plugin-global-search
 * - ADR-068-macro-text-search-ai-tool-and-panel
 *
 * @fileoverview MacroSearchService facade
 * @description Shared macro text search facade that chooses between
 *              MonacoGlobalSearchService and GlobalSearchService at runtime
 *              and normalizes results for UI and AI tools.
 *
 * @module services/macro-search-service
 */

(function () {
  const GlobalSearchService = window.GlobalSearchService || (typeof require === 'function'
    ? (() => {
        try { return require('./global-search-service.js'); } catch (_) { return null }
      })()
    : null);

  const MonacoGlobalSearchService = window.MonacoGlobalSearchService || (typeof require === 'function'
    ? (() => {
        try { return require('./monaco-global-search-service.js'); } catch (_) { return null }
      })()
    : null);

  /**
   * @typedef {Object} MacroSearchOptions
   * @property {boolean} [isRegex]
   * @property {boolean} [matchCase]
   * @property {boolean} [matchWholeWord]
   * @property {boolean} [includeExamples]
   */

  function normalizeMacroSearchResults (rawResults) {
    if (!Array.isArray(rawResults)) return []

    const filtered = rawResults.filter(function (item) {
      const name = item && typeof item.macroName === 'string' ? item.macroName : ''
      const lower = name.toLowerCase()
      // Hide technical service macros (wrk_srv_*) from search panels and AI tools
      if (lower.startsWith('wrk_srv_')) {
        return false
      }
      return true
    })

    return filtered.map(function (item) {
      const matches = Array.isArray(item.matches) ? item.matches : []
      return {
        macroName: item.macroName || '',
        macroGuid: item.macroGuid || null,
        isExample: !!item.isExample,
        macroIndex: typeof item.macroIndex === 'number' ? item.macroIndex : null,
        exampleIndex: typeof item.exampleIndex === 'number' ? item.exampleIndex : null,
        matches: matches.map(function (m) {
          return {
            line: typeof m.line === 'number' ? m.line : 0,
            column: typeof m.column === 'number' ? m.column : 0,
            lineText: typeof m.lineText === 'string' ? m.lineText : '',
            range: Array.isArray(m.range) && m.range.length === 2 ? m.range.slice(0, 2) : [0, 0]
          }
        })
      }
    })
  }

  class MacroSearchService {
    /**
     * @param {PluginState} pluginState
     * @param {monaco.editor.IStandaloneCodeEditor} [editor]
     */
    constructor (pluginState, editor) {
      if (!pluginState) {
        throw new Error('MacroSearchService requires pluginState')
      }
      this._pluginState = pluginState
      this._editor = editor || (typeof window !== 'undefined' ? window.editor || null : null)
    }

    /**
     * Find matches across macros using the best available engine.
     *
     * @param {string} query
     * @param {Partial<MacroSearchOptions>} [options]
     * @returns {Array} Normalized search results
     */
    findMatches (query, options) {
      if (!query || !String(query).trim()) return []
      const settings = {
        isRegex: false,
        matchCase: false,
        matchWholeWord: false,
        includeExamples: true,
        ...(options || {})
      }

      const hasMonaco = typeof window !== 'undefined' && !!window.monaco && !!MonacoGlobalSearchService
      const useMonaco = hasMonaco

      let rawResults = []

      if (useMonaco) {
        try {
          const monacoService = new MonacoGlobalSearchService(this._pluginState, this._editor)
          rawResults = monacoService.findMatches(query, settings) || []
        } catch (_) {
          rawResults = []
        }
      }

      if (!useMonaco || !rawResults || rawResults.length === 0) {
        if (!GlobalSearchService) return []
        try {
          const fallback = new GlobalSearchService(this._pluginState)
          rawResults = fallback.findMatches(query, settings) || []
        } catch (_) {
          rawResults = []
        }
      }

      return this._normalizeResults(rawResults)
    }

    /**
     * Normalize raw results into a consistent shape for UI and AI tools.
     * @private
     * @param {Array} rawResults
     * @returns {Array}
     */
    _normalizeResults (rawResults) {
      return normalizeMacroSearchResults(rawResults)
    }
  }

  if (typeof window !== 'undefined') {
    window.MacroSearchService = MacroSearchService
    window.MacroSearchServiceHooks = window.MacroSearchServiceHooks || {}
    if (typeof window.MacroSearchServiceHooks.normalizeSearchResults !== 'function') {
      window.MacroSearchServiceHooks.normalizeSearchResults = normalizeMacroSearchResults
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = MacroSearchService
  }
})()
