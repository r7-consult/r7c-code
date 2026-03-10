/**
 * @fileoverview Helper utilities to bridge analysis events to sidebar panels
 * @description Wraps the shared event bus so new debug plugins can communicate
 * without duplicating glue code. Panels receive scoped channels to avoid
 * leaking events across activities.
 */

const CHANNEL_PREFIX = 'analysis:panel:'

/**
 * Creates a scoped panel bridge that forwards events via the shared event bus
 * @param {Object} options
 * @param {Object} options.eventBus Shared event bus instance
 * @param {string} options.panelId Unique identifier for the panel
 * @returns {{emit: Function, subscribe: Function, dispose: Function}}
 */
function createPanelBridge ({ eventBus, panelId }) {
  if (!eventBus) {
    throw new Error('[panel-wiring] eventBus is required')
  }
  if (!panelId) {
    throw new Error('[panel-wiring] panelId is required')
  }

  const channel = CHANNEL_PREFIX + panelId
  const subscriptions = new Set()

  return {
    emit (eventName, payload) {
      eventBus.emit(channel, {
        panelId,
        eventName,
        payload,
        emittedAt: Date.now()
      })
    },

    subscribe (handler) {
      if (typeof handler !== 'function') {
        throw new Error('[panel-wiring] subscribe handler must be a function')
      }
      const wrapped = (message) => handler(message)
      subscriptions.add(wrapped)
      eventBus.on(channel, wrapped)
      return () => {
        eventBus.off(channel, wrapped)
        subscriptions.delete(wrapped)
      }
    },

    dispose () {
      for (const handler of subscriptions) {
        eventBus.off(channel, handler)
      }
      subscriptions.clear()
    }
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    createPanelBridge
  }
}

if (typeof window !== 'undefined') {
  window.createAnalysisPanelBridge = createPanelBridge
}
