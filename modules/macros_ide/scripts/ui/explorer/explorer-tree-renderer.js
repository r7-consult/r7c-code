;(function (root) {
  class ExplorerTreeRenderer {
    constructor (options = {}) {
      this.#document = options.document || (typeof window !== 'undefined' ? window.document : null)
      this.#rootSelector = options.rootSelector || '#menu_content'
      this.#placeholderText = options.placeholderText || 'Explorer tree is preparing...'
      this.#activeContributionClass = options.activeContributionClass || 'explorer-view-active'
    }

    initialize () {
      if (this.#root) return this.#hostContainer
      if (!this.#document) return null
      this.#root = this.#resolveRoot()
      if (!this.#root) return null
      this.#hostContainer = this.#ensureHostContainer()
      return this.#hostContainer
    }

    render (payload = {}) {
      const state = payload.state || null
      const contribution = payload.contribution || null
      const context = payload.context || {}
      const root = this.#root || this.#resolveRoot()

      if (!root) return
      this.#root = root

      const activeId = state?.activeContributionId || null
      if (activeId) {
        root.dataset.activeView = activeId
      } else {
        root.removeAttribute('data-active-view')
      }

      const container = this.#hostContainer || this.#ensureHostContainer()
      if (!container) return

      if (!contribution || typeof contribution.render !== 'function') {
        this.#renderPlaceholder(container)
        return
      }

      container.replaceChildren()

      try {
        contribution.render({
          container,
          state,
          context,
          renderer: this
        })
        container.classList.add(this.#activeContributionClass)
      } catch (error) {
        console.error('[ExplorerTreeRenderer] contribution.render failed', error)
        this.#renderError(container, error)
      }
    }

    teardown () {
      if (this.#hostContainer) {
        this.#hostContainer.replaceChildren()
        this.#hostContainer.classList.remove(this.#activeContributionClass)
      }
    }

    dispose () {
      this.teardown()
      this.#root = null
      this.#hostContainer = null
    }

    getRootNode () {
      return this.#root || this.#resolveRoot()
    }

    getHostContainer () {
      return this.#hostContainer || this.#ensureHostContainer()
    }

    #resolveRoot () {
      if (!this.#document) return null
      if (this.#rootSelector instanceof HTMLElement) {
        return this.#rootSelector
      }
      return this.#document.querySelector(this.#rootSelector)
    }

    #ensureHostContainer () {
      if (!this.#root) this.#root = this.#resolveRoot()
      if (!this.#root) return null
      if (this.#hostContainer && this.#hostContainer.isConnected) return this.#hostContainer

      let container = this.#root.querySelector('[data-explorer-tree-host]')
      if (!container) {
        container = this.#document.createElement('div')
        container.setAttribute('data-explorer-tree-host', 'true')
        container.className = 'explorer-tree-host'
        try {
          window.TestId?.setTestId?.(container, 'sidebar-explorer-tree-host')
        } catch (_) {}
        this.#root.appendChild(container)
      } else {
        try {
          window.TestId?.setTestId?.(container, 'sidebar-explorer-tree-host')
        } catch (_) {}
      }
      this.#hostContainer = container
      return container
    }

    #renderPlaceholder (container) {
      if (!container) return
      container.classList.remove(this.#activeContributionClass)
      container.textContent = this.#placeholderText
      try {
        container.setAttribute('data-testid-state', 'placeholder')
      } catch (_) {}
    }

    #renderError (container, error) {
      if (!container) return
      container.classList.add('explorer-tree-host-error')
      const message = typeof error?.message === 'string' ? error.message : 'Unknown error'
      container.textContent = `Explorer tree failed: ${message}`
      try {
        container.setAttribute('data-testid-state', 'error')
      } catch (_) {}
    }

    #document
    #rootSelector
    #root = null
    #hostContainer = null
    #placeholderText
    #activeContributionClass
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = ExplorerTreeRenderer
  }

  if (root) {
    root.ExplorerTreeRenderer = ExplorerTreeRenderer
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this))

