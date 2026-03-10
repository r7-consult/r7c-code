/**
 * ADR References:
 * - ADR-029-plugin-global-search
 *
 * @fileoverview Replace operations backed by Monaco models (Feature 13)
 */

class MonacoReplaceService {
  #pluginState;
  #editor;

  /**
   * @param {PluginState} pluginState
   * @param {monaco.editor.IStandaloneCodeEditor} editor
   */
  constructor(pluginState, editor) {
    if (!pluginState) throw new Error('MonacoReplaceService requires pluginState');
    if (typeof window === 'undefined' || !window.monaco) {
      throw new Error('MonacoReplaceService requires Monaco runtime');
    }
    this.#pluginState = pluginState;
    this.#editor = editor || window.editor || null;
  }

  /**
   * Executes replacements based on search results metadata.
   * @param {Array} matches - Array of { macroIndex, replacements: [{ range, replacement }] }
   */
  replace(matches) {
    const monaco = window.monaco;
    matches.forEach(({ macroIndex, replacements }) => {
      const macro = this.#pluginState.getUserMacros()[macroIndex];
      if (!macro) return;

      const acquisition = this.#acquireModel(macro, macroIndex);
      if (!acquisition?.model) return;

      const model = acquisition.model;
      model.pushEditOperations([], replacements.map((entry) => ({
        range: new monaco.Range(
          entry.range.startLineNumber,
          entry.range.startColumn,
          entry.range.endLineNumber,
          entry.range.endColumn
        ),
        text: entry.replacement
      })), () => null);

      if (acquisition.disposable) {
        const value = model.getValue();
        model.dispose();
        try {
          window.macroManager?.updateMacroValue?.(macroIndex, value);
        } catch (error) {
          console.warn('[MonacoReplaceService] Failed to persist macro value', error);
        }
      }
    });
  }

  #acquireModel(macro, index) {
    const monaco = window.monaco;
    const current = this.#pluginState.getCurrentItem?.();
    const activeModel = this.#editor?.getModel?.();

    if (current && current === macro && activeModel) {
      return { model: activeModel, disposable: false };
    }

    const uri = monaco.Uri.parse(`macro-replace://${macro.guid || `user-${index}`}`);
    const model = monaco.editor.createModel(macro.value || '', 'javascript', uri);
    return { model, disposable: true };
  }
}

if (typeof window !== 'undefined') {
  window.MonacoReplaceService = MonacoReplaceService;
}
