/**
 * @fileoverview Macro document service managing per-macro Monaco models
 * @description Creates and manages one Monaco model per user macro so editor
 * switches reuse existing buffers instead of copying text. Aligns with ADR-038.
 */
(function () {
  class MacroDocumentService {
    #pluginState
    #monacoEditorManager
    #eventBus
    #models = new Map()
    #viewStates = new Map()
    #activeKey = null
    #subscriptions = []
    #emptyModel = null
    #language = 'javascript'
    #initialized = false
    #activating = false  // TASK-103: Guard to prevent concurrent activation

    /**
     * @param {PluginState} pluginState
     * @param {MonacoEditorManager} monacoEditorManager
     */
    constructor (pluginState, monacoEditorManager) {
      this.#pluginState = pluginState
      this.#monacoEditorManager = monacoEditorManager
      this.#eventBus = this.#resolveEventBus()
    }

    initialize () {
      if (this.#initialized) return
      if (!this.#pluginState || !this.#monacoEditorManager) {
        console.warn('[MacroDocumentService] Missing dependencies during initialize')
        return
      }
      this.#hydrateInitialModels()
      this.#subscribe()
      this.#initialized = true
      if (typeof window !== 'undefined') {
        window.macroDocumentService = this
      }
      window.debug?.info?.('MacroDocumentService', 'Initialized', {
        models: this.#models.size
      })

      // Signal readiness to interested listeners (event bus + DOM event)
      try {
        const bus = (typeof window !== 'undefined' && (window.__OnlyOfficeSharedEventBus || window.__MacrosEventBus || window.eventBus)) || null
        if (bus && typeof bus.publish === 'function') {
          bus.publish('macro-docs:ready', { timestamp: Date.now(), models: this.#models.size })
        }
        if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
          window.dispatchEvent(new CustomEvent('macro-docs:ready', { detail: { models: this.#models.size } }))
        }
      } catch (_) {}
    }

    dispose () {
      for (const sub of this.#subscriptions) {
        try { sub?.unsubscribe?.() } catch (_) {}
      }
      this.#subscriptions = []
      for (const [, entry] of this.#models) {
        try { entry.model?.dispose?.() } catch (_) {}
      }
      this.#models.clear()
      this.#viewStates.clear()
      try { this.#emptyModel?.dispose?.() } catch (_) {}
      this.#emptyModel = null
      this.#activeKey = null
      this.#initialized = false
      if (typeof window !== 'undefined' && window.macroDocumentService === this) {
        window.macroDocumentService = null
      }
    }

    /**
     * Indicates whether the service has fully initialized
     * @returns {boolean}
     */
    isReady () { return !!this.#initialized }

    /**
     * Activates editor model for given user macro index.
     * @param {number} index
     * @param {{focus?:boolean}} [options]
     */
    async setActiveUserMacro (index, options = {}) {
      // TASK-103: Guard to prevent concurrent activation
      if (this.#activating) {
        window.debug?.warn?.('MacroDocumentService', 'CONCURRENT ACTIVATION PREVENTED', {
          requestedIndex: index,
          activeKey: this.#activeKey,
          timestamp: new Date().toISOString()
        })
        window.LogService?.logWarn?.('MacroDocumentService', 'Concurrent activation prevented', {
          requestedIndex: index,
          activeKey: this.#activeKey
        })
        // Record telemetry
        if (window.telemetry) {
          window.telemetry.increment('macroDocumentService.concurrentActivationPrevented')
        }
        return
      }

      this.#activating = true
      const startTime = Date.now()

      try {
        if (typeof index !== 'number' || index < 0) {
          this.clearActiveMacro({ reason: 'invalid-index', focus: options.focus })
          return
        }
        const macros = this.#pluginState?.getUserMacros?.()
        const macro = Array.isArray(macros) ? macros[index] : null
        if (!macro) {
          this.clearActiveMacro({ reason: 'macro-missing', focus: options.focus })
          return
        }

        const { key, model } = this.#ensureUserModel(macro, index)
        if (!model) {
          window.debug?.warn?.('MacroDocumentService', 'Model not available, falling back to setValue', { index })
          const editor = this.#monacoEditorManager
          if (editor && typeof editor.setValue === 'function') {
            this.#runWithSuppressedEditorPersistence(() => {
              window.isDisable = true
              try { editor.setValue(macro.value || '', -1) } finally { window.isDisable = false }
            })
            if (options.focus !== false) editor.focus()
          }
          return
        }

        this.#saveActiveViewState()
        await this.#bindModel(model, key, options)

        // Record successful activation telemetry
        const duration = Date.now() - startTime
        if (window.telemetry) {
          window.telemetry.increment('macroDocumentService.activationSuccess')
          window.telemetry.timing('macroDocumentService.activationDuration', duration)
        }
      } catch (error) {
        // Record failure telemetry
        if (window.telemetry) {
          window.telemetry.increment('macroDocumentService.activationFailed')
        }
        window.debug?.error?.('MacroDocumentService', 'Activation failed', {
          index,
          error: error?.message || String(error)
        })
        throw error
      } finally {
        this.#activating = false  // ALWAYS clear guard
      }
    }

    /**
     * Clears active document and shows empty buffer.
     * @param {{reason?:string, focus?:boolean}} [options]
     */
    clearActiveMacro (options = {}) {
      this.#saveActiveViewState()
      const editor = this.#monacoEditorManager?.getEditor?.()
      if (!editor || !window.monaco?.editor) {
        return
      }
      if (!this.#emptyModel) {
        this.#emptyModel = monaco.editor.createModel('', this.#language, this.#createUri('scratch', 'empty'))
      }
      this.#runWithSuppressedEditorPersistence(() => {
        window.isDisable = true
        try {
          editor.setModel(this.#emptyModel)
        } finally {
          window.isDisable = false
        }
      })
      const details = {
        previousKey: this.#activeKey,
        reason: options.reason || 'clear',
        hasEmptyModel: !!this.#emptyModel
      }
      window.debug?.info?.('MacroDocumentService', 'Active macro cleared', details)
      window.LogService?.logInfo?.('MacroDocumentService', 'Active macro cleared', details)
      this.#activeKey = null
      if (options.focus !== false) {
        try { this.#monacoEditorManager?.focus?.() } catch (_) {}
      }
    }

    #hydrateInitialModels () {
      const snapshot = this.#pluginState?.getState?.()
      const userMacros = snapshot?.userMacros?.array || []
      for (let index = 0; index < userMacros.length; index++) {
        this.#ensureUserModel(userMacros[index], index)
      }
    }

    #subscribe () {
      if (!this.#eventBus?.subscribe) return
      const subUser = this.#eventBus.subscribe('state:userMacros', (payload) => {
        this.#handleUserMacroMutation(payload)
      }, { priority: 80 })
      const subSelect = this.#eventBus.subscribe('ui:macro:selected', (payload) => {
        if (!payload) return
        if (typeof payload.index === 'number' && payload.index >= 0) {
          this.setActiveUserMacro(payload.index, { focus: true })
        } else {
          this.clearActiveMacro({ reason: 'selection-cleared' })
        }
      }, { priority: 80 })
      this.#subscriptions.push(subUser, subSelect)
    }

    #handleUserMacroMutation (payload) {
      const nextArray = payload?.next?.array || []
      const prevArray = payload?.previous?.array || []

      const nextMap = new Map()
      nextArray.forEach((macro, idx) => {
        const key = this.#computeKey(macro, idx)
        nextMap.set(key, { macro, index: idx })
        this.#ensureUserModel(macro, idx)
      })

      // Dispose models removed from state
      for (const [key, entry] of [...this.#models.entries()]) {
        if (entry.kind !== 'user') continue
        if (!nextMap.has(key)) {
          if (this.#activeKey === key) {
            this.#activeKey = null
          }
          try { entry.model?.dispose?.() } catch (_) {}
          this.#models.delete(key)
          this.#viewStates.delete(key)
          window.debug?.info?.('MacroDocumentService', 'Disposed model for removed macro', { key })
        }
      }

      // Refresh indices and values
      for (const [key, meta] of nextMap.entries()) {
        const modelRecord = this.#models.get(key)
        if (!modelRecord) continue
        modelRecord.index = meta.index
        const model = modelRecord.model
        if (!model) continue
        const currentValue = typeof model.getValue === 'function' ? model.getValue() : ''
        const nextValue = typeof meta.macro?.value === 'string' ? meta.macro.value : ''
        if (currentValue !== nextValue) {
          window.isDisable = true
          try {
            model.setValue(nextValue)
          } finally {
            window.isDisable = false
          }
          window.debug?.debug?.('MacroDocumentService', 'Synchronized model value from state', {
            key,
            length: nextValue.length
          })
        }
      }

      // Detect macros removed but reindexed without GUID and purge stale keys
      if (prevArray.length !== nextArray.length) {
        this.#purgeIndexBasedKeys(nextArray)
      }
    }

    #purgeIndexBasedKeys (nextArray) {
      const validKeys = new Set()
      nextArray.forEach((macro, idx) => {
        validKeys.add(this.#computeKey(macro, idx))
      })
      for (const [key] of [...this.#models.entries()]) {
        if (!validKeys.has(key) && key.includes('index:')) {
          const entry = this.#models.get(key)
          try { entry?.model?.dispose?.() } catch (_) {}
          this.#models.delete(key)
          this.#viewStates.delete(key)
          if (this.#activeKey === key) this.#activeKey = null
        }
      }
    }

    #ensureUserModel (macro, index) {
      const key = this.#computeKey(macro, index)
      let record = this.#models.get(key)
      if (record?.model) {
        record.index = index
        return { key, model: record.model }
      }
      if (!window.monaco?.editor) {
        return { key, model: null }
      }
      const value = typeof macro?.value === 'string' ? macro.value : ''
      const uri = this.#createUri('user', key)
      const model = monaco.editor.createModel(value, this.#language, uri)
      record = { model, index, kind: 'user' }
      this.#models.set(key, record)
      window.debug?.info?.('MacroDocumentService', 'Created model for macro', {
        key,
        length: value.length
      })
      window.LogService?.logInfo?.('MacroDocumentService', 'Model created', {
        key,
        length: value.length
      })
      return { key, model }
    }

    async #bindModel (model, key, options) {
      const editorManager = this.#monacoEditorManager
      const editor = editorManager?.getEditor?.()
      if (!editorManager || !editor) return

      // Ensure macros opened from explorers (including Work Macros) are always
      // editable. If the editor was previously switched into VBA read-only
      // mode, clear that flag before binding a user macro model.
      try {
        if (typeof editorManager.clearReadOnlyMode === 'function') {
          editorManager.clearReadOnlyMode()
        } else if (typeof editorManager.setReadOnly === 'function') {
          editorManager.setReadOnly(false)
        } else if (editor.updateOptions) {
          editor.updateOptions({ readOnly: false })
        }
      } catch (_) {}

      const isSameModel = editor.getModel && editor.getModel() === model
      if (isSameModel) {
        this.#restoreViewState(key)
        if (options.focus !== false) editorManager.focus()
        this.#activeKey = key
        return
      }

      this.#runWithSuppressedEditorPersistence(() => {
        window.isDisable = true
        try {
          editor.setModel(model)
        } finally {
          window.isDisable = false
        }
      })

      // TASK-103: Monaco API compliance - await microtask for view state coordination
      // Monaco's setModel() triggers async rendering pipeline; await ensures view state
      // restoration happens AFTER Monaco completes internal model switch
      await new Promise(resolve => setTimeout(resolve, 0))

      this.#activeKey = key
      this.#restoreViewState(key)
      this.#verifyEditorModelSync(editor, model, key)
      if (options.focus !== false) {
        editorManager.focus()
        editorManager.clearSelection?.()
      }

      const digest = this.#computeDigest(model.getValue ? model.getValue() : '')
      const payload = { key, digest }
      window.debug?.info?.('MacroDocumentService', 'Editor model switched', payload)
      window.LogService?.logInfo?.('MacroDocumentService', 'Editor model switched', payload)
    }

    #saveActiveViewState () {
      if (!this.#activeKey) return
      const editor = this.#monacoEditorManager?.getEditor?.()
      if (!editor?.saveViewState) return
      const state = editor.saveViewState()
      if (state) {
        this.#viewStates.set(this.#activeKey, state)
      }
    }

    #restoreViewState (key) {
      if (!key) return
      const editor = this.#monacoEditorManager?.getEditor?.()
      if (!editor?.restoreViewState) return
      const state = this.#viewStates.get(key)
      if (state) {
        try {
          editor.restoreViewState(state)
        } catch (error) {
          console.warn('[MacroDocumentService] Failed to restore view state', error)
        }
      } else {
        try {
          editor.setScrollTop?.(0)
        } catch (_) {}
      }
    }

    #verifyEditorModelSync (editor, model, key) {
      if (!editor || !model) return
      if (typeof editor.getModel === 'function' && editor.getModel() !== model) {
        window.debug?.warn?.('MacroDocumentService', 'Editor did not bind requested model', { key })
        window.LogService?.logWarn?.('MacroDocumentService', 'Editor not bound to requested model', { key })
        this.#runWithSuppressedEditorPersistence(() => {
          window.isDisable = true
          try {
            editor.setModel(model)
          } finally {
            window.isDisable = false
          }
        })
      }

      if (typeof editor.getValue !== 'function' || typeof model.getValue !== 'function') return
      const displayed = editor.getValue()
      const expected = model.getValue()
      if (displayed !== expected) {
        window.debug?.warn?.('MacroDocumentService', 'Editor content mismatch detected', {
          key,
          displayedDigest: this.#computeDigest(displayed),
          expectedDigest: this.#computeDigest(expected)
        })
        window.LogService?.logWarn?.('MacroDocumentService', 'Editor content mismatch detected', {
          key,
          displayedDigest: this.#computeDigest(displayed),
          expectedDigest: this.#computeDigest(expected)
        })
        this.#runWithSuppressedEditorPersistence(() => {
          window.isDisable = true
          try {
            editor.setValue(expected)
          } finally {
            window.isDisable = false
          }
        })
      }
    }

    #computeKey (macro, index) {
      if (macro && typeof macro.guid === 'string' && macro.guid.length > 0) {
        return `user:${macro.guid}`
      }
      return `user:index:${index}`
    }

    #createUri (scope, key) {
      const safe = key.replace(/[^a-zA-Z0-9_\-:]/g, '_')
      const path = `${scope}/${safe}.js`
      return monaco.Uri.parse(`macro:///${path}`)
    }

    #computeDigest (value) {
      if (typeof value !== 'string' || value.length === 0) return 'empty'
      let hash = 0
      for (let i = 0; i < value.length; i++) {
        hash = ((hash << 5) - hash) + value.charCodeAt(i)
        hash |= 0
      }
      return `h${(hash >>> 0).toString(16)}`
    }

    #resolveEventBus () {
      if (typeof window === 'undefined') return null
      return window.__MacrosEventBus || window.__OnlyOfficeSharedEventBus || window.eventBus || null
    }

    #runWithSuppressedEditorPersistence (callback) {
      if (typeof window === 'undefined') return callback()
      const previous = window.__suppressEditorPersistence
      window.__suppressEditorPersistence = true
      let result
      try {
        result = callback()
      } finally {
        const restore = () => { window.__suppressEditorPersistence = previous }
        if (typeof setTimeout === 'function') {
          setTimeout(restore, 0)
        } else {
          restore()
        }
      }
      return result
    }
  }

  if (typeof window !== 'undefined') {
    window.MacroDocumentService = MacroDocumentService
  }
})()
