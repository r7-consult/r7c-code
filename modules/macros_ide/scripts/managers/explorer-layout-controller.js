(function (root) {
  if (!root) return

  const doc = root.document || null
  const MutationObserverCtor = typeof root.MutationObserver === 'function' ? root.MutationObserver : null
  const LAYOUT_PROPS = ['display', 'flex', 'flexGrow', 'flexShrink', 'flexBasis', 'height', 'minHeight', 'maxHeight']
  const LAYOUT_PROFILES = {
    'tree-view': {
      panel: {
        display: 'flex',
        'flex-direction': 'column',
        'min-height': '0',
        width: '100%'
      },
      panelBody: {
        display: 'flex',
        'flex-direction': 'column',
        flex: '1 1 0',
        'min-height': '0',
        width: '100%'
      },
      container: {
        display: 'flex',
        'flex-direction': 'column',
        flex: '1 1 0',
        'min-height': '0',
        width: '100%'
      },
      root: {
        display: 'flex',
        'flex-direction': 'column',
        flex: '1 1 0',
        'min-height': '0',
        width: '100%'
      }
    }
  }

  const ensureMetricsBuffer = (target) => {
    if (!target) return
    try {
      if (!target.__ExplorerSlotMetrics || typeof target.__ExplorerSlotMetrics !== 'object') {
        target.__ExplorerSlotMetrics = { events: [] }
      } else if (!Array.isArray(target.__ExplorerSlotMetrics.events)) {
        target.__ExplorerSlotMetrics.events = []
      }
    } catch (_) {}
  }

  ensureMetricsBuffer(root)
  ensureMetricsBuffer(root?.window)
  ensureMetricsBuffer(root?.globalThis)
  try { root.ensureExplorerMetricsBuffer = ensureMetricsBuffer } catch (_) {}

  function requestFrame (cb) {
    if (typeof root.requestAnimationFrame === 'function') {
      return root.requestAnimationFrame(cb)
    }
    return root.setTimeout(cb, 16)
  }

  function cancelFrame (handle) {
    if (!handle) return
    if (typeof root.cancelAnimationFrame === 'function') {
      root.cancelAnimationFrame(handle)
    } else {
      root.clearTimeout(handle)
    }
  }

  function applyStyleRules (node, rules = {}, overrides = {}) {
    if (!node || !node.style) return
    const entries = Object.entries(Object.assign({}, rules, overrides))
    for (const [prop, value] of entries) {
      if (value === undefined) continue
      try {
        if (value === null) {
          node.style.removeProperty(prop)
        } else {
          node.style.setProperty(prop, String(value))
        }
      } catch (_) {}
    }
  }

  class ExplorerLayoutController {
    constructor (target) {
      this.#root = target || root
      this.#slots = new Map()
      this.#panels = new Map()
      this.#activeView = null
      this.#menuContent = null
      this.#eventBus = this.#resolveEventBus()
      this.#busUnsubscribers = []
      this.#pendingLayout = new Set()
      this.#pendingDetails = new Map()
      this.#layoutFrameHandle = null
      this.#afterLayout = []
      this.#observers = new Map()
      this.#layoutGuards = new Set()
      this.#guardTimers = new Map()
      this.#sentinels = new Set()
      this.#bindEventBus()
    }

    destroy () {
      this.#unbindEventBus()
      this.#cancelScheduledLayout()
      this.#disconnectAllObservers()
      this.#cancelGuardTimers()
      this.#slots.clear()
      this.#panels.clear()
      this.#menuContent = null
      this.#activeView = null
      this.#pendingLayout.clear()
      this.#pendingDetails.clear()
      this.#notifySentinels('controller-destroy')
      this.#sentinels.clear()
    }

    registerSlot (options = {}) {
      const id = options.id || options.slotId
      if (!id) {
        this.#emitDebug('registerSlot:missing-id', { options })
        return null
      }

      const existing = this.#slots.get(id) || { id }
      const rootNode = options.root || options.rootNode || existing.root || null
      const containerNode = options.container || options.containerNode || existing.container || null
      const draftPanel = options.panel || options.panelNode || existing.panel || null
      const panelNode = draftPanel || this.#resolvePanel({ root: rootNode, container: containerNode })
      const panelBody = options.panelBody || existing.panelBody || (panelNode ? panelNode.querySelector('.explorer-view-panel-body') : null)
      const viewId = options.viewId || options.panelViewId || (panelNode && panelNode.dataset ? panelNode.dataset.viewId : null) || existing.viewId || id
      const visible = options.visible !== undefined ? !!options.visible : (typeof existing.visible === 'boolean' ? existing.visible : true)
      const collapsed = options.collapsed !== undefined ? !!options.collapsed : !!existing.collapsed
      const flexValue = options.flex || existing.flex || '1 1 0'
      const meta = { ...(existing.meta || {}), ...(options.meta || {}) }
      const profileId = options.layoutProfile || options.profile || meta.layoutProfile || existing.layoutProfileId || null
      const layoutProfileId = profileId ? String(profileId).toLowerCase() : null
      if (layoutProfileId) meta.layoutProfile = layoutProfileId

      const slot = {
        id,
        root: rootNode,
        container: containerNode,
        panel: panelNode,
        panelBody,
        viewId,
        visible,
        collapsed,
        flex: flexValue,
        meta,
        layoutProfileId,
        layoutProfile: this.#resolveLayoutProfile(layoutProfileId)
      }

      this.#slots.set(id, slot)

      if (slot.panel && slot.viewId) {
        this.#panels.set(slot.viewId, slot.panel)
        if (slot.panel.dataset) {
          slot.panel.dataset.viewId = slot.viewId
          slot.panel.dataset.slotId = id
        }
      }

      this.#decorateSlot(slot)
      this.observeSlot(slot, { reason: 'register-slot' })
      this.#applyCollapsed(slot, { reason: 'register-slot' })
      this.#applyVisibility(slot, { reason: 'register-slot' })
      this.requestLayout(slot, { reason: 'register-slot' })
      this.#notifySentinels('slot-registered', { slot })

      this.#emitTelemetry('slot:registered', { slotId: id, viewId: slot.viewId })
      this.#emitDebug('registerSlot', {
        id,
        viewId: slot.viewId,
        hasPanel: !!slot.panel,
        hasContainer: !!slot.container
      })

      return slot
    }

    unregisterSlot (id) {
      const slot = this.#slots.get(id)
      if (!slot) return null

      this.unobserveSlot(id)
      this.#clearGuardForSlot(id)
      this.#pendingLayout.delete(id)
      this.#pendingDetails.delete(id)
      this.#slots.delete(id)

      if (slot.viewId && this.#panels.get(slot.viewId) === slot.panel) {
        this.#panels.delete(slot.viewId)
      }

      const nodes = [slot.root, slot.container, slot.panel, slot.panelBody]
      nodes.forEach((node) => {
        if (!node) return
        if (node.dataset) {
          delete node.dataset.slotId
          delete node.dataset.slotVisible
          delete node.dataset.slotCollapsed
          delete node.dataset.slotActive
        }
        try { node.removeAttribute('hidden') } catch (_) {}
        try { node.style.removeProperty('display') } catch (_) {}
      })

      this.#emitTelemetry('slot:unregistered', { slotId: id })
      this.#notifySentinels('slot-unregistered', { slotId: id })
      this.#emitDebug('unregisterSlot', { id })
      return slot
    }

    showSlot (id, detail = {}) {
      const slot = this.#slots.get(id)
      if (!slot) return
      slot.visible = true
      this.#applyVisibility(slot, detail)
      this.requestLayout(slot, Object.assign({ reason: 'show-slot' }, detail))
      this.#emitDebug('showSlot', { id, detail })
    }

    hideSlot (id, detail = {}) {
      const slot = this.#slots.get(id)
      if (!slot) return
      slot.visible = false
      this.#applyVisibility(slot, detail)
      this.requestLayout(slot, Object.assign({ reason: 'hide-slot' }, detail))
      this.#emitDebug('hideSlot', { id, detail })
    }

    setCollapsed (id, collapsed = true, detail = {}) {
      const slot = this.#slots.get(id)
      if (!slot) return
      slot.collapsed = !!collapsed
      this.#applyCollapsed(slot, detail)
      this.requestLayout(slot, Object.assign({ reason: 'set-collapsed' }, detail))
      this.#emitDebug('setCollapsed', { id, collapsed, detail })
    }

    syncSlotFlex (target) {
      const slot = typeof target === 'string' ? this.#slots.get(target) : target
      if (!slot) return

      this.#withLayoutGuard(slot.id, () => {
        const cleanProps = ['height', 'max-height', 'min-height', 'flex', 'flex-grow', 'flex-shrink', 'flex-basis']
        const resetInline = (node) => {
          if (!node || !node.style) return
          cleanProps.forEach((prop) => {
            try { node.style.removeProperty(prop) } catch (_) {}
          })
        }

        resetInline(slot.panel)
        resetInline(slot.panelBody)
        resetInline(slot.root)
        resetInline(slot.container)

        const profile = slot.layoutProfile || this.#resolveLayoutProfile(slot.layoutProfileId)

        if (slot.panel) {
          if (!slot.panel.dataset) slot.panel.dataset = {}
          const isActive = slot.panel.dataset.active === 'true'
          const isVisible = slot.panel.dataset.slotVisible !== 'false'
          const shouldDisplay = isActive && isVisible
          const baseDisplay = profile?.panel?.display || 'flex'
          const overrides = {
            display: shouldDisplay ? baseDisplay : 'none',
            flex: slot.flex || profile?.panel?.flex || '1 1 0',
            'min-height': profile?.panel?.['min-height'] || '0'
          }
          applyStyleRules(slot.panel, profile?.panel, overrides)
        }

        if (slot.panelBody) {
          const overrides = {
            display: (profile?.panelBody?.display || 'flex'),
            flex: profile?.panelBody?.flex || '1 1 0',
            'flex-direction': profile?.panelBody?.['flex-direction'] || 'column',
            'min-height': profile?.panelBody?.['min-height'] || '0'
          }
          applyStyleRules(slot.panelBody, profile?.panelBody, overrides)
        }

        if (slot.container) {
          const overrides = {
            display: (profile?.container?.display || 'flex'),
            flex: profile?.container?.flex || '1 1 0',
            'flex-direction': profile?.container?.['flex-direction'] || 'column',
            'min-height': profile?.container?.['min-height'] || '0'
          }
          applyStyleRules(slot.container, profile?.container, overrides)
        }

        if (slot.root) {
          slot.root.classList.add('explorer-slot-root')
          const overrides = {
            display: (profile?.root?.display || 'flex'),
            flex: profile?.root?.flex || '1 1 0',
            'flex-direction': profile?.root?.['flex-direction'] || 'column',
            'min-height': profile?.root?.['min-height'] || '0'
          }
          applyStyleRules(slot.root, profile?.root, overrides)
        }
      })
    }

    requestLayout (target, detail = {}) {
      const slot = typeof target === 'string' ? this.#slots.get(target) : target
      if (!slot || !slot.id) return
      if (!this.#pendingLayout.has(slot.id)) {
        this.#pendingLayout.add(slot.id)
      }
      if (detail) {
        const list = this.#pendingDetails.get(slot.id) || []
        list.push(detail)
        this.#pendingDetails.set(slot.id, list.slice(-5))
      }
      this.#emitDebug('requestLayout', { slotId: slot.id, reason: detail?.reason || null })
      this.#notifySentinels('request-layout', { slot, detail })
      this.#scheduleLayoutFlush()
    }

    // Allows consumers to schedule work immediately after the next layout flush
    onAfterLayout (cb) {
      if (typeof cb !== 'function') return false
      this.#afterLayout.push(cb)
      return true
    }

    registerSentinel (sentinel) {
      if (!sentinel || typeof sentinel.handleSlotRegistered !== 'function') return false
      if (this.#sentinels.has(sentinel)) return true
      this.#sentinels.add(sentinel)
      try { sentinel.attach?.(this) } catch (_) {}
      for (const slot of this.#slots.values()) {
        try { sentinel.handleSlotRegistered?.(slot, this) } catch (_) {}
      }
      return true
    }

    unregisterSentinel (sentinel) {
      if (!sentinel || !this.#sentinels.has(sentinel)) return false
      this.#sentinels.delete(sentinel)
      try { sentinel.handleSentinelDetached?.(this) } catch (_) {}
      return true
    }

    enforceLayoutState (target, detail = {}) {
      const slot = typeof target === 'string' ? this.#slots.get(target) : target
      if (!slot) return
      this.syncSlotFlex(slot)
      this.#applyVisibility(slot, Object.assign({ reason: 'enforce-layout' }, detail))
      this.#applyCollapsed(slot, Object.assign({ reason: 'enforce-layout' }, detail))
      this.#emitTelemetry('layout:enforced', { slotId: slot.id, detail })
    }

    observeSlot (target, context = {}) {
      const slot = typeof target === 'string' ? this.#slots.get(target) : target
      if (!slot || !slot.id || !MutationObserverCtor) return null

      this.unobserveSlot(slot.id)

      const nodes = [slot.panel, slot.panelBody, slot.container]
      if (slot.root && slot.root !== slot.container) nodes.push(slot.root)
      const filtered = nodes.filter(Boolean)
      if (!filtered.length) return null

      const observer = new MutationObserverCtor((records) => {
        this.#handleMutations(slot, records)
      })

      filtered.forEach((node) => {
        try {
          observer.observe(node, {
            attributes: true,
            attributeOldValue: true,
            attributeFilter: ['style', 'class', 'hidden', 'aria-hidden']
          })
        } catch (_) {}
      })

      this.#observers.set(slot.id, { observer, nodes: filtered })
      this.#emitTelemetry('slot:observed', {
        slotId: slot.id,
        nodeCount: filtered.length,
        reason: context.reason || null
      })
      return observer
    }

    unobserveSlot (target) {
      const id = typeof target === 'string' ? target : (target && target.id)
      if (!id) return
      const entry = this.#observers.get(id)
      if (!entry) return
      try { entry.observer.disconnect() } catch (_) {}
      this.#observers.delete(id)
    }

    activateView (viewId, detail = {}) {
      this.#activeView = viewId || null
      this.#emitDebug('activateView', { viewId, detail })
      for (const slot of this.#slots.values()) {
        this.#applyVisibility(slot, { reason: 'activateView', detail })
      }
      if (this.#activeView) {
        const activeSlot = this.#findSlotByViewId(this.#activeView)
        if (activeSlot) {
          this.requestLayout(activeSlot, { reason: 'activateView', detail })
        }
      }
      this.#syncMenuDataset()
    }

    getSlot (id) {
      return this.#slots.get(id) || null
    }

    #resolveLayoutProfile (profileId) {
      if (!profileId) return null
      const id = String(profileId).toLowerCase()
      return LAYOUT_PROFILES[id] ? Object.freeze(Object.assign({ id }, LAYOUT_PROFILES[id])) : null
    }

    #handleMutations (slot, records) {
      if (!slot || !records || !records.length) return
      if (this.#layoutGuards.has(slot.id)) return

      const mutationDetails = []
      let flagged = false

      for (const record of records) {
        const attribute = record.attributeName
        if (attribute === 'style') {
          const target = record.target
          const style = target?.style || null
          if (!style) continue
          const hasLayoutProp = LAYOUT_PROPS.some((prop) => {
            const jsProp = prop.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase())
            const value = style[jsProp] || style[prop]
            return typeof value === 'string' && value !== ''
          })
          if (!hasLayoutProp) continue
          mutationDetails.push({
            attribute,
            target: this.#describeNode(target),
            value: target.getAttribute?.('style') || '',
            oldValue: record.oldValue || ''
          })
          flagged = true
          break
        } else if (attribute === 'hidden' || attribute === 'class' || attribute === 'aria-hidden') {
          mutationDetails.push({
            attribute,
            target: this.#describeNode(record.target),
            value: record.target?.getAttribute?.(attribute) || '',
            oldValue: record.oldValue || ''
          })
          flagged = true
          break
        }
      }

      if (!flagged) return

      this.#emitTelemetry('slot:mutation', { slotId: slot.id, detail: mutationDetails })
      this.requestLayout(slot, { reason: 'mutation', detail: mutationDetails })
    }

    #withLayoutGuard (slotId, fn) {
      if (!slotId || typeof fn !== 'function') return fn ? fn() : undefined
      this.#layoutGuards.add(slotId)
      let result
      try {
        result = fn()
      } finally {
        this.#scheduleGuardRelease(slotId)
      }
      return result
    }

    #scheduleGuardRelease (slotId) {
      if (!slotId) return
      if (this.#guardTimers.has(slotId)) return
      const handle = requestFrame(() => {
        this.#guardTimers.delete(slotId)
        this.#layoutGuards.delete(slotId)
      })
      this.#guardTimers.set(slotId, handle)
    }

    #clearGuardForSlot (slotId) {
      if (!slotId) return
      const handle = this.#guardTimers.get(slotId)
      if (handle) {
        cancelFrame(handle)
        this.#guardTimers.delete(slotId)
      }
      this.#layoutGuards.delete(slotId)
    }

    #scheduleLayoutFlush () {
      if (this.#layoutFrameHandle) return
      this.#layoutFrameHandle = requestFrame(() => {
        this.#layoutFrameHandle = null
        this.#flushLayoutQueue()
      })
    }

    #flushLayoutQueue () {
      const ids = Array.from(this.#pendingLayout)
      if (!ids.length) return
      this.#pendingLayout.clear()
      const batches = []

      ids.forEach((id) => {
        const slot = this.#slots.get(id)
        const detail = this.#pendingDetails.get(id) || []
        this.#pendingDetails.delete(id)
        if (!slot) return
        batches.push({ slotId: id, detail })
        this.enforceLayoutState(slot, { reason: 'layout-flush', sources: detail })
        this.#notifySentinels('layout-flush', { slot, details: detail })
      })

      if (batches.length) {
        this.#emitTelemetry('layout:flush', { batches })
      }
      // Run any queued post-layout callbacks
      if (this.#afterLayout.length) {
        const callbacks = this.#afterLayout.splice(0, this.#afterLayout.length)
        callbacks.forEach((cb) => {
          try { cb() } catch (_) {}
        })
      }
    }

    #cancelScheduledLayout () {
      if (!this.#layoutFrameHandle) return
      cancelFrame(this.#layoutFrameHandle)
      this.#layoutFrameHandle = null
    }

    #disconnectAllObservers () {
      for (const entry of this.#observers.values()) {
        try { entry.observer.disconnect() } catch (_) {}
      }
      this.#observers.clear()
    }

    #cancelGuardTimers () {
      for (const handle of this.#guardTimers.values()) {
        cancelFrame(handle)
      }
      this.#guardTimers.clear()
      this.#layoutGuards.clear()
    }

    #findSlotByViewId (viewId) {
      if (!viewId) return null
      for (const slot of this.#slots.values()) {
        if (slot.viewId === viewId) return slot
      }
      return null
    }

    #bindEventBus () {
      const bus = this.#eventBus
      if (!bus || typeof bus.on !== 'function' || typeof bus.off !== 'function') return

      const register = (topic, handler) => {
        bus.on(topic, handler)
        this.#busUnsubscribers.push(() => {
          try { bus.off(topic, handler) } catch (_) {}
        })
      }

      register('explorer:layout:activate', (payload = {}) => {
        if (!payload) return
        this.activateView(payload.viewId || payload.id || payload.slotId || null, payload)
      })

      register('explorer:layout:show-slot', (payload = {}) => {
        if (!payload) return
        this.showSlot(payload.slotId || payload.id, payload)
      })

      register('explorer:layout:hide-slot', (payload = {}) => {
        if (!payload) return
        this.hideSlot(payload.slotId || payload.id, payload)
      })

      register('explorer:layout:set-collapsed', (payload = {}) => {
        if (!payload) return
        const targetId = payload.slotId || payload.id
        if (!targetId) return
        this.setCollapsed(targetId, payload.collapsed, payload)
      })

      register('explorer:layout:sync-flex', (payload = {}) => {
        const targetId = payload.slotId || payload.id
        if (!targetId) return
        this.syncSlotFlex(targetId)
      })

      register('explorer:layout:request-layout', (payload = {}) => {
        const targetId = payload.slotId || payload.id
        if (!targetId) return
        this.requestLayout(targetId, payload)
      })
    }

    #unbindEventBus () {
      if (!this.#busUnsubscribers || this.#busUnsubscribers.length === 0) return
      this.#busUnsubscribers.forEach((dispose) => {
        try { dispose() } catch (_) {}
      })
      this.#busUnsubscribers = []
    }

    #applyVisibility (slot, detail = {}) {
      if (!slot) return
      const menu = this.#ensureMenuContent()
      const layoutMode = menu?.dataset?.layout || null
      const isPanelsLayout = layoutMode === 'panels'

      const isVisible = slot.visible !== false
      const isActive = this.#activeView ? slot.viewId === this.#activeView : false
      const shouldShow = isVisible && (!this.#activeView || !isPanelsLayout || isActive)

      this.#withLayoutGuard(slot.id, () => {
        const nodes = [slot.root, slot.container, slot.panelBody].filter(Boolean)
        nodes.forEach((node) => {
          if (!node) return
          if (!node.dataset) node.dataset = {}
          node.dataset.slotId = slot.id
          node.dataset.slotVisible = isVisible ? 'true' : 'false'
          node.dataset.slotActive = shouldShow ? 'true' : 'false'
          if (isVisible && shouldShow) {
            try { node.removeAttribute('hidden') } catch (_) {}
            try { node.style.removeProperty('display') } catch (_) {}
          } else {
            node.setAttribute('hidden', 'true')
            if (node.style) {
              try { node.style.display = 'none' } catch (_) {}
            }
          }
        })

        if (slot.panel) {
          if (!slot.panel.dataset) slot.panel.dataset = {}
          slot.panel.dataset.slotVisible = isVisible ? 'true' : 'false'
          if (isPanelsLayout) {
            if (shouldShow) {
              slot.panel.dataset.active = 'true'
              try { slot.panel.removeAttribute('hidden') } catch (_) {}
            } else {
              delete slot.panel.dataset.active
              slot.panel.setAttribute('hidden', 'true')
            }
          } else {
            slot.panel.dataset.active = isVisible ? 'true' : 'false'
            if (isVisible) {
              try { slot.panel.removeAttribute('hidden') } catch (_) {}
            } else {
              slot.panel.setAttribute('hidden', 'true')
            }
          }
          try {
            slot.panel.style.display = shouldShow ? 'flex' : 'none'
          } catch (_) {}
        }
      })

      this.syncSlotFlex(slot)

      this.#emitDebug('applyVisibility', {
        slotId: slot.id,
        visible: isVisible,
        shouldShow,
        activeView: this.#activeView,
        detail
      })
    }

    #applyCollapsed (slot, detail = {}) {
      if (!slot) return
      this.#withLayoutGuard(slot.id, () => {
        const nodes = [slot.root, slot.container, slot.panel].filter(Boolean)
        nodes.forEach((node) => {
          if (!node) return
          if (!node.dataset) node.dataset = {}
          if (slot.collapsed) {
            node.dataset.slotCollapsed = 'true'
          } else {
            delete node.dataset.slotCollapsed
          }
        })
      })
      this.#emitDebug('applyCollapsed', { slotId: slot.id, collapsed: slot.collapsed, detail })
    }

    #decorateSlot (slot) {
      if (!slot) return
      const { id, root, container, panel, panelBody } = slot
      const attach = (node, className) => {
        if (!node) return
        if (!node.dataset) node.dataset = {}
        node.dataset.slotId = id
        if (node.classList && className) {
          node.classList.add(className)
        }
      }
      attach(root, 'explorer-slot')
      attach(container, 'explorer-slot-container')
      attach(panelBody, 'explorer-slot-body')
      attach(panel, null)
    }

    #resolvePanel ({ root, container, panel }) {
      if (panel) return panel
      const basis = root || container
      if (!basis || typeof basis.closest !== 'function') return null
      return basis.closest('.explorer-view-panel[data-view-id]') || null
    }

    #ensureMenuContent () {
      if (this.#menuContent && this.#menuContent.isConnected) return this.#menuContent
      if (!doc) return null
      this.#menuContent = doc.getElementById('menu_content') || null
      return this.#menuContent
    }

    #syncMenuDataset () {
      const menu = this.#ensureMenuContent()
      if (!menu || !menu.dataset) return
      if (menu.dataset.layout === 'panels') {
        if (this.#activeView) {
          menu.dataset.activeView = this.#activeView
        } else {
          delete menu.dataset.activeView
        }
      }
    }

    #describeNode (node) {
      if (!node || !node.nodeName) return 'unknown'
      let out = node.nodeName.toLowerCase()
      if (node.id) out += `#${node.id}`
      if (node.classList && node.classList.length) {
        out += `.${Array.from(node.classList).join('.')}`
      }
      return out
    }

    #resolveEventBus () {
      try {
        if (this.#root && this.#root.__OnlyOfficeSharedEventBus) return this.#root.__OnlyOfficeSharedEventBus
        if (this.#root && this.#root.eventBus) return this.#root.eventBus
      } catch (_) {}
      return null
    }

    #emitTelemetry (eventType, payload = {}) {
      try {
        const storeTarget = this.#root || root
        if (!storeTarget) return
        if (!storeTarget.__ExplorerSlotMetrics) {
          storeTarget.__ExplorerSlotMetrics = { events: [] }
        }
        const events = storeTarget.__ExplorerSlotMetrics.events
        events.push(Object.assign({
          eventType,
          timestamp: new Date().toISOString()
        }, payload))
        if (events.length > 200) events.shift()
      } catch (_) {}
    }

    #emitDebug (topic, payload) {
      try {
        this.#root?.debug?.trace?.('ExplorerLayoutController', topic, payload)
      } catch (_) {}
    }

    #notifySentinels (event, payload) {
      if (!this.#sentinels || this.#sentinels.size === 0) return
      for (const sentinel of this.#sentinels) {
        try { sentinel.handleControllerEvent?.(event, payload, this) } catch (_) {}
        if (event === 'slot-registered') {
          try { sentinel.handleSlotRegistered?.(payload?.slot, this) } catch (_) {}
        } else if (event === 'slot-unregistered') {
          try { sentinel.handleSlotUnregistered?.(payload?.slotId, this) } catch (_) {}
        } else if (event === 'layout-flush') {
          try { sentinel.handleLayoutFlush?.(payload?.slot, payload?.details || [], this) } catch (_) {}
        } else if (event === 'request-layout') {
          try { sentinel.handleRequestLayout?.(payload?.slot, payload?.detail || {}, this) } catch (_) {}
        } else if (event === 'controller-destroy') {
          try { sentinel.handleControllerDestroyed?.(this) } catch (_) {}
        }
      }
    }

    #root
    #slots
    #panels
    #activeView
    #menuContent
    #eventBus
    #busUnsubscribers
    #pendingLayout
    #pendingDetails
    #layoutFrameHandle
    #afterLayout
    #observers
    #layoutGuards
    #guardTimers
    #sentinels
  }

  class ExplorerLayoutSentinel {
    constructor (globalRoot, controller) {
      this.#root = globalRoot || root
      this.#controller = null
      this.#slots = new Map()
      this.#resizeObserverCtor = typeof (this.#root?.ResizeObserver) === 'function' ? this.#root.ResizeObserver : null
      this.#cooldownMs = 200
      this.#collapseRatio = 0.78
      this.#warnedNoObserver = false
      if (controller) {
        this.attach(controller)
      }
    }

    attach (controller) {
      if (!controller || typeof controller.registerSentinel !== 'function') return false
      if (controller === this.#controller) return true
      if (this.#controller && this.#controller !== controller) {
        this.#controller.unregisterSentinel?.(this)
        this.#disconnectAll()
      }
      this.#controller = controller
      return true
    }

    detach () {
      if (this.#controller) {
        this.#controller.unregisterSentinel?.(this)
      }
      this.#controller = null
      this.#disconnectAll()
    }

    handleControllerEvent (event, payload, controller) {
      if (controller && controller !== this.#controller) {
        this.attach(controller)
      }
    }

    handleSlotRegistered (slot) {
      this.#observeSlot(slot)
    }

    handleSlotUnregistered (slotId) {
      if (!slotId) return
      this.#disconnect(slotId)
    }

    handleLayoutFlush (slot) {
      if (!slot || !slot.id) return
      this.#observeSlot(slot)
      const state = this.#slots.get(slot.id)
      if (state) {
        const measured = this.#measure(state.node)
        if (Number.isFinite(measured) && measured > 0) {
          if (!Number.isFinite(state.baseline) || measured > state.baseline) {
            state.baseline = measured
          }
          state.lastHeight = measured
        }
      }
    }

    handleRequestLayout (slot) {
      if (!slot || !slot.id) return
      const state = this.#slots.get(slot.id)
      if (state) {
        state.lastCorrectionAt = Date.now()
      }
    }

    handleControllerDestroyed () {
      this.#controller = null
      this.#disconnectAll()
    }

    handleSentinelDetached () {
      this.#disconnectAll()
    }

    #observeSlot (slot) {
      if (!slot || !slot.id) return
      const node = this.#resolveNode(slot)
      if (!node) {
        this.#disconnect(slot.id)
        return
      }

      const existing = this.#slots.get(slot.id)
      if (existing && existing.node === node) {
        return
      }
      if (!this.#resizeObserverCtor) {
        this.#warnNoObserver()
        return
      }

      if (existing) {
        this.#disconnect(slot.id)
      }

      const observer = new this.#resizeObserverCtor((entries) => {
        this.#handleResize(slot.id, entries)
      })
      try {
        observer.observe(node)
      } catch (error) {
        this.#emitDebug('sentinel:observe-failed', { slotId: slot.id, error: error?.message || error })
        return
      }

      const height = this.#measure(node)
      this.#slots.set(slot.id, {
        observer,
        node,
        baseline: Number.isFinite(height) && height > 0 ? height : null,
        lastHeight: Number.isFinite(height) ? height : null,
        lastCorrectionAt: 0
      })
      this.#emitDebug('sentinel:observe', { slotId: slot.id, baseline: height })
    }

    #handleResize (slotId, entries) {
      const state = this.#slots.get(slotId)
      if (!state) return
      const entry = entries && entries[0] ? entries[0] : null
      const measured = entry ? entry.contentRect?.height : null
      const height = Number.isFinite(measured) && measured >= 0 ? measured : this.#measure(state.node)
      if (!Number.isFinite(height) || height <= 0) return

      if (!Number.isFinite(state.baseline) || height > state.baseline) {
        state.baseline = height
        state.lastHeight = height
        return
      }

      state.lastHeight = height
      if (!Number.isFinite(state.baseline) || state.baseline <= 0) return
      if (state.baseline < 32) return

      const ratio = height / state.baseline
      if (ratio >= this.#collapseRatio) return

      const now = Date.now()
      if (state.lastCorrectionAt && now - state.lastCorrectionAt < this.#cooldownMs) return
      state.lastCorrectionAt = now

      this.#emitMetric('sentinel:correction', {
        slotId,
        height,
        baseline: state.baseline,
        ratio,
        timestamp: new Date().toISOString()
      })

      try {
        this.#controller?.requestLayout?.(slotId, {
          reason: 'sentinel:resize',
          height,
          baseline: state.baseline,
          ratio
        })
        this.#controller?.syncSlotFlex?.(slotId)
      } catch (error) {
        this.#emitDebug('sentinel:correction-error', { slotId, error: error?.message || error })
      }
    }

    #resolveNode (slot) {
      if (!slot) return null
      return slot.panelBody || slot.container || slot.panel || slot.root || null
    }

    #measure (node) {
      if (!node) return NaN
      try {
        const rect = node.getBoundingClientRect?.()
        if (rect && Number.isFinite(rect.height)) return rect.height
      } catch (_) {}
      try {
        if (Number.isFinite(node.offsetHeight)) return node.offsetHeight
      } catch (_) {}
      return NaN
    }

    #disconnect (slotId) {
      const state = this.#slots.get(slotId)
      if (!state) return
      try { state.observer.disconnect() } catch (_) {}
      this.#slots.delete(slotId)
    }

    #disconnectAll () {
      for (const slotId of this.#slots.keys()) {
        this.#disconnect(slotId)
      }
      this.#slots.clear()
    }

    #emitMetric (eventType, payload) {
      try {
        const storeTarget = this.#root || root
        if (!storeTarget) return
        if (!storeTarget.__ExplorerSlotMetrics) {
          storeTarget.__ExplorerSlotMetrics = { events: [] }
        }
        const events = storeTarget.__ExplorerSlotMetrics.events
        events.push(Object.assign({
          eventType,
          timestamp: new Date().toISOString()
        }, payload || {}))
        if (events.length > 200) events.shift()
      } catch (_) {}
    }

    #emitDebug (topic, payload) {
      try {
        this.#root?.debug?.trace?.('ExplorerLayoutSentinel', topic, payload)
      } catch (_) {}
    }

    #warnNoObserver () {
      if (this.#warnedNoObserver) return
      this.#warnedNoObserver = true
      try {
        console.warn('[ExplorerLayoutSentinel] ResizeObserver unavailable; sentinel disabled')
      } catch (_) {}
    }

    #root
    #controller
    #slots
    #resizeObserverCtor
    #cooldownMs
    #collapseRatio
    #warnedNoObserver
    #afterLayout
  }

  const assignGlobal = (target) => {
    if (!target) return
    try {
      target.ExplorerLayoutController = ExplorerLayoutController
      target.__ExplorerLayoutControllerCtor = ExplorerLayoutController
    } catch (_) {}
    try {
      Object.defineProperty(target, 'ExplorerLayoutController', {
        configurable: true,
        writable: true,
        enumerable: false,
        value: ExplorerLayoutController
      })
    } catch (_) {}
  }

  assignGlobal(root)
  assignGlobal(root?.window)
  assignGlobal(root?.globalThis)
  try { assignGlobal(root?.top) } catch (_) {}
  try { assignGlobal(root?.parent) } catch (_) {}

  const injectVarBinding = () => {
    if (!doc || !doc.createElement) return
    const script = doc.createElement('script')
    script.type = 'text/javascript'
    script.text = `
      (function bindExplorerLayoutController(){
        if (typeof window === 'undefined') return;
        var ctor = window.__ExplorerLayoutControllerCtor || window.ExplorerLayoutController;
        if (!ctor) return;
        window.ExplorerLayoutController = ctor;
        try { var ExplorerLayoutController = ctor } catch (_) {}
      })();
    `
    try {
      const parent = doc.head || doc.documentElement || doc.body
      if (!parent) return
      parent.appendChild(script)
      parent.removeChild(script)
    } catch (_) {}
  }

  injectVarBinding()
  if (root.explorerLayoutController instanceof ExplorerLayoutController) {
    try { root.explorerLayoutController.destroy() } catch (_) {}
  }
  root.explorerLayoutController = new ExplorerLayoutController(root)

  try {
    root.ExplorerLayoutSentinel = ExplorerLayoutSentinel
  } catch (_) {}

  if (!(root.explorerLayoutSentinel instanceof ExplorerLayoutSentinel)) {
    root.explorerLayoutSentinel = new ExplorerLayoutSentinel(root, root.explorerLayoutController)
  } else {
    root.explorerLayoutSentinel.attach(root.explorerLayoutController)
  }
  try { root.explorerLayoutController.registerSentinel(root.explorerLayoutSentinel) } catch (_) {}
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this))
