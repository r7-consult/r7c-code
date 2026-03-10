(function (root) {
  if (!root) return

  class AbortUtils {
    static getPluginAbortSignal () {
      try {
        return root.__MacrosPluginAbortSignal ||
          root.__MacrosPluginAbortController?.signal ||
          root.macrosPluginController?.getAbortSignal?.() ||
          null
      } catch (_) {
        return null
      }
    }

    static createAbortError (message = 'aborted') {
      if (typeof DOMException !== 'undefined') {
        try {
          return new DOMException(message, 'AbortError')
        } catch (_) {}
      }
      const error = new Error(message)
      error.name = 'AbortError'
      return error
    }

    static linkAbortController (controller, signal, options = {}) {
      if (!controller || !signal || typeof signal.addEventListener !== 'function') {
        return () => {}
      }

      const onAbort = () => {
        try { options.onAbort?.() } catch (_) {}
        try { controller.abort() } catch (_) {}
      }

      let attached = false
      try {
        if (signal.aborted) {
          onAbort()
        } else {
          signal.addEventListener('abort', onAbort, { once: true })
          attached = true
        }
      } catch (_) {}

      return () => {
        if (!attached) return
        attached = false
        try { signal.removeEventListener('abort', onAbort) } catch (_) {}
      }
    }

    static raceWithAbort (promise, signal, options = {}) {
      if (!signal || typeof signal.addEventListener !== 'function') {
        return promise
      }
      if (signal.aborted) {
        return Promise.reject(AbortUtils.createAbortError(options.message))
      }

      let settled = false

      return new Promise((resolve, reject) => {
        const onAbort = () => {
          if (settled) return
          settled = true
          cleanup()
          reject(AbortUtils.createAbortError(options.message))
        }

        const cleanup = () => {
          try { signal.removeEventListener('abort', onAbort) } catch (_) {}
        }

        try { signal.addEventListener('abort', onAbort, { once: true }) } catch (_) {}

        Promise.resolve(promise).then(
          (value) => {
            if (settled) return
            settled = true
            cleanup()
            resolve(value)
          },
          (error) => {
            if (settled) return
            settled = true
            cleanup()
            reject(error)
          }
        )
      })
    }
  }

  root.AbortUtils = AbortUtils

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = AbortUtils
    module.exports.AbortUtils = AbortUtils
  }
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this))
