/**
 * ADR References:
 * - ADR-029-plugin-global-search
 * - ADR-068-macro-text-search-ai-tool-and-panel
 *
 * @fileoverview Search sidebar view
 * @description VSCode-like search panel for macros, backed by MacroSearchService.
 */

(function () {
  if (typeof window === 'undefined') return
  window.ModuleViews = window.ModuleViews || {}
  try {
    if (window.ModuleViews.search || window.ModuleViews['search-sidebar']) {
      window.debug?.warn?.('SearchModule', 'Sidebar view already registered, skipping duplicate bootstrap')
      return
    }
  } catch (_) {}

  function getPluginState () {
    return typeof window.pluginState !== 'undefined' ? window.pluginState : null
  }

  function getEditor () {
    if (typeof window !== 'undefined') {
      if (window.monacoEditorManager && typeof window.monacoEditorManager.getEditor === 'function') {
        return window.monacoEditorManager.getEditor()
      }
      const candidate = window.editor
      if (candidate && typeof candidate.getEditor === 'function') {
        return candidate.getEditor()
      }
      if (candidate && typeof candidate.revealPositionInCenter === 'function') {
        return candidate
      }
    }
    return null
  }

  function ensureSearchService () {
    const pluginState = getPluginState()
    if (!pluginState || typeof window.MacroSearchService !== 'function') return null
    try {
      return new window.MacroSearchService(pluginState, getEditor())
    } catch (_) {
      return null
    }
  }

  function getContainer () {
    const sidebarContent = document.querySelector('#vscode-sidebar .vscode-sidebar-content')
    if (!sidebarContent) return null
    let root = document.getElementById('global-search-root')
    if (root && root.parentElement !== sidebarContent) {
      try { sidebarContent.appendChild(root) } catch (_) {}
    }
    if (!root) {
      root = document.createElement('div')
      root.id = 'global-search-root'
      root.className = 'global-search-root'
      root.style.display = 'none'
      sidebarContent.appendChild(root)
    }
    return root
  }

  function createElement (tag, className) {
    const el = document.createElement(tag)
    if (className) el.className = className
    return el
  }

  function renderEmptyState (root) {
    const empty = createElement('div', 'search-empty-state')
    empty.textContent = 'Type to search across macros'
    root.appendChild(empty)
  }

  function renderResults (root, results) {
    const list = createElement('div', 'search-results')
    results.forEach(function (result) {
      const group = createElement('div', 'search-result-group')

      const header = createElement('div', 'search-result-header')
      const title = createElement('span', 'search-result-title')
      title.textContent = result.macroName || '(unnamed macro)'
      const count = createElement('span', 'search-result-count')
      count.textContent = String(result.matches.length)
      header.appendChild(title)
      header.appendChild(count)
      group.appendChild(header)

      const matchesList = createElement('div', 'search-result-matches')
      result.matches.forEach(function (match) {
        const item = createElement('button', 'search-result-item')
        item.type = 'button'
        item.dataset.macroIndex = result.macroIndex != null ? String(result.macroIndex) : ''
        item.dataset.exampleIndex = result.exampleIndex != null ? String(result.exampleIndex) : ''
        item.dataset.line = String(match.line)
        item.dataset.column = String(match.column)
        item.title = result.macroName || ''

        const lineLabel = createElement('span', 'search-result-line')
        lineLabel.textContent = String(match.line + 1)
        const text = createElement('span', 'search-result-text')
        text.textContent = match.lineText || ''

        item.appendChild(lineLabel)
        item.appendChild(text)
        item.addEventListener('click', function () {
          navigateToMatch(result, match)
        })
        matchesList.appendChild(item)
      })

      group.appendChild(matchesList)
      list.appendChild(group)
    })

    root.appendChild(list)
  }

  function navigateToMatch (result, match) {
    const pluginState = getPluginState()
    if (!pluginState) return

    try {
      if (typeof window.tabBar?.openObject === 'function' && result.macroIndex != null) {
        const macros = pluginState.getUserMacros ? pluginState.getUserMacros() || [] : []
        const macro = macros[result.macroIndex] || null
        const guid = macro && typeof macro.guid === 'string' ? macro.guid : null
        window.__pendingSearchReveal = {
          type: 'user',
          index: result.macroIndex,
          guid: guid || null,
          line: (typeof match.line === 'number' ? match.line : 0) + 1,
          column: (typeof match.column === 'number' ? match.column : 0) + 1
        }
        window.tabBar.openObject({
          type: 'user',
          index: result.macroIndex,
          guid: guid || undefined,
          source: 'search'
        })
      } else if (typeof pluginState.setCurrentMacro === 'function' && result.macroIndex != null) {
        pluginState.setCurrentMacro(result.macroIndex)
      } else if (typeof pluginState.openExampleByIndex === 'function' && result.exampleIndex != null) {
        pluginState.openExampleByIndex(result.exampleIndex)
      }
    } catch (_) {}

    const editor = getEditor()
    if (!editor || !window.monaco) return

    const lineNumber = (match.line || 0) + 1
    const column = (match.column || 0) + 1

    const performReveal = function () {
      const activeEditor = getEditor()
      if (!activeEditor || !window.monaco) return
      try {
        activeEditor.revealPositionInCenter({ lineNumber, column })
        activeEditor.setPosition({ lineNumber, column })
        activeEditor.focus()
      } catch (_) {}
    }

    // Reveal after a short delay to allow tab activation and model swap
    setTimeout(performReveal, 50)
    setTimeout(performReveal, 200)
  }

  function performSearch (state) {
    const logger = typeof window.Logger !== 'undefined'
      ? window.Logger.createLogger && window.Logger.createLogger('macro-search')
      : null

    const container = getContainer()
    if (!container) return
    const service = ensureSearchService()
    while (container.firstChild && !container.firstChild.classList.contains('search-header')) {
      container.removeChild(container.firstChild)
    }
    const existingResults = container.querySelector('.search-results')
    if (existingResults) {
      existingResults.remove()
    }
    const emptyState = container.querySelector('.search-empty-state')
    if (emptyState) {
      emptyState.remove()
    }

    const query = state.query.trim()
    if (!service || !query) {
      renderEmptyState(container)
      return
    }

    let results = []
    try {
      results = service.findMatches(query, {
        isRegex: state.isRegex,
        matchCase: state.matchCase,
        matchWholeWord: state.matchWholeWord,
        includeExamples: state.includeExamples
      }) || []
      if (logger && logger.info) {
        logger.info('ui-search', {
          source: 'ui',
          queryLength: query.length,
          isRegex: state.isRegex,
          matchCase: state.matchCase,
          matchWholeWord: state.matchWholeWord,
          includeExamples: state.includeExamples,
          resultCount: Array.isArray(results) ? results.length : 0
        })
      }
    } catch (e) {
      const errorBox = createElement('div', 'search-error')
      errorBox.textContent = e && e.message ? e.message : 'Search failed'
      container.appendChild(errorBox)
      if (logger && logger.warn) {
        logger.warn('ui-search-error', {
          source: 'ui',
          message: e && e.message ? e.message : String(e || 'unknown')
        })
      }
      return
    }

    if (!results.length) {
      const empty = createElement('div', 'search-empty-state')
      empty.textContent = 'No matches found'
      container.appendChild(empty)
      return
    }

    renderResults(container, results)
  }

  function attachSearchPanel () {
    const container = getContainer()
    if (!container) return

    if (container.dataset.initialised === 'true') return
    container.dataset.initialised = 'true'

    const state = {
      query: '',
      replace: '',
      isRegex: false,
      matchCase: false,
      matchWholeWord: false,
      includeExamples: true
    }

    const header = document.createElement('div')
    header.className = 'search-header'

    const searchInput = document.createElement('input')
    searchInput.type = 'text'
    searchInput.className = 'search-input'
    searchInput.placeholder = 'Search'

    const replaceInput = document.createElement('input')
    replaceInput.type = 'text'
    replaceInput.className = 'search-input search-input-replace'
    replaceInput.placeholder = 'Replace (preview only)'

    const optionsRow = document.createElement('div')
    optionsRow.className = 'search-options-row'

    const regexToggle = document.createElement('label')
    regexToggle.className = 'search-option'
    const regexCheckbox = document.createElement('input')
    regexCheckbox.type = 'checkbox'
    const regexLabel = document.createElement('span')
    regexLabel.textContent = '.*'
    regexToggle.appendChild(regexCheckbox)
    regexToggle.appendChild(regexLabel)

    const caseToggle = document.createElement('label')
    caseToggle.className = 'search-option'
    const caseCheckbox = document.createElement('input')
    caseCheckbox.type = 'checkbox'
    const caseLabel = document.createElement('span')
    caseLabel.textContent = 'Aa'
    caseToggle.appendChild(caseCheckbox)
    caseToggle.appendChild(caseLabel)

    const wordToggle = document.createElement('label')
    wordToggle.className = 'search-option'
    const wordCheckbox = document.createElement('input')
    wordCheckbox.type = 'checkbox'
    const wordLabel = document.createElement('span')
    wordLabel.textContent = 'W'
    wordToggle.appendChild(wordCheckbox)
    wordToggle.appendChild(wordLabel)

    const examplesToggle = document.createElement('label')
    examplesToggle.className = 'search-option'
    const examplesCheckbox = document.createElement('input')
    examplesCheckbox.type = 'checkbox'
    examplesCheckbox.checked = true
    const examplesLabel = document.createElement('span')
    examplesLabel.textContent = 'Examples'
    examplesToggle.appendChild(examplesCheckbox)
    examplesToggle.appendChild(examplesLabel)

    optionsRow.appendChild(regexToggle)
    optionsRow.appendChild(caseToggle)
    optionsRow.appendChild(wordToggle)
    optionsRow.appendChild(examplesToggle)

    const actionsRow = document.createElement('div')
    actionsRow.className = 'search-actions-row'

    const searchButton = document.createElement('button')
    searchButton.type = 'button'
    searchButton.className = 'search-button'
    searchButton.textContent = 'Search'

    actionsRow.appendChild(searchButton)

    header.appendChild(searchInput)
    header.appendChild(replaceInput)
    header.appendChild(optionsRow)
    header.appendChild(actionsRow)

    container.appendChild(header)
    renderEmptyState(container)
    container.style.display = 'flex'

    let debounceTimer = null

    function scheduleSearch () {
      if (debounceTimer) {
        clearTimeout(debounceTimer)
      }
      debounceTimer = setTimeout(function () {
        performSearch(state)
      }, 200)
    }

    searchInput.addEventListener('input', function () {
      state.query = searchInput.value || ''
      scheduleSearch()
    })

    replaceInput.addEventListener('input', function () {
      state.replace = replaceInput.value || ''
    })

    regexCheckbox.addEventListener('change', function () {
      state.isRegex = !!regexCheckbox.checked
      scheduleSearch()
    })

    caseCheckbox.addEventListener('change', function () {
      state.matchCase = !!caseCheckbox.checked
      scheduleSearch()
    })

    wordCheckbox.addEventListener('change', function () {
      state.matchWholeWord = !!wordCheckbox.checked
      scheduleSearch()
    })

    examplesCheckbox.addEventListener('change', function () {
      state.includeExamples = !!examplesCheckbox.checked
      scheduleSearch()
    })

    searchButton.addEventListener('click', function () {
      performSearch(state)
    })

    container.addEventListener('keydown', function (event) {
      if (event.key === 'Enter' && event.target === searchInput) {
        event.preventDefault()
        performSearch(state)
      }
    })
  }

  const searchView = {
    mount: function () {
      attachSearchPanel()
    },
    update: function () {
      // No-op for now; future revisions may sync state
    },
    unmount: function () {
      // Leave DOM intact; VSCodeSideBar toggles visibility via #showPanel
    }
  }

  window.ModuleViews.search = searchView
  window.ModuleViews['search-sidebar'] = searchView

  // If Search is already the active view when this script loads,
  // request the sidebar to render it.
  try {
    const activeView = window.pluginState?.getState?.()?.activityBar?.activeView || null
    if (activeView === 'search') {
      window.ActivitySidebarMediator?.emitRequest?.({ viewId: 'search' })
    }
  } catch (_) {}
})()
