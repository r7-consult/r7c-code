/**
 * MacroRunProgressService
 *
 * Lightweight helper for emitting macro-run progress events.
 *
 * Event types:
 * - macro-run:start
 * - macro-run:progress
 * - macro-run:complete
 *
 * Payload fields (best-effort):
 * - taskId: string
 * - kind: 'single' | 'batch'
 * - source: 'toolbar' | 'examples-tree' | 'examples-editor' | 'examples-health-check' | 'ai' | 'other'
 * - name: string
 * - total: number
 * - completed: number
 * - status: 'running' | 'completed' | 'failed' | 'cancelled'
 * - startedAt: number
 * - updatedAt: number
 */

(function () {
  function resolveEventBus () {
    if (typeof window === 'undefined') return null
    if (window.__MacroRunProgressBus && typeof window.__MacroRunProgressBus.emit === 'function') {
      return window.__MacroRunProgressBus
    }
    if (window.__OnlyOfficeSharedEventBus && typeof window.__OnlyOfficeSharedEventBus.emit === 'function') {
      return window.__OnlyOfficeSharedEventBus
    }
    if (window.eventBus && typeof window.eventBus.emit === 'function') {
      return window.eventBus
    }
    return null
  }

  function normalisePayload (type, payload) {
    const now = Date.now()
    const result = {
      taskId: payload && typeof payload.taskId === 'string' && payload.taskId.trim()
        ? payload.taskId.trim()
        : ('macro-task-' + now.toString(36)),
      kind: payload && payload.kind === 'batch' ? 'batch' : 'single',
      source: payload && typeof payload.source === 'string' ? payload.source : 'other',
      name: payload && typeof payload.name === 'string' ? payload.name : 'Macro run',
      total: typeof payload?.total === 'number' && payload.total > 0 ? payload.total : 1,
      completed: typeof payload?.completed === 'number' && payload.completed >= 0 ? payload.completed : 0,
      status: payload && typeof payload.status === 'string' ? payload.status : (type === 'complete' ? 'completed' : 'running'),
      startedAt: typeof payload?.startedAt === 'number' ? payload.startedAt : now,
      updatedAt: now
    }
    return result
  }

  function emitCore (type, payload) {
    try {
      const bus = resolveEventBus()
      const data = normalisePayload(type, payload || {})
      if (bus && typeof bus.emit === 'function') {
        bus.emit('macro-run', { type, payload: data })
      }
      try {
        console.log('[MacroRunProgress]', type, data)
      } catch (_) {}
    } catch (error) {
      try {
        console.warn('[MacroRunProgress] emit failed', type, error && error.message ? error.message : error)
      } catch (_) {}
    }
  }

  const MacroRunProgress = {
    /**
     * Emit start event for macro/batch run
     * @param {object} payload
     */
    start (payload) {
      emitCore('start', payload)
    },
    /**
     * Emit progress event for macro/batch run
     * @param {object} payload
     */
    progress (payload) {
      emitCore('progress', payload)
    },
    /**
     * Emit completion event for macro/batch run
     * @param {object} payload
     */
    complete (payload) {
      emitCore('complete', payload)
    }
  }

  if (typeof window !== 'undefined') {
    window.MacroRunProgress = MacroRunProgress
    if (!window.__MacroRunProgressBus) {
      // Minimal bus for consumers that prefer explicit subscription
      try {
        const listeners = []
        window.__MacroRunProgressBus = {
          emit (eventName, data) {
            if (eventName !== 'macro-run') return
            try {
              listeners.forEach(function (fn) {
                try { fn(data) } catch (_) {}
              })
            } catch (_) {}
          },
          subscribe (eventName, handler) {
            if (eventName !== 'macro-run' || typeof handler !== 'function') {
              return { unsubscribe: function () {} }
            }
            listeners.push(handler)
            return {
              unsubscribe () {
                const idx = listeners.indexOf(handler)
                if (idx !== -1) listeners.splice(idx, 1)
              }
            }
          }
        }
      } catch (_) {}
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = MacroRunProgress
  }
})()
