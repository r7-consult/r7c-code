/**
 * @fileoverview Tracks Monaco editors/models for the analysis coordinator
 * @description Maintains per-tab metadata used for caching, adaptive debounce,
 * and graceful disposal when editors are destroyed.
 */

let globalEditorCounter = 0

function now () {
  return typeof performance !== 'undefined' && performance.now
    ? performance.now()
    : Date.now()
}

function resolveModelUri (model) {
  if (!model) return null
  if (model.uri?.toString) return model.uri.toString()
  if (model.id) return `model:${model.id}`
  return null
}

class MonacoTabManager {
  /**
   * @param {Object} [options]
   * @param {Function} [options.onActiveModelChange] Callback when active model changes
   */
  constructor (options = {}) {
    this._onActiveModelChange = typeof options.onActiveModelChange === 'function'
      ? options.onActiveModelChange
      : null
    this._onContentChange = typeof options.onContentChange === 'function'
      ? options.onContentChange
      : null
    this._onModelDisposed = typeof options.onModelDisposed === 'function'
      ? options.onModelDisposed
      : null

    this._models = new Map()
    this._editors = new WeakMap()
    this._activeModelUri = null
  }

  /**
   * Registers a Monaco editor instance and starts tracking its model
   * @param {monaco.editor.IStandaloneCodeEditor} editor
   * @returns {Object} Descriptor with modelUri and editorId
   */
  registerEditor (editor) {
    if (!editor || typeof editor.getModel !== 'function') {
      throw new Error('[MonacoTabManager] registerEditor requires a valid editor')
    }

    const model = editor.getModel()
    if (!model) {
      throw new Error('[MonacoTabManager] editor has no model')
    }

    const modelUri = resolveModelUri(model)
    if (!modelUri) {
      throw new Error('[MonacoTabManager] unable to resolve model URI')
    }

    const editorId = editor.getId?.() || `editor:${++globalEditorCounter}`
    const descriptor = {
      editor,
      editorId,
      model,
      modelUri,
      lastContentLength: model.getValueLength?.() || model.getValue?.().length || 0,
      lastAnalysisDuration: 0,
      errorCount: 0,
      lastHash: null,
      lastUsed: now()
    }

    if (!this._models.has(modelUri)) {
      this._models.set(modelUri, descriptor)
    }

    this._editors.set(editor, descriptor)

    this._wireModelHooks(descriptor)
    this._wireEditorHooks(descriptor)

    this._setActiveModel(modelUri)

    return {
      editorId,
      modelUri
    }
  }

  /**
   * Updates metadata when an analysis completes
   * @param {string} modelUri
   * @param {Object} stats
   */
  recordAnalysisStats (modelUri, stats = {}) {
    const descriptor = this._models.get(modelUri)
    if (!descriptor) return

    descriptor.lastUsed = now()
    descriptor.lastContentLength = typeof stats.contentLength === 'number'
      ? stats.contentLength
      : descriptor.lastContentLength
    descriptor.lastAnalysisDuration = typeof stats.duration === 'number'
      ? stats.duration
      : descriptor.lastAnalysisDuration
    descriptor.errorCount = typeof stats.errorCount === 'number'
      ? stats.errorCount
      : descriptor.errorCount
    descriptor.lastHash = stats.hash || descriptor.lastHash
  }

  /**
   * Provides metrics for adaptive debounce heuristics
   * @param {string} modelUri
   * @returns {Object|null}
   */
  getMetrics (modelUri) {
    const descriptor = this._models.get(modelUri)
    if (!descriptor) return null

    return {
      contentLength: descriptor.lastContentLength,
      lastDuration: descriptor.lastAnalysisDuration,
      errorCount: descriptor.errorCount
    }
  }

  /**
   * Returns raw descriptor (read-only)
   * @param {string} modelUri
   * @returns {Object|null}
   */
  getDescriptor (modelUri) {
    return this._models.get(modelUri) || null
  }

  /**
   * Returns currently active model URI
   * @returns {string|null}
   */
  getActiveModelUri () {
    return this._activeModelUri
  }

  /**
   * Returns descriptor for active model
   * @returns {Object|null}
   */
  getActiveDescriptor () {
    if (!this._activeModelUri) return null
    return this._models.get(this._activeModelUri) || null
  }

  /**
   * Marks provided editor as active
   * @param {monaco.editor.IStandaloneCodeEditor} editor
   */
  markEditorActive (editor) {
    const descriptor = this._editors.get(editor)
    if (!descriptor) return
    this._setActiveModel(descriptor.modelUri)
  }

  /**
   * Removes editor and associated metadata
   * @param {monaco.editor.IStandaloneCodeEditor} editor
   */
  unregisterEditor (editor) {
    const descriptor = this._editors.get(editor)
    if (!descriptor) return

    this._teardownHooks(descriptor)
    this._editors.delete(editor)

    const existing = this._models.get(descriptor.modelUri)
    if (existing === descriptor) {
      this._models.delete(descriptor.modelUri)
    }

    if (this._activeModelUri === descriptor.modelUri) {
      this._activeModelUri = null
      this._notifyActiveChange(null)
    }
  }

  /**
   * Clears all state
   */
  dispose () {
    for (const descriptor of this._models.values()) {
      this._teardownHooks(descriptor)
    }
    this._models.clear()
    this._editors = new WeakMap()
    this._activeModelUri = null
  }

  /**
   * Internal helper: tracks content metrics
   * @param {Object} descriptor
   */
  _wireModelHooks (descriptor) {
    const { model, editor } = descriptor

    // TASK-129-PHASE-C-3.2: Debug logging
    window.debug?.info?.('MonacoTabManager', '_wireModelHooks called', {
      hasModel: !!model,
      hasOnDidChangeContent: typeof model?.onDidChangeContent === 'function',
      hasCallback: !!this._onContentChange
    })

    if (typeof model.onDidChangeContent === 'function') {
      descriptor.contentSubscription = model.onDidChangeContent((event) => {
        // TASK-129-PHASE-C-3.2: Debug logging
        window.debug?.info?.('MonacoTabManager', 'model.onDidChangeContent fired', {
          modelUri: descriptor.modelUri,
          hasCallback: !!this._onContentChange
        })

        descriptor.lastContentLength = model.getValueLength?.() || model.getValue?.().length || 0
        descriptor.lastUsed = now()
        if (this._onContentChange) {
          try {
            window.debug?.info?.('MonacoTabManager', 'Calling _onContentChange callback')
            this._onContentChange(descriptor, event)
            window.debug?.info?.('MonacoTabManager', '_onContentChange callback completed')
          } catch (error) {
            window.debug?.error?.('MonacoTabManager', 'onContentChange handler failed', { error: error?.message })
          }
        } else {
          window.debug?.warn?.('MonacoTabManager', 'No _onContentChange callback registered!')
        }
      })
      window.debug?.info?.('MonacoTabManager', 'contentSubscription registered')
    } else {
      window.debug?.warn?.('MonacoTabManager', 'model.onDidChangeContent not available')
    }

    if (typeof model.onWillDispose === 'function') {
      descriptor.disposeSubscription = model.onWillDispose(() => {
        this.unregisterEditor(editor)
        if (this._onModelDisposed) {
          try {
            this._onModelDisposed(descriptor)
          } catch (error) {
            window.debug?.warn?.('MonacoTabManager', 'onModelDisposed handler failed', { error: error?.message })
          }
        }
      })
    }
  }

  _teardownHooks (descriptor) {
    descriptor.contentSubscription?.dispose?.()
    descriptor.disposeSubscription?.dispose?.()
    descriptor.editorModelChangeSubscription?.dispose?.()
    descriptor.contentSubscription = null
    descriptor.disposeSubscription = null
    descriptor.editorModelChangeSubscription = null
  }

  /**
   * Internal helper: re-wires when editor switches its model
   * @param {Object} descriptor
   */
  _wireEditorHooks (descriptor) {
    const { editor } = descriptor
    if (typeof editor.onDidChangeModel !== 'function') return
    descriptor.editorModelChangeSubscription = editor.onDidChangeModel(() => {
      try {
        const oldModel = descriptor.model
        const oldUri = descriptor.modelUri
        const newModel = editor.getModel?.()
        if (!newModel || newModel === oldModel) return

        // Tear down old model hooks
        descriptor.contentSubscription?.dispose?.()
        descriptor.disposeSubscription?.dispose?.()
        descriptor.contentSubscription = null
        descriptor.disposeSubscription = null

        // Update descriptor
        descriptor.model = newModel
        const newUri = (newModel.uri && newModel.uri.toString) ? newModel.uri.toString() : (newModel.id ? `model:${newModel.id}` : null)
        descriptor.modelUri = newUri
        descriptor.lastContentLength = newModel.getValueLength?.() || newModel.getValue?.().length || 0
        descriptor.lastUsed = now()

        // Refresh models map
        if (oldUri && this._models.get(oldUri) === descriptor) {
          this._models.delete(oldUri)
        }
        if (newUri && !this._models.has(newUri)) {
          this._models.set(newUri, descriptor)
        }

        // Wire new model hooks and mark active
        this._wireModelHooks(descriptor)
        this._setActiveModel(newUri)
        if (this._onActiveModelChange) {
          try { this._onActiveModelChange(newUri) } catch (_) {}
        }
      } catch (e) {
        window.debug?.warn?.('MonacoTabManager', 'onDidChangeModel handler failed', { message: e?.message })
      }
    })
  }

  _setActiveModel (modelUri) {
    if (!modelUri || this._activeModelUri === modelUri) return
    this._activeModelUri = modelUri
    this._notifyActiveChange(modelUri)
  }

  _notifyActiveChange (modelUri) {
    try {
      this._onActiveModelChange?.(modelUri)
    } catch (error) {
      window.debug?.warn?.('MonacoTabManager', 'onActiveModelChange handler failed', { error: error?.message })
    }
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    MonacoTabManager,
    resolveModelUri
  }
}

if (typeof window !== 'undefined') {
  window.MonacoTabManager = MonacoTabManager
}
