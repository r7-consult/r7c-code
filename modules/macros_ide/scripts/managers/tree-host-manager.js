(function(root) {
  /**
   * ADR References:
   * - ADR-020-macro-tree-explorer
   * - ADR-040-explorer-scrollbar-visibility
   * - ADR-048-explorer-scroll-infrastructure
   * - ADR-044-activity-pane-chrome-separation
   */
  const ensureMetricsBuffer = (() => {
    if (typeof root.ensureExplorerMetricsBuffer === 'function') {
      return root.ensureExplorerMetricsBuffer;
    }
    return (target) => {
      if (!target) return;
      try {
        if (!target.__ExplorerSlotMetrics || typeof target.__ExplorerSlotMetrics !== 'object') {
          target.__ExplorerSlotMetrics = { events: [] };
        } else if (!Array.isArray(target.__ExplorerSlotMetrics.events)) {
          target.__ExplorerSlotMetrics.events = [];
        }
      } catch (_) {}
    };
  })();

  ensureMetricsBuffer(root);
  ensureMetricsBuffer(root?.window);

  function logWithTimestamp(...args) {
    // TASK-118: Disabled to prevent log spam
    // Only log if window.DEBUG_TREEHOSTMANAGER flag is set
    if (typeof window !== 'undefined' && window.DEBUG_TREEHOSTMANAGER) {
      try {
        const ts = new Date().toISOString();
        console.log(ts, ...args);
      } catch (_) {
        console.log(...args);
      }
    }
  }

  const explorerSlotStore = (() => {
    const target = typeof root !== 'undefined' ? root : globalThis;
    if (!target.__ExplorerSharedSlots) {
      target.__ExplorerSharedSlots = new Map();
    }
    return target.__ExplorerSharedSlots;
  })();

  function ensureExplorerSlotEntry(id, domRefs, meta = {}) {
    if (!id || !domRefs) return null;
    const entry = {
      id,
      domRefs,
      meta,
      registeredAt: new Date().toISOString()
    };
    explorerSlotStore.set(id, entry);
    return entry;
  }

  function resolveExplorerSlot(id) {
    return explorerSlotStore.get(id) || null;
  }

  function deleteExplorerSlot(id, domRefs) {
    if (!explorerSlotStore.has(id)) return null;
    const current = explorerSlotStore.get(id);
    if (domRefs && current?.domRefs && current.domRefs !== domRefs) {
      return current;
    }
    explorerSlotStore.delete(id);
    return current || null;
  }

  function resolveLayoutController() {
    const controller = root && root.explorerLayoutController;
    if (controller && typeof controller.registerSlot === 'function') {
      return controller;
    }
    return null;
  }

  function hideLegacyMacrosTreeNode() {
    if (typeof document === 'undefined') return;
    let legacyNode = document.querySelector('[data-legacy-macros-root="true"]');
    if (!legacyNode) {
      const candidate = document.getElementById('macros-tree-node');
      if (candidate) {
        candidate.setAttribute('data-legacy-macros-root', 'true');
        legacyNode = candidate;
      }
    }
    if (!legacyNode) return;

    if (!legacyNode.hasAttribute('data-legacy-original-id')) {
      legacyNode.setAttribute('data-legacy-original-id', legacyNode.id || '');
    }
    legacyNode.id = legacyNode.getAttribute('data-legacy-replacement-id') || 'macros-tree-node__legacy';
    legacyNode.setAttribute('data-legacy-replacement-id', legacyNode.id);

    if (!legacyNode.hasAttribute('data-legacy-display')) {
      legacyNode.setAttribute('data-legacy-display', legacyNode.style.display || '');
    }
    legacyNode.setAttribute('data-legacy-hidden', 'true');
    legacyNode.style.display = 'none';

    const legacyContainer = legacyNode.querySelector('[data-tree-slot-container="macros"]') || legacyNode.querySelector('.tree-node-children');
    if (legacyContainer) {
      if (!legacyContainer.hasAttribute('data-legacy-original-id')) {
        legacyContainer.setAttribute('data-legacy-original-id', legacyContainer.id || '');
      }
      legacyContainer.setAttribute('data-legacy-replacement-id', 'macros-children__legacy');
      legacyContainer.id = 'macros-children__legacy';
    }
  }

  function showLegacyMacrosTreeNode() {
    if (typeof document === 'undefined') return;
    const legacyNode = document.querySelector('#macros-tree-node__legacy[data-legacy-macros-root="true"][data-legacy-original-id][data-legacy-replacement-id]');
    if (!legacyNode) return;

    const originalId = legacyNode.getAttribute('data-legacy-original-id');
    legacyNode.id = originalId || 'macros-tree-node';
    const previousDisplay = legacyNode.getAttribute('data-legacy-display');
    legacyNode.style.display = typeof previousDisplay === 'string' ? previousDisplay : '';
    legacyNode.removeAttribute('data-legacy-hidden');
    legacyNode.removeAttribute('data-legacy-display');
    legacyNode.removeAttribute('data-legacy-replacement-id');
    legacyNode.removeAttribute('data-legacy-original-id');
    legacyNode.removeAttribute('data-legacy-macros-root');

    const legacyContainer = legacyNode.querySelector('[data-legacy-original-id]');
    if (legacyContainer) {
      const containerOriginalId = legacyContainer.getAttribute('data-legacy-original-id');
      legacyContainer.id = containerOriginalId || 'macros-children';
      legacyContainer.removeAttribute('data-legacy-original-id');
      legacyContainer.removeAttribute('data-legacy-replacement-id');
    }
  }

  function applyLegacySlotVisibility(slotId, visible) {
    if (typeof document === 'undefined') return;
    if (slotId === 'logs') {
      const nodes = document.querySelectorAll('#logs-tree-node, #logs-tree-node__legacy, [data-tree-slot="logs"]');
      const bridgeNodes = document.querySelectorAll('[data-legacy-bridge="logs"]');
      const detail = [];

	      const setVisible = (node, shouldShow) => {
	        if (!node) return
	        if (shouldShow) {
	          node.style.removeProperty('display')
          node.style.removeProperty('visibility')
          try { node.hidden = false } catch (_) {}
        } else {
          node.style.display = 'none'
          node.style.visibility = 'hidden'
          try { node.hidden = true } catch (_) {}
	        }
	      }

	      const pushNodeDetail = (node, attributeName, extra) => {
	        if (!node) return
	        setVisible(node, visible)
	        let computedDisplay = null
	        try { computedDisplay = window.getComputedStyle?.(node)?.display || null } catch (_) {}
	        detail.push({
	          id: node.id || node.getAttribute(attributeName) || node.tagName,
	          inline: node.style.display || '',
	          computed: computedDisplay,
	          ...(extra || {})
	        })
	      }

	      nodes.forEach((node) => {
	        if (!node) return;
	        pushNodeDetail(node, 'data-tree-slot')
	        if (visible) {
	          node.dataset.active = 'true';
	        } else {
	          delete node.dataset.active;
	        }
	      });
	      bridgeNodes.forEach((node) => {
	        if (!node) return;
	        pushNodeDetail(node, 'data-legacy-bridge', { bridge: true })
	      });
      const children = document.getElementById('logs-children');
      if (children) children.style.display = visible ? '' : 'none';
      const sidebarOutput = document.getElementById('sidebar-logs-output');
      if (sidebarOutput) sidebarOutput.style.display = visible ? '' : 'none';
      logWithTimestamp('[TreeHostManager] legacy slot visibility', {
        slotId,
        visible,
        nodeCount: nodes.length,
        bridgeCount: bridgeNodes.length,
        nodes: detail
      });
    }
  }

  function notifyTreeHostManager(slotId) {
    try {
      root?.treeHostManager?.handleExplorerSlotChange?.(slotId);
    } catch (error) {
      console.warn('[ExplorerSlotRegistry] notify treeHostManager failed', error);
    }
  }

  function registerExplorerSlot(id, domRefs, meta = {}) {
    const entry = ensureExplorerSlotEntry(id, domRefs, meta);
    logWithTimestamp('[ExplorerSlotRegistry] register', { id, hasDomRefs: !!domRefs });
    if (id === 'macros') {
      hideLegacyMacrosTreeNode();
    }
    try {
      root.explorerScrollManager?.registerSlot?.(id, domRefs, { selector: meta?.containerSelector || null });
    } catch (_) {}
    notifyTreeHostManager(id);
    const controller = resolveLayoutController();
    if (controller) {
      try {
        controller.registerSlot({
          id,
          viewId: meta?.viewId || id,
          panel: domRefs?.panel || null,
          panelBody: domRefs?.panelBody || null,
          root: domRefs?.root || null,
          container: domRefs?.container || null,
          visible: true,
          flex: meta?.flex || '1 1 0',
          layoutProfile: meta?.layoutProfile || 'tree-view',
          meta: Object.assign({}, meta, { layoutProfile: meta?.layoutProfile || 'tree-view' })
        });
        controller.requestLayout(id, {
          reason: 'registry:register',
          meta,
          domRefs: {
            hasPanel: !!domRefs?.panel,
            hasContainer: !!domRefs?.container
          }
        });
      } catch (error) {
        console.warn('[ExplorerSlotRegistry] layout register failed', id, error?.message || error);
      }
    }
    return entry;
  }

  function unregisterExplorerSlot(id, domRefs) {
    const entry = deleteExplorerSlot(id, domRefs);
    logWithTimestamp('[ExplorerSlotRegistry] unregister', { id, hadEntry: !!entry });
    if (id === 'macros') {
      showLegacyMacrosTreeNode();
    }
    try {
      root.explorerScrollManager?.unregisterSlot?.(id);
    } catch (_) {}
    notifyTreeHostManager(id);
    const controller = resolveLayoutController();
    if (controller) {
      try { controller.unregisterSlot(id); } catch (error) {
        console.warn('[ExplorerSlotRegistry] layout unregister failed', id, error?.message || error);
      }
    }
    return entry;
  }

  if (typeof root.registerExplorerSlot !== 'function') {
    root.registerExplorerSlot = registerExplorerSlot;
  }
  if (typeof root.unregisterExplorerSlot !== 'function') {
    root.unregisterExplorerSlot = unregisterExplorerSlot;
  }
  if (typeof root.resolveExplorerSlot !== 'function') {
    root.resolveExplorerSlot = resolveExplorerSlot;
  }

  const resolveRegistry = (root && root.resolveSharedTreeRegistry) ? root.resolveSharedTreeRegistry : null;

  class TreeHostManager {
    constructor(options = {}) {
      this.#registry = options.registry || (resolveRegistry ? resolveRegistry() : (root && root.treeRegistry));
      this.#explicitSlots = Array.isArray(options.slots) ? options.slots : null;
      this.#mounted = new Map();
      this.#hostContext = null;
      this.#activeView = null;
      this.#loggedDelegations = new Set();
      this.#missingSlots = new Set();
      this.#slotVisibility = new Map();
      this.#slotContainer = null;
      this.#slotListeners = new Map();

      this.#bootstrapSlotContainer(options);
    }

    handleExplorerSlotChange(slotId) {
      if (!slotId) return;
      if (slotId === 'macros') {
        const activeSlot = resolveExplorerSlot('macros');
        logWithTimestamp('[TreeHostManager] handleExplorerSlotChange', {
          slotId,
          hasSharedSlot: !!activeSlot
        });
        if (!activeSlot) {
          showLegacyMacrosTreeNode();
        }
      }
    }

    /**
     * Initializes the tree host by mounting registered slot contracts.
     * @param {Object} context
     */
    async initialize(context = {}) {
      if (this.#initialized) return;
      const hostContext = this.#buildContext(context);
      this.#hostContext = hostContext;

      const slots = this.#explicitSlots || this.#discoverSlots();
      this.#slots = slots.map((slot) => this.#enrichSlot(slot)).filter(Boolean);
      this.#primeSlotContainer(this.#slots);

      for (const slot of this.#slots) {
        this.#mountSlot(slot, hostContext);
      }

      this.#initialized = true;
    }

    /**
     * Updates the specified slot contract.
     * @param {string} slotId
     * @param {Object} payload
     */
    updateSlot(slotId, payload) {
      if (!slotId) return false;
      let entry = this.#mounted.get(slotId);
      const fallbackContext = payload || entry?.context || this.#hostContext || this.#buildContext();

      if (!entry) {
        const hasDescriptor = !!(this.#registry && typeof this.#registry.getDescriptor === 'function' && this.#registry.getDescriptor(slotId));
        if (this.#missingSlots.has(slotId) && !hasDescriptor) {
          return false;
        }
        if (this.#missingSlots.has(slotId) && hasDescriptor) {
          this.#missingSlots.delete(slotId);
        }

        let slot = (this.#slots || []).find((s) => s.id === slotId);
        if (!slot) {
          // Descriptor scripts can be loaded after the TreeHostManager is initialised
          // (ModuleRegistry lazy-loading). Attempt a one-time rediscovery/enrichment.
          const discovered = (this.#explicitSlots || this.#discoverSlots()).find((s) => s.id === slotId) || null;
          const enriched = discovered ? this.#enrichSlot(discovered) : null;
          if (enriched) {
            slot = enriched;
            this.#slots = Array.isArray(this.#slots) ? [...this.#slots, slot] : [slot];
            this.#primeSlotContainer([slot]);
          }
        }
        if (!slot) {
          this.#missingSlots.add(slotId);
          try {
          logWithTimestamp('[TreeHostManager] Slot descriptor missing', slotId);
          } catch (_) {}
          return false;
        }

        this.#missingSlots.add(slotId);
        try {
          window.debug?.info?.('TreeHostManager', `updateSlot() remounting missing slot "${slotId}"`, {
            hasPayloadPluginState: !!(fallbackContext && fallbackContext.pluginState)
          });
        } catch (_) {}

        this.#mountSlot(slot, fallbackContext);
        entry = this.#mounted.get(slotId);
        if (!entry) {
          try {
            window.debug?.warn?.('TreeHostManager', `Slot "${slotId}" still missing after remount attempt (no factory?)`);
          } catch (_) {}
          return false;
        }
        this.#missingSlots.delete(slotId);
      }

      if (entry && entry.contract && typeof entry.contract.update === 'function') {
        try {
          entry.contract.update(fallbackContext);
        } catch (error) {
          console.error('[TreeHostManager] Slot update failed', slotId, error);
        }
        entry.context = fallbackContext || entry.context;
        this.#registry?.evaluatePresence?.(slotId, entry.context);
        this.#evaluateVisibility(slotId, entry.context);
        this.#updateSlotContainerMetadata(slotId, {
          presence: entry.presence,
          reason: 'contract.update'
        });
        this.#updateSlotContainerData(slotId, {
          domRefs: entry.domRefs,
          context: entry.context,
          presence: entry.presence
        });
        this.#syncScrollManager(slotId, entry.domRefs);
        return true;
      }

      if (this.#registry && typeof this.#registry.update === 'function') {
        if (!this.#loggedDelegations.has(slotId)) {
          this.#loggedDelegations.add(slotId);
        }
        this.#registry.update(slotId, fallbackContext);
        const refreshed = this.#mounted.get(slotId);
        if (refreshed) refreshed.context = fallbackContext || refreshed.context;
        this.#evaluateVisibility(slotId, fallbackContext);
        if (refreshed) {
          this.#updateSlotContainerMetadata(slotId, {
            presence: refreshed.presence,
            reason: 'registry.update'
          });
          this.#updateSlotContainerData(slotId, {
            domRefs: refreshed.domRefs,
            context: refreshed.context,
            presence: refreshed.presence
          });
          this.#syncScrollManager(slotId, refreshed.domRefs);
        }
        return true;
      }

      return false;
    }

    /**
     * Disposes mounted contracts and clears references.
     */
    dispose() {
      for (const [slotId, entry] of this.#mounted.entries()) {
        if (entry.contract && typeof entry.contract.unmount === 'function') {
          try {
            entry.contract.unmount();
          } catch (error) {
            console.error('[TreeHostManager] Slot unmount failed', slotId, error);
          }
        }
        this.#teardownScrollManager(slotId);
        try {
          this.#slotContainer?.flushSlot?.(slotId);
        } catch (_) {}
      }
      this.#mounted.clear();
      this.#initialized = false;
      this.#hostContext = null;
      this.#slotVisibility.clear();
    }

    #mountSlot(slot, context) {
      if (!this.#registry || typeof this.#registry.mount !== 'function') {
        console.warn('[TreeHostManager] TreeRegistry not available, skipping slot mount:', slot.id);
        return;
      }

      const domRefs = this.#resolveDomRefs(slot);
      if (!domRefs.container) {
        console.warn('[TreeHostManager] Container not found for slot:', slot.id);
        return;
      }

      const contract = this.#registry.mount(slot.id, domRefs, { ...context, slot });
      if (contract) {
        const presence = this.#registry?.evaluatePresence?.(slot.id, context) || this.#registry?.getPresence?.(slot.id) || { hasContent: false };
        this.#mounted.set(slot.id, { contract, domRefs, slot, presence, context });
        this.#missingSlots.delete(slot.id);
        try {
          window.debug?.info?.('TreeHostManager', `Mounted slot "${slot.id}"`, {
            hasPluginState: !!context?.pluginState,
            presence: presence?.hasContent
          });
        } catch (_) {}
        this.#syncScrollManager(slot.id, domRefs);
        this.#evaluateVisibility(slot.id, context);
        this.#updateSlotContainerMetadata(slot.id, {
          presence,
          reason: 'mount'
        });
        this.#updateSlotContainerData(slot.id, {
          domRefs,
          context,
          presence
        });
      }
    }

    #discoverSlots() {
      const nodes = document.querySelectorAll('[data-tree-slot]');
      return Array.from(nodes).map((node, index) => {
        const slotId = node.getAttribute('data-tree-slot');
        const container = node.querySelector(`[data-tree-slot-container="${slotId}"]`) || node.querySelector('[data-tree-slot-container]') || node.querySelector('.tree-node-children');
        const header = node.querySelector('.tree-node-header');
        const count = node.querySelector(`[data-tree-slot-count="${slotId}"]`) || node.querySelector('[data-tree-slot-count]') || node.querySelector('.tree-node-count');
        return {
          id: slotId || `slot-${index}`,
          rootNode: node,
          containerNode: container,
          headerNode: header,
          countNode: count,
          priority: Number(node.getAttribute('data-tree-slot-priority')) || 100 - index
        };
      }).sort((a, b) => (b.priority || 0) - (a.priority || 0));
    }

    #resolveDomRefs(slot) {
      const rootNode = slot.rootNode || (slot.rootSelector ? document.querySelector(slot.rootSelector) : null);
      const containerNode = slot.containerNode || (slot.containerSelector ? document.querySelector(slot.containerSelector) : null) || (rootNode ? (rootNode.querySelector(`[data-tree-slot-container="${slot.id}"]`) || rootNode.querySelector('[data-tree-slot-container]') || rootNode.querySelector('.tree-node-children')) : null);
      const headerNode = slot.headerNode || (slot.headerSelector ? document.querySelector(slot.headerSelector) : null) || (rootNode ? rootNode.querySelector('.tree-node-header') : null);
      const countNode = slot.countNode || (slot.countSelector ? document.querySelector(slot.countSelector) : null) || (rootNode ? (rootNode.querySelector(`[data-tree-slot-count="${slot.id}"]`) || rootNode.querySelector('[data-tree-slot-count]') || rootNode.querySelector('.tree-node-count')) : null);
      const panelNode = rootNode ? rootNode.closest('.explorer-view-panel[data-view-id]') : null;
      const panelBody = panelNode ? panelNode.querySelector('.explorer-view-panel-body') : null;
      return {
        root: rootNode || (containerNode ? containerNode.closest('.tree-node') : null),
        container: containerNode,
        header: headerNode || (rootNode ? rootNode.querySelector('.tree-node-header') : null),
        count: countNode || (rootNode ? rootNode.querySelector('.tree-node-count') : null),
        panel: panelNode,
        panelBody
      };
    }

    #buildContext(context = {}) {
      const eventBus = (root && root.__OnlyOfficeSharedEventBus) || (root && root.eventBus) || null;
      return {
        pluginState: context.pluginState || (root && root.pluginState) || null,
        eventBus,
        registry: this.#registry
      };
    }

    #enrichSlot(slot) {
      const descriptor = this.#registry?.getDescriptor?.(slot.id) || null;
      if (!descriptor) {
        try { this.#missingSlots.add(slot.id); } catch (_) {}
        logWithTimestamp('[TreeHostManager] Slot descriptor not registered (yet)', slot.id);
        return null;
      }
      try { this.#missingSlots.delete(slot.id); } catch (_) {}
      return { ...slot, descriptor };
    }

    #evaluateVisibility(slotId, context) {
      const entry = this.#mounted.get(slotId);
      const slot = this.#slots.find((s) => s.id === slotId);
      if (!entry || !slot) return;
      if (!slot.descriptor) return;

      const descriptor = slot.descriptor;
      const presence = this.#registry?.getPresence?.(slotId) || { hasContent: false };
      entry.presence = presence;

      entry.context = context || entry.context || {};

      const resolvedView = this.#activeView || 'macros';
      const requiresData = !!descriptor.requiresData;
      const viewIds = Array.isArray(descriptor.activateOnView) ? descriptor.activateOnView : [];
      const hasViewConstraint = viewIds.length > 0;
      let shouldShow;

      if (hasViewConstraint) {
        shouldShow = viewIds.includes(resolvedView);
        if (shouldShow && requiresData) shouldShow = !!presence.hasContent;
      } else if (requiresData) {
        shouldShow = !!presence.hasContent;
      } else {
        shouldShow = true;
      }

      const previousVisibility = this.#slotVisibility.get(slotId);
      if (previousVisibility === shouldShow) {
        return;
      }
      this.#slotVisibility.set(slotId, shouldShow);

      logWithTimestamp('[TreeHostManager] evaluateVisibility', { slotId, activeView: resolvedView, requiresData, hasViewConstraint, viewIds, presence, shouldShow });

      const controller = resolveLayoutController();
      const menuContent = typeof document !== 'undefined' ? document.getElementById('menu_content') : null;
      const usingPanels = !!menuContent && menuContent.dataset.layout === 'panels';

      if (controller) {
        try {
          const payload = {
            reason: 'tree-host:evaluateVisibility',
            activeView: resolvedView,
            requiresData,
            presence
          };
          if (shouldShow) {
            controller.showSlot(slotId, payload);
          } else {
            controller.hideSlot(slotId, payload);
          }
          controller.requestLayout(slotId, Object.assign({ reason: 'tree-host:evaluateVisibility' }, payload, { visible: shouldShow }));
        } catch (error) {
          console.warn('[TreeHostManager] Layout controller visibility error', slotId, error?.message || error);
        }
      }

      const panelNode = entry.domRefs?.panel;
      if (!controller || !usingPanels) {
        if (panelNode) {
          if (shouldShow) {
            panelNode.style.display = '';
            panelNode.dataset.active = 'true';
            try { panelNode.removeAttribute('aria-hidden'); } catch (_) {}
          } else {
            panelNode.style.display = 'none';
            delete panelNode.dataset.active;
            try { panelNode.setAttribute('aria-hidden', 'true'); } catch (_) {}
          }
        }
      }

      if (entry.domRefs?.root) {
        if (shouldShow) {
          logWithTimestamp('[TreeHostManager] show slot', slotId, { viaController: !!controller });
          if (!controller || !usingPanels) {
            const displayValue = descriptor && descriptor.type === 'module' ? 'block' : 'flex';
            if (!panelNode) {
              entry.domRefs.root.style.display = displayValue;
              entry.domRefs.root.style.flex = '1 1 auto';
              entry.domRefs.root.style.minHeight = '0';
            }
          }
          entry.domRefs.root.dataset.active = 'true';
        } else {
          logWithTimestamp('[TreeHostManager] hide slot', slotId, { viaController: !!controller });
          if (!controller || !usingPanels) {
            if (!panelNode) {
              entry.domRefs.root.style.display = 'none';
            }
          }
          delete entry.domRefs.root.dataset.active;
        }
      }

      if (!controller || !usingPanels) {
        applyLegacySlotVisibility(slotId, shouldShow);
      }
      this.#updateSlotContainerMetadata(slotId, {
        presence,
        visibility: shouldShow,
        activeView: resolvedView,
        reason: 'evaluateVisibility'
      });
    }

    setActiveView(viewId) {
      logWithTimestamp('[TreeHostManager] setActiveView', { viewId });
      // Map view to canonical slot ID (e.g., 'work-macros' → 'macros')
      const mappedView = this.#mapViewToSlot(viewId);
      this.#activeView = mappedView || viewId || null;
      // Pass mapped view to panel state sync so layout controller recognizes it
      this.#syncPanelActiveState(mappedView || viewId);
      for (const slot of this.#slots) {
        this.#evaluateVisibility(slot.id);
      }
      const activeSlotId = mappedView;
      if (activeSlotId && this.#slotContainer) {
        this.#slotContainer.activateSlot(activeSlotId);
        this.#updateSlotContainerMetadata(activeSlotId, { reason: 'setActiveView' });
      }
    }

    getActiveView() {
      return this.#activeView || null;
    }
    getSlotData(slotId) {
      return this.#slotContainer?.getSlotData(slotId) ?? null;
    }

    getSlotMetadata(slotId) {
      return this.#slotContainer?.getSlotMetadata(slotId) ?? {};
    }

    listRegisteredSlots() {
      if (this.#slotContainer?.getSlotIds) return this.#slotContainer.getSlotIds();
      return (this.#slots || []).map((slot) => slot.id);
    }

    updateSlotMetadata(slotId, updates = {}) {
      if (!this.#slotContainer || !slotId || !updates) return false;
      this.#updateSlotContainerMetadata(slotId, Object.assign({ reason: 'manual-update' }, updates));
      return true;
    }

    setSlotDisabled(slotId, payload = {}) {
      if (!this.#slotContainer || !slotId) return false;
      if (typeof this.#slotContainer.hasSlot === 'function' && !this.#slotContainer.hasSlot(slotId)) {
        return false;
      }
      const detail = typeof payload === 'object' && payload !== null ? payload : {};
      const hasExplicitDisabled = Object.prototype.hasOwnProperty.call(detail, 'disabled');
      const disabled = payload === false
        ? false
        : hasExplicitDisabled
          ? !!detail.disabled
          : payload !== false;
      const reason = disabled ? (detail.reason || 'Slot disabled') : null;
      const flag = disabled ? (detail.flag || null) : null;
      const since = disabled ? (detail.since || null) : null;

      this.#updateSlotContainerMetadata(slotId, {
        disabled,
        disabledReason: reason,
        disabledFlag: flag,
        disabledSince: since || (disabled ? new Date().toISOString() : null),
        reason: 'disabled-state'
      });
      this.#applySlotDisabledState(slotId, disabled, { reason, flag });
      return true;
    }

    #bootstrapSlotContainer(options) {
      if (options.slotContainer) {
        this.#slotContainer = options.slotContainer;
        return;
      }
      const SlotCtor = options.slotContainerCtor || root?.TreeSlotContainer;
      if (typeof SlotCtor === 'function') {
        this.#slotContainer = new SlotCtor();
        logWithTimestamp('[TreeHostManager] TreeSlotContainer initialized');
      } else {
        this.#slotContainer = null;
        logWithTimestamp('[TreeHostManager] TreeSlotContainer unavailable');
      }
    }

    #primeSlotContainer(slots) {
      if (!this.#slotContainer || !Array.isArray(slots)) return;
      slots.forEach((slot) => {
        if (!slot?.id || this.#slotContainer.hasSlot(slot.id)) return;
        this.#slotContainer.initializeSlot(slot.id, {
          metadata: {
            descriptorId: slot.descriptor?.id || null,
            title: slot.descriptor?.title || null,
            viewIds: slot.descriptor?.activateOnView || []
          }
        });
        this.#attachSlotListeners(slot.id);
      });
    }

    #updateSlotContainerData(slotId, payload) {
      if (!this.#slotContainer || !slotId) return;
      this.#slotContainer.setSlotData(slotId, Object.assign({
        updatedAt: new Date().toISOString()
      }, payload || {}));
      this.#slotContainer.activateSlot(slotId);
    }

    #updateSlotContainerMetadata(slotId, meta = {}) {
      if (!this.#slotContainer || !slotId) return;
      this.#slotContainer.updateSlotMetadata(slotId, Object.assign({
        updatedAt: new Date().toISOString()
      }, meta));
    }

    #syncScrollManager(slotId, domRefs) {
      if (typeof window === 'undefined' || !slotId) return;
      const manager = window.explorerScrollManager;
      if (!manager) return;
      const selector = this.#resolveSlotSelector(slotId);
      const payload = domRefs || this.#mounted.get(slotId)?.domRefs || {};
      try {
        if (typeof manager.updateSlot === 'function') {
          manager.updateSlot(slotId, payload, { selector });
        } else if (typeof manager.registerSlot === 'function') {
          manager.registerSlot(slotId, payload, { selector });
        }
      } catch (error) {
        console.warn('[TreeHostManager] Failed to sync scroll manager', slotId, error?.message || error);
      }
    }

    #teardownScrollManager(slotId) {
      if (typeof window === 'undefined' || !slotId) return;
      const manager = window.explorerScrollManager;
      if (!manager || typeof manager.unregisterSlot !== 'function') return;
      try {
        manager.unregisterSlot(slotId);
      } catch (error) {
        console.warn('[TreeHostManager] Failed to teardown scroll manager slot', slotId, error?.message || error);
      }
    }

    #resolveSlotSelector(slotId) {
      const slot = (this.#slots || []).find((entry) => entry && entry.id === slotId);
      if (!slot) return `[data-tree-slot-container="${slotId}"]`;
      if (slot.containerSelector) return slot.containerSelector;
      if (slot.rootSelector) {
        return `${slot.rootSelector} [data-tree-slot-container="${slotId}"]`;
      }
      return `[data-tree-slot-container="${slotId}"]`;
    }

    #applySlotDisabledState(slotId, disabled, detail = {}) {
      const entry = this.#mounted.get(slotId);
      if (!entry?.domRefs) return;
      const targets = [entry.domRefs.root, entry.domRefs.container, entry.domRefs.header];
      targets.forEach((node) => {
        if (!node || !node.dataset) return;
        if (disabled) {
          node.dataset.disabled = 'true';
          if (detail.flag) node.dataset.disabledFlag = detail.flag;
          if (detail.reason) node.dataset.disabledReason = detail.reason;
          try { node.setAttribute('aria-disabled', 'true'); } catch (_) {}
        } else {
          delete node.dataset.disabled;
          delete node.dataset.disabledFlag;
          delete node.dataset.disabledReason;
          try { node.removeAttribute('aria-disabled'); } catch (_) {}
        }
      });

      if (entry.domRefs.count) {
        if (disabled) {
          entry.domRefs.count.dataset.disabled = 'true';
          try { entry.domRefs.count.setAttribute('aria-disabled', 'true'); } catch (_) {}
        } else {
          delete entry.domRefs.count.dataset.disabled;
          try { entry.domRefs.count.removeAttribute('aria-disabled'); } catch (_) {}
        }
      }
    }

    #attachSlotListeners(slotId) {
      if (!this.#slotContainer?.addListener || this.#slotListeners.get(slotId)) return;
      const disposers = [];
      const pushListener = (type) => {
        const dispose = this.#slotContainer.addListener(slotId, type, (slot) => {
          this.#logSlotSnapshot(slotId, type, slot);
        });
        disposers.push(dispose);
      };
      ['metadata', 'data', 'active', 'reset'].forEach(pushListener);
      this.#slotListeners.set(slotId, disposers);
    }

    #logSlotSnapshot(slotId, eventType, slot) {
      try {
        const storeTarget = root || window;
        if (!storeTarget.__ExplorerSlotMetrics) {
          storeTarget.__ExplorerSlotMetrics = { events: [] };
        }
        const payload = {
          slotId,
          eventType,
          timestamp: new Date().toISOString(),
          metadata: slot?.metadata || {},
          active: !!slot?.active
        };
        const events = storeTarget.__ExplorerSlotMetrics.events;
        events.push(payload);
        if (events.length > 100) events.shift();
        // TASK-118: DISABLED - Creates infinite loop with logs view
        // window.debug?.trace?.('TreeHostManager', 'Slot snapshot', payload);
      } catch (_) {}
    }

    #mapViewToSlot(viewId) {
      if (!viewId) return null;
      const mapping = {
        macros: 'macros',
        'work-macros': 'macros',  // Work Macros view shares macros slot
        examples: 'examples',
        'external-scripts': 'external-scripts',
        logs: 'logs'
      };
      return mapping[viewId] || viewId;
    }

    #syncPanelActiveState(viewId) {
      const controller = resolveLayoutController();
      if (controller) {
        try { controller.activateView(viewId, { reason: 'tree-host:set-active-view' }); } catch (error) {
          console.warn('[TreeHostManager] Layout controller activate failed', viewId, error?.message || error);
        }
      }
      if (typeof document === 'undefined') return;
      const menuContent = document.getElementById('menu_content');
      if (!menuContent || menuContent.dataset.layout !== 'panels') return;
      if (controller) return;
      if (viewId) {
        menuContent.dataset.activeView = viewId;
      } else {
        delete menuContent.dataset.activeView;
      }
      const panels = menuContent.querySelectorAll('.explorer-view-panel[data-view-id]');
      panels.forEach((panel) => {
        if (!panel) return;
        const isActive = panel.dataset.viewId === viewId;
        if (isActive) {
          panel.dataset.active = 'true';
          try { panel.removeAttribute('aria-hidden'); } catch (_) {}
        } else {
          delete panel.dataset.active;
          try { panel.setAttribute('aria-hidden', 'true'); } catch (_) {}
        }
      });
    }

    #registry;
    #slots = [];
    #explicitSlots;
    #mounted;
    #initialized = false;
    #activeView;
    #hostContext;
    #loggedDelegations;
    #missingSlots;
    #slotVisibility;
    #slotContainer;
    #slotListeners;
  }

  if (typeof window !== 'undefined') {
    window.TreeHostManager = TreeHostManager;
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = TreeHostManager;
  } else {
    root.TreeHostManager = TreeHostManager;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
