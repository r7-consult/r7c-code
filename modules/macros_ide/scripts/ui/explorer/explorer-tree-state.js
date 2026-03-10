;(function (root) {
  class ExplorerTreeState {
    constructor (initial = {}) {
      this.#activeContributionId = initial.activeContributionId || null
      this.#selection = initial.selection || null
      this.#filterText = typeof initial.filterText === 'string' ? initial.filterText : ''
      this.#metadata = { ...(initial.metadata || {}) }
      this.#listeners = new Set()
      this.#expansion = new Map()

      this.#hydrateExpansion(initial.expansion)
    }

    get activeContributionId () {
      return this.#activeContributionId
    }

    get selection () {
      return this.#selection
    }

    get filterText () {
      return this.#filterText
    }

    get expansion () {
      return this.#expansion
    }

    setActiveContribution (contributionId) {
      const nextId = contributionId || null
      if (this.#activeContributionId === nextId) return false
      this.#activeContributionId = nextId
      this.#emit({ type: 'active-contribution-changed', value: nextId })
      return true
    }

    setNodeExpanded (nodeId, expanded) {
      if (!nodeId) return false
      const normalized = Boolean(expanded)
      const prev = this.#expansion.get(nodeId)
      if (prev === normalized) return false
      if (normalized) {
        this.#expansion.set(nodeId, true)
      } else {
        this.#expansion.delete(nodeId)
      }
      this.#emit({ type: 'expansion-changed', nodeId, value: normalized })
      return true
    }

    toggleNode (nodeId) {
      if (!nodeId) return false
      const next = !this.#expansion.get(nodeId)
      return this.setNodeExpanded(nodeId, next)
    }

    setSelection (nodeId) {
      const next = nodeId || null
      if (this.#selection === next) return false
      this.#selection = next
      this.#emit({ type: 'selection-changed', value: next })
      return true
    }

    setFilterText (value) {
      const next = typeof value === 'string' ? value : ''
      if (this.#filterText === next) return false
      this.#filterText = next
      this.#emit({ type: 'filter-text-changed', value: next })
      return true
    }

    setMetadata (key, value) {
      if (!key) return false
      const prev = this.#metadata[key]
      if (prev === value) return false
      this.#metadata[key] = value
      this.#emit({ type: 'metadata-changed', key, value })
      return true
    }

    getMetadata (key, fallback = null) {
      if (!key) return fallback
      if (Object.prototype.hasOwnProperty.call(this.#metadata, key)) {
        return this.#metadata[key]
      }
      return fallback
    }

    updateFromSnapshot (snapshot = {}) {
      const nextState = new ExplorerTreeState(snapshot)
      const changed = []

      if (this.setActiveContribution(nextState.activeContributionId)) {
        changed.push('activeContributionId')
      }
      if (this.setSelection(nextState.selection)) {
        changed.push('selection')
      }
      if (this.setFilterText(nextState.filterText)) {
        changed.push('filterText')
      }

      const nextExpansion = nextState.expansion
      let expansionChanged = false
      for (const key of Array.from(this.#expansion.keys())) {
        if (!nextExpansion.get(key)) {
          this.#expansion.delete(key)
          expansionChanged = true
        }
      }
      for (const [nodeId, isOpen] of nextExpansion.entries()) {
        if (this.setNodeExpanded(nodeId, isOpen)) {
          expansionChanged = true
        }
      }
      if (expansionChanged) changed.push('expansion')

      this.#metadata = { ...nextState.#metadata }
      if (changed.length > 0) {
        this.#emit({ type: 'snapshot-applied', changed })
      }
      return changed
    }

    getSnapshot () {
      return {
        activeContributionId: this.#activeContributionId,
        expansion: Object.fromEntries(this.#expansion.entries()),
        selection: this.#selection,
        filterText: this.#filterText,
        metadata: { ...this.#metadata }
      }
    }

    subscribe (listener) {
      if (typeof listener !== 'function') return () => {}
      this.#listeners.add(listener)
      try {
        listener({ type: 'snapshot', value: this.getSnapshot() })
      } catch (_) {}
      return () => {
        this.#listeners.delete(listener)
      }
    }

    clear () {
      this.#activeContributionId = null
      this.#selection = null
      this.#filterText = ''
      this.#metadata = {}
      this.#expansion.clear()
      this.#emit({ type: 'cleared' })
    }

    dispose () {
      this.#listeners.clear()
      this.clear()
    }

    #hydrateExpansion (expansion) {
      if (!expansion) return
      if (expansion instanceof Map) {
        for (const [key, value] of expansion.entries()) {
          if (value) this.#expansion.set(key, true)
        }
        return
      }
      if (typeof expansion === 'object') {
        for (const key of Object.keys(expansion)) {
          if (expansion[key]) this.#expansion.set(key, true)
        }
      }
    }

    #emit (event) {
      for (const listener of this.#listeners) {
        try {
          listener(event, this)
        } catch (error) {
          console.warn('[ExplorerTreeState] listener error', error)
        }
      }
    }

    #activeContributionId = null
    #selection = null
    #filterText = ''
    #metadata = {}
    #expansion
    #listeners
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = ExplorerTreeState
  }

  if (root) {
    root.ExplorerTreeState = ExplorerTreeState
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this))

