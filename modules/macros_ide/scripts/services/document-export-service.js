/**
 * @fileoverview DocumentExportAPI for OnlyOffice integration
 * @description Wraps BatchTransferManager and MacroDataService to export
 *              WASM query results into the active spreadsheet document.
 *
 * ADR references:
 * - ADR-085: Exporting Large WASM Result Sets to OnlyOffice Documents
 * - tmp/EXPORT_TO_DOCUMENT_GUIDE_EN.md
 */

;(function () {
  'use strict'

  function getMacroDataService () {
    if (typeof window === 'undefined') return null
    return window.MacroDataService || null
  }

  function getBatchTransferManagerCtor () {
    if (typeof window === 'undefined') return null
    return window.BatchTransferManager || null
  }

  function getLogService () {
    if (typeof window === 'undefined') return null
    return window.LogService || null
  }

  function normalizeResultShape (input) {
    if (!input) {
      return { meta: [], data: [] }
    }

    if (input.ok === false && input.error) {
      return { error: input.error }
    }

    if (input.result && (Array.isArray(input.result.columns) || Array.isArray(input.result.meta))) {
      return normalizeResultShape(input.result)
    }

    if (Array.isArray(input.meta) && Array.isArray(input.data)) {
      return { meta: input.meta, data: input.data }
    }

    const columns = Array.isArray(input.columns) ? input.columns : []
    const rows = Array.isArray(input.rows) ? input.rows : []

    const meta = columns.map((col) => {
      if (typeof col === 'string') {
        return { name: col, type: 'text' }
      }
      if (col && typeof col === 'object') {
        const name = col.name || col.columnName || String(col)
        const type = col.type || col.dataType || 'text'
        return { name, type }
      }
      return { name: String(col), type: 'text' }
    })

    return { meta, data: rows }
  }

  function looksLikeSelectQuery (sql) {
    if (!sql) return false
    const trimmed = String(sql).trimStart().toUpperCase()
    return trimmed.startsWith('SELECT') || trimmed.startsWith('WITH')
  }

  function stripTrailingSemicolons (sql) {
    return String(sql || '').replace(/[;\s]+$/g, '')
  }

  function buildPagedSql (sql, page, pageSize) {
    const safePage = Number.isFinite(page) && page >= 0 ? Math.floor(page) : 0
    const safePageSize = Number.isFinite(pageSize) && pageSize > 0 ? Math.floor(pageSize) : 1000
    const offset = safePage * safePageSize
    const base = stripTrailingSemicolons(sql)
    return `SELECT * FROM (\n${base}\n) AS t\nLIMIT ${safePageSize} OFFSET ${offset}`
  }

  const DocumentExportService = {
    /**
     * Exports a query result (or response) to the active document.
     *
     * @param {Object} resultOrResponse - Result, response, or exportData-like object
     * @param {Object} [options]
     * @param {string} [options.tableName]
     * @param {boolean} [options.closeAfter]
     * @param {number} [options.batchSize]
     * @param {number} [options.maxBatchJsonSize]
     * @param {number} [options.timeoutMs]
     * @param {Function} [options.onProgress]
     * @param {Object} [options.query] Optional query metadata (name, sql, sourceId)
     * @param {Object} [options.reportCoordinates] Optional placement info ({ sheetName?, beginCell? })
     * @param {string} [options.sheetName] Optional sheet name shortcut (top-left placement)
     * @param {string} [options.beginCell] Optional A1-style top-left cell (e.g. "B5")
     * @returns {Promise<{ok:boolean,result?:Object,error?:Object}>}
     */
    async exportResultToDocument (resultOrResponse, options) {
      const opts = options || {}

      // Respect plugin shutdown: avoid starting heavy export work if the
      // Macros IDE controller is already disposing resources. This matches
      // ADR‑092 and the lifecycle project plan.
      try {
        const controller = typeof window !== 'undefined' ? window.macrosPluginController : null
        if (controller && typeof controller.isShuttingDown === 'function' && controller.isShuttingDown()) {
          getLogService()?.logWarning?.('DocumentExportAPI', 'exportResultToDocument:skipped-during-shutdown', {})
          // eslint-disable-next-line no-console
          console.warn('[DocumentExportAPI] exportResultToDocument skipped – plugin is shutting down')
          return {
            ok: false,
            error: { message: 'Plugin is shutting down', code: 'plugin-shutdown' }
          }
        }
      } catch (_) {}

      // Support both canonical and legacy/alias placement keys so macros
      // can pass {sheet, cell} or {sheetName, beginCell}.
      const sheetName = opts.sheetName || opts.sheet || null
      const beginCell = opts.beginCell || opts.cell || opts.cellAddress || opts.startCell || null

      const Manager = getBatchTransferManagerCtor()
      if (!Manager) {
        try {
          getLogService()?.logError('DocumentExportAPI', 'exportResultToDocument:batch-manager-missing')
        } catch (_) {}
        // eslint-disable-next-line no-console
        console.warn('[DocumentExportAPI] BatchTransferManager not available; export aborted')
        return {
          ok: false,
          error: { message: 'BatchTransferManager not available', code: 'batch-manager-missing' }
        }
      }

      const normalized = normalizeResultShape(resultOrResponse)
      if (normalized.error) {
        return { ok: false, error: normalized.error }
      }

      const meta = normalized.meta || []
      const data = normalized.data || []
      if (!meta.length || !data.length) {
        try {
          getLogService()?.logWarning('DocumentExportAPI', 'exportResultToDocument:empty-result', {
            columnCount: meta.length,
            rowCount: data.length
          })
        } catch (_) {}
        // eslint-disable-next-line no-console
        console.warn('[DocumentExportAPI] No data to export', { columns: meta.length, rows: data.length })
        return {
          ok: false,
          error: { message: 'No data to export', code: 'empty-result' }
        }
      }

      const tableName = opts.tableName || 'Result'

      // Normalise placement/coordinates:
      // - Prefer explicit reportCoordinates when provided.
      // - Else, build from sheetName/beginCell shortcuts (including aliases).
      let reportCoordinates = opts.reportCoordinates || null
      if (!reportCoordinates && (sheetName || beginCell)) {
        reportCoordinates = {
          sheetName: sheetName || null,
          beginCell: beginCell || 'A1'
        }
      }

      const exportData = {
        meta,
        data,
        tableName,
        reportCoordinates: reportCoordinates || null,
        query: opts.query || null
      }

      const manager = new Manager({
        batchSize: opts.batchSize,
        maxBatchJsonSize: opts.maxBatchJsonSize,
        timeoutMs: opts.timeoutMs
      })

      const command = opts.closeAfter ? 'fillTableAndClose' : 'fillTable'

      try {
        try {
          getLogService()?.logInfo('DocumentExportAPI', 'exportResultToDocument:start', {
            tableName,
            columnCount: meta.length,
            rowCount: data.length,
            sheetName: reportCoordinates && reportCoordinates.sheetName ? reportCoordinates.sheetName : null,
            beginCell: reportCoordinates && reportCoordinates.beginCell ? reportCoordinates.beginCell : null,
            command
          })
        } catch (_) {}
        // eslint-disable-next-line no-console
        console.log('[DocumentExportAPI] exportResultToDocument:start', {
          tableName,
          columns: meta.length,
          rows: data.length,
          command
        })

        const result = await manager.sendLargeTable(
          exportData,
          command,
          typeof opts.onProgress === 'function' ? opts.onProgress : null
        )
        const success = !result || result.success !== false
        if (success) {
          try {
            getLogService()?.logInfo('DocumentExportAPI', 'exportResultToDocument:complete', {
              tableName,
              rowsTransferred: result && result.rowsTransferred,
              batchesTransferred: result && result.batchesTransferred
            })
          } catch (_) {}
          // eslint-disable-next-line no-console
          console.log('[DocumentExportAPI] exportResultToDocument:complete', {
            tableName,
            result
          })
          return { ok: true, result }
        } else {
          const msg = result && result.error ? result.error : 'Host export failed'
          try {
            getLogService()?.logError('DocumentExportAPI', 'exportResultToDocument:host-failed', {
              tableName,
              message: msg
            })
          } catch (_) {}
          // eslint-disable-next-line no-console
          console.error('[DocumentExportAPI] exportResultToDocument:host-failed', {
            tableName,
            result
          })
          return {
            ok: false,
            error: {
              message: msg,
              code: 'host-export-failed',
              details: result || null
            }
          }
        }
      } catch (error) {
        try {
          getLogService()?.logError('DocumentExportAPI', 'exportResultToDocument:failed', {
            tableName,
            message: error && error.message ? error.message : String(error)
          })
        } catch (_) {}
        // eslint-disable-next-line no-console
        console.error('[DocumentExportAPI] exportResultToDocument:failed', error)
        return {
          ok: false,
          error: {
            message: error && error.message ? error.message : String(error),
            code: 'export-failed'
          }
        }
      }
    },

    /**
     * Runs SQL via MacroDataService and exports the full (unpaged) result.
     *
     * @param {string} sql
     * @param {Object} [options]
     * @param {string} [options.tableName]
     * @param {boolean} [options.closeAfter]
     * @param {Object} [options.queryMeta] Additional query metadata (name, sourceId)
     * @returns {Promise<{ok:boolean,result?:Object,error?:Object}>}
     */
    async exportSqlToDocument (sql, options) {
      const opts = options || {}

      // Respect plugin shutdown before running SQL
      try {
        const controller = typeof window !== 'undefined' ? window.macrosPluginController : null
        if (controller && typeof controller.isShuttingDown === 'function' && controller.isShuttingDown()) {
          getLogService()?.logWarning?.('DocumentExportAPI', 'exportSqlToDocument:skipped-during-shutdown', {})
          // eslint-disable-next-line no-console
          console.warn('[DocumentExportAPI] exportSqlToDocument skipped – plugin is shutting down')
          return {
            ok: false,
            error: { message: 'Plugin is shutting down', code: 'plugin-shutdown' }
          }
        }
      } catch (_) {}
      const svc = getMacroDataService()
      if (!svc || typeof svc.runSql !== 'function') {
        try {
          getLogService()?.logError('DocumentExportAPI', 'exportSqlToDocument:macro-service-missing')
        } catch (_) {}
        // eslint-disable-next-line no-console
        console.warn('[DocumentExportAPI] MacroDataService not available; exportSqlToDocument aborted')
        return {
          ok: false,
          error: { message: 'MacroDataService not available', code: 'macro-service-missing' }
        }
      }

      const sqlText = typeof sql === 'string' ? sql.trim() : ''
      if (!sqlText) {
        return {
          ok: false,
          error: { message: 'SQL is required', code: 'invalid-args' }
        }
      }

      const queryMeta = Object.assign(
        { sql: sqlText },
        opts.queryMeta || {}
      )

      const shouldStream = looksLikeSelectQuery(sqlText) &&
        typeof window !== 'undefined' &&
        typeof window.BatchTransferManager !== 'undefined' &&
        typeof window.BatchTransferManager.prototype?.sendLargeTableStream === 'function'

      if (!shouldStream) {
        const response = await svc.runSql(sqlText, {
          paging: { auto: false },
          backendOptions: opts.backendOptions || {}
        })

        if (!response || response.ok === false) {
          try {
            getLogService()?.logError('DocumentExportAPI', 'exportSqlToDocument:sql-failed', {
              message: response && response.error && response.error.message
            })
          } catch (_) {}
          // eslint-disable-next-line no-console
          console.error('[DocumentExportAPI] exportSqlToDocument:sql-failed', response && response.error)
          return {
            ok: false,
            error: (response && response.error) || { message: 'SQL execution failed', code: 'sql-failed' }
          }
        }

        // eslint-disable-next-line no-console
        console.log('[DocumentExportAPI] exportSqlToDocument:delegatingToExportResult', {
          tableName: opts.tableName,
          closeAfter: opts.closeAfter
        })

        return this.exportResultToDocument(response, {
          tableName: opts.tableName,
          closeAfter: opts.closeAfter,
          batchSize: opts.batchSize,
          maxBatchJsonSize: opts.maxBatchJsonSize,
          timeoutMs: opts.timeoutMs,
          onProgress: opts.onProgress,
          reportCoordinates: opts.reportCoordinates,
          sheetName: opts.sheetName,
          beginCell: opts.beginCell,
          query: queryMeta
        })
      }

      // Streaming path: page through SELECT/WITH results and stream batches to the
      // host without materialising all rows in memory (ADR‑085/106).
      const Manager = getBatchTransferManagerCtor()
      if (!Manager) {
        try {
          getLogService()?.logError('DocumentExportAPI', 'exportSqlToDocument:batch-manager-missing')
        } catch (_) {}
        // eslint-disable-next-line no-console
        console.warn('[DocumentExportAPI] BatchTransferManager not available; export aborted')
        return {
          ok: false,
          error: { message: 'BatchTransferManager not available', code: 'batch-manager-missing' }
        }
      }

      const sheetName = opts.sheetName || opts.sheet || null
      const beginCell = opts.beginCell || opts.cell || opts.cellAddress || opts.startCell || null
      let reportCoordinates = opts.reportCoordinates || null
      if (!reportCoordinates && (sheetName || beginCell)) {
        reportCoordinates = {
          sheetName: sheetName || null,
          beginCell: beginCell || 'A1'
        }
      }

      const tableName = opts.tableName || 'Result'
      const command = opts.closeAfter ? 'fillTableAndClose' : 'fillTable'
      const manager = new Manager({
        batchSize: opts.batchSize,
        maxBatchJsonSize: opts.maxBatchJsonSize,
        timeoutMs: opts.timeoutMs
      })

      const pageSize = Number.isFinite(opts.queryPageSize) && opts.queryPageSize > 0
        ? Math.floor(opts.queryPageSize)
        : Math.min(manager.BATCH_SIZE || 1000, 1000)

      let page = 0
      let pendingRows = null
      let exhausted = false
      let meta = null

      const baseSql = stripTrailingSemicolons(sqlText)
      const backendOptions = opts.backendOptions || {}

      const loadPage = async (pageIndex) => {
        const response = await svc.runSql(buildPagedSql(baseSql, pageIndex, pageSize), {
          paging: { auto: false },
          backendOptions
        })
        if (!response || response.ok === false) {
          const message = response && response.error && response.error.message
            ? response.error.message
            : 'SQL execution failed'
          const err = new Error(message)
          err.code = response && response.error && response.error.code ? response.error.code : 'sql-failed'
          throw err
        }
        const normalized = normalizeResultShape(response)
        if (normalized.error) {
          const msg = normalized.error.message || 'SQL execution failed'
          const err = new Error(msg)
          err.code = normalized.error.code || 'sql-failed'
          throw err
        }
        return normalized
      }

      try {
        const first = await loadPage(0)
        meta = first.meta || []
        pendingRows = Array.isArray(first.data) ? first.data : []
        if (!meta.length || !pendingRows.length) {
          return {
            ok: false,
            error: { message: 'No data to export', code: 'empty-result' }
          }
        }
      } catch (error) {
        try {
          getLogService()?.logError('DocumentExportAPI', 'exportSqlToDocument:sql-failed', {
            message: error && error.message ? error.message : String(error)
          })
        } catch (_) {}
        return {
          ok: false,
          error: { message: error && error.message ? error.message : String(error), code: error && error.code ? error.code : 'sql-failed' }
        }
      }

      const getNextBatch = async () => {
        // Respect plugin shutdown mid-stream
        const controller = typeof window !== 'undefined' ? window.macrosPluginController : null
        if (controller && typeof controller.isShuttingDown === 'function') {
          let shuttingDown = false
          try { shuttingDown = controller.isShuttingDown() } catch (_) {}
          if (shuttingDown) {
            const err = new Error('Plugin is shutting down')
            err.code = 'plugin-shutdown'
            throw err
          }
        }

        if (pendingRows) {
          const rows = pendingRows
          pendingRows = null
          if (rows.length < pageSize) {
            exhausted = true
          }
          return rows
        }
        if (exhausted) return null
        page += 1
        const next = await loadPage(page)
        const rows = Array.isArray(next.data) ? next.data : []
        if (!rows.length) {
          exhausted = true
          return null
        }
        if (rows.length < pageSize) {
          exhausted = true
        }
        return rows
      }

      try {
        const exportData = {
          meta,
          tableName,
          reportCoordinates: reportCoordinates || null,
          query: queryMeta
        }

        const result = await manager.sendLargeTableStream(
          exportData,
          command,
          getNextBatch,
          typeof opts.onProgress === 'function' ? opts.onProgress : null
        )

        const success = !result || result.success !== false
        if (success) {
          return { ok: true, result }
        }

        const msg = result && result.error ? result.error : 'Host export failed'
        return {
          ok: false,
          error: {
            message: msg,
            code: 'host-export-failed',
            details: result || null
          }
        }
      } catch (error) {
        return {
          ok: false,
          error: {
            message: error && error.message ? error.message : String(error),
            code: error && error.code ? error.code : 'export-failed'
          }
        }
      }
    }
  }

  if (typeof window !== 'undefined') {
    if (!window.DocumentExportAPI) {
      window.DocumentExportAPI = DocumentExportService
    }
    try { window.CommonNamespaceUtils?.exposeToCommonR7Code?.('DocumentExportAPI', DocumentExportService) } catch (_) {}
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = DocumentExportService
  }
})()
