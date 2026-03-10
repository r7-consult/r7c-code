/**
 * ADR References:
 * - ADR-088-macro-execution-floating-error-popup
 *
 * @fileoverview Floating error popup manager for macro execution failures
 * @description Renders toast-style notifications in the top-right corner of the
 * macros IDE whenever macro execution fails. Integrates with PluginState for
 * observability and ConsoleManager for "Details" navigation.
 *
 * @module ui/error-popup-manager
 */

class ErrorPopupManager {
  /**
   * @param {PluginState|null} pluginState
   */
  constructor (pluginState) {
    this.#pluginState = pluginState || null
  }

  /** @private @type {PluginState|null} */
  #pluginState = null

  /** @private @type {HTMLElement|null} */
  #container = null

  /**
   * Active popup descriptors
   * @private
   * @type {Array<{ id:string, key:string, element:HTMLElement, createdAt:number, count:number }>}
   */
  #popups = []

  /** @private */
  #autoDismissMs = 6000

  /** @private */
  #maxVisible = 3

  /** @private */
  #coalesceWindowMs = 4000

  /**
   * Initializes popup container
   * @public
   * @param {HTMLElement} [root]
   * @returns {Promise<void>}
   */
  async initialize (root) {
    if (typeof document === 'undefined') return
    if (this.#container) return

    const parent = root || document.body || document.documentElement
    if (!parent) return

    const existing = document.getElementById('macro-error-popup-root')
    if (existing) {
      this.#container = existing
      return
    }

    const el = document.createElement('div')
    el.id = 'macro-error-popup-root'
    el.className = 'macro-error-popup-root'
    try {
      window.TestId?.setTestId?.(el, 'macro-error-popup-root')
    } catch (_) {}
    parent.appendChild(el)
    this.#container = el
  }

  /**
   * Shows a floating popup for macro execution error
   * @public
   * @param {Object} payload
   * @param {string} [payload.scope]
   * @param {string} [payload.kind] validation|security|api|runtime
   * @param {string} [payload.macroId]
   * @param {string} [payload.macroName]
   * @param {string} [payload.messageKey]
   * @param {string} [payload.fallbackMessage]
   * @param {string} [payload.timestamp]
   * @param {string} [payload.correlationId]
   */
  showExecutionError (payload) {
    if (!payload) return
    if (typeof document === 'undefined') return

    if (!this.#container) {
      this.initialize().catch(() => {})
    }
    if (!this.#container) return

    const now = Date.now()
    const key = this.#coalesceKey(payload)

    const existing = this.#popups.find(item => {
      if (item.key !== key) return false
      return now - item.createdAt < this.#coalesceWindowMs
    })

    if (existing) {
      existing.count += 1
      this.#updatePopupContent(existing, payload)
      return
    }

    const id = `macro-error-${now}-${Math.random().toString(36).slice(2)}`
    const descriptor = this.#createPopup(id, key, now, payload)
    this.#popups.push(descriptor)
    this.#pruneVisible()
    this.#updateStateSlice(payload)
  }

  /**
   * Clears all active popups
   * @public
   */
  clear () {
    this.#popups.forEach(item => {
      if (item.element && item.element.parentNode) {
        item.element.parentNode.removeChild(item.element)
      }
    })
    this.#popups = []
  }

  /** @private */
  #coalesceKey (payload) {
    const macroId = payload.macroId || ''
    const kind = payload.kind || ''
    const messageKey = payload.messageKey || payload.fallbackMessage || ''
    return `${kind}|${macroId}|${messageKey}`
  }

  /** @private */
  #createPopup (id, key, createdAt, payload) {
    const root = this.#container
    if (!root) {
      return {
        id,
        key,
        element: null,
        createdAt,
        count: 1
      }
    }

    const doc = root.ownerDocument || document
    const wrapper = doc.createElement('div')
    wrapper.className = 'macro-error-popup'
    wrapper.setAttribute('role', 'status')
    wrapper.setAttribute('aria-live', 'polite')
    try {
      window.TestId?.setTestId?.(wrapper, `macro-error-popup-item-${id}`)
    } catch (_) {}

    const title = doc.createElement('div')
    title.className = 'macro-error-popup-title'

    const message = doc.createElement('div')
    message.className = 'macro-error-popup-message'

    const meta = doc.createElement('div')
    meta.className = 'macro-error-popup-meta'

    const actions = doc.createElement('div')
    actions.className = 'macro-error-popup-actions'

    const closeBtn = doc.createElement('button')
    closeBtn.type = 'button'
    closeBtn.className = 'macro-error-popup-btn macro-error-popup-close'
    try {
      window.TestId?.setTestId?.(closeBtn, 'macro-error-popup-close-btn')
    } catch (_) {}
    closeBtn.setAttribute('aria-label', 'Close')
    closeBtn.textContent = '×'
    closeBtn.addEventListener('click', () => {
      this.#removePopup(id)
    })

    actions.appendChild(closeBtn)

    wrapper.appendChild(title)
    wrapper.appendChild(message)
    wrapper.appendChild(meta)
    wrapper.appendChild(actions)
    root.appendChild(wrapper)

    const descriptor = {
      id,
      key,
      element: wrapper,
      createdAt,
      count: 1,
      titleEl: title,
      messageEl: message,
      metaEl: meta
    }

    this.#updatePopupContent(descriptor, payload)

    // Auto-dismiss
    setTimeout(() => {
      this.#removePopup(id)
    }, this.#autoDismissMs)

    return descriptor
  }

  /** @private */
  #updatePopupContent (descriptor, payload) {
    if (!descriptor || !descriptor.element) return

    const titleText = this.#buildTitle(payload)
    const macroName = (payload && payload.macroName) || ''
    const fallbackMessage = (payload && payload.fallbackMessage) || ''
    const detailsText = (payload && payload.detailsText) || ''

    if (descriptor.titleEl) {
      descriptor.titleEl.textContent = titleText
    }

    if (descriptor.messageEl) {
      const parts = []
      if (macroName) parts.push(macroName)
      if (fallbackMessage) parts.push(fallbackMessage)
      if (detailsText) parts.push(detailsText)
      descriptor.messageEl.textContent = parts.join(' — ')
    }

    if (descriptor.metaEl) {
      const pieces = []
      if (descriptor.count > 1) {
        pieces.push(`×${descriptor.count}`)
      }
      if (payload && payload.kind === 'security') {
        pieces.push('Security')
      } else if (payload && payload.kind === 'validation') {
        pieces.push('Validation')
      }
      descriptor.metaEl.textContent = pieces.join(' · ')
    }
  }

  /** @private */
  #buildTitle (payload) {
    const kind = payload && payload.kind
    const key = payload && payload.messageKey
    let fallback = payload && payload.fallbackMessage

    if (!fallback) {
      if (kind === 'security') {
        fallback = 'Macro blocked by security rules'
      } else if (kind === 'validation') {
        fallback = 'Macro failed validation'
      } else {
        fallback = 'Macro failed to execute'
      }
    }

    if (key) {
      return this.#translate(key, fallback)
    }
    return fallback
  }

  /** @private */
  #translate (messageKey, fallback) {
    try {
      const tr = typeof window !== 'undefined'
        ? window.Asc?.plugin?.tr
        : null
      if (typeof tr === 'function' && messageKey) {
        const translated = tr(messageKey)
        if (translated && translated !== messageKey) {
          return translated
        }
      }
    } catch (_) {}
    return fallback || messageKey || ''
  }

  /** @private */
  #removePopup (id) {
    const index = this.#popups.findIndex(item => item.id === id)
    if (index === -1) return

    const [removed] = this.#popups.splice(index, 1)
    if (removed && removed.element && removed.element.parentNode) {
      removed.element.parentNode.removeChild(removed.element)
    }
  }

  /** @private */
  #pruneVisible () {
    if (!this.#container) return

    if (this.#popups.length <= this.#maxVisible) {
      return
    }

    // Remove oldest popups beyond maxVisible
    const sorted = [...this.#popups].sort((a, b) => a.createdAt - b.createdAt)
    while (sorted.length > this.#maxVisible) {
      const oldest = sorted.shift()
      this.#removePopup(oldest.id)
    }
  }

  /** @private */
  #updateStateSlice (payload) {
    if (!this.#pluginState || typeof this.#pluginState.updateState !== 'function') {
      return
    }
    try {
      const current = this.#pluginState.getState() || {}
      const macroExecution = current.macroExecution || {}
      this.#pluginState.updateState({
        macroExecution: {
          ...macroExecution,
          lastError: {
            scope: payload.scope || 'macro-execution',
            kind: payload.kind || 'runtime',
            macroId: payload.macroId || null,
            macroName: payload.macroName || null,
            messageKey: payload.messageKey || null,
            fallbackMessage: payload.fallbackMessage || null,
            timestamp: payload.timestamp || new Date().toISOString(),
            correlationId: payload.correlationId || null
          }
        }
      })
    } catch (_) {}
  }
}

// Legacy compatibility: Export for global access
if (typeof window !== 'undefined') {
  window.ErrorPopupManager = ErrorPopupManager
}

// Modern module export
if (typeof module !== 'undefined' && module.exports) {
  module.exports = ErrorPopupManager
}
