(function(root) {
  /**
   * ADR References:
   * - ADR-020-macro-tree-explorer
   * - ADR-048-explorer-scroll-infrastructure
   */
  class TreeRegistry {
    constructor() {
      this.#slots = new Map();
    }

    /**
     * Registers a tree slot contract factory.
     * @param {string} slotId
     * @param {Function} factory - () => { mount(domRefs, context), update(payload), unmount() }
     * @returns {Function} disposer
     */
    register(slotId, factory) {
      if (typeof slotId === 'object' && slotId !== null) {
        const descriptor = slotId;
        slotId = descriptor.id;
        factory = descriptor.factory;
        if (!factory) {
          throw new Error('[TreeRegistry] descriptor.factory is required');
        }
        descriptor.priority = typeof descriptor.priority === 'number' ? descriptor.priority : 0;
        descriptor.requiresData = !!descriptor.requiresData;
        descriptor.activateOnView = Array.isArray(descriptor.activateOnView) ? descriptor.activateOnView : [];
        descriptor.getPresence = typeof descriptor.getPresence === 'function' ? descriptor.getPresence : (() => ({ hasContent: false }));
        this.#descriptors.set(slotId, descriptor);
      }
      if (!slotId) {
        throw new Error('[TreeRegistry] slotId is required');
      }
      if (typeof factory !== 'function') {
        throw new TypeError('[TreeRegistry] factory must be a function');
      }

      const existing = this.#slots.get(slotId);
      if (existing) {
        console.warn(`[TreeRegistry] Overwriting existing factory for slot "${slotId}"`);
      }

      this.#slots.set(slotId, { factory, contract: null, descriptor: this.#descriptors.get(slotId) || null });

      return () => {
        this.unregister(slotId);
      };
    }

    /**
     * Unregisters a slot and unmounts an active contract.
     * @param {string} slotId
     */
    unregister(slotId) {
      const entry = this.#slots.get(slotId);
      if (!entry) return;
      if (entry.contract && typeof entry.contract.unmount === 'function') {
        try {
          entry.contract.unmount();
        } catch (error) {
          console.error('[TreeRegistry] Contract unmount failed', slotId, error);
        }
      }
      this.#slots.delete(slotId);
      this.#descriptors.delete(slotId);
    }

    /**
     * Mounts a slot contract, creating it lazily if needed.
     * @param {string} slotId
     * @param {Object} domRefs
     * @param {Object} context
     * @returns {Object|null} contract reference
     */
    mount(slotId, domRefs, context) {
      const entry = this.#slots.get(slotId);
      if (!entry) {
        console.warn(`[TreeRegistry] No factory registered for slot "${slotId}"`);
        return null;
      }

      if (!entry.contract) {
        try {
          entry.contract = entry.factory({ slotId });
        } catch (error) {
          console.error('[TreeRegistry] Contract factory failed', slotId, error);
          entry.contract = null;
        }
      }

      if (!entry.contract || typeof entry.contract.mount !== 'function') {
        console.warn(`[TreeRegistry] Contract for slot "${slotId}" missing mount()`);
        return null;
      }

      try {
        entry.contract.mount(domRefs, context);
      } catch (error) {
        console.error('[TreeRegistry] Contract mount failed', slotId, error);
      }
      entry.descriptor && this.#updatePresence(slotId, context);

      return entry.contract;
    }

    /**
     * Dispatches update to a mounted contract.
     * @param {string} slotId
     * @param {Object} payload
     */
    update(slotId, payload) {
      const entry = this.#slots.get(slotId);
      if (!entry || !entry.contract || typeof entry.contract.update !== 'function') {
        return;
      }
      try {
        entry.contract.update(payload);
      } catch (error) {
        console.error('[TreeRegistry] Contract update failed', slotId, error);
      }
      this.#updatePresence(slotId, payload);
    }

    /**
     * Unmounts a mounted contract without removing registration.
     * @param {string} slotId
     */
    unmount(slotId) {
      const entry = this.#slots.get(slotId);
      if (!entry || !entry.contract) return;
      if (typeof entry.contract.unmount === 'function') {
        try {
          entry.contract.unmount();
        } catch (error) {
          console.error('[TreeRegistry] Contract unmount failed', slotId, error);
        }
      }
      entry.contract = null;
      entry.presence = { hasContent: false };
    }

    evaluatePresence(slotId, context) {
      this.#updatePresence(slotId, context);
      return this.getPresence(slotId);
    }

    getDescriptor(slotId) {
      return this.#descriptors.get(slotId) || null;
    }

    getPresence(slotId) {
      const entry = this.#slots.get(slotId);
      return entry?.presence || { hasContent: false };
    }

    #updatePresence(slotId, context) {
      const entry = this.#slots.get(slotId);
      if (!entry || !entry.descriptor || typeof entry.descriptor.getPresence !== 'function') {
        return;
      }
      try {
        entry.presence = entry.descriptor.getPresence(context) || { hasContent: false };
      } catch (error) {
        console.error('[TreeRegistry] getPresence failed', slotId, error);
        entry.presence = { hasContent: false };
      }
    }

    #slots;
    #descriptors = new Map();
  }

  function resolveSharedTreeRegistry() {
    const target = typeof root !== 'undefined' ? root : globalThis;
    if (!target.__OnlyOfficeTreeRegistry) {
      target.__OnlyOfficeTreeRegistry = new TreeRegistry();
    }
    return target.__OnlyOfficeTreeRegistry;
  }

  const sharedRegistry = resolveSharedTreeRegistry();

  if (typeof window !== 'undefined') {
    window.TreeRegistry = TreeRegistry;
    window.treeRegistry = sharedRegistry;
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      TreeRegistry,
      treeRegistry: sharedRegistry,
      resolveSharedTreeRegistry
    };
  } else {
    root.TreeRegistry = TreeRegistry;
    root.treeRegistry = sharedRegistry;
    root.resolveSharedTreeRegistry = resolveSharedTreeRegistry;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
