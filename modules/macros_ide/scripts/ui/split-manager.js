(function () {
  if (typeof window !== 'undefined' && window.__SplitManagerHandle) {
    try {
      window.getSplitRightEditor = window.__SplitManagerHandle.getRightEditor
      window.splitEditorsVerticalToggle = window.__SplitManagerHandle.toggle
    } catch (_) {}
    return
  }

  const state = {
    rightEditor: null
  }

  function getRightEditor () {
    return state.rightEditor
  }

  // expose getter for other modules (e.g., Settings)
  window.getSplitRightEditor = getRightEditor

  function enableSplit() {
    const wrapper = document.getElementById('editorWrapper');
    if (!wrapper || document.getElementById('editorRight')) return;
    wrapper.classList.add('split-vertical');
    const right = document.createElement('div');
    right.id = 'editorRight';
    window.TestId?.setTestId?.(right, 'editor-split-right-pane');
    right.style.cssText = 'width:100%;height:100%;position:relative;';
    wrapper.appendChild(right);
    try {
      const main = window.monacoEditorManager?.getEditor?.();
      const model = main?.getModel?.() || null;
      if (window.monaco && right) {
        // Create right editor with base options
        state.rightEditor = window.monaco.editor.create(right, {
          model: model || undefined,
          language: model ? undefined : 'javascript',
          readOnly: false,
          automaticLayout: true,
          minimap: { enabled: false },
          scrollBeyondLastLine: false,
          wordWrap: 'on'
        });
        if (!model && main) {
          state.rightEditor.setValue(main.getValue());
        }

        // Sync fonts both ways to ensure visual parity
        try {
          // Prefer the right editor's computed font; fallback to main's
          const E = window.monaco.editor.EditorOption;
          const rightFont = state.rightEditor.getOption ? state.rightEditor.getOption(E.fontInfo) : null;
          const mainFont = (main && main.getOption) ? main.getOption(E.fontInfo) : null;
          const fontFamily = (rightFont && rightFont.fontFamily) || (mainFont && mainFont.fontFamily) || undefined;
          const fontSize = (rightFont && rightFont.fontSize) || (mainFont && mainFont.fontSize) || undefined;
          const lineHeight = (rightFont && rightFont.lineHeight) || (mainFont && mainFont.lineHeight) || undefined;
          const opt = {};
          if (fontFamily) opt.fontFamily = fontFamily;
          if (fontSize) opt.fontSize = fontSize;
          if (lineHeight) opt.lineHeight = lineHeight;
          if (Object.keys(opt).length) {
            // Apply to both editors for consistency
            if (main && main.updateOptions) main.updateOptions(opt);
            if (state.rightEditor && state.rightEditor.updateOptions) state.rightEditor.updateOptions(opt);
          }
        } catch (e) { /* non-fatal */ }
      }
    } catch (_) {}
  }

  function disableSplit() {
    const wrapper = document.getElementById('editorWrapper');
    const right = document.getElementById('editorRight');
    try { if (state.rightEditor) { state.rightEditor.dispose(); state.rightEditor = null; } } catch(_) {}
    if (right && right.parentElement) right.parentElement.removeChild(right);
    if (wrapper) wrapper.classList.remove('split-vertical');
    // Hide compare labels if present
    try { const l = document.getElementById('compare-label-left'); if (l) l.style.display = 'none'; } catch(_) {}
    try { const r = document.getElementById('compare-label-right'); if (r) r.style.display = 'none'; } catch(_) {}
    try { window.editor?.resize?.(); } catch(_) {}
  }

  function splitEditorsVerticalToggle() {
    const wrapper = document.getElementById('editorWrapper');
    const isSplit = wrapper?.classList.contains('split-vertical');
    if (isSplit) disableSplit(); else enableSplit();
  }

  function dispose () {
    try { disableSplit() } catch (_) {}
  }

  window.__SplitManagerHandle = {
    getRightEditor,
    enable: enableSplit,
    disable: disableSplit,
    toggle: splitEditorsVerticalToggle,
    dispose
  }

  window.splitEditorsVerticalToggle = splitEditorsVerticalToggle;
})();
