;(function (root) {
  /**
   * ADR References:
   * - ADR-038-macro-tab-snapshot-guard
   * - ADR-042-code-graph-analyzer-integration
   * - ADR-056-debug-plugins-architecture
   *
   * @fileoverview Central analysis coordinator (TASK-129 Phase 0)
   * @description Orchestrates Monaco code analysis with shared AST parsing,
   * adaptive debounce, and plugin notification management.
   */

  const hasCommonJS = typeof module !== 'undefined' && module.exports
  const hasRequire = hasCommonJS && typeof require === 'function'

  const EventBusModule = hasRequire ? require('./event-bus.js') : null
  const FeatureFlagServiceCtor = hasRequire
    ? require('./feature-flag-service.js')
    : (root ? root.FeatureFlagService : null)

  const AdaptiveDebounceCtor = hasRequire
    ? require('./adaptive-debounce.js').AdaptiveDebounce
    : (root ? root.AdaptiveDebounce : null)

  const MonacoTabManagerCtor = hasRequire
    ? require('./monaco-tab-manager.js').MonacoTabManager
    : (root ? root.MonacoTabManager : null)

  const astAccessor = hasRequire
    ? require('./ast-accessor.js')
    : (root ? root.astAccessor : null)

  const analysisDTOs = hasRequire
    ? require('./analysis-dtos.js')
    : (root ? root.AnalysisDTOs : null)

  const panelWiring = hasRequire
    ? require('./panel-wiring.js')
    : (root
        ? { createPanelBridge: root.createAnalysisPanelBridge }
        : null)

  const { parseApiCalls = () => ({ apiCalls: [], variableMap: {}, diagnostics: [] }), clearCache = () => {} } = astAccessor || {}
  const {
    createAnalysisPayload = (payload) => Object.freeze({ ...payload }),
    createAnalysisError = (error, context) => Object.freeze({ type: 'analysis:error', message: error?.message, context }),
    normalizePluginDescriptor = (descriptor) => descriptor
  } = analysisDTOs || {}
  const { createPanelBridge = () => { throw new Error('[AnalysisCoordinator] panel bridge unavailable') } } = panelWiring || {}

  const DEFAULT_FLAG_NAME = 'TASK_129_ANALYSIS_COORDINATOR_ENABLED'
  const GLOBAL_CHANNEL = 'analysis:events'

  function resolveEventBus (eventBus) {
    if (eventBus) return eventBus
    if (EventBusModule?.eventBus) return EventBusModule.eventBus
    if (typeof EventBusModule === 'function') {
      return new EventBusModule()
    }
    if (root) {
      return root.eventBus || null
    }
    return null
  }

  function resolveFeatureFlagService (service) {
  if (service) return service
  if (typeof window !== 'undefined') {
    if (window.featureFlagService) return window.featureFlagService
    if (window.FeatureFlagService) {
      try {
        window.featureFlagService = new window.FeatureFlagService()
        return window.featureFlagService
      } catch (error) {
        window.debug?.warn?.('AnalysisCoordinator', 'Failed to instantiate FeatureFlagService', { message: error?.message })
      }
    }
  }
  if (typeof FeatureFlagServiceCtor === 'function') {
    try {
      return new FeatureFlagServiceCtor()
    } catch (error) {
      window.debug?.warn?.('AnalysisCoordinator', 'FeatureFlagService constructor failed', { message: error?.message })
    }
  }
  return null
  }

  function computeHash (input) {
  let hash = 0
  if (!input) return hash
  for (let i = 0; i < input.length; i++) {
    hash = ((hash << 5) - hash) + input.charCodeAt(i)
    hash |= 0
  }
  return hash >>> 0
  }

  class AnalysisCoordinator {
  /**
   * @param {Object} [options]
   * @param {Object} [options.eventBus]
   * @param {Object} [options.featureFlagService]
   * @param {string} [options.flagName]
   * @param {AdaptiveDebounce} [options.debounce]
   * @param {MonacoTabManager} [options.tabManager]
   * @param {Function} [options.telemetry]
   */
  constructor (options = {}) {
    this._eventBus = resolveEventBus(options.eventBus)
    this._featureFlags = resolveFeatureFlagService(options.featureFlagService)
    this._flagName = options.flagName || DEFAULT_FLAG_NAME
    if (!options.debounce && !AdaptiveDebounceCtor) {
      throw new Error('[AnalysisCoordinator] AdaptiveDebounce dependency unavailable')
    }
    if (!MonacoTabManagerCtor && !options.tabManager) {
      throw new Error('[AnalysisCoordinator] MonacoTabManager dependency unavailable')
    }

    const DebounceClass = AdaptiveDebounceCtor || options.debounce?.constructor
    this._debounce = options.debounce || new DebounceClass(options.debounceOptions)
    this._plugins = new Map()
    this._panels = new Map()
    this._telemetry = typeof options.telemetry === 'function' ? options.telemetry : null
    this._pending = new Map()
    this._disposed = false

    const TabManagerClass = MonacoTabManagerCtor || options.tabManager?.constructor

    this._tabManager = options.tabManager || new TabManagerClass({
      onActiveModelChange: (modelUri) => this._handleActiveModelChange(modelUri),
      onContentChange: (descriptor, event) => this._handleContentChange(descriptor, event),
      onModelDisposed: (descriptor) => this._handleModelDisposed(descriptor)
    })

    this._ensureFlagRegistration()
  }

  _ensureFlagRegistration () {
    if (!this._featureFlags || typeof this._featureFlags.registerFlag !== 'function') return
    if (this._featureFlags.isRegistered?.(this._flagName)) return
    try {
      this._featureFlags.registerFlag({
        name: this._flagName,
        description: 'Enables centralized analysis coordinator for debug plugins',
        type: 'boolean',
        defaultValue: false,
        rolloutPercentage: 0,
        environments: {
          development: true,
          staging: true,
          production: false
        },
        metadata: {
          task: 'TASK-129',
          owner: 'MacrosIDE',
          createdAt: new Date().toISOString()
        }
      })
    } catch (error) {
      window.debug?.warn?.('AnalysisCoordinator', 'Failed to register feature flag', { message: error?.message })
    }
  }

  /**
   * Registers Monaco editor and returns descriptor
   * @param {monaco.editor.IStandaloneCodeEditor} editor
   */
  registerEditor (editor) {
    return this._tabManager.registerEditor(editor)
  }

  markEditorActive (editor) {
    this._tabManager.markEditorActive(editor)
  }

  /**
   * Registers plugin listeners
   * @param {Object} descriptor
   * @returns {{dispose: Function}}
   */
  registerPlugin (descriptor) {
    const normalized = normalizePluginDescriptor(descriptor)
    if (this._plugins.has(normalized.name)) {
      throw new Error(`[AnalysisCoordinator] Plugin "${normalized.name}" already registered`)
    }
    this._plugins.set(normalized.name, normalized)
    return {
      dispose: () => this.unregisterPlugin(normalized.name)
    }
  }

  unregisterPlugin (name) {
    const plugin = this._plugins.get(name)
    if (!plugin) return
    try {
      plugin.dispose?.()
    } catch (error) {
      window.debug?.warn?.('AnalysisCoordinator', 'Plugin dispose failed', { name, error: error?.message })
    }
    this._plugins.delete(name)
  }

  /**
   * Creates panel bridge using shared event bus
   * @param {string} panelId
   * @returns {Object}
   */
  registerPanel (panelId) {
    if (!this._eventBus) {
      throw new Error('[AnalysisCoordinator] Event bus unavailable')
    }
    if (this._panels.has(panelId)) {
      return this._panels.get(panelId)
    }
    const bridge = createPanelBridge({
      eventBus: this._eventBus,
      panelId
    })
    this._panels.set(panelId, bridge)
    return bridge
  }

  /**
   * Schedules analysis for active document
   * @param {string} [modelUri]
   * @param {Object} [options]
   * @param {string} [options.reason]
   * @param {number} [options.changeSize]
   * @param {boolean} [options.force]
   * @returns {Promise<void>|null}
   */
  scheduleAnalysis (modelUri, options = {}) {
    // TASK-129-PHASE-C-3.2: Debug logging
    window.debug?.info?.('AnalysisCoordinator', 'scheduleAnalysis called', {
      modelUri,
      enabled: this.isEnabled(),
      reason: options.reason
    })

    if (!this.isEnabled()) {
      window.debug?.warn?.('AnalysisCoordinator', 'scheduleAnalysis skipped - coordinator disabled')
      return null
    }

    const targetUri = modelUri || this._tabManager.getActiveModelUri()
    if (!targetUri) {
      window.debug?.warn?.('AnalysisCoordinator', 'scheduleAnalysis skipped - no target URI')
      return null
    }

    const descriptor = this._tabManager.getDescriptor(targetUri)
    if (!descriptor) return null

    const metrics = this._tabManager.getMetrics(targetUri) || {}
    if (typeof options.changeSize === 'number') {
      metrics.changeSize = options.changeSize
    }
    if (typeof options.lastDuration === 'number') {
      metrics.lastDuration = options.lastDuration
    }

    const work = () => this._runAnalysis(targetUri, { reason: options.reason, force: options.force })
    const promise = this._debounce.schedule(targetUri, work, metrics)
    this._pending.set(targetUri, promise)

    // TASK-129-PHASE-C-3.2-FIX: Silence expected cancellation errors
    promise
      .catch((error) => {
        // Debounce cancellations are expected - don't log as errors
        if (error?.message?.includes('cancelled')) {
          window.debug?.debug?.('AnalysisCoordinator', 'Analysis cancelled (debounced)', { modelUri: targetUri })
        } else {
          // Unexpected errors should still be logged
          window.debug?.warn?.('AnalysisCoordinator', 'Analysis promise rejected', { error: error?.message })
        }
      })
      .finally(() => this._pending.delete(targetUri))

    return promise
  }

  /**
   * Executes analysis immediately without debounce
   * @param {string} [modelUri]
   */
  async analyseNow (modelUri) {
    const targetUri = modelUri || this._tabManager.getActiveModelUri()
    if (!targetUri) return
    const VERBOSE = !!(typeof window !== 'undefined' && (window.__DEBUG_INSIGHTS_VERBOSE || (typeof localStorage !== 'undefined' && localStorage.getItem('debug_insights_verbose') === 'true')))
    if (VERBOSE) console.log('[AnalysisCoordinator] analyseNow', { targetUri })
    await this._runAnalysis(targetUri, { reason: 'manual', force: true })
  }

  getPanel (panelId) {
    return this._panels.get(panelId) || null
  }

  isEnabled () {
    if (!this._featureFlags || typeof this._featureFlags.isEnabled !== 'function') {
      return true
    }
    return !!this._featureFlags.isEnabled(this._flagName)
  }

  dispose () {
    if (this._disposed) return
    this._disposed = true
    this._debounce.dispose()
    this._tabManager.dispose()
    for (const pending of this._pending.values()) {
      pending.catch(() => {})
    }
    this._pending.clear()
    for (const bridge of this._panels.values()) {
      bridge.dispose()
    }
    this._panels.clear()
    this._plugins.clear()
  }

  _handleActiveModelChange (modelUri) {
    if (!modelUri) return
    this.scheduleAnalysis(modelUri, { reason: 'tab-change', force: true })
  }

  _handleContentChange (descriptor, event) {
    // TASK-129-PHASE-C-3.2: Debug logging to verify callback is triggered
    window.debug?.info?.('AnalysisCoordinator', '_handleContentChange called', {
      modelUri: descriptor?.modelUri,
      enabled: this.isEnabled(),
      hasModel: !!descriptor?.model
    })

    // Propagate dirty state to PluginState for the macro owning this model so
    // the tab bar can render a reliable "changed" indicator. This intentionally
    // avoids heavy work and only marks the macro as dirty; the full snapshot
    // stays managed by MacroManager / PluginState.
    try {
      const ps = typeof window !== 'undefined' ? window.pluginState : null
      if (ps && descriptor?.model) {
        const uri = descriptor.modelUri || (descriptor.model.uri && descriptor.model.uri.toString && descriptor.model.uri.toString()) || ''
        // User macro models have URIs like macro:/user/user:<guid>.js
        if (uri && uri.indexOf('macro:/user/user%3A') === 0) {
          const guidEncoded = uri.substring('macro:/user/user%3A'.length).replace(/\.js$/i, '')
          const guid = decodeURIComponent(guidEncoded)
          const index = ps.getMacroIndexByGuid?.(guid)
          if (typeof index === 'number' && index >= 0) {
            // Mark macro as dirty without rewriting value on every keystroke
            const macros = ps.getUserMacros?.() || []
            const macro = macros[index]
            if (macro && !macro.isDirty) {
              ps.updateMacro(index, { isDirty: true })
            }
          }
        }
      }
    } catch (_) {}

    const changeSize = Array.isArray(event?.changes)
      ? event.changes.reduce((total, change) => {
        const inserted = change.text?.length || 0
        const removed = change.rangeLength || 0
        return total + Math.abs(inserted - removed)
      }, 0)
      : descriptor.lastContentLength

    this.scheduleAnalysis(descriptor.modelUri, {
      reason: 'content-change',
      changeSize
    })
  }

  _handleModelDisposed (descriptor) {
    clearCache(descriptor.model)
  }

  async _runAnalysis (modelUri, options = {}) {
    if (!this.isEnabled()) return

    const descriptor = this._tabManager.getDescriptor(modelUri)
    if (!descriptor) return

    const { model } = descriptor
    if (!model || typeof model.getValue !== 'function') {
      return
    }

    // Skip non-JavaScript models (e.g., VBA read-only views)
    try {
      const lang = typeof model.getLanguageId === 'function' ? model.getLanguageId() : 'javascript'
      if (lang && lang !== 'javascript') {
        if (this._telemetry) this._telemetry({ type: 'analysis:skip', reason: 'non-js', lang })
        return
      }
    } catch (_) {}

    const source = model.getValue()
    const hash = computeHash(source)
    if (!options.force && descriptor.lastHash === hash) {
      return
    }

    const startedAt = performance?.now ? performance.now() : Date.now()

    try {
      const analysis = parseApiCalls(source, { model })
      const VERBOSE = !!(typeof window !== 'undefined' && (window.__DEBUG_INSIGHTS_VERBOSE || (typeof localStorage !== 'undefined' && localStorage.getItem('debug_insights_verbose') === 'true')))
      if (VERBOSE) console.log('[AnalysisCoordinator] parse done', { modelUri, codeLength: source.length, apiCalls: analysis?.apiCalls?.length || 0, parsePath: typeof window !== 'undefined' ? window.__PARSE_API_CALLS_LAST_PATH : 'unknown' })
      const duration = (performance?.now ? performance.now() : Date.now()) - startedAt

      descriptor.lastHash = hash
      descriptor.lastAnalysisDuration = duration
      descriptor.errorCount = 0
      descriptor.lastContentLength = source.length
      descriptor.lastUsed = Date.now()

      this._tabManager.recordAnalysisStats(modelUri, {
        duration,
        contentLength: source.length,
        errorCount: 0,
        hash
      })

      const payload = createAnalysisPayload({
        modelUri,
        code: source,  // TASK-129-PHASE-C-3.2-FIX: Include source code for plugin consumption
        generatedAt: Date.now(),
        durationMs: duration,
        analysis,
        metadata: {
          reason: options.reason || 'scheduled'
        }
      })

      this._broadcast(payload)
    } catch (error) {
      // TASK-129-PHASE-C-3.2: Parse errors are expected during typing (incomplete code)
      // Only log if not a common syntax error from incomplete input
      const isSyntaxError = error?.message?.includes('Unterminated') ||
                           error?.message?.includes('Unexpected token') ||
                           error?.message?.includes('Unexpected end')

      if (!isSyntaxError || descriptor.errorCount === 0) {
        window.debug?.debug?.('AnalysisCoordinator', 'Parse error during analysis', {
          message: error?.message,
          modelUri,
          isExpectedSyntaxError: isSyntaxError
        })
      }

      descriptor.errorCount = (descriptor.errorCount || 0) + 1
      this._tabManager.recordAnalysisStats(modelUri, {
        duration: 0,
        errorCount: descriptor.errorCount
      })

      // Still broadcast error so plugins can handle gracefully
      const payload = createAnalysisError(error, {
        stage: 'parse',
        modelUri,
        reason: options.reason || 'scheduled'
      })
      this._broadcast(payload, true)
    }
  }

  _broadcast (payload, isError = false) {
    // TASK-129-PHASE-C-3.2: Debug logging
    window.debug?.debug?.('AnalysisCoordinator', '_broadcast called', {
      isError,
      pluginCount: this._plugins.size,
      hasEventBus: !!this._eventBus,
      channel: GLOBAL_CHANNEL,
      payloadType: payload?.type
    })

    const verbose = !!(typeof window !== 'undefined' && (
      window.__DEBUG_INSIGHTS_VERBOSE ||
      (typeof localStorage !== 'undefined' && localStorage.getItem('debug_insights_verbose') === 'true')
    ))

    for (const plugin of this._plugins.values()) {
      try {
        // TASK-129-PHASE-C-3.2: Debug logging for plugin notification
        if (verbose) {
          window.debug?.debug?.('AnalysisCoordinator', 'Notifying plugin', {
            plugin: plugin.name,
            isError,
            hasOnAnalysis: typeof plugin.onAnalysis === 'function',
            payloadType: payload?.type
          })
        }

        if (isError) {
          plugin.onError?.(payload)
        } else {
          plugin.onAnalysis(payload)
        }
      } catch (error) {
        window.debug?.warn?.('AnalysisCoordinator', 'Plugin handler error', {
          plugin: plugin.name,
          message: error?.message
        })
      }
    }

    if (this._eventBus) {
      this._eventBus.publish(GLOBAL_CHANNEL, payload)
      window.debug?.debug?.('AnalysisCoordinator', 'Published to event bus', { channel: GLOBAL_CHANNEL })
    }

    if (this._telemetry) {
      try {
        this._telemetry(payload)
      } catch (error) {
        window.debug?.warn?.('AnalysisCoordinator', 'telemetry handler failed', { message: error?.message })
      }
    }
  }
}

  if (hasCommonJS) {
    module.exports = {
      AnalysisCoordinator,
      DEFAULT_FLAG_NAME
    }
  }

  if (root) {
    root.AnalysisCoordinator = AnalysisCoordinator
  }
})(
  typeof globalThis !== 'undefined'
    ? globalThis
    : (typeof window !== 'undefined' ? window : this)
)
