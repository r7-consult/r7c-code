(function () {
  function registerListener (disposers, target, type, handler, options) {
    if (!Array.isArray(disposers)) return
    if (!target || typeof target.addEventListener !== 'function') return
    if (typeof handler !== 'function') return
    target.addEventListener(type, handler, options)
    disposers.push(() => {
      try {
        target.removeEventListener(type, handler, options)
      } catch (_) {}
    })
  }

  function disposeAll (disposers) {
    if (!Array.isArray(disposers) || !disposers.length) return
    disposers.forEach((dispose) => {
      try { dispose?.() } catch (_) {}
    })
    disposers.length = 0
  }

  const api = {
    registerListener,
    disposeAll
  }

  if (typeof window !== 'undefined') {
    window.DOMListenerUtils = window.DOMListenerUtils || {}
    if (!window.DOMListenerUtils.registerListener) {
      window.DOMListenerUtils.registerListener = registerListener
    }
    if (!window.DOMListenerUtils.disposeAll) {
      window.DOMListenerUtils.disposeAll = disposeAll
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api
  }
})()
