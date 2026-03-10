;(function () {
  'use strict'

  const STATE = {
    loaded: false,
    loading: null,
    failed: false,
    basePath: 'modules/macros_ide/vendor/codemirror'
  }

  const editors = new Map()

  function loadScript (src) {
    return new Promise((resolve, reject) => {
      try {
        const existing = document.querySelector('script[src="' + src + '"]')
        if (existing) {
          resolve()
          return
        }
        const script = document.createElement('script')
        script.src = src

        // CodeMirror 5 ships with optional AMD `define` wrappers. The VSCode-style
        // loader used in this host complains when anonymous defines are present.
        // Temporarily clear `define.amd` so CodeMirror falls back to the global
        // path instead of registering AMD modules.
        const prevDefine = typeof window !== 'undefined' ? window.define : undefined
        const hadDefine = typeof prevDefine === 'function'
        const prevAmd = hadDefine ? prevDefine.amd : undefined
        if (hadDefine) {
          try { prevDefine.amd = undefined } catch (_) {}
        }

        function restoreDefine () {
          if (hadDefine) {
            try { prevDefine.amd = prevAmd } catch (_) {}
          }
        }

        script.onload = () => {
          restoreDefine()
          resolve()
        }
        script.onerror = () => {
          restoreDefine()
          reject(new Error('Failed to load ' + src))
        }
        document.head.appendChild(script)
      } catch (error) {
        reject(error)
      }
    })
  }

  function loadStyle (href) {
    try {
      const existing = document.querySelector('link[rel="stylesheet"][href="' + href + '"]')
      if (existing) return
      const link = document.createElement('link')
      link.rel = 'stylesheet'
      link.href = href
      document.head.appendChild(link)
    } catch (_) {}
  }

  async function ensureLoaded () {
    if (STATE.loaded) return
    if (STATE.failed) {
      throw new Error('CodeMirror resources are not available (previous load failed)')
    }
    if (STATE.loading) return STATE.loading

    STATE.loading = (async function () {
      if (window.CodeMirror) {
        STATE.loaded = true
        return
      }

      const basePath = STATE.basePath

      // Styles
      loadStyle(basePath + '/codemirror.min.css')
      loadStyle(basePath + '/addon/hint/show-hint.min.css')
      loadStyle(basePath + '/addon/dialog/dialog.min.css')

      // Core and SQL mode
      await loadScript(basePath + '/codemirror.min.js')
      await loadScript(basePath + '/mode/sql/sql.min.js')

      // Hints and editing helpers
      await loadScript(basePath + '/addon/hint/show-hint.min.js')
      await loadScript(basePath + '/addon/hint/sql-hint.min.js')
      await loadScript(basePath + '/addon/edit/closebrackets.min.js')
      await loadScript(basePath + '/addon/edit/matchbrackets.min.js')

      // Search and dialog
      await loadScript(basePath + '/addon/search/search.min.js')
      await loadScript(basePath + '/addon/search/searchcursor.min.js')
      await loadScript(basePath + '/addon/dialog/dialog.min.js')

      STATE.loaded = true
    })().catch(error => {
      STATE.failed = true
      STATE.loading = null
      throw error
    })

    return STATE.loading
  }

  function addResizeHandle (container, editor, options) {
    const cfg = options || {}
    const minHeight = typeof cfg.minHeight === 'number' ? cfg.minHeight : 100
    const maxHeight = typeof cfg.maxHeight === 'number' ? cfg.maxHeight : 300

    const handle = document.createElement('div')
    handle.style.height = '6px'
    handle.style.cursor = 'ns-resize'
    handle.style.background = 'transparent'
    handle.style.userSelect = 'none'
    container.appendChild(handle)

    let startY = 0
    let startHeight = 0

    function onMouseMove (e) {
      try {
        const delta = e.clientY - startY
        const next = Math.max(minHeight, Math.min(maxHeight, startHeight + delta))
        editor.setSize(null, next)
        editor.refresh()
      } catch (_) {}
    }

    function onMouseUp () {
      try {
        document.removeEventListener('mousemove', onMouseMove)
        document.removeEventListener('mouseup', onMouseUp)
      } catch (_) {}
    }

    handle.addEventListener('mousedown', (e) => {
      try {
        const cmWrapper = editor && editor.getWrapperElement ? editor.getWrapperElement() : null
        const rect = cmWrapper ? cmWrapper.getBoundingClientRect() : null
        startY = e.clientY
        startHeight = rect ? rect.height : 120
        document.addEventListener('mousemove', onMouseMove)
        document.addEventListener('mouseup', onMouseUp)
        e.preventDefault()
      } catch (_) {}
    })
  }

  async function createEditor (container, queryKey, initialValue, readOnly, options) {
    if (STATE.failed) {
      throw new Error('CodeMirrorEditor disabled due to load failure')
    }
    await ensureLoaded()
    if (!window.CodeMirror) {
      throw new Error('CodeMirror not available after load')
    }

    const value = typeof initialValue === 'string' ? initialValue : ''
    const opts = options || {}
    const tables = opts.tables || null

    const hintOptions = tables ? { tables } : {}

    const editor = window.CodeMirror(container, {
      value,
      mode: 'text/x-sql',
      theme: 'default',
      lineNumbers: true,
      lineWrapping: true,
      matchBrackets: true,
      autoCloseBrackets: true,
      indentWithTabs: false,
      indentUnit: 4,
      tabSize: 4,
      viewportMargin: Infinity,
      readOnly: !!readOnly,
      hintOptions,
      extraKeys: {
        'Ctrl-Space': 'autocomplete',
        'Ctrl-F': 'findPersistent',
        Tab: function (cm) {
          cm.replaceSelection('    ')
        }
      }
    })

    editors.set(queryKey, editor)

    try {
      editor.on('focus', function () {
        try { window.__SQLiteNotebookActiveEditorKey = queryKey } catch (_) {}
      })
    } catch (_) {}

    editor.on('change', function (cm) {
      try {
        const ev = new CustomEvent('codemirror-change', {
          detail: {
            queryKey,
            value: cm.getValue()
          }
        })
        container.dispatchEvent(ev)
      } catch (_) {}
    })

    if (!opts.noResizer) {
      addResizeHandle(container, editor, {
        minHeight: 100,
        maxHeight: 300
      })
    }

    return editor
  }

  function getEditor (queryKey) {
    return editors.get(queryKey) || null
  }

  function getValue (queryKey) {
    const ed = getEditor(queryKey)
    return ed && typeof ed.getValue === 'function' ? ed.getValue() : ''
  }

  function setValue (queryKey, value) {
    const ed = getEditor(queryKey)
    if (!ed || typeof ed.setValue !== 'function') return
    ed.setValue(typeof value === 'string' ? value : '')
  }

  function setReadOnly (queryKey, readOnly) {
    const ed = getEditor(queryKey)
    if (!ed || typeof ed.setOption !== 'function') return
    ed.setOption('readOnly', !!readOnly)
  }

  function refreshEditor (queryKey) {
    const ed = getEditor(queryKey)
    if (!ed || typeof ed.refresh !== 'function') return
    ed.refresh()
  }

  function destroyEditor (queryKey) {
    const ed = editors.get(queryKey)
    if (!ed) return
    try {
      ed.toTextArea && ed.toTextArea()
    } catch (_) {}
    editors.delete(queryKey)
  }

  const CodeMirrorEditor = {
    createEditor,
    getEditor,
    getValue,
    setValue,
    setReadOnly,
    refreshEditor,
    destroyEditor
  }

  try {
    window.CodeMirrorEditor = CodeMirrorEditor
  } catch (_) {}
})()
