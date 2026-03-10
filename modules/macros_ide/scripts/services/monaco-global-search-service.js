/**
 * ADR References:
 * - ADR-029-plugin-global-search
 * - ADR-068-macro-text-search-ai-tool-and-panel
 *
 * @fileoverview Monaco-backed global search service (Feature 13)
 * @description Provides efficient search results using Monaco text models with
 *              precise ranges ready for diff preview and replace workflows.
 */

const MONACO_DEFAULT_OPTIONS = Object.freeze({
  isRegex: false,
  matchCase: false,
  matchWholeWord: false,
  includeExamples: false
});

const WORD_SEPARATORS = " \t`~!@#$%^&*()-=+[{]}\\|;:'\",.<>/?";

class MonacoGlobalSearchService {
  #pluginState;
  #editor;

  /**
   * @param {PluginState} pluginState
   * @param {monaco.editor.IStandaloneCodeEditor} [editor]
   */
  constructor(pluginState, editor) {
    if (!pluginState) throw new Error('MonacoGlobalSearchService requires pluginState');
    if (typeof window === 'undefined' || !window.monaco) {
      throw new Error('MonacoGlobalSearchService requires Monaco editor runtime');
    }

    this.#pluginState = pluginState;
    this.#editor = editor || window.editor || null;
  }

  /**
   * Finds matches across macros using Monaco models.
   * @param {string} query
   * @param {Partial<typeof MONACO_DEFAULT_OPTIONS>} [options]
   * @returns {Array}
   */
  findMatches(query, options = {}) {
    if (!query || !query.trim()) return [];
    const settings = { ...MONACO_DEFAULT_OPTIONS, ...options };
    const macros = settings.includeExamples
      ? this.#pluginState.getMacros()
      : this.#pluginState.getUserMacros();

    const disposableModels = [];
    const results = [];

    try {
      macros.forEach((macro, index) => {
        const acquisition = this.#acquireModel(macro, index);
        if (!acquisition?.model) return;

        const matches = this.#runModelSearch(acquisition.model, query, settings);
        if (matches.length) {
          results.push({
            macroName: macro.name,
            macroGuid: macro.guid || null,
            isExample: !!macro.isExample,
            macroIndex: index,
            matches
          });
        }

        if (acquisition.disposable) {
          disposableModels.push(acquisition.model);
        }
      });
    } finally {
      disposableModels.forEach((model) => {
        try { model.dispose(); } catch (_) {}
      });
    }

    return results;
  }

  /**
   * Acquire Monaco model for given macro.
   * @private
   */
  #acquireModel(macro, index) {
    const monaco = window.monaco;
    const currentMacro = this.#pluginState.getCurrentItem?.();
    const activeModel = this.#editor?.getModel?.();

    if (currentMacro && activeModel && currentMacro === macro) {
      return { model: activeModel, disposable: false };
    }

    const uri = monaco.Uri.parse(`macro-search://${macro.guid || `user-${index}`}`);
    const model = monaco.editor.createModel(macro.value || '', 'javascript', uri);
    return { model, disposable: true };
  }

  /**
   * Execute Monaco findMatches and normalize results.
   * @private
   */

  #runModelSearch(model, query, options) {
    const patternConfig = this.#buildPattern(query, options);
    const isRegex = patternConfig.isRegex;
    const matches = model.findMatches(
      patternConfig.query,
      false,
      isRegex,
      options.matchCase,
      options.matchWholeWord ? WORD_SEPARATORS : null,
      true
    );

    return matches.map((match) => {
      const range = match.range;
      const lineContent = model.getLineContent(range.startLineNumber);
      return {
        line: range.startLineNumber - 1,
        column: range.startColumn - 1,
        lineText: lineContent,
        range: [range.startColumn - 1, range.endColumn - 1]
      };
    });
  }

  /**
   * Build pattern configuration for Monaco search.
   * @private
   */
  #buildPattern(query, options) {
    if (options.isRegex) {
      try {
        new RegExp(query); // Validate regex
      } catch (error) {
        throw new Error(`Invalid regular expression: ${error?.message || error}`);
      }
      return { query, isRegex: true };
    }

    if (options.matchWholeWord) {
      const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return { query: `\\b${escaped}\\b`, isRegex: true };
    }

    return { query, isRegex: false };
  }
}

if (typeof window !== 'undefined') {
  window.MonacoGlobalSearchService = MonacoGlobalSearchService;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = MonacoGlobalSearchService;
}
