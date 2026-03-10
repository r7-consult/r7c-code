(function () {
  'use strict';

  if (typeof window !== 'undefined' && window.__EditorCommandBridgeHandle) {
    return
  }

  class EditorCommandBridge {
    #editor = null;
    #disposables = [];

    registerEditor(editor) {
      if (this.#editor === editor) {
        this.#emitState();
        return;
      }
      this.#dispose();
      this.#editor = editor || null;
      if (this.#editor) {
        if (typeof this.#editor.onDidChangeModelContent === 'function') {
          this.#disposables.push(this.#editor.onDidChangeModelContent(() => this.#handleEditorMutation()));
        }
        if (typeof this.#editor.onDidChangeModel === 'function') {
          this.#disposables.push(this.#editor.onDidChangeModel(() => this.#handleEditorMutation()));
        }
        if (typeof this.#editor.onDidChangeCursorSelection === 'function') {
          this.#disposables.push(this.#editor.onDidChangeCursorSelection(() => this.#handleEditorMutation()));
        }
        if (typeof this.#editor.onDidFocusEditorText === 'function') {
          this.#disposables.push(this.#editor.onDidFocusEditorText(() => this.#handleEditorMutation()));
        }
        if (typeof this.#editor.onDidBlurEditorText === 'function') {
          this.#disposables.push(this.#editor.onDidBlurEditorText(() => this.#handleEditorMutation()));
        }
      }
      this.#emitState();
    }

    copy() {
      return this.#trigger('editor.action.clipboardCopyAction');
    }

    cut() {
      return this.#trigger('editor.action.clipboardCutAction');
    }

    paste() {
      const triggered = this.#trigger('editor.action.clipboardPasteAction');
      if (triggered) return true;

      const editor = this.#editor;
      if (!editor || typeof editor.executeEdits !== 'function') return false;
      const model = editor.getModel?.();
      if (!model) return false;

      const insertText = (text) => {
        if (!text) return false;
        const selection = editor.getSelection?.();
        if (!selection) return false;
        editor.executeEdits('editor-command-bridge', [{
          range: selection,
          text,
          forceMoveMarkers: true
        }]);
        editor.pushUndoStop?.();
        editor.focus?.();
        return true;
      };

      if (navigator?.clipboard?.readText) {
        navigator.clipboard.readText()
          .then((text) => insertText(text))
          .catch(() => {});
        return true;
      }

      try {
        const textarea = document.createElement('textarea');
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.focus();
        const success = document.execCommand?.('paste');
        const text = textarea.value;
        document.body.removeChild(textarea);
        if (success || text) {
          insertText(text);
        }
        return true;
      } catch (_) {
        return false;
      }
    }

    undo() {
      return this.#trigger('undo');
    }

    redo() {
      return this.#trigger('redo');
    }

    createMacro() {
      try {
        if (window.contextMenuManager?.handleCreateMacro) {
          window.contextMenuManager.handleCreateMacro();
          return true;
        }
        if (window.macroManager?.createMacro) {
          window.macroManager.createMacro();
          return true;
        }
      } catch (error) {
        console.warn('[EditorCommandBridge] Failed to create macro:', error);
      }
      return false;
    }

    resetHistory() {
      const model = this.#editor?.getModel?.();
      if (!model) return;

      try {
        if (typeof model.clearUndoStack === 'function') {
          model.clearUndoStack();
        } else if (typeof model.resetUndoRedoHistory === 'function') {
          model.resetUndoRedoHistory();
        } else if (typeof this.#editor.pushUndoStop === 'function') {
          this.#editor.pushUndoStop();
        }
      } catch (error) {
        console.warn('[EditorCommandBridge] Failed to reset undo stack:', error);
      }
      this.#emitState();
    }

    canUndo() {
      const model = this.#editor?.getModel?.();
      if (!model) return false;
      if (typeof model.canUndo === 'function') {
        try { return !!model.canUndo(); } catch (_) { return false; }
      }
      if (model._commandManager && typeof model._commandManager.hasUndo === 'function') {
        try { return !!model._commandManager.hasUndo(); } catch (_) { return false; }
      }
      return false;
    }

    canRedo() {
      const model = this.#editor?.getModel?.();
      if (!model) return false;
      if (typeof model.canRedo === 'function') {
        try { return !!model.canRedo(); } catch (_) { return false; }
      }
      if (model._commandManager && typeof model._commandManager.hasRedo === 'function') {
        try { return !!model._commandManager.hasRedo(); } catch (_) { return false; }
      }
      return false;
    }

    hasSelection() {
      if (!this.#editor || typeof this.#editor.getSelection !== 'function') return false;
      const selection = this.#editor.getSelection();
      return !!selection && !selection.isEmpty?.();
    }

    hasEditor() {
      return !!this.#editor;
    }

    #trigger(commandId) {
      if (!this.#editor || typeof this.#editor.trigger !== 'function') {
        return false;
      }
      try {
        if (typeof this.#editor.focus === 'function') {
          this.#editor.focus();
        }
        this.#editor.trigger('editor-command-bridge', commandId);
        setTimeout(() => this.#emitState(), 0);
        return true;
      } catch (error) {
        console.warn('[EditorCommandBridge] Failed to trigger command:', commandId, error);
        return false;
      }
    }

    #handleEditorMutation() {
      this.#emitState();
    }

    #emitState() {
      const detail = {
        canUndo: this.canUndo(),
        canRedo: this.canRedo(),
        hasSelection: this.hasSelection(),
        hasEditor: !!this.#editor
      };
      try {
        window.dispatchEvent(new CustomEvent('editor-commands:state-changed', { detail }));
      } catch (_) {}
    }

    #dispose() {
      while (this.#disposables.length) {
        const disposable = this.#disposables.pop();
        try {
          disposable?.dispose?.();
        } catch (_) {}
      }
      this.#editor = null;
    }

    dispose () {
      this.#dispose()
      this.#emitState()
    }
  }

  if (typeof window !== 'undefined') {
    try { window.editorCommandBridge?.dispose?.() } catch (_) {}
    try { window.editorCommandBridge?.registerEditor?.(null) } catch (_) {}
    window.editorCommandBridge = new EditorCommandBridge()
    window.__EditorCommandBridgeHandle = {
      dispose () {
        try { window.editorCommandBridge?.dispose?.() } catch (_) {}
      }
    }
  }
})();
