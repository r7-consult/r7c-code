/**
 * ADR References:
 * - ADR-029-plugin-global-search
 * - ADR-068-macro-text-search-ai-tool-and-panel
 *
 * @fileoverview Global search/replace service prototype
 * @description Provides in-memory search across user macros (MVP prototype).
 *              Future iterations will integrate Monaco models and diff previews.
 *
 * @module services/global-search-service
 * @task FEATURE-013
 */

const DEFAULT_OPTIONS = Object.freeze({
  isRegex: false,
  matchCase: false,
  matchWholeWord: false,
  includeExamples: true
});

/**
 * @typedef {Object} SearchMatch
 * @property {number} line Line index (0-based)
 * @property {number} column Column index (0-based)
 * @property {string} lineText Context line text
 * @property {Array<number>} range [start, end) indices within the line
 */

/**
 * @typedef {Object} SearchResult
 * @property {string} macroName Macro display name
 * @property {string} macroGuid Macro GUID (if available)
 * @property {boolean} isExample Whether macro originates from examples
 * @property {number} macroIndex Index in PluginState array
 * @property {SearchMatch[]} matches Line match descriptors
 */

class GlobalSearchService {
  #pluginState;

  /**
   * @param {PluginState} pluginState
   */
  constructor(pluginState) {
    if (!pluginState) throw new Error('GlobalSearchService requires pluginState');
    this.#pluginState = pluginState;
  }

  /**
   * Prototype search implementation (string-based).
   * @param {string} query Search text
   * @param {Partial<typeof DEFAULT_OPTIONS>} [options]
   * @returns {SearchResult[]}
   */
  findMatches(query, options = {}) {
    if (!query || !query.trim()) return [];
    const settings = { ...DEFAULT_OPTIONS, ...options };

    const pattern = this.#buildPattern(query, settings);
    const userMacros = this.#pluginState.getUserMacros ? this.#pluginState.getUserMacros() : [];
    const exampleMacros = (settings.includeExamples && this.#pluginState.getExamples)
      ? this.#pluginState.getExamples() || []
      : [];
    const results = [];

    const appendResult = (macro, meta) => {
      results.push({
        macroName: macro.name,
        macroGuid: macro.guid || null,
        isExample: !!meta.isExample,
        macroIndex: meta.macroIndex != null ? meta.macroIndex : null,
        exampleIndex: meta.exampleIndex != null ? meta.exampleIndex : null,
        matches: meta.matches || []
      });
    };

    userMacros.forEach((macro, index) => {
      const matches = this.#scanMacro(macro, index, pattern, settings);
      if (matches.length) {
        appendResult(macro, { isExample: !!macro.isExample, macroIndex: index, exampleIndex: null, matches });
      }
    });

    exampleMacros.forEach((macro, index) => {
      const matches = this.#scanMacro(macro, index, pattern, settings);
      if (matches.length) {
        appendResult(macro, { isExample: true, macroIndex: null, exampleIndex: index, matches });
      }
    });

    return results;
  }

  /**
   * Builds regular expression respecting options.
   * @private
   * @param {string} query
   * @param {Object} options
   * @returns {RegExp}
   */
  #buildPattern(query, options) {
    const flags = options.matchCase ? 'g' : 'gi';
    if (options.isRegex) {
      try {
        return new RegExp(query, flags);
      } catch (e) {
        throw new Error(`Invalid regular expression: ${e?.message || e}`);
      }
    }
    const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const wordWrapped = options.matchWholeWord ? `\\b${escaped}\\b` : escaped;
    return new RegExp(wordWrapped, flags);
  }

  /**
   * Scans macro text and returns line-based matches.
   * @private
   * @param {PluginStateUserMacro} macro
   * @param {number} macroIndex
   * @param {RegExp} pattern
   * @param {Object} options
   * @returns {SearchMatch[]}
   */
  #scanMacro(macro, macroIndex, pattern, options) {
    if (!macro?.value) return [];
    const lines = macro.value.split(/\r?\n/);
    const matches = [];

    lines.forEach((line, lineIndex) => {
      pattern.lastIndex = 0;
      let match;
      while ((match = pattern.exec(line)) !== null) {
        const start = match.index;
        const end = start + match[0].length;
        matches.push({
          line: lineIndex,
          column: start,
          lineText: line,
          range: [start, end]
        });

        if (match.index === pattern.lastIndex) {
          pattern.lastIndex++; // Avoid zero-length loops
        }
      }
    });

    return matches;
  }
}

if (typeof window !== 'undefined') {
  window.GlobalSearchService = GlobalSearchService;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = GlobalSearchService;
}
