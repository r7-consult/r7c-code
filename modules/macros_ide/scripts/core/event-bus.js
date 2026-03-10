(function(root) {
  if (root && root.EventBus && root.__OnlyOfficeSharedEventBus) {
    if (typeof module !== 'undefined' && module.exports) {
      module.exports = root.EventBus;
      module.exports.EventBus = root.EventBus;
      module.exports.eventBus = root.__OnlyOfficeSharedEventBus;
    }
    return;
  }

  /**
   * ADR References:
   * - ADR-003-Plugin-Architecture-System
   * - ADR-026-plugin-architecture
   */

  class EventBus {
    constructor() {
      this.#topics = new Map();
      this.#subscriptions = new Map();
      this.#tokenSeq = 0;
      this.#trace = false;
      // TASK-129-FIX-ADDENDUM: Maps (topic → WeakMap(handler → token)) for .on()/.off() API
      // Use handler identity (not handler.toString()) to avoid collisions and reduce allocations.
      this.#handlerMap = new Map();
    }

    publish(topic, payload, options = {}) {
      const { debounceMs = 0 } = options;
      const record = this.#ensureTopic(topic);
      record.pending.push(payload);
      if (this.#trace) {
        console.debug('[EventBus] publish', topic, payload, { debounceMs });
      }

      if (debounceMs > 0) {
        if (record.debounceTimer) {
          clearTimeout(record.debounceTimer);
        }
        record.debounceTimer = setTimeout(() => {
          record.debounceTimer = null;
          this.#flushTopic(topic);
        }, debounceMs);
        return;
      }

      if (!record.flushing) {
        record.flushing = true;
        queueMicrotask(() => this.#flushTopic(topic));
      }
    }

    subscribe(topic, handler, options = {}) {
      const { priority = 0 } = options;
      const token = `sub_${++this.#tokenSeq}`;
      const entry = { token, handler, priority };
      const record = this.#ensureTopic(topic);
      record.subscribers.push(entry);
      record.subscribers.sort((a, b) => b.priority - a.priority);
      this.#subscriptions.set(token, { topic, entry });
      if (this.#trace) {
        console.debug('[EventBus] subscribe', topic, { token, priority });
      }
      return {
        token,
        unsubscribe: () => this.unsubscribe(token)
      };
    }

    unsubscribe(token) {
      const subscription = this.#subscriptions.get(token);
      if (!subscription) return;
      const { topic, entry } = subscription;
      const record = this.#topics.get(topic);
      if (record) {
        record.subscribers = record.subscribers.filter((sub) => sub !== entry);
        if (record.subscribers.length === 0) {
          if (record.debounceTimer) {
            try { clearTimeout(record.debounceTimer) } catch (_) {}
            record.debounceTimer = null;
          }
          if (record.pending.length === 0) {
            this.#topics.delete(topic);
          }
        }
      }
      this.#subscriptions.delete(token);
      const handlerMap = this.#handlerMap.get(topic);
      if (handlerMap) {
        try {
          const mapped = handlerMap.get(entry.handler);
          if (mapped === token) {
            handlerMap.delete(entry.handler);
          }
        } catch (_) {}
      }
      if (this.#trace) {
        console.debug('[EventBus] unsubscribe', topic, { token });
      }
    }

    /**
     * jQuery/Node.js-style event subscription (alias for subscribe)
     * @param {string} topic - Event topic
     * @param {Function} handler - Event handler function
     * @param {Object} [options] - Subscription options
     * @returns {EventBus} - Returns this for chaining
     */
    on(topic, handler, options) {
      let handlerMap = this.#handlerMap.get(topic);
      if (!handlerMap) {
        handlerMap = new WeakMap();
        this.#handlerMap.set(topic, handlerMap);
      }

      // Idempotent: avoid duplicate registrations for the same handler+topic
      const existing = handlerMap.get(handler);
      if (existing) {
        return this;
      }

      const subscription = this.subscribe(topic, handler, options);
      handlerMap.set(handler, subscription.token);
      if (this.#trace) {
        console.debug('[EventBus] on (alias)', topic, { token: subscription.token });
      }
      return this; // Allow chaining
    }

    /**
     * jQuery/Node.js-style event unsubscription
     * @param {string} topic - Event topic
     * @param {Function} handler - Event handler function
     * @returns {EventBus} - Returns this for chaining
     */
    off(topic, handler) {
      const handlerMap = this.#handlerMap.get(topic);
      const token = handlerMap ? handlerMap.get(handler) : null;
      if (token) {
        this.unsubscribe(token);
        try { handlerMap.delete(handler); } catch (_) {}
        if (this.#trace) {
          console.debug('[EventBus] off (alias)', topic, { token });
        }
      }
      return this; // Allow chaining
    }

    flush(topic) {
      if (topic) {
        this.#flushTopic(topic);
        return;
      }
      for (const key of Array.from(this.#topics.keys())) {
        this.#flushTopic(key);
      }
    }

    enableTracing(enabled) {
      this.#trace = !!enabled;
    }

    dispose() {
      for (const record of this.#topics.values()) {
        if (record.debounceTimer) {
          try { clearTimeout(record.debounceTimer) } catch (_) {}
          record.debounceTimer = null;
        }
        record.subscribers = [];
        record.pending = [];
      }
      this.#topics.clear();
      this.#subscriptions.clear();
      this.#handlerMap.clear();
      this.#tokenSeq = 0;
    }

    #ensureTopic(topic) {
      let record = this.#topics.get(topic);
      if (!record) {
        record = { subscribers: [], pending: [], flushing: false, debounceTimer: null };
        this.#topics.set(topic, record);
      }
      return record;
    }

    #flushTopic(topic) {
      const record = this.#topics.get(topic);
      if (!record) return;
      if (record.debounceTimer) {
        return;
      }

      if (!record.flushing) {
        record.flushing = true;
      }

      const events = record.pending;
      if (events.length === 0) {
        record.flushing = false;
        if (record.subscribers.length === 0) {
          this.#topics.delete(topic);
        }
        return;
      }

      record.pending = [];

      const subscribers = [...record.subscribers];

      for (const payload of events) {
        for (const sub of subscribers) {
          try {
            sub.handler(payload);
          } catch (error) {
            console.warn('[EventBus] handler error', topic, error);
          }
        }
      }

      if (record.pending.length > 0) {
        queueMicrotask(() => this.#flushTopic(topic));
      } else if (record.subscribers.length === 0) {
        record.flushing = false;
        this.#topics.delete(topic);
      } else {
        record.flushing = false;
      }
    }

    #topics;
    #subscriptions;
    #tokenSeq;
    #trace;
    #handlerMap;
  }

  const sharedEventBus = (root && root.__OnlyOfficeSharedEventBus) ? root.__OnlyOfficeSharedEventBus : new EventBus();
  if (root) {
    root.EventBus = EventBus;
    root.eventBus = sharedEventBus;
    root.__OnlyOfficeSharedEventBus = sharedEventBus;
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = EventBus;
    module.exports.EventBus = EventBus;
    module.exports.eventBus = sharedEventBus;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
