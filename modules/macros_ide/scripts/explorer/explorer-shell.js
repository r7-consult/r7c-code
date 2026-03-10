(function(root) {
  /**
   * ADR References:
   * - ADR-020-macro-tree-explorer
   * - ADR-048-explorer-scroll-infrastructure
   */

  const DEFAULT_SLOT_CONFIG = [
    {
      id: 'macros',
      rootSelector: '[data-tree-slot="macros"]',
      containerSelector: '[data-tree-slot-container="macros"]',
      headerSelector: '[data-tree-slot="macros"] .tree-node-header',
      countSelector: '[data-tree-slot-count="macros"]',
      priority: 120,
      watchKeys: ['userMacros', 'importedMacros']
    },
    {
      id: 'examples',
      rootSelector: '[data-tree-slot="examples"]',
      containerSelector: '[data-tree-slot-container="examples"]',
      headerSelector: '[data-tree-slot="examples"] .tree-node-header',
      countSelector: '[data-tree-slot-count="examples"]',
      priority: 110,
      watchKeys: ['examples']
    },
    {
      id: 'external-scripts',
      rootSelector: '[data-tree-slot="external-scripts"]',
      containerSelector: '[data-tree-slot-container="external-scripts"]',
      headerSelector: '[data-tree-slot="external-scripts"] .tree-node-header',
      countSelector: '[data-tree-slot-count="external-scripts"]',
      priority: 100,
      watchKeys: ['importedMacros']
    },
    {
      id: 'logs',
      rootSelector: '[data-tree-slot="logs"]',
      containerSelector: '[data-tree-slot-container="logs"]',
      headerSelector: '[data-tree-slot="logs"] .tree-node-header',
      countSelector: '[data-tree-slot-count="logs"]',
      priority: 70,
      watchKeys: ['console']
    }
  ]

  class ExplorerShell {
    constructor(options = {}) {
      this.#root = typeof window !== 'undefined' ? window : root
      this.#pluginState = options.pluginState || this.#root?.pluginState || null
      this.#eventBus = options.eventBus || this.#root?.__OnlyOfficeSharedEventBus || this.#root?.eventBus || null
      this.#slots = this.#normalizeSlots(options.slots || DEFAULT_SLOT_CONFIG)
      this.#store = options.store || this.#createStore(options)
      this.#registry = options.registry || this.#resolveRegistry()
      this.#treeHostManager = options.treeHostManager || this.#createTreeHostManager(options)
    }

    async initialize(context = {}) {
      if (this.#initialized) return
      const hostContext = this.#buildContext(context)
      if (this.#treeHostManager && typeof this.#treeHostManager.initialize === 'function') {
        await this.#treeHostManager.initialize(hostContext)
      }
      this.updateAllSlots()
      this.#stateSubscription = this.#subscribeToState()
      this.#initialized = true
    }

    updateSlot(slotId, payload = null) {
      if (!this.#treeHostManager || typeof this.#treeHostManager.updateSlot !== 'function') return
      const context = this.#buildContext(payload || {})
      this.#treeHostManager.updateSlot(slotId, context)
    }

    updateAllSlots() {
      if (!Array.isArray(this.#slots)) return
      for (const slot of this.#slots) {
        this.updateSlot(slot.id)
      }
    }

    dispose() {
      if (this.#stateSubscription && typeof this.#stateSubscription.unsubscribe === 'function') {
        this.#stateSubscription.unsubscribe()
      }
      this.#stateSubscription = null

      if (this.#treeHostManager && typeof this.#treeHostManager.dispose === 'function') {
        this.#treeHostManager.dispose()
      }
      this.#initialized = false
    }

    getTreeHostManager() {
      return this.#treeHostManager
    }

    getStore() {
      return this.#store
    }

    getSlots() {
      return this.#slots.slice()
    }

    #subscribeToState() {
      if (!this.#eventBus || typeof this.#eventBus.subscribe !== 'function') return null
      return this.#eventBus.subscribe('state:changed', (event) => {
        const changed = Array.isArray(event?.changedKeys) ? event.changedKeys : null
        for (const slot of this.#slots) {
          if (!changed || slot.watchKeys.length === 0 || slot.watchKeys.some((key) => changed.includes(key))) {
            this.updateSlot(slot.id, { updates: event?.updates })
          }
        }
      })
    }

    #buildContext(context = {}) {
      return {
        pluginState: this.#pluginState,
        store: this.#store,
        eventBus: this.#eventBus,
        updates: context.updates || null
      }
    }

    #createStore(options) {
      const StoreCtor = this.#root && this.#root.ExplorerStore ? this.#root.ExplorerStore : null
      if (!StoreCtor) return null
      const consoleManager = options.consoleManager || this.#root?.consoleManager || null
      try {
        return new StoreCtor({
          pluginState: this.#pluginState,
          consoleManager
        })
      } catch (error) {
        console.warn('[ExplorerShell] Failed to create store instance', error)
        return null
      }
    }

    #resolveRegistry() {
      if (!this.#root) return null
      if (typeof this.#root.resolveSharedTreeRegistry === 'function') {
        return this.#root.resolveSharedTreeRegistry()
      }
      if (this.#root.treeRegistry) return this.#root.treeRegistry
      return null
    }

    #createTreeHostManager(options) {
      const HostCtor = this.#root?.TreeHostManager || root?.TreeHostManager
      if (!HostCtor) return null
      try {
        const hostOptions = {
          slots: this.#slots.map((slot) => ({
            id: slot.id,
            priority: slot.priority,
            rootSelector: slot.rootSelector,
            containerSelector: slot.containerSelector,
            headerSelector: slot.headerSelector,
            countSelector: slot.countSelector
          }))
        }
        if (this.#registry) {
          hostOptions.registry = this.#registry
        }
        return new HostCtor(hostOptions)
      } catch (error) {
        console.warn('[ExplorerShell] Failed to create TreeHostManager', error)
        return null
      }
    }

    #normalizeSlots(slots) {
      if (!Array.isArray(slots)) return []
      return slots.map((slot, index) => ({
        id: slot.id,
        rootSelector: slot.rootSelector,
        containerSelector: slot.containerSelector,
        headerSelector: slot.headerSelector,
        countSelector: slot.countSelector,
        priority: typeof slot.priority === 'number' ? slot.priority : 100 - index,
        watchKeys: Array.isArray(slot.watchKeys) ? slot.watchKeys : []
      }))
    }

    #root
    #pluginState
    #eventBus
    #treeHostManager
    #store
    #slots = []
    #registry
    #initialized = false
    #stateSubscription = null
  }

  if (typeof root !== 'undefined') {
    root.ExplorerShell = ExplorerShell
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = ExplorerShell
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this))
