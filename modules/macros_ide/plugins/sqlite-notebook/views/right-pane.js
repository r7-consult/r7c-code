(function () {
  window.ModuleViews = window.ModuleViews || {}

  // Prevent re-registering the Notebook pane view if this script is executed twice.
  try {
    if (window.ModuleViews['sqlite-notebook-pane']) {
      window.debug?.warn?.('SQLiteNotebook', 'Right pane view already registered, skipping duplicate bootstrap')
      return
    }
  } catch (_) {}

  const notebookState = {
    cells: [],
    cellsContainer: null
  }

  const schemaState = {
    tables: null,
    sourceId: null
  }

  let editorSyncTimer = null

  function hasCodeMirrorEditor () {
    try {
      return !!(window.CodeMirrorEditor && typeof window.CodeMirrorEditor.createEditor === 'function')
    } catch (_) {
      return false
    }
  }

  function getActiveSourceId () {
    try {
      const backend = window.SQLiteBackend
      if (!backend || typeof backend.getActiveSource !== 'function') return null
      const id = backend.getActiveSource()
      return typeof id === 'string' && id.trim() ? id.trim() : null
    } catch (_) {
      return null
    }
  }

  function buildSchemaForActiveSource () {
    const backend = window.SQLiteBackend
    if (!backend || typeof backend.getDatabaseMetadata !== 'function') return null
    let meta = null
    try {
      meta = backend.getDatabaseMetadata() || {}
    } catch (_) {
      return null
    }
    const tables = {}
    const databases = Array.isArray(meta.databases) ? meta.databases : []
    const activeSourceId = getActiveSourceId()
    const activeDb = activeSourceId
      ? databases.find((db) => db && db.name === activeSourceId)
      : (databases[0] || null)
    if (!activeDb) return null

    const schemas = Array.isArray(activeDb.schemas) ? activeDb.schemas : []
    schemas.forEach((schema) => {
      const list = Array.isArray(schema.tables) ? schema.tables : []
      list.forEach((t) => {
        const name = t && t.name
        if (!name || tables[name]) return
        try {
          if (typeof backend.describeDataset === 'function') {
            const desc = backend.describeDataset(name) || {}
            const cols = Array.isArray(desc.columns)
              ? desc.columns.map((col) => {
                  if (typeof col === 'string') return col
                  return col && typeof col.name === 'string' ? col.name : null
                }).filter(Boolean)
              : []
            tables[name] = cols
          }
        } catch (_) {}
      })
    })
    return Object.keys(tables).length ? tables : null
  }

  function getNotebookSchema () {
    const currentSource = getActiveSourceId()
    if (schemaState.tables && schemaState.sourceId === currentSource) {
      return schemaState.tables
    }
    const tables = buildSchemaForActiveSource()
    schemaState.tables = tables
    schemaState.sourceId = currentSource
    return tables
  }

  function getSqlForCell (cellState) {
    if (!cellState) return ''
    try {
      const cm = window.CodeMirrorEditor
      if (cm && typeof cm.getValue === 'function' && cellState.editorKey) {
        const value = cm.getValue(cellState.editorKey)
        if (typeof value === 'string') return value
      }
    } catch (_) {}
    return cellState.textareaEl && typeof cellState.textareaEl.value === 'string'
      ? cellState.textareaEl.value
      : ''
  }

  function looksLikeSelectQuery (sql) {
    if (!sql) return false
    const trimmed = String(sql).trimStart().toUpperCase()
    return trimmed.startsWith('SELECT') || trimmed.startsWith('WITH')
  }

  function hasExplicitLimitClause (sql) {
    if (!sql) return false
    return /\blimit\b/i.test(sql)
  }

  function buildPagedSql (cellState, sql) {
    const shouldPage = !!sql && looksLikeSelectQuery(sql) && !hasExplicitLimitClause(sql)
    if (!cellState) return sql

    cellState.isPaged = shouldPage
    if (!shouldPage) {
      return sql
    }

    const pageSize = Number.isFinite(cellState.pageSize) && cellState.pageSize > 0
      ? cellState.pageSize
      : 2000
    const page = Number.isFinite(cellState.page) && cellState.page >= 0
      ? cellState.page
      : 0
    const offset = page * pageSize
    return `SELECT * FROM (\n${sql}\n) AS t\nLIMIT ${pageSize} OFFSET ${offset}`
  }

  function getBackendHeaderText () {
    const base = 'SQLite Notebook'
    const backend = window.SQLiteBackend
    if (!backend) return base + ' (backend not loaded)'
    let kind = null
    try {
      if (typeof backend.getBackendType === 'function') {
        kind = backend.getBackendType()
      }
    } catch (_) {}
    if (kind === 'wasm') {
      try {
        const active = typeof backend.getActiveSource === 'function'
          ? backend.getActiveSource()
          : null
        if (!active) return base + ' (no active source)'
      } catch (_) {}
      return base
    }
    if (kind === 'mock') return base + ' (mock backend)'
    if (kind === 'none') return base + ' (backend unavailable)'
    return base
  }

  // ═══════════════════════════════════════════════════════════════════
  // EXPORT TOOLBAR (ADR-081)
  // ═══════════════════════════════════════════════════════════════════

  function removeExplorerContextMenus () {
    if (typeof document === 'undefined') return
    try {
      document.querySelectorAll('.explorer-context-menu').forEach((m) => {
        try {
          if (m && m._dismissHandler) {
            document.removeEventListener('click', m._dismissHandler)
            m._dismissHandler = null
          }
        } catch (_) {}
        try {
          m.remove()
        } catch (_) {}
      })
    } catch (_) {}
  }

  try {
    if (typeof window !== 'undefined') {
      window.SQLiteNotebookContextMenu = window.SQLiteNotebookContextMenu || {}
      window.SQLiteNotebookContextMenu.removeAll = removeExplorerContextMenus
    }
  } catch (_) {}

  function resolveDocumentExportAPI () {
    if (typeof window === 'undefined') return null
    if (window.DocumentExportAPI && typeof window.DocumentExportAPI.exportSqlToDocument === 'function') {
      return window.DocumentExportAPI
    }
    try {
      const localCommon = window.Common && window.Common.r7code
      if (localCommon && localCommon.DocumentExportAPI &&
        typeof localCommon.DocumentExportAPI.exportSqlToDocument === 'function') {
        return localCommon.DocumentExportAPI
      }
    } catch (_) {}
    try {
      if (window.parent && window.parent !== window &&
        window.parent.Common && window.parent.Common.r7code &&
        window.parent.Common.r7code.DocumentExportAPI &&
        typeof window.parent.Common.r7code.DocumentExportAPI.exportSqlToDocument === 'function') {
        return window.parent.Common.r7code.DocumentExportAPI
      }
    } catch (_) {}
    return null
  }

  function createExportToolbar (cellState) {
    const toolbar = document.createElement('div')
    toolbar.className = 'sqlite-notebook-export-toolbar'

    const formats = [
      { value: 'csv', label: 'CSV' },
      { value: 'json', label: 'JSON' },
      { value: 'json-pretty', label: 'JSON (Pretty)' }
    ]
    cellState.exportFormat = cellState.exportFormat || 'csv'

    const formatBtn = document.createElement('button')
    formatBtn.type = 'button'
    formatBtn.className = 'sqlite-notebook-export-format'
    formatBtn.textContent = formats.find(f => f.value === cellState.exportFormat)?.label || 'CSV'
    formatBtn.title = 'Export format'

    formatBtn.addEventListener('click', (event) => {
      event.preventDefault()
      event.stopPropagation()
      removeExplorerContextMenus()
      const menu = document.createElement('div')
      menu.className = 'explorer-context-menu'
      const rect = formatBtn.getBoundingClientRect()
      const x = rect.left + (window.scrollX || window.pageXOffset || 0)
      const y = rect.bottom + 2 + (window.scrollY || window.pageYOffset || 0)
      menu.style.left = x + 'px'
      menu.style.top = y + 'px'
      menu.innerHTML = formats.map((f) => (
        `<div class="menu-item" data-value="${f.value}">${f.label}</div>`
      )).join('')
      menu.addEventListener('click', (e) => {
        const value = e.target && e.target.getAttribute && e.target.getAttribute('data-value')
        if (!value) return
        const found = formats.find((f) => f.value === value)
        cellState.exportFormat = value
        formatBtn.textContent = found ? found.label : value
        try {
          if (menu._dismissHandler) {
            document.removeEventListener('click', menu._dismissHandler)
            menu._dismissHandler = null
          }
        } catch (_) {}
        try { menu.remove() } catch (_) {}
      })
      document.body.appendChild(menu)
      setTimeout(() => {
        function onDoc () {
          try { menu.remove() } catch (_) {}
          try { document.removeEventListener('click', onDoc) } catch (_) {}
          menu._dismissHandler = null
        }
        menu._dismissHandler = onDoc
        document.addEventListener('click', onDoc)
      }, 0)
    })

    const downloadBtn = document.createElement('button')
    downloadBtn.type = 'button'
    downloadBtn.className = 'sqlite-notebook-btn-secondary sqlite-notebook-export-btn'
    downloadBtn.textContent = '↓ Export'
    downloadBtn.title = 'Export query results'

    downloadBtn.addEventListener('click', () => {
      if (!cellState.lastResult) {
        window.alert('No results to export. Run the query first.')
        return
      }
      const format = cellState.exportFormat || 'csv'
      const backend = window.SQLiteBackend
      const result = cellState.lastResult
      const cellName = cellState.titleEl?.textContent || cellState.id || 'result'
      const safeName = cellName.replace(/[^a-zA-Z0-9_-]/g, '_')

      try {
        if (backend && typeof backend.downloadAs === 'function') {
          // Use backend's downloadAs if available
          const fmt = format === 'json-pretty' ? 'json' : format
          backend.downloadAs(result, fmt, `${safeName}.${fmt === 'json' ? 'json' : 'csv'}`)
        } else {
          // Fallback export
          let content, mimeType, ext
          if (format === 'csv') {
            content = exportResultToCsv(result)
            mimeType = 'text/csv'
            ext = 'csv'
          } else {
            const pretty = format === 'json-pretty'
            content = exportResultToJson(result, pretty)
            mimeType = 'application/json'
            ext = 'json'
          }
          triggerDownload(content, mimeType, `${safeName}.${ext}`)
        }
      } catch (error) {
        console.error('[SQLiteNotebook] Export failed:', error)
        window.alert('Export failed: ' + (error.message || String(error)))
      }
    })

    const exportApi = resolveDocumentExportAPI()
    const canExportToDocument = !!exportApi
    try {
      if (canExportToDocument) {
        window.debug?.info?.('SQLiteNotebookRightPane', 'createExportToolbar:documentExportAvailable', {
          hasWindowApi: !!(window.DocumentExportAPI && window.DocumentExportAPI.exportSqlToDocument),
          hasCommonApi: !!(window.Common && window.Common.r7code && window.Common.r7code.DocumentExportAPI),
          hasParentApi: !!(window.parent && window.parent !== window &&
            window.parent.Common && window.parent.Common.r7code &&
            window.parent.Common.r7code.DocumentExportAPI)
        })
        window.LogService?.logInfo?.('SQLiteNotebookRightPane', 'createExportToolbar:documentExportAvailable', {})
      } else {
        window.debug?.info?.('SQLiteNotebookRightPane', 'createExportToolbar:documentExportMissing', {})
      }
    } catch (_) {}

    let documentBtn = null
    if (canExportToDocument) {
      documentBtn = document.createElement('button')
      documentBtn.type = 'button'
      documentBtn.className = 'sqlite-notebook-btn-secondary sqlite-notebook-export-doc-btn'
      documentBtn.textContent = 'Export to document'
      documentBtn.title = 'Export full query result to active sheet'

      documentBtn.addEventListener('click', async () => {
        try {
          window.debug?.info?.('SQLiteNotebookRightPane', 'exportToDocument:click', {
            cellId: cellState && cellState.id
          })
          window.LogService?.logInfo?.('SQLiteNotebookRightPane', 'exportToDocument:click', {
            cellId: cellState && cellState.id
          })
        } catch (_) {}

        const api = resolveDocumentExportAPI()
        if (!api || typeof api.exportSqlToDocument !== 'function') {
          window.alert('Document export API not available in this context.')
          try {
            window.LogService?.logError?.('SQLiteNotebookRightPane', 'exportToDocument:apiMissing', {
              hasWindowApi: !!(window.DocumentExportAPI && window.DocumentExportAPI.exportSqlToDocument),
              hasCommonApi: !!(window.Common && window.Common.r7code && window.Common.r7code.DocumentExportAPI),
              hasParentApi: !!(window.parent && window.parent !== window &&
                window.parent.Common && window.parent.Common.r7code &&
                window.parent.Common.r7code.DocumentExportAPI)
            })
          } catch (_) {}
          return
        }

        const sql = getSqlForCell(cellState)
        const trimmed = typeof sql === 'string' ? sql.trim() : ''
        if (!trimmed) {
          window.alert('Enter a SQL query before exporting to document.')
          try {
            window.LogService?.logWarn?.('SQLiteNotebookRightPane', 'exportToDocument:emptySql', {
              cellId: cellState && cellState.id
            })
          } catch (_) {}
          return
        }

        const defaultName = (cellState.titleEl && cellState.titleEl.textContent) || 'Result'
        const suggested = defaultName.replace(/[^a-zA-Z0-9_]/g, '_') || 'Result'
        const rawName = window.prompt('Table name for export', suggested)

        let tableName = null
        if (rawName === null) {
          // In some host environments (OnlyOffice modal/iframe), window.prompt
          // may be blocked or auto-cancelled. In that case we fall back to
          // the suggested default name instead of aborting silently.
          tableName = suggested
          try {
            window.LogService?.logInfo?.('SQLiteNotebookRightPane', 'exportToDocument:tableNamePromptBypassed', {
              cellId: cellState && cellState.id,
              tableName
            })
          } catch (_) {}
        } else {
          tableName = String(rawName).trim()
        }

        if (!tableName) {
          try {
            if (cellState.statusEl) {
              cellState.statusEl.textContent = 'Export failed: table name is required'
            }
            window.LogService?.logWarn?.('SQLiteNotebookRightPane', 'exportToDocument:tableNameEmpty', {
              cellId: cellState && cellState.id
            })
          } catch (_) {}
          window.alert('Table name is required for export.')
          return
        }

        try {
          try {
            window.LogService?.logInfo?.('SQLiteNotebookRightPane', 'exportToDocument:start', {
              tableName,
              sqlPreview: trimmed.slice(0, 80)
            })
          } catch (_) {}
          if (cellState.statusEl) {
            cellState.statusEl.textContent = 'Exporting to document…'
          }

          // Prefer a direct TableExporter path when available so Notebook
          // can export even if the batch bridge is misconfigured. This
          // path uses R7DataService to run SQL and TableExporter to write
          // directly into the active worksheet.
          const TableExporterCtor = window.TableExporter
          const svc = window.R7DataService || (window.Common && window.Common.r7code && window.Common.r7code.R7DataService) || null
          const canDirectExport = !!(TableExporterCtor && svc && window.Asc && window.Asc.plugin && typeof window.Asc.plugin.callCommand === 'function')

          if (canDirectExport) {
            try {
              window.LogService?.logInfo?.('SQLiteNotebookRightPane', 'exportToDocument:directExportPath', {
                tableName
              })
            } catch (_) {}
            const fullResp = await svc.runQuery(trimmed, { paging: { auto: false } })
            if (!fullResp || fullResp.ok === false) {
              const msg = fullResp && fullResp.error && fullResp.error.message
                ? fullResp.error.message
                : 'SQL execution failed before export'
              if (cellState.statusEl) {
                cellState.statusEl.textContent = 'Export failed: ' + msg
              }
              window.alert('Export failed: ' + msg)
              try {
                window.LogService?.logError?.('SQLiteNotebookRightPane', 'exportToDocument:directExportSqlFailed', {
                  tableName,
                  message: msg
                })
              } catch (_) {}
              return
            }

            const result = fullResp.result || {}
            const columns = Array.isArray(result.columns) ? result.columns : []
            const rows = Array.isArray(result.rows) ? result.rows : []
            const meta = columns.map((name) => ({ name, type: 'text' }))
            const exportPayload = {
              meta,
              data: rows,
              tableName,
              // For Notebook exports we always start at A1 on the
              // active sheet so the user immediately sees the result.
              reportCoordinates: { sheetName: null, beginCell: 'A1' }
            }

            const exporter = new TableExporterCtor()
            exporter.fillTableIncremental(exportPayload, (res) => {
              const ok = res && res.success
              const msg = res && res.error
              if (!ok) {
                const text = msg || 'Unknown host export error'
                if (cellState.statusEl) {
                  cellState.statusEl.textContent = 'Export failed: ' + text
                }
                window.alert('Export failed: ' + text)
                try {
                  window.LogService?.logError?.('SQLiteNotebookRightPane', 'exportToDocument:directExportFailed', {
                    tableName,
                    message: text
                  })
                } catch (_) {}
              } else {
                if (cellState.statusEl) {
                  cellState.statusEl.textContent = 'Exported to document'
                }
                try {
                  window.LogService?.logInfo?.('SQLiteNotebookRightPane', 'exportToDocument:directExportComplete', {
                    tableName,
                    rowsInserted: res && res.rowsInserted
                  })
                } catch (_) {}
              }
            })
            return
          }

          const response = await api.exportSqlToDocument(trimmed, {
            tableName,
            closeAfter: false
          })
          if (!response || response.ok === false) {
            const message = response && response.error && response.error.message
              ? response.error.message
              : 'Unknown export error'
            if (cellState.statusEl) {
              cellState.statusEl.textContent = 'Export failed: ' + message
            }
            window.alert('Export failed: ' + message)
            try {
              window.LogService?.logError?.('SQLiteNotebookRightPane', 'exportToDocument:failed', {
                tableName,
                message,
                errorCode: response && response.error && response.error.code
              })
            } catch (_) {}
          } else {
            if (cellState.statusEl) {
              cellState.statusEl.textContent = 'Exported to document'
            }
            try {
              window.LogService?.logInfo?.('SQLiteNotebookRightPane', 'exportToDocument:complete', {
                tableName
              })
            } catch (_) {}
          }
        } catch (error) {
          const message = error && error.message ? error.message : String(error)
          if (cellState.statusEl) {
            cellState.statusEl.textContent = 'Export failed: ' + message
          }
          window.alert('Export failed: ' + message)
          try {
            window.LogService?.logError?.('SQLiteNotebookRightPane', 'exportToDocument:exception', error, {
              tableName,
              message
            })
          } catch (_) {}
        }
      })
    }

    toolbar.appendChild(formatBtn)
    toolbar.appendChild(downloadBtn)
    if (documentBtn) {
      toolbar.appendChild(documentBtn)
    }
    return toolbar
  }

  function exportResultToCsv (result) {
    const columns = Array.isArray(result.columns) ? result.columns : []
    const rows = Array.isArray(result.rows) ? result.rows : []

    const escape = (val) => {
      if (val === null || val === undefined) return ''
      const str = String(val)
      if (str.includes(',') || str.includes('"') || str.includes('\n')) {
        return '"' + str.replace(/"/g, '""') + '"'
      }
      return str
    }

    const header = columns.map(escape).join(',')
    const dataRows = rows.map(row => row.map(escape).join(','))
    return [header, ...dataRows].join('\n')
  }

  function exportResultToJson (result, pretty) {
    const columns = Array.isArray(result.columns) ? result.columns : []
    const rows = Array.isArray(result.rows) ? result.rows : []
    const data = { columns, rows }
    return pretty ? JSON.stringify(data, null, 2) : JSON.stringify(data)
  }

  function triggerDownload (content, mimeType, fileName) {
    const blob = new Blob([content], { type: mimeType })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = fileName
    document.body.appendChild(a)
    a.click()
    setTimeout(() => {
      try {
        document.body.removeChild(a)
        URL.revokeObjectURL(url)
      } catch (_) {}
    }, 0)
  }

  function getClient () {
    const ctor = window.SQLiteNotebookClient
    if (ctor && typeof ctor.getSingleton === 'function') {
      return ctor.getSingleton()
    }
    const backend = window.SQLiteBackend
    return {
      connection: {
        run: async function (sql, options) {
          const opts = options || {}
          const result = backend && typeof backend.run === 'function'
            ? await backend.run(sql, opts)
            : { columns: [], rows: [] }
          return result
        }
      }
    }
  }

  function syncCellsToWorkspace () {
    try {
      const host = window.SQLiteNotebookNotebookHost
      const store = window.SQLiteNotebookWorkspaceStore
      if (host && store && typeof host.getCells === 'function' && typeof store.saveCellsForActive === 'function') {
        const cells = host.getCells()
        store.saveCellsForActive(cells)
      }
    } catch (_) {}
  }

  function updateGenerateMacroButtonState (cell) {
    if (!cell || !cell.generateMacroBtn) return
    const btn = cell.generateMacroBtn
    const sql = getSqlForCell(cell)
    const hasSql = typeof sql === 'string' && sql.trim().length > 0
    const isRunning = !!cell.isRunning
    const generatorAvailable = typeof window !== 'undefined' &&
      !!window.SQLiteNotebookMacroGenerator &&
      typeof window.SQLiteNotebookMacroGenerator.generateFromCell === 'function'

    const enabled = generatorAvailable && !isRunning && hasSql
    btn.disabled = !enabled

    try {
      console.log('[SQLiteNotebook] updateGenerateMacroButtonState', {
        cellId: cell.id,
        hasSql,
        isRunning,
        generatorAvailable,
        enabled,
        btnDisabled: !!btn.disabled
      })
    } catch (_) {}

    if (!enabled) {
      if (!generatorAvailable) {
        btn.title = 'Macro generator is not available in this build'
      } else if (isRunning) {
        btn.title = 'Wait for the current run to finish before generating a macro'
      } else if (!hasSql) {
        btn.title = 'Enter SQL in this cell to generate a macro'
      } else {
        btn.title = 'Generate macro from last successful result'
      }
    } else {
      btn.title = 'Generate macro from last successful result'
    }
  }

  async function handleGenerateMacroClick (state, cell) {
    void state
    if (!cell) return

    try {
      console.log('[SQLiteNotebook] handleGenerateMacroClick:start', {
        cellId: cell.id,
        hasLastSuccessfulSql: !!(cell.lastSuccessfulSql && cell.lastSuccessfulSql.trim()),
        hasStatusEl: !!cell.statusEl
      })
    } catch (_) {}

    const generator = typeof window !== 'undefined'
      ? window.SQLiteNotebookMacroGenerator
      : null
    if (!generator || typeof generator.generateFromCell !== 'function') {
      try {
        window.LogService?.logError?.('SQLiteNotebook', 'generateMacro:generator-missing')
      } catch (_) {}
      window.alert('Macro generator is not available in this build.')
      return
    }

    const sql = typeof cell.lastSuccessfulSql === 'string' && cell.lastSuccessfulSql.trim()
      ? cell.lastSuccessfulSql
      : getSqlForCell(cell)
    const trimmed = typeof sql === 'string' ? sql.trim() : ''
    if (!trimmed) {
      try {
        window.LogService?.logWarning?.('SQLiteNotebook', 'generateMacro:empty-sql')
      } catch (_) {}
      window.alert('Run this cell successfully before generating a macro.')
      return
    }

    const titleText = cell.titleEl && cell.titleEl.textContent
      ? cell.titleEl.textContent
      : cell.id || 'NotebookQuery'
    const defaultMacroName = titleText.replace(/[^a-zA-Z0-9_]+/g, '_') || 'SQLiteNotebookQuery'
    let macroName = window.prompt('Name for generated macro', defaultMacroName)
    if (!macroName || !macroName.trim()) {
      try {
        window.LogService?.logInfo?.('SQLiteNotebook', 'generateMacro:using-default-name', {
          reason: 'empty-or-cancelled',
          defaultMacroName
        })
      } catch (_) {}
      macroName = defaultMacroName
    }

    const exportApi = window.DocumentExportAPI
    const canExport = !!(exportApi && typeof exportApi.exportResultToDocument === 'function')
    let tableName = null
    let exportSheetName = null
    let exportBeginCell = null
    if (canExport) {
      const defaultTable = titleText.replace(/[^a-zA-Z0-9_]+/g, '_') || 'Result'
      const input = window.prompt('Table name for export (leave empty to skip export)', defaultTable)
      if (input && input.trim()) {
        tableName = input.trim()

        const sheetInput = window.prompt('Sheet name for export (leave empty for active sheet)', '')
        if (sheetInput && sheetInput.trim()) {
          exportSheetName = sheetInput.trim()
        }

        const defaultCell = 'A1'
        const cellInput = window.prompt('Top-left cell for export (e.g. A1). Leave empty for A1', defaultCell)
        if (cellInput && cellInput.trim()) {
          exportBeginCell = cellInput.trim()
        }
      }
    }

    const store = window.SQLiteNotebookWorkspaceStore
    let workspaceName = ''
    try {
      if (store && typeof store.getActiveWorkspace === 'function') {
        const ws = store.getActiveWorkspace()
        workspaceName = ws && ws.name
      }
    } catch (_) {}

    const backend = window.SQLiteBackend
    let activeSourceId = null
    try {
      if (backend && typeof backend.getActiveSource === 'function') {
        activeSourceId = backend.getActiveSource()
      }
    } catch (_) {}

    let workbookSources = []
    try {
      if (store && typeof store.listWorkbookSources === 'function') {
        const list = store.listWorkbookSources() || []
        workbookSources = Array.isArray(list) ? list : []
      }
    } catch (_) {}

    const exportToDocument = !!tableName

    try {
      console.log('[SQLiteNotebook] handleGenerateMacroClick:before-generate', {
        cellId: cell.id,
        macroName,
        exportToDocument,
        exportSheetName,
        exportBeginCell,
        hasActiveSourceId: !!activeSourceId
      })
    } catch (_) {}

    if (cell.statusEl) {
      cell.statusEl.textContent = 'Generating macro…'
    }

    try {
      window.LogService?.logInfo?.('SQLiteNotebook', 'generateMacro:start', {
        macroName,
        hasTableName: !!tableName,
        exportToDocument,
        exportSheetName,
        exportBeginCell,
        hasActiveSourceId: !!activeSourceId,
        workbookSourcesCount: Array.isArray(workbookSources) ? workbookSources.length : null
      })
    } catch (_) {}

    const result = await generator.generateFromCell({
      sql: trimmed,
      macroName,
      tableName,
      exportSheetName,
      exportBeginCell,
      workspaceName,
      cellTitle: titleText,
      activeSourceId,
      workbookSources,
      exportToDocument
    })

    if (!result || result.ok === false) {
      const message = result && result.error && result.error.message
        ? result.error.message
        : 'Unknown error during macro generation'
      try {
        window.LogService?.logError?.('SQLiteNotebook', 'generateMacro:failed', {
          macroName,
          message,
          rawResult: result || null
        })
      } catch (_) {}
      if (cell.statusEl) {
        cell.statusEl.textContent = 'Macro generation failed: ' + message
      }
      window.alert('Macro generation failed: ' + message)
      return
    }

    try {
      console.log('[SQLiteNotebook] handleGenerateMacroClick:success', {
        cellId: cell.id,
        macroName: result.macroName || macroName
      })
    } catch (_) {}

    try {
      window.LogService?.logInfo?.('SQLiteNotebook', 'generateMacro:success', {
        macroName: result.macroName || macroName
      })
    } catch (_) {}

    if (cell.statusEl) {
      cell.statusEl.textContent = 'Macro generated: ' + (result.macroName || macroName)
    }
  }

  function scheduleSyncFromEditors () {
    try {
      if (editorSyncTimer) {
        clearTimeout(editorSyncTimer)
      }
      editorSyncTimer = setTimeout(() => {
        editorSyncTimer = null
        syncCellsToWorkspace()
      }, 300)
    } catch (_) {}
  }

  function beginCellRename (cellState) {
    const titleEl = cellState && cellState.titleEl
    if (!titleEl || titleEl._renaming) return
    const current = titleEl.textContent || ''
    const input = document.createElement('input')
    input.type = 'text'
    input.className = 'sqlite-notebook-cell-rename-input'
    input.value = current
    titleEl.textContent = ''
    titleEl.appendChild(input)
    titleEl._renaming = true

    const commit = () => {
      const next = String(input.value || '').trim()
      titleEl.removeChild(input)
      delete titleEl._renaming
      titleEl.textContent = next || current || cellState.id || 'Cell'
    }

    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault()
        commit()
      } else if (event.key === 'Escape') {
        event.preventDefault()
        titleEl.removeChild(input)
        delete titleEl._renaming
        titleEl.textContent = current
      }
    })
    input.addEventListener('blur', () => {
      if (titleEl._renaming) commit()
    })

    setTimeout(() => {
      try {
        input.focus()
        input.select()
      } catch (_) {}
    }, 0)
  }

  function copyCell (state, cellState) {
    if (!state || !state.cellsContainer || !cellState) return
    const container = state.cellsContainer
    const sql = getSqlForCell(cellState)
    const titleText = cellState.titleEl && cellState.titleEl.textContent
      ? cellState.titleEl.textContent + ' copy'
      : ''
    createCell(state, container, sql)
    const newCell = state.cells[state.cells.length - 1]
    if (newCell && newCell.titleEl && titleText) {
      newCell.titleEl.textContent = titleText
    }
    syncCellsToWorkspace()
  }

  function deleteCell (state, cellState) {
    if (!state || !cellState) return
    const cells = state.cells || []
    const idx = cells.indexOf(cellState)
    if (idx === -1) return
    try {
      if (cellState.cellEl && cellState.cellEl.parentNode) {
        cellState.cellEl.parentNode.removeChild(cellState.cellEl)
      }
    } catch (_) {}
    cells.splice(idx, 1)
    if (!cells.length && state.cellsContainer) {
      createCell(state, state.cellsContainer, "SELECT 1 AS id, 'hello' AS value;")
    }
    syncCellsToWorkspace()
  }

  function showCellContextMenu (event, state, cellState) {
    removeExplorerContextMenus()
    const menu = document.createElement('div')
    menu.className = 'explorer-context-menu'
    const x = event.clientX
    const y = event.clientY
    menu.style.left = x + 'px'
    menu.style.top = y + 'px'
    menu.innerHTML = `
      <div class="menu-item" data-action="rename-cell">Rename Cell</div>
      <div class="menu-item" data-action="copy-cell">Copy Cell</div>
      <div class="menu-item" data-action="delete-cell">Delete Cell</div>
    `
    menu.addEventListener('click', (e) => {
      const action = e.target && e.target.getAttribute && e.target.getAttribute('data-action')
      if (!action) return
      if (action === 'rename-cell') {
        beginCellRename(cellState)
      } else if (action === 'copy-cell') {
        copyCell(state, cellState)
      } else if (action === 'delete-cell') {
        deleteCell(state, cellState)
      }
      try {
        if (menu._dismissHandler) {
          document.removeEventListener('click', menu._dismissHandler)
          menu._dismissHandler = null
        }
      } catch (_) {}
      try { menu.remove() } catch (_) {}
    })
    document.body.appendChild(menu)
    setTimeout(() => {
      function onDoc () {
        try { menu.remove() } catch (_) {}
        try { document.removeEventListener('click', onDoc) } catch (_) {}
        menu._dismissHandler = null
      }
      menu._dismissHandler = onDoc
      document.addEventListener('click', onDoc)
    }, 0)
  }

  function setCellCollapsed (cellState, collapsed) {
    if (!cellState) return
    const body = [
      cellState.textareaEl,
      cellState.statusEl,
      cellState.pagerEl,
      cellState.resultsEl,
      cellState.exportToolbarEl,  // ADR-081: Include export toolbar in collapse
      cellState.inspectorWrapEl
    ]
    body.forEach((node) => {
      if (!node) return
      node.style.display = collapsed ? 'none' : ''
    })
    cellState.collapsed = !!collapsed
    const btn = cellState.collapseBtn
    if (btn) {
      // Use explicit unicode escapes to stay consistent with sidebar arrows.
      btn.textContent = collapsed ? '\u25B6' : '\u25BC' // ▶ / ▼
      btn.title = collapsed ? 'Expand cell' : 'Collapse cell'
    }
  }

  function updatePagerUi (cellState) {
    if (!cellState || !cellState.pagerEl || !cellState.pagerLabelEl || !cellState.pagerPrevBtn) {
      return
    }
    const shouldShow = !!cellState.isPaged
    cellState.pagerEl.style.display = shouldShow ? 'flex' : 'none'
    if (!shouldShow) return

    const pageIndex = Number.isFinite(cellState.page) && cellState.page >= 0
      ? cellState.page
      : 0
    cellState.pagerLabelEl.textContent = `Page ${pageIndex + 1}`
    cellState.pagerPrevBtn.disabled = pageIndex === 0
  }

  function createCell (state, container, initialSql) {
    const cells = state.cells
    const id = `cell-${cells.length + 1}`
    const cellState = {
      id,
      editorKey: null,
      textareaEl: null,
      statusEl: null,
      resultsEl: null,
      cellEl: null,
      titleEl: null,
      collapseBtn: null,
      collapsed: false,
      lastResult: null,              // ADR-081: Store last result for export
      lastSuccessfulResult: null,    // ADR-087: Last successful result snapshot for macro generation
      lastSuccessfulSql: null,       // ADR-087: Last successful SQL (pre-paging)
      exportToolbarEl: null,         // ADR-081: Export toolbar element
      exportFormat: 'csv',
      pagerEl: null,
      pagerLabelEl: null,
      pagerPrevBtn: null,
      pagerNextBtn: null,
      isPaged: false,
      lastSqlText: null,
      page: 0,
      pageSize: 2000,
      isRunning: false,              // ADR-087: Track run-in-progress for button state
      generateMacroBtn: null         // ADR-087: "Generate macro" button
    }

    const cellEl = document.createElement('div')
    cellEl.className = 'sqlite-notebook-cell'

    const header = document.createElement('div')
    header.className = 'sqlite-notebook-cell-header'
    const title = document.createElement('div')
    title.className = 'sqlite-notebook-cell-title'
    title.textContent = `Cell ${cells.length + 1}`
    const actions = document.createElement('div')
    actions.className = 'sqlite-notebook-cell-actions'
    const collapseBtn = document.createElement('button')
    collapseBtn.type = 'button'
    collapseBtn.className = 'sqlite-notebook-cell-collapse-btn'
    collapseBtn.textContent = '▾'
    collapseBtn.title = 'Collapse cell'
    actions.appendChild(collapseBtn)
    const runBtn = document.createElement('button')
    runBtn.type = 'button'
    runBtn.className = 'sqlite-notebook-btn-primary'
    runBtn.textContent = 'Run'
    actions.appendChild(runBtn)

    const generateBtn = document.createElement('button')
    generateBtn.type = 'button'
    generateBtn.className = 'sqlite-notebook-btn-secondary sqlite-notebook-generate-macro-btn'
    generateBtn.textContent = 'Generate macro'
    generateBtn.disabled = true
    actions.appendChild(generateBtn)
    header.appendChild(title)
    header.appendChild(actions)

    const textarea = document.createElement('textarea')
    textarea.rows = 5
    textarea.className = 'sqlite-notebook-sql'
    textarea.value = initialSql || ''
    textarea.addEventListener('keydown', (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
        event.preventDefault()
        runCell(state, cellState)
      }
    })

    const status = document.createElement('div')
    status.className = 'sqlite-notebook-status'

    const pager = document.createElement('div')
    pager.className = 'sqlite-notebook-pager'
    pager.style.display = 'none'

    const prevBtn = document.createElement('button')
    prevBtn.type = 'button'
    prevBtn.className = 'sqlite-notebook-btn-secondary sqlite-notebook-pager-prev'
    prevBtn.textContent = 'Prev'
    prevBtn.addEventListener('click', () => {
      if (cellState.page > 0) {
        cellState.page -= 1
        runCell(state, cellState)
      }
    })

    const pagerLabel = document.createElement('span')
    pagerLabel.className = 'sqlite-notebook-pager-label'
    pagerLabel.textContent = 'Page 1'

    const nextBtn = document.createElement('button')
    nextBtn.type = 'button'
    nextBtn.className = 'sqlite-notebook-btn-secondary sqlite-notebook-pager-next'
    nextBtn.textContent = 'Next'
    nextBtn.addEventListener('click', () => {
      cellState.page += 1
      runCell(state, cellState)
    })

    pager.appendChild(prevBtn)
    pager.appendChild(pagerLabel)
    pager.appendChild(nextBtn)

    const table = document.createElement('table')
    table.className = 'sqlite-notebook-results'

    const inspectorWrap = document.createElement('div')
    inspectorWrap.className = 'sqlite-notebook-cell-inspector'
    inspectorWrap.style.display = 'none'
    const inspectorTitle = document.createElement('div')
    inspectorTitle.className = 'sqlite-notebook-cell-inspector-title'
    inspectorTitle.textContent = 'Inspector'
    const inspectorList = document.createElement('div')
    inspectorList.className = 'sqlite-notebook-cell-inspector-list'
    inspectorList.textContent = 'Run this cell to see column statistics.'
    inspectorWrap.appendChild(inspectorTitle)
    inspectorWrap.appendChild(inspectorList)

    // ADR-081: Create export toolbar
    const exportToolbar = createExportToolbar(cellState)

    cellState.cellEl = cellEl
    cellState.titleEl = title
    cellState.textareaEl = textarea
    cellState.statusEl = status
    cellState.pagerEl = pager
    cellState.pagerLabelEl = pagerLabel
    cellState.pagerPrevBtn = prevBtn
    cellState.pagerNextBtn = nextBtn
    cellState.resultsEl = table
    cellState.inspectorWrapEl = inspectorWrap
    cellState.inspectorListEl = inspectorList
    cellState.collapseBtn = collapseBtn
    cellState.exportToolbarEl = exportToolbar
    cellState.generateMacroBtn = generateBtn

    runBtn.addEventListener('click', () => runCell(state, cellState))

    generateBtn.addEventListener('click', () => {
      try {
        // Basic console logging so we can see clicks even if LogService is unavailable.
        console.log('[SQLiteNotebook] generateMacro:click', {
          cellId: cellState.id,
          title: cellState.titleEl && cellState.titleEl.textContent,
          btnDisabled: !!generateBtn.disabled
        })
      } catch (_) {}
      handleGenerateMacroClick(state, cellState)
    })

    collapseBtn.addEventListener('click', () => {
      setCellCollapsed(cellState, !cellState.collapsed)
    })

    header.addEventListener('contextmenu', (event) => {
      event.preventDefault()
      event.stopPropagation()
      showCellContextMenu(event, state, cellState)
    })

    cellEl.appendChild(header)
    cellEl.appendChild(textarea)
    cellEl.appendChild(status)
    cellEl.appendChild(pager)
    cellEl.appendChild(table)
    cellEl.appendChild(exportToolbar)   // ADR-081: Export toolbar after results
    cellEl.appendChild(inspectorWrap)

    container.appendChild(cellEl)
    cells.push(cellState)

    // Optional CodeMirror integration per ADR-082
    if (hasCodeMirrorEditor()) {
      try {
        const host = document.createElement('div')
        host.className = 'sqlite-notebook-sql-host'
        // Insert host before the textarea; hide textarea when CodeMirror is active.
        cellEl.insertBefore(host, textarea)
        cellState.editorKey = cellState.id
        const schemaTables = getNotebookSchema() || {}
        window.CodeMirrorEditor.createEditor(
          host,
          cellState.editorKey,
          initialSql || '',
          false,
          { tables: schemaTables }
        ).then((editor) => {
          try {
            if (editor && typeof editor.addKeyMap === 'function') {
              editor.addKeyMap({
                'Ctrl-Enter': () => { runCell(state, cellState) },
                'Cmd-Enter': () => { runCell(state, cellState) }
              })
            }
            host.addEventListener('codemirror-change', () => {
              scheduleSyncFromEditors()
            })
            // Hide the backing textarea once CodeMirror is ready.
            textarea.style.display = 'none'
          } catch (_) {}
        }).catch(() => {
          try {
            host.remove()
          } catch (_) {}
          cellState.editorKey = null
        })
      } catch (_) {}
    }
  }

  async function runCell (state, cell) {
    const hasPerf = typeof performance !== 'undefined' &&
      typeof performance.mark === 'function' &&
      typeof performance.measure === 'function'
    if (hasPerf) {
      try { performance.mark('notebook:run:start') } catch (_) {}
    }
    const originalSql = getSqlForCell(cell)
    const normalizedSql = typeof originalSql === 'string' ? originalSql : ''

    if (cell.lastSqlText !== normalizedSql) {
      cell.page = 0
      cell.lastSqlText = normalizedSql
    }

    try {
      const trimmed = typeof normalizedSql === 'string' ? normalizedSql.trim() : ''
      const isSelect = looksLikeSelectQuery(trimmed)
      if (isSelect && typeof window !== 'undefined' && typeof window.SQLiteNotebookFullLoadSource === 'function') {
        const backend = window.SQLiteBackend
        let activeSourceId = null
        try {
          if (backend && typeof backend.getActiveSource === 'function') {
            activeSourceId = backend.getActiveSource()
          }
        } catch (_) {}

        if (activeSourceId) {
          const store = window.SQLiteNotebookWorkspaceStore
          let meta = null
          try {
            if (store && typeof store.getWorkbookSourceMeta === 'function') {
              meta = store.getWorkbookSourceMeta(activeSourceId)
            }
          } catch (_) {}

          if (meta && meta.kind === 'current-workbook' && meta.loadMode !== 'full') {
            if (cell.statusEl) {
              cell.statusEl.textContent = 'Loading full data from workbook…'
            }
            const ok = await window.SQLiteNotebookFullLoadSource(activeSourceId)
            if (!ok) {
              if (cell.statusEl) {
                cell.statusEl.textContent = 'Full load failed – query cancelled'
              }
              return
            }
          }
        }
      }
    } catch (_) {}

    const sql = buildPagedSql(cell, normalizedSql)
    updatePagerUi(cell)
    cell.isRunning = true
    if (cell.statusEl) {
      cell.statusEl.textContent = 'Running…'
    }
    if (cell.resultsEl) {
      cell.resultsEl.innerHTML = ''
    }
    cell.lastResult = null  // ADR-081: Clear previous result
    updateGenerateMacroButtonState(cell)
    const client = getClient()
    const t0 = (typeof performance !== 'undefined' && performance.now)
      ? performance.now()
      : Date.now()
    try {
      const result = await client.connection.run(sql)
      // Detect backend-level error payloads (single "error" column) and surface clearly.
      if (Array.isArray(result?.columns) &&
        result.columns.length === 1 &&
        result.columns[0] === 'error' &&
        Array.isArray(result.rows) &&
        result.rows.length &&
        Array.isArray(result.rows[0])) {
        const msg = String(result.rows[0][0] != null ? result.rows[0][0] : 'Unknown error')
        cell.lastResult = null
        cell.resultsEl.innerHTML = ''
        if (cell.statusEl) {
          cell.statusEl.textContent = 'Error: ' + msg
        }
        cell.isRunning = false
        updateGenerateMacroButtonState(cell)
        try {
          if (typeof window !== 'undefined' && typeof window.__SQLiteNotebookRecordIssue === 'function') {
            const backend = window.SQLiteBackend
            const sourceId = backend && typeof backend.getActiveSource === 'function'
              ? backend.getActiveSource()
              : null
            let workspaceId = null
            let workspaceName = null
            try {
              const store = window.SQLiteNotebookWorkspaceStore
              if (store && typeof store.getActiveWorkspace === 'function') {
                const ws = store.getActiveWorkspace()
                workspaceId = ws && ws.id
                workspaceName = ws && ws.name
              }
            } catch (_) {}
            window.__SQLiteNotebookRecordIssue({
              type: 'query-error',
              where: 'runCell',
              message: msg,
              sourceId,
              sourceLabel: sourceId || null,
              workspaceId,
              workspaceName
            })
          }
        } catch (_) {}
        return
      }

      try {
        let stats = null
        try {
          const backend = window.SQLiteBackend
          const viewName = result && typeof result.viewName === 'string' && result.viewName
            ? result.viewName
            : null
          if (backend && viewName && typeof backend.profileDataset === 'function') {
            const profile = backend.profileDataset(viewName)
            if (profile && Array.isArray(profile.columns)) {
              stats = profile.columns.map((col) => ({
                index: col.index,
                name: col.name,
                rowCount: col.rowCount || 0,
                nullCount: col.nullCount || 0,
                distinctCount: col.distinctCount || 0,
                distinctPercent: col.distinctPercent || 0,
                numeric: !!col.numeric,
                min: col.min,
                max: col.max
              }))
            }
          }
        } catch (_) {}

        if (!stats) {
          stats = computeColumnStats(result)
        }

        cell.lastResult = result  // ADR-081: Store result for export
        cell.lastSuccessfulResult = result
        cell.lastSuccessfulSql = normalizedSql
        renderResult(cell.resultsEl, result)

        if (cell.inspectorListEl) {
          renderInspectorFromStats(stats, cell.resultsEl, cell.inspectorListEl)
        }
        if (cell.inspectorWrapEl && cell.resultsEl) {
          const thead = cell.resultsEl.querySelector('thead')
          if (thead) {
            thead.addEventListener('mouseenter', () => {
              cell.inspectorWrapEl.style.display = 'block'
            })
            cell.resultsEl.addEventListener('mouseleave', () => {
              cell.inspectorWrapEl.style.display = 'none'
            })
          }
        }
      } catch (_) {}

      try {
        const backend = window.SQLiteBackend
        let label = 'Done'
        if (backend && typeof backend.getBackendType === 'function') {
          const kind = backend.getBackendType()
          if (kind && kind !== 'wasm') {
            label = `Done (${kind} backend)`
          }
        }
        if (cell.statusEl) {
          cell.statusEl.textContent = label
        }
      } catch (_) {
        if (cell.statusEl) {
          cell.statusEl.textContent = 'Done'
        }
      }
      try {
        const t1 = (typeof performance !== 'undefined' && performance.now)
          ? performance.now()
          : Date.now()
        const durationMs = Math.round(t1 - t0)
        const isPaged = !!cell.isPaged
        window.LogService?.logInfo?.('SQLiteNotebook', 'runCell:duration', {
          durationMs,
          isPaged,
          page: cell.page || 0,
          pageSize: cell.pageSize || 2000,
          columns: Array.isArray(result.columns) ? result.columns.length : null,
          rows: Array.isArray(result.rows) ? result.rows.length : null
        })
        if (hasPerf) {
          try {
            performance.mark('notebook:run:end')
            performance.measure('notebook:run', 'notebook:run:start', 'notebook:run:end')
          } catch (_) {}
        }
      } catch (_) {}
    } catch (error) {
      let msg = error && error.message ? error.message : String(error)
      // Provide a more actionable hint when no data source is active.
      if (msg === 'No active data source') {
        msg = 'No active data source. Load a file or attach a source in the sidebar.'
      }
      if (cell.statusEl) {
        cell.statusEl.textContent = 'Error: ' + msg
      }
      cell.isPaged = false
      updatePagerUi(cell)
      try {
        if (typeof window !== 'undefined' && typeof window.__SQLiteNotebookRecordIssue === 'function') {
          const backend = window.SQLiteBackend
          const sourceId = backend && typeof backend.getActiveSource === 'function'
            ? backend.getActiveSource()
            : null
          let workspaceId = null
          let workspaceName = null
          try {
            const store = window.SQLiteNotebookWorkspaceStore
            if (store && typeof store.getActiveWorkspace === 'function') {
              const ws = store.getActiveWorkspace()
              workspaceId = ws && ws.id
              workspaceName = ws && ws.name
            }
          } catch (_) {}
          window.__SQLiteNotebookRecordIssue({
            type: 'query-error',
            where: 'runCell',
            message: msg,
            sourceId,
            sourceLabel: sourceId || null,
            workspaceId,
            workspaceName
          })
        }
      } catch (_) {}
    }
    // Ensure running state is cleared after the run completes (success or failure)
    cell.isRunning = false
    updateGenerateMacroButtonState(cell)
    try {
      const host = window.SQLiteNotebookNotebookHost
      const store = window.SQLiteNotebookWorkspaceStore
      if (host && store && typeof host.getCells === 'function' && typeof store.saveCellsForActive === 'function') {
        const cells = host.getCells()
        store.saveCellsForActive(cells)
      }
    } catch (_) {}
  }

  function renderResult (table, result) {
    const columns = Array.isArray(result.columns) ? result.columns : []
    const allRows = Array.isArray(result.rows) ? result.rows : []
    const MAX_RENDER_ROWS = 5000
    const rows = allRows.length > MAX_RENDER_ROWS
      ? allRows.slice(0, MAX_RENDER_ROWS)
      : allRows
    const truncated = allRows.length > rows.length
    table.innerHTML = ''

    if (!columns.length) {
      const row = document.createElement('tr')
      const cell = document.createElement('td')
      cell.textContent = 'No columns returned by backend'
      row.appendChild(cell)
      table.appendChild(row)
      return
    }

    const thead = document.createElement('thead')
    const headRow = document.createElement('tr')
    const indexTh = document.createElement('th')
    indexTh.className = 'sqlite-notebook-row-index-header'
    indexTh.textContent = '#'
    headRow.appendChild(indexTh)
    columns.forEach((name, idx) => {
      const th = document.createElement('th')
      th.textContent = name
      th.dataset.colIndex = String(idx)
      headRow.appendChild(th)
    })
    thead.appendChild(headRow)
    table.appendChild(thead)

    const tbody = document.createElement('tbody')
    rows.forEach((row, idx) => {
      const tr = document.createElement('tr')
      const indexTd = document.createElement('td')
      indexTd.className = 'sqlite-notebook-row-index-cell'
      indexTd.textContent = String(idx + 1)
      tr.appendChild(indexTd)
      const values = Array.isArray(row) ? row : []
      values.forEach((value, colIdx) => {
        const td = document.createElement('td')
        td.textContent = String(value)
        td.dataset.colIndex = String(colIdx)
        tr.appendChild(td)
      })
      tbody.appendChild(tr)
    })
    if (truncated) {
      const notice = document.createElement('tr')
      const td = document.createElement('td')
      td.colSpan = columns.length + 1
      td.className = 'sqlite-notebook-row-limit-notice'
      td.textContent = `Only first ${rows.length.toLocaleString()} rows rendered in this page for performance.`
      notice.appendChild(td)
      tbody.appendChild(notice)
    }
    table.appendChild(tbody)
  }

  function computeColumnStats (result) {
    const columns = Array.isArray(result.columns) ? result.columns : []
    const rows = Array.isArray(result.rows) ? result.rows : []
    const stats = []

    for (let colIndex = 0; colIndex < columns.length; colIndex++) {
      const name = columns[colIndex]
      let rowCount = 0
      let nullCount = 0
      const distinct = new Set()
      let numericMin = null
      let numericMax = null
      let numericSeen = false

      rows.forEach((row) => {
        const value = Array.isArray(row) ? row[colIndex] : undefined
        rowCount++
        if (value === null || value === undefined) {
          nullCount++
        } else {
          distinct.add(value)
          const num = Number(value)
          if (!Number.isNaN(num)) {
            numericSeen = true
            if (numericMin === null || num < numericMin) numericMin = num
            if (numericMax === null || num > numericMax) numericMax = num
          }
        }
      })

      const distinctCount = distinct.size
      const basis = rowCount > 0 ? rowCount : 1
      const distinctPercent = (distinctCount / basis) * 100

      stats.push({
        index: colIndex,
        name,
        rowCount,
        nullCount,
        distinctCount,
        distinctPercent,
        numeric: numericSeen,
        min: numericMin,
        max: numericMax
      })
    }

    return stats
  }

  function renderInspectorFromStats (stats, resultsTable, container) {
    container.textContent = ''

    if (!stats || !stats.length) {
      const p = document.createElement('p')
      p.style.fontSize = '11px'
      p.style.color = '#bbbbbb'
      p.textContent = 'No columns returned.'
      container.appendChild(p)
      return
    }

    const formatCount = (value) => {
      const n = Number(value)
      if (!Number.isFinite(n)) return String(value)
      if (n >= 1000000) return `${(n / 1000000).toFixed(1)}M`
      if (n >= 1000) return `${Math.round(n / 1000)}K`
      return n.toLocaleString()
    }

    stats.forEach((stat) => {
      const item = document.createElement('div')
      item.className = 'sqlite-notebook-inspector-column'
      item.dataset.colIndex = String(stat.index)

      const nameEl = document.createElement('div')
      nameEl.className = 'sqlite-notebook-inspector-column-name'
      nameEl.textContent = stat.name

      const metricsEl = document.createElement('div')
      metricsEl.className = 'sqlite-notebook-inspector-column-metrics'

      const approxDistinct = formatCount(stat.distinctCount)
      const percent = Number.isFinite(stat.distinctPercent)
        ? `${Math.round(stat.distinctPercent)}%`
        : ''

      metricsEl.textContent = `≈ ${approxDistinct} distinct • ${percent} of rows`

      item.appendChild(nameEl)
      item.appendChild(metricsEl)
      container.appendChild(item)
    })

    container.querySelectorAll('.sqlite-notebook-inspector-column').forEach((node) => {
      node.addEventListener('click', () => {
        const idx = node.dataset.colIndex
        highlightColumn(resultsTable, idx)
      })
    })
  }

  function highlightColumn (resultsTable, colIndex) {
    if (colIndex == null) return
    const idx = String(colIndex)
    if (!resultsTable) return
    resultsTable.querySelectorAll('[data-col-index]').forEach((cell) => {
      cell.classList.toggle('sqlite-notebook-col-highlight', cell.dataset.colIndex === idx)
    })
  }

  function ensureRoot (ctx) {
    const container = ctx?.container
      || document.getElementById('sqlite-notebook-pane-root')
    if (!container) return null
    let root = container.querySelector('.sqlite-notebook-root')
    if (!root) {
      root = document.createElement('div')
      root.className = 'sqlite-notebook-root'
      root.innerHTML = `
        <div class="sqlite-notebook-header"></div>
        <div class="sqlite-notebook-cells" id="sqlite-notebook-cells"></div>
        <div class="sqlite-notebook-add-row">
          <button type="button" class="sqlite-notebook-btn-primary" id="sqlite-notebook-add-cell-btn">+ Add Cell</button>
        </div>
      `
      container.appendChild(root)
    }
    try {
      const header = root.querySelector('.sqlite-notebook-header')
      if (header) {
        header.textContent = getBackendHeaderText()
      }
    } catch (_) {}
    return root
  }

  function mountNotebook (ctx) {
    const hasPerf = typeof performance !== 'undefined' &&
      typeof performance.mark === 'function' &&
      typeof performance.measure === 'function'
    if (hasPerf) {
      try { performance.mark('notebook:open:start') } catch (_) {}
    }
    const root = ensureRoot(ctx)
    if (!root) return
    const cellsContainer = root.querySelector('#sqlite-notebook-cells')
    const addBtn = root.querySelector('#sqlite-notebook-add-cell-btn')
    if (!cellsContainer || !addBtn) return

    const state = notebookState
    state.cells = []
    state.cellsContainer = cellsContainer

    let defs = [{ sql: "SELECT 1 AS id, 'hello' AS value;" }]
    try {
      const store = window.SQLiteNotebookWorkspaceStore
      if (store && typeof store.getActiveWorkspace === 'function') {
        const ws = store.getActiveWorkspace()
        if (ws && Array.isArray(ws.cells) && ws.cells.length) {
          defs = ws.cells
        }
      }
    } catch (_) {}

    defs.forEach((def) => {
      createCell(state, cellsContainer, typeof def?.sql === 'string' ? def.sql : '')
    })

    addBtn.addEventListener('click', () => {
      createCell(state, cellsContainer, '')
      try {
        const host = window.SQLiteNotebookNotebookHost
        const store = window.SQLiteNotebookWorkspaceStore
        if (host && store && typeof host.getCells === 'function' && typeof store.saveCellsForActive === 'function') {
          const cells = host.getCells()
          store.saveCellsForActive(cells)
        }
      } catch (_) {}
    })
    if (hasPerf) {
      try {
        performance.mark('notebook:open:end')
        performance.measure('notebook:open', 'notebook:open:start', 'notebook:open:end')
      } catch (_) {}
    }
  }

  window.ModuleViews['sqlite-notebook-pane'] = {
    mount (container, ctx) {
      const context = Object.assign({}, ctx || {}, { container })
      mountNotebook(context)
    },
    update (ctx) {
      void ctx
    },
    unmount (container) {
      void container
      try {
        if (editorSyncTimer) {
          clearTimeout(editorSyncTimer)
          editorSyncTimer = null
        }
      } catch (_) {}
      try {
        removeExplorerContextMenus()
      } catch (_) {}
      try {
        if (hasCodeMirrorEditor() && window.CodeMirrorEditor && typeof window.CodeMirrorEditor.destroyEditor === 'function') {
          const cells = Array.isArray(notebookState.cells) ? notebookState.cells : []
          cells.forEach((cell) => {
            if (cell && cell.editorKey) {
              try {
                window.CodeMirrorEditor.destroyEditor(cell.editorKey)
              } catch (_) {}
            }
          })
        }
      } catch (_) {}
      notebookState.cells = []
      notebookState.cellsContainer = null
    }
  }

  const notebookHost = {
    getCells () {
      const cells = Array.isArray(notebookState.cells) ? notebookState.cells : []
      return cells.map((cell) => ({
        sql: getSqlForCell(cell)
      }))
    },
    reloadFromActiveWorkspace () {
      // Dispose existing CodeMirror editors before recreating cells.
      try {
        if (hasCodeMirrorEditor() && window.CodeMirrorEditor && typeof window.CodeMirrorEditor.destroyEditor === 'function') {
          const cells = Array.isArray(notebookState.cells) ? notebookState.cells : []
          cells.forEach((cell) => {
            if (cell && cell.editorKey) {
              try {
                window.CodeMirrorEditor.destroyEditor(cell.editorKey)
              } catch (_) {}
            }
          })
        }
      } catch (_) {}
      try {
        if (editorSyncTimer) {
          clearTimeout(editorSyncTimer)
          editorSyncTimer = null
        }
      } catch (_) {}

      const store = window.SQLiteNotebookWorkspaceStore
      if (!store || typeof store.getActiveWorkspace !== 'function') return
      const ws = store.getActiveWorkspace()
      const defs = ws && Array.isArray(ws.cells) && ws.cells.length
        ? ws.cells
        : [{ sql: "SELECT 1 AS id, 'hello' AS value;" }]
      const container = notebookState.cellsContainer
        || (document.getElementById('sqlite-notebook-pane-root') || document).querySelector('#sqlite-notebook-cells')
      if (!container) return
      container.textContent = ''
      notebookState.cells = []
      defs.forEach((def) => {
        createCell(notebookState, container, typeof def?.sql === 'string' ? def.sql : '')
      })
    }
  }

  try {
    window.SQLiteNotebookNotebookHost = notebookHost
  } catch (_) {}
})()
