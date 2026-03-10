;(function () {
  /**
   * SQLiteNotebookMacroGenerator
   *
   * Generates JS macros from SQLite Notebook cells using existing
   * MacroWorkspace + MacroDataService + DocumentExportAPI helpers.
   */

  function getMacroWorkspace () {
    if (typeof window === 'undefined') return null
    return window.MacroWorkspace || null
  }

  function sanitizeMacroName (name) {
    if (!name || typeof name !== 'string') return 'SQLiteNotebookQuery'
    const trimmed = name.trim()
    if (!trimmed) return 'SQLiteNotebookQuery'
    const safe = trimmed.replace(/[^a-zA-Z0-9_]+/g, '_')
    return safe || 'SQLiteNotebookQuery'
  }

  function inferTableName (hint) {
    if (!hint || typeof hint !== 'string') return 'Result'
    const trimmed = hint.trim()
    if (!trimmed) return 'Result'
    const safe = trimmed.replace(/[^a-zA-Z0-9_]+/g, '_')
    return safe || 'Result'
  }

  function normalizeWorkbookSources (sources) {
    if (!Array.isArray(sources)) return []
    return sources.map(function (meta) {
      if (!meta || typeof meta !== 'object') return null
      const id = meta.id || meta.name || meta.sourceId
      if (!id) return null
      return {
        id: String(id),
        kind: meta.kind || 'workbook',
        objectType: meta.objectType || null,
        name: meta.name || meta.label || null
      }
    }).filter(Boolean)
  }

  function buildMacroCode (payload) {
    const sql = typeof payload.sql === 'string' ? payload.sql : ''
    const macroName = sanitizeMacroName(payload.macroName || payload.cellTitle || 'SQLiteNotebookQuery')
    const exportToDocument = !!payload.exportToDocument
    const tableNameHint = inferTableName(payload.tableName || payload.cellTitle || macroName)
    const workspaceName = typeof payload.workspaceName === 'string' ? payload.workspaceName : ''
    const exportSheetName = typeof payload.exportSheetName === 'string' ? payload.exportSheetName : null
    const exportBeginCell = typeof payload.exportBeginCell === 'string' ? payload.exportBeginCell : null
    const activeSourceId = payload.activeSourceId ? String(payload.activeSourceId) : null
    const workbookSources = normalizeWorkbookSources(payload.workbookSources)

    const config = {
      sql,
      workspaceName: workspaceName || null,
      sources: [],
      export: {
        enabled: exportToDocument,
        tableNameHint,
        sheetName: exportSheetName,
        beginCell: exportBeginCell
      }
    }

    if (activeSourceId) {
      config.sources.push({
        id: 'active',
        kind: 'backend',
        sourceId: activeSourceId
      })
    }

    workbookSources.forEach(function (meta) {
      config.sources.push({
        id: meta.id,
        kind: meta.kind || 'workbook',
        objectType: meta.objectType || null,
        name: meta.name || null
      })
    })

    const sqlLiteral = JSON.stringify(sql)
    const configLiteral = JSON.stringify(config, null, 2)
    const exportFlagLiteral = exportToDocument ? 'true' : 'false'
    const tableNameLiteral = JSON.stringify(tableNameHint)
    const sourceIdLiteral = activeSourceId ? JSON.stringify(activeSourceId) : 'null'

    const lines = []
    lines.push('/**')
    lines.push(' * Auto-generated from SQLite Notebook cell')
    lines.push(' * Macro: ' + macroName)
    if (workspaceName) {
      lines.push(' * Workspace: ' + workspaceName)
    }
    lines.push(' */')
    lines.push('')
    lines.push('const config = ' + configLiteral)
    lines.push('')
    lines.push('async function main () {')
    lines.push('  const sql = ' + sqlLiteral)
    lines.push('  const root = (function () {')
    lines.push('    try {')
    lines.push('      if (typeof window !== "undefined") {')
    lines.push('        if (window.MacroDataService || window.R7DataService || window.SQLiteBackend || window.SQLiteWASMBackend || (window.Common && window.Common.r7code && (window.Common.r7code.MacroDataService || window.Common.r7code.R7DataService))) return window')
        lines.push('        if (window.parent && (window.parent.MacroDataService || window.parent.R7DataService || window.parent.SQLiteBackend || window.parent.SQLiteWASMBackend || (window.parent.Common && window.parent.Common.r7code && (window.parent.Common.r7code.MacroDataService || window.parent.Common.r7code.R7DataService)))) return window.parent')
        lines.push('        if (window.top && (window.top.MacroDataService || window.top.R7DataService || window.top.SQLiteBackend || window.top.SQLiteWASMBackend || (window.top.Common && window.top.Common.r7code && (window.top.Common.r7code.MacroDataService || window.top.Common.r7code.R7DataService)))) return window.top')
    lines.push('      }')
    lines.push('    } catch (_) {}')
    lines.push('    return (typeof window !== "undefined" ? window : this)')
    lines.push('  })()')
    lines.push('  try {')
    lines.push('    console.log("[SQLiteNotebookMacro] env", {')
    lines.push('      hasWindowMacroDataService: !!(typeof window !== "undefined" && window.MacroDataService),')
    lines.push('      hasWindowR7DataService: !!(typeof window !== "undefined" && window.R7DataService),')
    lines.push('      hasWindowSQLiteBackend: !!(typeof window !== "undefined" && window.SQLiteBackend),')
    lines.push('      hasWindowCommonR7MacroDataService: !!(typeof window !== "undefined" && window.Common && window.Common.r7code && window.Common.r7code.MacroDataService),')
    lines.push('      hasWindowCommonR7R7DataService: !!(typeof window !== "undefined" && window.Common && window.Common.r7code && window.Common.r7code.R7DataService),')
    lines.push('      hasParentMacroDataService: !!(typeof window !== "undefined" && window.parent && window.parent.MacroDataService),')
    lines.push('      hasParentR7DataService: !!(typeof window !== "undefined" && window.parent && window.parent.R7DataService),')
    lines.push('      hasParentSQLiteBackend: !!(typeof window !== "undefined" && window.parent && window.parent.SQLiteBackend),')
    lines.push('      hasParentCommonR7MacroDataService: !!(typeof window !== "undefined" && window.parent && window.parent.Common && window.parent.Common.r7code && window.parent.Common.r7code.MacroDataService),')
    lines.push('      hasParentCommonR7R7DataService: !!(typeof window !== "undefined" && window.parent && window.parent.Common && window.parent.Common.r7code && window.parent.Common.r7code.R7DataService),')
    lines.push('      hasTopMacroDataService: !!(typeof window !== "undefined" && window.top && window.top.MacroDataService),')
    lines.push('      hasTopR7DataService: !!(typeof window !== "undefined" && window.top && window.top.R7DataService),')
    lines.push('      hasTopSQLiteBackend: !!(typeof window !== "undefined" && window.top && window.top.SQLiteBackend),')
    lines.push('      hasTopCommonR7MacroDataService: !!(typeof window !== "undefined" && window.top && window.top.Common && window.top.Common.r7code && window.top.Common.r7code.MacroDataService),')
    lines.push('      hasTopCommonR7R7DataService: !!(typeof window !== "undefined" && window.top && window.top.Common && window.top.Common.r7code && window.top.Common.r7code.R7DataService)')
    lines.push('    })')
    lines.push('  } catch (_) {}')
    lines.push('  const sdkNs = (root.Common && root.Common.r7code) ? root.Common.r7code : root')
    lines.push('  const bridge = sdkNs.WasmSqlite || sdkNs.wasmSqlite || null')
    lines.push('  const dataSvc = sdkNs.MacroDataService || sdkNs.R7DataService || root.MacroDataService || root.R7DataService || root.SQLiteBackend || root.SQLiteWASMBackend || null')
    lines.push('  const exportApi = sdkNs.DocumentExportAPI || root.DocumentExportAPI || null')
    lines.push('  if (!bridge && (!dataSvc || (typeof dataSvc.runSql !== "function" && typeof dataSvc.runQuery !== "function" && typeof dataSvc.run !== "function"))) {')
    lines.push('    throw new Error("WASM data service not available")')
    lines.push('  }')
    lines.push('  let response')
    lines.push('  if (bridge && typeof bridge.runSqlFromMacro === "function") {')
    lines.push('    response = await bridge.runSqlFromMacro({ sql, config })')
    lines.push('  } else if (typeof dataSvc.runSql === "function") {')
    lines.push('    response = await dataSvc.runSql(sql, { paging: { auto: false } })')
    lines.push('  } else if (typeof dataSvc.runQuery === "function") {')
    lines.push('    response = await dataSvc.runQuery(sql, { paging: { auto: false } })')
    lines.push('  } else {')
    lines.push('    response = await dataSvc.run(sql, {})')
    lines.push('  }')
    lines.push('  if (!response || response.ok === false) {')
    lines.push('    const message = response && response.error && response.error.message')
    lines.push('      ? response.error.message')
    lines.push('      : "SQL execution failed"')
    lines.push('    throw new Error(message)')
    lines.push('  }')
    lines.push('  const result = response.result || response')
    lines.push('  const df = window.SQLiteBackend && typeof window.SQLiteBackend.createDataFrame === "function"')
    lines.push('    ? window.SQLiteBackend.createDataFrame(result)')
    lines.push('    : { columns: result.columns || [], rows: result.rows || [] }')
    lines.push('  const exportCfg = (config && config.export) ? config.export : {}')
    lines.push('  if (' + exportFlagLiteral + ' && exportApi && typeof exportApi.exportResultToDocument === "function") {')
    lines.push('    await exportApi.exportResultToDocument(result, {')
    lines.push('      tableName: ' + tableNameLiteral + ',')
    lines.push('      closeAfter: false,')
    lines.push('      sheetName: exportCfg.sheetName || null,')
    lines.push('      beginCell: exportCfg.beginCell || null,')
    lines.push('      query: { sql: sql, sourceId: ' + sourceIdLiteral + ' }')
    lines.push('    })')
    lines.push('  }')
    lines.push('  return df')
    lines.push('}')
    lines.push('')
    lines.push('void main()')

    return lines.join('\n')
  }

  async function generateFromCell (options) {
    const macroWorkspace = getMacroWorkspace()
    if (!macroWorkspace || typeof macroWorkspace.writeMacroSourceByName !== 'function') {
      try {
        window.LogService?.logError?.('SQLiteNotebookMacroGenerator', 'generateFromCell:macro-workspace-missing')
      } catch (_) {}
      return {
        ok: false,
        error: { code: 'macro-workspace-missing', message: 'MacroWorkspace is not available' }
      }
    }

    const sql = options && typeof options.sql === 'string' ? options.sql : ''
    if (!sql || !sql.trim()) {
      try {
        window.LogService?.logWarning?.('SQLiteNotebookMacroGenerator', 'generateFromCell:empty-sql')
      } catch (_) {}
      return {
        ok: false,
        error: { code: 'empty-sql', message: 'No SQL text available for macro generation' }
      }
    }

    const requestedName = options && options.macroName
      ? options.macroName
      : (options && options.cellTitle) || 'SQLiteNotebookQuery'
    const macroName = sanitizeMacroName(requestedName)

    try {
      console.log('[SQLiteNotebookMacroGenerator] generateFromCell:start', {
        requestedName,
        macroName,
        sqlLength: sql.length
      })
      window.LogService?.logInfo?.('SQLiteNotebookMacroGenerator', 'generateFromCell:start', {
        macroName,
        sqlLength: sql.length,
        hasActiveSourceId: !!(options && options.activeSourceId),
        workbookSourcesCount: Array.isArray(options && options.workbookSources)
          ? options.workbookSources.length
          : 0,
        exportToDocument: !!(options && options.exportToDocument),
        exportSheetName: options && options.exportSheetName,
        exportBeginCell: options && options.exportBeginCell
      })
    } catch (_) {}

    const code = buildMacroCode({
      sql,
      macroName,
      tableName: options && options.tableName,
      workspaceName: options && options.workspaceName,
      cellTitle: options && options.cellTitle,
      activeSourceId: options && options.activeSourceId,
      workbookSources: options && options.workbookSources,
      exportToDocument: !!(options && options.exportToDocument),
      exportSheetName: options && options.exportSheetName,
      exportBeginCell: options && options.exportBeginCell
    })

    try {
      const writeResult = await macroWorkspace.writeMacroSourceByName(macroName, code)
      const ok = !!(writeResult && writeResult.status === 'ok')
      if (!ok) {
        try {
          window.LogService?.logError?.('SQLiteNotebookMacroGenerator', 'generateFromCell:write-failed', {
            macroName
          })
        } catch (_) {}
        return {
          ok: false,
          error: { code: 'write-failed', message: 'Macro could not be saved into My Macros' }
        }
      }

      try {
        if (window.macroTreeManager && typeof window.macroTreeManager.updateMacrosMenu === 'function') {
          await window.macroTreeManager.updateMacrosMenu()
        }
      } catch (_) {}

      // Focus the new macro in the editor by name (similar to ExternalScripts rules converter).
      try {
        const hasUserMacros = window.pluginState && typeof window.pluginState.getUserMacros === 'function'
        const macros = hasUserMacros ? window.pluginState.getUserMacros() || [] : []
        let idx = -1
        if (Array.isArray(macros) && macros.length) {
          // Prefer the last macro with this name (handles duplicates better).
          for (let i = macros.length - 1; i >= 0; i--) {
            const m = macros[i]
            if (m && m.name === macroName) {
              idx = i
              break
            }
          }
          if (idx === -1) {
            idx = macros.length - 1
          }
        }

        if (idx >= 0 && typeof window.onItemClick === 'function') {
          const m = macros[idx]
          const payload = m && m.guid
            ? { guid: m.guid, index: idx }
            : { index: idx }
          window.LogService?.logInfo?.('SQLiteNotebookMacroGenerator', 'generateFromCell:focus-macro', {
            macroName,
            index: idx,
            hasGuid: !!(m && m.guid)
          })
          window.onItemClick(payload, true)
        } else {
          window.LogService?.logWarning?.('SQLiteNotebookMacroGenerator', 'generateFromCell:focus-macro-missing', {
            macroName,
            userMacrosCount: Array.isArray(macros) ? macros.length : null
          })
        }
      } catch (_) {}

      try {
        window.LogService?.logInfo?.('SQLiteNotebookMacroGenerator', 'generateFromCell:complete', {
          macroName
        })
      } catch (_) {}

      return { ok: true, macroName }
    } catch (error) {
      try {
        window.LogService?.logError?.('SQLiteNotebookMacroGenerator', 'generateFromCell:exception', {
          macroName,
          message: error && error.message ? error.message : String(error)
        })
      } catch (_) {}
      return {
        ok: false,
        error: {
          code: 'exception',
          message: error && error.message ? error.message : String(error)
        }
      }
    }
  }

  if (typeof window !== 'undefined') {
    window.SQLiteNotebookMacroGenerator = {
      generateFromCell
    }
    try {
      console.log('[SQLiteNotebookMacroGenerator] ready')
    } catch (_) {}
  }
})()
