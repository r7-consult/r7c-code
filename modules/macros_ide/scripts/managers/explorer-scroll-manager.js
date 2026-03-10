(function (root) {
  if (typeof root === 'undefined') return

  /**
   * ADR References:
   * - ADR-040-explorer-scrollbar-visibility
   * - ADR-048-explorer-scroll-infrastructure
   */

	  class ExplorerScrollManager {
	    #slots = new Map()
	    #globalHandler = null
	    // Narrowed observer to reduce storms; subtree disabled, attributeFilter limited
	    #mutationConfig = { childList: true, subtree: false, attributes: true, attributeFilter: ['class', 'style'] }
	    #bulkActive = 0
	    #scrollableElementCache = new WeakMap()

    registerSlot (slotId, domRefs = {}, options = {}) {
      if (!slotId) return

      const container = this.#resolveContainer(domRefs, options)
      if (!container) return

      const existing = this.#slots.get(slotId)
      if (existing) {
        this.#teardownContext(existing)
      }

      const context = {
        slotId,
        domRefs,
        options,
        container,
        observer: null,
        boundElement: null,
        boundHandlers: null
      }

      this.#slots.set(slotId, context)
      this.#applyNativeScroll(context)
      this.#observeContext(context)
      this.#bindGlobalHandler()
    }

    updateSlot (slotId, domRefs = null, options = null) {
      const context = this.#slots.get(slotId)
      if (!context) {
        this.registerSlot(slotId, domRefs || {}, options || {})
        return
      }
      if (domRefs) context.domRefs = domRefs
      if (options) context.options = Object.assign({}, context.options, options)
      const container = this.#resolveContainer(context.domRefs, context.options)
      if (!container) return
      if (container !== context.container) {
        this.#teardownContext(context)
        context.container = container
        this.#observeContext(context)
      }
      this.#applyNativeScroll(context)
    }

    unregisterSlot (slotId) {
      const context = this.#slots.get(slotId)
      if (!context) return
      this.#teardownContext(context)
      this.#slots.delete(slotId)
    }

    // Dispose all slots and unbind the global wheel handler (for aggressive cleanup)
    dispose () {
      try {
        // Teardown all registered contexts
        for (const ctx of this.#slots.values()) {
          this.#teardownContext(ctx)
        }
        this.#slots.clear()
      } catch (_) {}
      if (this.#globalHandler) {
        try { window.removeEventListener('wheel', this.#globalHandler, { capture: true }) } catch (_) {}
        try { window.removeEventListener('wheel', this.#globalHandler, true) } catch (_) {}
        this.#globalHandler = null
      }
    }

    ensureElement (element) {
      if (!element) return
      const slotContext = this.#resolveSlotForElement(element)
      if (slotContext) {
        this.#applyNativeScroll(slotContext)
        return
      }
      this.#applyNativeToElement(element)
    }

    #resolveContainer (domRefs = {}, options = {}) {
      if (domRefs.container instanceof HTMLElement) {
        return domRefs.container
      }
      if (domRefs.root instanceof HTMLElement) {
        const selector = domRefs.root.getAttribute('data-tree-slot')
          ? `[data-tree-slot-container="${domRefs.root.getAttribute('data-tree-slot')}"]`
          : '[data-tree-slot-container]'
        const resolved = domRefs.root.querySelector(selector)
        if (resolved) return resolved
      }
      if (typeof options.selector === 'string') {
        return document.querySelector(options.selector)
      }
      return null
    }

    #observeContext (context) {
      if (!context || !context.container || context.observer) return
      if (this.#bulkActive > 0) {
        // Defer observation until bulk mode ends
        context._deferredObserve = true
        return
      }
      // Debounce applyNativeScroll via rAF to avoid repeated reflows under heavy changes
      let pending = false
      const watcher = new MutationObserver(() => {
        if (pending) return
        pending = true
        try {
          requestAnimationFrame(() => {
            try { this.#applyNativeScroll(context) } finally { pending = false }
          })
        } catch (_) {
          // rAF may be unavailable; fallback to direct call
          try { this.#applyNativeScroll(context) } finally { pending = false }
        }
      })
      try {
        watcher.observe(context.container, this.#mutationConfig)
      } catch (_) {
        return
      }
      context.observer = watcher
    }

    #teardownContext (context) {
      if (!context) return
      if (context.observer) {
        try { context.observer.disconnect() } catch (_) {}
        context.observer = null
      }
      if (context.boundElement && context.boundHandlers) {
        const { capture, bubble } = context.boundHandlers
        try { context.boundElement.removeEventListener('wheel', capture, { capture: true }) } catch (_) {}
        try { context.boundElement.removeEventListener('wheel', capture, true) } catch (_) {}
        try { context.boundElement.removeEventListener('wheel', bubble, { capture: false }) } catch (_) {}
        try { context.boundElement.removeEventListener('wheel', bubble, false) } catch (_) {}
      }
      if (context.boundElement?.dataset) {
        context.boundElement.dataset.sidebarWheelBound = ''
      }
      context.boundElement = null
      context.boundHandlers = null
    }

    // Begin a bulk DOM mutation phase; disconnect observers temporarily
    beginBulkMutations () {
      this.#bulkActive = (this.#bulkActive || 0) + 1
      if (this.#bulkActive !== 1) return
      for (const ctx of this.#slots.values()) {
        if (ctx && ctx.observer) {
          try { ctx.observer.disconnect() } catch (_) {}
          ctx._suspended = true
        }
      }
    }

    // End a bulk DOM mutation phase; re-observe any suspended contexts
    endBulkMutations () {
      if (!this.#bulkActive) return
      this.#bulkActive -= 1
      if (this.#bulkActive > 0) return
      for (const ctx of this.#slots.values()) {
        if (!ctx || !ctx.container) continue
        if (ctx._suspended || ctx._deferredObserve) {
          // Recreate observer to reset pending flags
          ctx._suspended = false
          const hadDeferred = !!ctx._deferredObserve
          ctx._deferredObserve = false
          this.#observeContext(ctx)
          // Force a pass to ensure styles are applied after bulk writes
          try { this.#applyNativeScroll(ctx, { force: true }) } catch (_) {}
          if (hadDeferred) {
            // nothing extra
          }
        }
      }
    }

    #bindGlobalHandler () {
      if (this.#globalHandler) return
      const handler = (event) => {
        const source = event.target instanceof Element ? event.target : null
        if (!source) return
        const slotContext = this.#resolveSlotForElement(source)
        if (!slotContext) return
        this.#applyNativeScroll(slotContext, { force: true, event })
      }

      try {
        window.addEventListener('wheel', handler, { passive: false, capture: true })
        this.#globalHandler = handler
      } catch (_) {}
    }

    #resolveSlotForElement (element) {
      if (!element) return null
      for (const context of this.#slots.values()) {
        if (context.container && (element === context.container || context.container.contains(element))) {
          return context
        }
      }
      const container = element.closest?.('[data-tree-slot-container]')
      if (!container) return null
      const slotId = container.getAttribute('data-tree-slot-container')
        || container.closest('[data-tree-slot]')?.getAttribute('data-tree-slot')
      if (!slotId) return null
      return this.#slots.get(slotId) || null
    }

    #applyNativeScroll (context, options = {}) {
      if (!context || !context.container) return
      const target = this.#resolveScrollableElement(context.container)
      if (!target) return

      if (context.boundElement && context.boundElement !== target) {
        this.#teardownContext(context)
        context.container = target.closest('[data-tree-slot-container]') || target
        this.#observeContext(context)
      }

      this.#withObserverSuspended(context, () => {
        this.#stripPerfectScrollbar(target)
        this.#applyNativeStyles(target)

        if (!context.boundElement || context.boundElement !== target || !context.boundHandlers || options.force) {
          const handlers = this.#bindWheelHandlers(target)
          context.boundElement = target
          context.boundHandlers = handlers
        }
      })

      if (options.event && typeof WheelEvent !== 'undefined' && options.event instanceof WheelEvent) {
        this.#scrollWithEvent(target, options.event)
      }
    }

    #applyNativeToElement (element) {
      const target = this.#resolveScrollableElement(element)
      if (!target) return
      this.#stripPerfectScrollbar(target)
      this.#applyNativeStyles(target)
      this.#bindWheelHandlers(target)
    }

	    #resolveScrollableElement (container) {
	      if (!container) return null
	      const cached = this.#scrollableElementCache.get(container)
	      if (cached && cached instanceof HTMLElement && cached.isConnected) {
	        try {
	          if (cached === container || cached.contains(container)) return cached
	        } catch (_) {}
	      }

	      let current = container
	      while (current) {
	        try {
	          const style = window.getComputedStyle ? window.getComputedStyle(current) : null
	          const overflowY = style ? style.overflowY || style.overflow : null
	          if (overflowY && overflowY !== 'visible' && overflowY !== 'hidden') {
	            this.#scrollableElementCache.set(container, current)
	            return current
	          }
	        } catch (_) {}
	        current = current.parentElement
	      }
	      this.#scrollableElementCache.set(container, container)
	      return container
	    }

    #stripPerfectScrollbar (element) {
      if (!element) return
      const nodes = []
      let current = element
      while (current) {
        nodes.push(current)
        current = current.parentElement
      }
      nodes.forEach((node) => {
        if (!node || !node.classList) return
        if (node.classList.contains('ps')) {
          try { node.classList.remove('ps') } catch (_) {}
        }
        try {
          node.querySelectorAll?.('.ps__rail-y, .ps__rail-x').forEach((rail) => rail.remove())
        } catch (_) {}
      })
    }

    #applyNativeStyles (element) {
      if (!element) return
      try {
        if (element.classList && !element.classList.contains('native-scroll-fallback')) {
          element.classList.add('native-scroll-fallback')
        }
        if (element.style) {
          if (element.style.overflowY !== 'auto') element.style.overflowY = 'auto'
          if (element.style.overflowX !== 'hidden') element.style.overflowX = 'hidden'
        }
      } catch (_) {}
    }

    #bindWheelHandlers (element) {
      if (!element) return null
      if (element.dataset?.sidebarWheelBound === 'true') {
        return { capture: () => {}, bubble: () => {} }
      }

      const handler = (event) => {
        this.#scrollWithEvent(element, event)
      }

      try {
        element.addEventListener('wheel', handler, { passive: false, capture: true })
        element.addEventListener('wheel', handler, { passive: false })
      } catch (_) {}

      if (!element.dataset) element.dataset = {}
      element.dataset.sidebarWheelBound = 'true'

      return { capture: handler, bubble: handler }
    }

    #scrollWithEvent (element, event) {
      if (!element || !event) return
      try {
        let delta = event.deltaY
        if (!Number.isFinite(delta) || delta === 0) return
        if (event.deltaMode === 1) delta *= 16
        else if (event.deltaMode === 2) delta *= element.clientHeight || 100
        const previous = element.scrollTop
        element.scrollTop = previous + delta
        if (element.scrollTop !== previous) {
          event.preventDefault()
          event.stopPropagation()
        }
      } catch (_) {}
    }

    #withObserverSuspended (context, fn) {
      if (!context?.observer) {
        fn()
        return
      }
      const observer = context.observer
      try { observer.disconnect() } catch (_) {}
      try {
        fn()
      } finally {
        try {
          if (context.container) {
            observer.observe(context.container, this.#mutationConfig)
          }
        } catch (_) {}
      }
    }

  }

  const manager = root.explorerScrollManager instanceof ExplorerScrollManager
    ? root.explorerScrollManager
    : new ExplorerScrollManager()

  root.ExplorerScrollManager = ExplorerScrollManager
  root.explorerScrollManager = manager
})(typeof window !== 'undefined' ? window : this);
