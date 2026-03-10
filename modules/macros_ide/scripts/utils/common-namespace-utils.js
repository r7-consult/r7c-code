(function () {
  function ensureNamespace (root, path) {
    let current = root
    for (let i = 0; i < path.length; i += 1) {
      const key = path[i]
      if (!current[key] || typeof current[key] !== 'object') {
        current[key] = {}
      }
      current = current[key]
    }
    return current
  }

  function exposeToCommonR7Code (key, value, options) {
    if (typeof window === 'undefined') return
    if (!key) return
    const opts = options && typeof options === 'object' ? options : {}
    const exposeParent = opts.parent !== false
    const exposeLocal = opts.local !== false

    if (exposeLocal) {
      try {
        const ns = ensureNamespace(window, ['Common', 'r7code'])
        if (!ns[key]) ns[key] = value
      } catch (_) {}
    }

    if (exposeParent) {
      try {
        if (window.parent && window.parent !== window) {
          const parentNs = ensureNamespace(window.parent, ['Common', 'r7code'])
          if (!parentNs[key]) parentNs[key] = value
        }
      } catch (_) {}
    }
  }

  const api = {
    exposeToCommonR7Code
  }

  if (typeof window !== 'undefined') {
    window.CommonNamespaceUtils = window.CommonNamespaceUtils || {}
    if (!window.CommonNamespaceUtils.exposeToCommonR7Code) {
      window.CommonNamespaceUtils.exposeToCommonR7Code = exposeToCommonR7Code
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api
  }
})()
