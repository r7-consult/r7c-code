(function () {
  /**
   * MacroWorkspace - thin adapter over MacroManager and PluginState for agent tools.
   *
   * This module intentionally exposes only read/write primitives that can be
   * safely called from agent tools. It does not implement any LLM logic.
   *
   * ADR References:
   * - ADR-065-agent-core-js-and-host-integration
   * - ADR-066-agentic-macro-conversion-and-debug-tools
   * - ADR-068-macro-text-search-ai-tool-and-panel
   */

  function getMacroManager () {
    return typeof window !== 'undefined' ? window.macroManager || null : null
  }

  function getPluginState () {
    return typeof window !== 'undefined' ? window.pluginState || null : null
  }

  function getSdkIntegrationManager () {
    return typeof window !== 'undefined' ? window.sdkIntegrationManager || null : null
  }

  /**
   * Best-effort selection bridge using the SDK integration layer.
   *
   * When available, this uses the OnlyOfficeIntegration facade to retrieve
   * a cross-editor selection object from the host and normalises it into a
   * simple shape the agent tools can consume. Falls back to null when the
   * SDK is not initialised or selection is unavailable.
   *
   * @returns {{ sheetName:string, range:string|null, values:any[][]|null }|null}
   */
  async function getSelectionFromSdk () {
    try {
      const mgr = getSdkIntegrationManager()
      if (!mgr || typeof mgr.getIntegration !== 'function') return null
      const integration = mgr.getIntegration && mgr.getIntegration()
      if (!integration || typeof integration.getSelection !== 'function') return null

      const selection = await integration.getSelection()
      if (!selection || typeof selection !== 'object') {
        return null
      }

      // Current OnlyOfficeIntegration returns a generic shape from
      // OnlyOfficeAPIGuard.getSelection() (text/range/type). We preserve
      // the range and type as far as possible; cell-grid values are only
      // available once the underlying guard uses cell-aware methods.
      const range = typeof selection.range === 'string' && selection.range.trim()
        ? selection.range.trim()
        : null

      // Placeholder for future cell-grid support; today we only have text
      // selection so values remain null.
      const values = null

      return {
        sheetName: '',
        range,
        values
      }
    } catch (_) {
      return null
    }
  }

  function getMacroSearchService () {
    if (typeof window === 'undefined' || typeof window.MacroSearchService !== 'function') {
      return null
    }
    const pluginState = getPluginState()
    if (!pluginState) return null
    try {
      return new window.MacroSearchService(pluginState, typeof window.editor !== 'undefined' ? window.editor : null)
    } catch (_) {
      return null
    }
  }

  /**
   * List user macros as a simple array of { name, guid, index }.
   *
   * @returns {Array<{ name: string, guid: string, index: number }>}
   */
  function listMacros () {
    const pluginState = getPluginState()
    if (!pluginState || typeof pluginState.getMacros !== 'function') {
      return []
    }
    const macros = pluginState.getMacros() || []
    return macros.map(function (m, idx) {
      return {
        name: m.name || '',
        guid: m.guid || '',
        index: idx
      }
    })
  }

  /**
   * Read macro source by name.
   *
   * @param {string} name
   * @returns {{ name: string, code: string } | null}
   */
  function readMacroSourceByName (name) {
    if (!name) return null
    const pluginState = getPluginState()
    if (!pluginState || typeof pluginState.getMacros !== 'function') {
      return null
    }
    const macros = pluginState.getMacros() || []
    const match = macros.find(function (m) {
      return m && m.name === name
    })
    if (!match) return null
    return {
      name: match.name,
      code: match.value || ''
    }
  }

  /**
   * Write macro source by name, creating a new macro via MacroManager when
   * needed. This reuses the existing MacroManager behaviour and validation.
   *
   * @param {string} name
   * @param {string} code
   * @returns {Promise<{ name: string, status: string }>}
   */
  async function writeMacroSourceByName (name, code) {
    if (!name) {
      throw new Error('[MacroWorkspace] name is required')
    }
    const pluginState = getPluginState()
    const macroManager = getMacroManager()
    if (!pluginState || !macroManager) {
      throw new Error('[MacroWorkspace] pluginState or macroManager is not available')
    }

    const macros = pluginState.getMacros() || []
    let index = macros.findIndex(function (m) {
      return m && m.name === name
    })

    if (index === -1) {
      // Create new macro and then update its value
      index = await macroManager.createMacro(name)
    }

    await macroManager.updateMacroValue(index, code || '')
    return { name: name, status: 'ok' }
  }

  /**
   * Summarise the current selection on the active sheet.
   *
   * @returns {{ sheetName: string, range: string|null, rowCount: number, columnCount: number, sample: any[][] }}
   */
  function getSelectionSummary () {
    // Prefer the SDK integration bridge when available; this works even when
    // the Api.* object model is not injected into the IDE frame.
    // Note: this function is kept synchronous for backward compatibility, so
    // the SDK branch uses a cached, best-effort snapshot when available.
    const sdkSnapshot = typeof window !== 'undefined' && window.__macroSelectionSnapshot
      ? window.__macroSelectionSnapshot
      : null

    if (sdkSnapshot && typeof sdkSnapshot === 'object') {
      const range = typeof sdkSnapshot.range === 'string' && sdkSnapshot.range.trim()
        ? sdkSnapshot.range.trim()
        : null
      const values = Array.isArray(sdkSnapshot.values) ? sdkSnapshot.values : null
      let rowCount = 0
      let columnCount = 0
      if (Number.isFinite(sdkSnapshot.rowCount) && sdkSnapshot.rowCount >= 0) {
        rowCount = sdkSnapshot.rowCount
      }
      if (Number.isFinite(sdkSnapshot.columnCount) && sdkSnapshot.columnCount >= 0) {
        columnCount = sdkSnapshot.columnCount
      }
      if (values && values.length && Array.isArray(values[0])) {
        if (!rowCount) rowCount = values.length
        if (!columnCount) {
          columnCount = values.reduce(function (max, row) {
            return Math.max(max, Array.isArray(row) ? row.length : 0)
          }, 0)
        }
      }
      return {
        sheetName: typeof sdkSnapshot.sheetName === 'string' ? sdkSnapshot.sheetName : '',
        range,
        rowCount,
        columnCount,
        sample: values || []
      }
    }

    if (typeof Api === 'undefined') {
      return {
        sheetName: '',
        range: null,
        rowCount: 0,
        columnCount: 0,
        sample: []
      }
    }

    let sheet = null
    try {
      if (Api.GetActiveSheet) sheet = Api.GetActiveSheet()
    } catch (_) {}
    if (!sheet) {
      return {
        sheetName: '',
        range: null,
        rowCount: 0,
        columnCount: 0,
        sample: []
      }
    }

    let selection = null
    try {
      if (sheet.GetSelection) selection = sheet.GetSelection()
      else if (Api.GetSelection) selection = Api.GetSelection()
    } catch (_) {}

    if (!selection) {
      return {
        sheetName: sheet.GetName ? sheet.GetName() : '',
        range: null,
        rowCount: 0,
        columnCount: 0,
        sample: []
      }
    }

    let rangeAddress = null
    try {
      if (selection.GetAddress) {
        rangeAddress = selection.GetAddress(true, true, 'xlA1', false)
      }
    } catch (_) {}

    let sample = []
    let rowCount = 0
    let columnCount = 0
    try {
      const value = selection.GetValue ? selection.GetValue() : null
      if (Array.isArray(value) && value.length && Array.isArray(value[0])) {
        const maxRows = 10
        const maxCols = 10
        sample = value.slice(0, maxRows).map(function (row) {
          return Array.isArray(row) ? row.slice(0, maxCols) : [row]
        })
        rowCount = value.length
        columnCount = value.reduce(function (max, row) {
          return Math.max(max, Array.isArray(row) ? row.length : 0)
        }, 0)
      } else if (value !== null && value !== undefined) {
        sample = [[value]]
        rowCount = 1
        columnCount = 1
      }
    } catch (_) {}

    let sheetName = ''
    try {
      if (sheet.GetName) sheetName = sheet.GetName()
    } catch (_) {}

    return {
      sheetName: sheetName,
      range: rangeAddress,
      rowCount,
      columnCount,
      sample
    }
  }

  /**
   * Return basic metadata for a sheet: name, approximate row/column counts,
   * and an empty namedRanges array (reserved for future expansion).
   *
   * @param {string} [sheetName]
   * @returns {{ sheetName: string, rowCount: number, columnCount: number, namedRanges: Array<{name:string,range:string}> }}
   */
  function getSheetMetadata (sheetName) {
    // For now we keep sheet metadata based on Api.* only; SDK integration
    // will be wired here once OnlyOffice exposes cell-grid aware metadata
    // through the guard. Until then, fall back to legacy behaviour.
    if (typeof Api === 'undefined') {
      return {
        sheetName: '',
        rowCount: 0,
        columnCount: 0,
        namedRanges: []
      }
    }

    let sheet = null
    try {
      if (sheetName && Api.GetSheet) {
        sheet = Api.GetSheet(sheetName)
      }
    } catch (_) {}

    if (!sheet) {
      try {
        if (Api.GetActiveSheet) sheet = Api.GetActiveSheet()
      } catch (_) {}
    }

    if (!sheet) {
      return {
        sheetName: sheetName || '',
        rowCount: 0,
        columnCount: 0,
        namedRanges: []
      }
    }

    let resolvedName = sheetName || ''
    try {
      if (!resolvedName && sheet.GetName) resolvedName = sheet.GetName()
    } catch (_) {}

    let rowCount = 0
    let columnCount = 0
    try {
      const usedRange = sheet.GetUsedRange ? sheet.GetUsedRange() : null
      if (usedRange && usedRange.GetValue) {
        const value = usedRange.GetValue()
        if (Array.isArray(value) && value.length && Array.isArray(value[0])) {
          rowCount = value.length
          columnCount = value.reduce(function (max, row) {
            return Math.max(max, Array.isArray(row) ? row.length : 0)
          }, 0)
        }
      }
    } catch (_) {}

    return {
      sheetName: resolvedName || '',
      rowCount,
      columnCount,
      namedRanges: []
    }
  }

  /**
   * Search macros by text using the shared MacroSearchService facade.
   *
   * @param {{ query: string, options?: { isRegex?: boolean, matchCase?: boolean, matchWholeWord?: boolean, includeExamples?: boolean, limit?: number } }} criteria
   * @returns {{ results: Array }}
   */
  function searchMacrosByText (criteria) {
    const query = criteria && typeof criteria.query === 'string' ? criteria.query : ''
    if (!query.trim()) {
      return { results: [] }
    }

    const limit = criteria && criteria.options && typeof criteria.options.limit === 'number'
      ? criteria.options.limit
      : 200

    const options = (criteria && criteria.options) || {}
    const logger = typeof window.Logger !== 'undefined' &&
      typeof window.Logger.createLogger === 'function'
      ? window.Logger.createLogger('macro-search')
      : null

    const service = getMacroSearchService()
    if (!service) {
      return { results: [] }
    }

    let results = []
    try {
      results = service.findMatches(query, {
        isRegex: !!options.isRegex,
        matchCase: !!options.matchCase,
        matchWholeWord: !!options.matchWholeWord,
        includeExamples: options.includeExamples !== false
      }) || []
      if (logger && logger.info) {
        logger.info('agent-search', {
          source: 'agent',
          queryLength: query.length,
          isRegex: !!options.isRegex,
          matchCase: !!options.matchCase,
          matchWholeWord: !!options.matchWholeWord,
          includeExamples: options.includeExamples !== false,
          requestedLimit: limit,
          resultCount: Array.isArray(results) ? results.length : 0
        })
      }
    } catch (e) {
      if (logger && logger.warn) {
        logger.warn('agent-search-error', {
          source: 'agent',
          message: e && e.message ? e.message : String(e || 'unknown')
        })
      }
      results = []
    }

    if (results.length > limit) {
      results = results.slice(0, limit)
      if (logger && logger.info) {
        logger.info('agent-search-truncated', {
          source: 'agent',
          queryLength: query.length,
          limit,
          truncatedCount: results.length
        })
      }
    }

    return { results: results }
  }

  if (typeof window !== 'undefined') {
    window.MacroWorkspace = {
      listMacros,
      readMacroSourceByName,
      writeMacroSourceByName,
      getSelectionSummary,
      getSheetMetadata,
      searchMacrosByText
    }
  }
})()
