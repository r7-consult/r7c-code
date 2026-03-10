(function (root) {
  if (!root) return

  const trackedButtons = new WeakSet()
  let domReadyHandler = null
  let observer = null
  let started = false

  function addPressedFeedback (button) {
    if (!button || trackedButtons.has(button)) return
    trackedButtons.add(button)
    const remove = () => button.classList.remove('pressed')
    button.addEventListener('click', () => {
      button.classList.add('pressed')
      setTimeout(remove, 180)
    })
    button.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        button.classList.add('pressed')
      }
    })
    button.addEventListener('keyup', remove)
    button.addEventListener('blur', remove)
  }

  function wireSelector (selector) {
    document.querySelectorAll(selector).forEach(addPressedFeedback)
  }

  function init () {
    wireSelector('#floating-run-btn')
    wireSelector('#floating-save-btn')
    wireSelector('.settings-btn')

    if (observer || typeof MutationObserver !== 'function') return
    observer = new MutationObserver((mutations) => {
      mutations.forEach((mutation) => {
        mutation.addedNodes.forEach((node) => {
          if (node.nodeType !== 1) return
          if (node.matches && node.matches('.settings-btn')) {
            addPressedFeedback(node)
          }
          if (node.querySelectorAll) {
            node.querySelectorAll('.settings-btn').forEach(addPressedFeedback)
          }
        })
      })
    })
    try { observer.observe(document.body, { childList: true, subtree: true }) } catch (_) {}
  }

  function start () {
    if (started) return
    started = true

    if (document.readyState === 'loading') {
      domReadyHandler = () => {
        domReadyHandler = null
        init()
      }
      document.addEventListener('DOMContentLoaded', domReadyHandler, { once: true })
      return
    }

    init()
  }

  function dispose () {
    started = false

    if (domReadyHandler) {
      try { document.removeEventListener('DOMContentLoaded', domReadyHandler) } catch (_) {}
      domReadyHandler = null
    }

    if (observer) {
      try { observer.disconnect() } catch (_) {}
      observer = null
    }
  }

  try { root.__FloatingEditorButtonsHandle?.dispose?.() } catch (_) {}
  root.__FloatingEditorButtonsHandle = { start, dispose }

  start()
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this))
