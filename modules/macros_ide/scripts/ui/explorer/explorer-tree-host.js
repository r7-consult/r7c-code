;(function (root) {
  const ExplorerTreeStateCtor = root?.ExplorerTreeState || (typeof require === 'function' ? safeRequire('modules/macros_ide/scripts/ui/explorer/explorer-tree-state.js') : null)
  const ExplorerTreeRendererCtor = root?.ExplorerTreeRenderer || (typeof require === 'function' ? safeRequire('modules/macros_ide/scripts/ui/explorer/explorer-tree-renderer.js') : null)

  function safeRequire (path) {
    try {
      // eslint-disable-next-line n/global-require
      return require(path)
    } catch (_) {
      return null
    }
  }

  class ExplorerTreeHost {
    constructor (options = {}) {
      this.#root = typeof window !== 'undefined' ? window : root
      this.#state = options.state || new (ExplorerTreeStateCtor || DummyState)()
      this.#renderer = options.renderer || new (ExplorerTreeRendererCtor || DummyRenderer)(options.rendererOptions || {})
      this.#legacyHost = options.legacyHost || null
      this.#eventBus = options.eventBus || this.#root?.__OnlyOfficeSharedEventBus || this.#root?.eventBus || null
      this.#featureFlag = typeof options.featureFlag === 'string' ? options.featureFlag : 'ENABLE_EXPLORER_TREE_HOST'
      this.#onStateChange = (event) => this.#handleStateEvent(event)
    }

    async initialize (context = {}) {
      if (this.#initialized) return
      this.#hostContext = this.#buildContext(context)
      try {
        this.#renderer.initialize()
      } catch (error) {
        console.warn('[ExplorerTreeHost] renderer initialization failed', error)
      }
      if (this.#legacyHost && typeof this.#legacyHost.initialize === 'function') {
        try {
          await Promise.resolve(this.#legacyHost.initialize(this.#hostContext))
        } catch (error) {
          console.warn('[ExplorerTreeHost] legacy host initialization failed', error)
        }
      }
      this.#stateSubscription = this.#state.subscribe(this.#onStateChange)
      this.#initialized = true
      this.#emitLifecycle('host:initialized')
    }

    registerContribution (descriptor = {}) {
      const id = descriptor.id || descriptor.name
      if (!id) {
        throw new Error('[ExplorerTreeHost] contribution id is required')
      }

      const normalized = {
        id,
        priority: typeof descriptor.priority === 'number' ? descriptor.priority : 0,
        activateOnEvent: Array.isArray(descriptor.activateOnEvent) ? descriptor.activateOnEvent.slice() : [],
        onActivate: typeof descriptor.onActivate === 'function' ? descriptor.onActivate : null,
        onDeactivate: typeof descriptor.onDeactivate === 'function' ? descriptor.onDeactivate : null,
        render: typeof descriptor.render === 'function' ? descriptor.render : null,
        update: typeof descriptor.update === 'function' ? descriptor.update : null,
        dispatchAction: typeof descriptor.dispatchAction === 'function' ? descriptor.dispatchAction : null
      }

      this.#contributions.set(id, normalized)
      this.#resortContributions()
      this.#emitLifecycle('contribution:registered', { id })

      return () => {
        this.unregisterContribution(id)
      }
    }

    unregisterContribution (id) {
      if (!id) return
      const entry = this.#contributions.get(id)
      if (!entry) return
      const wasActive = this.#state.activeContributionId === id
      try {
        entry.onDeactivate?.({ host: this, state: this.#state, context: this.#hostContext })
      } catch (error) {
        console.warn('[ExplorerTreeHost] contribution onDeactivate failed', id, error)
      }
      this.#contributions.delete(id)
      this.#resortContributions()
      if (wasActive) {
        this.#state.setActiveContribution(null)
        this.#renderActiveContribution()
      }
      this.#emitLifecycle('contribution:unregistered', { id })
    }

    setActiveContribution (id, options = {}) {
      const changed = this.#state.setActiveContribution(id)
      if (!changed) return
      const contribution = id ? this.#contributions.get(id) : null
      if (contribution && typeof contribution.onActivate === 'function') {
        try {
          contribution.onActivate({
            host: this,
            state: this.#state,
            context: this.#buildContext(options)
          })
        } catch (error) {
          console.warn('[ExplorerTreeHost] contribution onActivate failed', id, error)
        }
      }
      this.#renderActiveContribution(options)
      if (this.#legacyHost && typeof this.#legacyHost.setActiveView === 'function') {
        try {
          this.#legacyHost.setActiveView(id)
        } catch (error) {
          console.warn('[ExplorerTreeHost] legacy setActiveView sync failed', error)
        }
      }
      this.#emitLifecycle('contribution:activated', { id })
    }

    setActiveView (viewId) {
      this.setActiveContribution(viewId)
    }

    updateSlot (slotId, payload = {}) {
      if (!slotId) return
      const contribution = this.#contributions.get(slotId)
      const context = this.#buildContext(payload)
      if (contribution && typeof contribution.update === 'function') {
        try {
          contribution.update({
            host: this,
            state: this.#state,
            context,
            renderer: this.#renderer
          })
          if (this.#state.activeContributionId === slotId) {
            this.#renderer.render({ contribution, state: this.#state, context })
          }
        } catch (error) {
          console.error('[ExplorerTreeHost] contribution update failed', slotId, error)
        }
        return
      }

      if (this.#legacyHost && typeof this.#legacyHost.updateSlot === 'function') {
        this.#legacyHost.updateSlot(slotId, payload)
      }
    }

    updateAllSlots (payload = {}) {
      for (const id of this.#contributions.keys()) {
        this.updateSlot(id, payload)
      }
      if (this.#legacyHost && typeof this.#legacyHost.updateAllSlots === 'function') {
        this.#legacyHost.updateAllSlots(payload)
      }
    }

    dispatchAction (action) {
      if (!action) return false
      const targetId = action.targetId || this.#state.activeContributionId
      const contribution = targetId ? this.#contributions.get(targetId) : null
      const context = this.#buildContext(action.context)

      if (contribution && typeof contribution.dispatchAction === 'function') {
        try {
          return !!contribution.dispatchAction({
            host: this,
            state: this.#state,
            context,
            action
          })
        } catch (error) {
          console.warn('[ExplorerTreeHost] dispatchAction failed', targetId, error)
          return false
        }
      }

      if (this.#legacyHost && typeof this.#legacyHost.dispatchAction === 'function') {
        return !!this.#legacyHost.dispatchAction(action)
      }

      return false
    }

    getState () {
      return this.#state
    }

    getStateSnapshot () {
      return this.#state.getSnapshot()
    }

    getFeatureFlagName () {
      return this.#featureFlag
    }

    dispose () {
      if (this.#disposed) return
      this.#disposed = true

      for (const entry of this.#contributions.values()) {
        try {
          entry.onDeactivate?.({
            host: this,
            state: this.#state,
            context: this.#hostContext
          })
        } catch (error) {
          console.warn('[ExplorerTreeHost] contribution dispose failed', entry.id, error)
        }
      }

      this.#contributions.clear()
      if (this.#stateSubscription) {
        try {
          this.#stateSubscription()
        } catch (_) {}
      }
      this.#stateSubscription = null
      if (typeof this.#state.dispose === 'function') {
        this.#state.dispose()
      }
      if (typeof this.#renderer.dispose === 'function') {
        this.#renderer.dispose()
      }
      if (this.#legacyHost && typeof this.#legacyHost.dispose === 'function') {
        this.#legacyHost.dispose()
      }
      this.#emitLifecycle('host:disposed')
    }

    #handleStateEvent (event) {
      if (!event) return
      if (event.type === 'active-contribution-changed') {
        this.#renderActiveContribution()
      }
      if (event.type === 'cleared') {
        this.#renderer.teardown?.()
      }
    }

    #renderActiveContribution (options = {}) {
      const activeId = this.#state.activeContributionId
      const contribution = activeId ? this.#contributions.get(activeId) : null
      const context = this.#buildContext(options)
      try {
        this.#renderer.render({ contribution, state: this.#state, context })
      } catch (error) {
        console.error('[ExplorerTreeHost] render failed', error)
      }
    }

    #resortContributions () {
      this.#sortedContributions = Array.from(this.#contributions.values()).sort((a, b) => (b.priority || 0) - (a.priority || 0))
    }

    #buildContext (patch = {}) {
      return {
        ...this.#hostContext,
        ...(patch || {})
      }
    }

    #emitLifecycle (type, detail = null) {
      if (!this.#eventBus || typeof this.#eventBus.emit !== 'function') return
      try {
        this.#eventBus.emit(type, { detail })
      } catch (error) {
        console.warn('[ExplorerTreeHost] lifecycle emit failed', type, error)
      }
    }

    #root
    #renderer
    #state
    #legacyHost
    #eventBus
    #featureFlag
    #initialized = false
    #disposed = false
    #hostContext = {}
    #stateSubscription = null
    #contributions = new Map()
    #sortedContributions = []
    #onStateChange
  }

  class DummyState {
    constructor () {
      this.activeContributionId = null
    }

    setActiveContribution () { return false }
    getSnapshot () { return {} }
    subscribe () { return () => {} }
    dispose () {}
  }

  class DummyRenderer {
    initialize () {}
    render () {}
    teardown () {}
    dispose () {}
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = ExplorerTreeHost
  }

  if (root) {
    root.ExplorerTreeHost = ExplorerTreeHost
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this))
