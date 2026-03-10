/**
 * @fileoverview TableExporter for OnlyOffice spreadsheet documents
 * @description Writes tabular data into the active sheet using OnlyOffice API.
 *
 * Design references:
 * - tmp/xldb/modules/sql/scripts/common/TableExporter.js
 * - tmp/EXPORT_TO_DOCUMENT_GUIDE_EN.md
 * - adr/current/ADR-085-export-large-tables-to-document-from-wasm.md
 */

;(function () {
  'use strict'

  const SCOPE_KEY = '__MacrosSqlExportPayload'
  const DEFAULT_CHUNK_SIZE = 5000

  const FORMAT_AS_TABLE_CELL_LIMIT = 200000
  const FORMAT_AS_TABLE_ROW_LIMIT = 10000
  const AUTO_FIT_CELL_LIMIT = 100000

  function getColumnLetter (index) {
    let letter = ''
    let idx = index
    while (idx >= 0) {
      letter = String.fromCharCode(65 + (idx % 26)) + letter
      idx = Math.floor(idx / 26) - 1
    }
    return letter
  }

  function columnLetterToIndex (letter) {
    let index = 0
    const clean = String(letter || '').toUpperCase()
    for (let i = 0; i < clean.length; i++) {
      index = index * 26 + (clean.charCodeAt(i) - 64)
    }
    return index - 1
  }

  function resolveStartCoordinates (reportCoordinates) {
    const coordinates = reportCoordinates || null
    let startCol = 0
    let titleRow = 1
    let headerRow = 2

    if (coordinates && coordinates.beginCell) {
      const raw = String(coordinates.beginCell || '').replace(/\$/g, '').toUpperCase()
      const match = raw.match(/^([A-Z]+)(\d+)$/)
      if (match) {
        startCol = columnLetterToIndex(match[1])
        titleRow = parseInt(match[2], 10)
        headerRow = titleRow + 1
      }
    }

    return {
      startCol,
      titleRow,
      headerRow,
      dataStartRow: headerRow + 1
    }
  }

  function safeParse (value) {
    if (!value || typeof value !== 'string') return null
    try {
      return JSON.parse(value)
    } catch (_) {
      return null
    }
  }

  function runTableExporterCommand () {
    try {
      if (!Asc || !Asc.scope || !Asc.scope.__MacrosSqlExportPayload) {
        return JSON.stringify({ success: false, error: 'No export data in Asc.scope' })
      }

      var payload = JSON.parse(Asc.scope.__MacrosSqlExportPayload)
      var type = payload.type || null

      function resolveWorksheet (sheetName) {
        var oWorksheet = null
        if (sheetName && typeof Api.GetSheet === 'function') {
          try {
            oWorksheet = Api.GetSheet(sheetName)
          } catch (e) {
            oWorksheet = null
          }
        }

        if (!oWorksheet && typeof Api.GetActiveSheet === 'function') {
          oWorksheet = Api.GetActiveSheet()
        }

        return oWorksheet
      }

      if (type === 'BEGIN') {
        var reportCoordinates = payload.reportCoordinates || null
        var meta = payload.meta || []
        var tableName = payload.tableName || 'Result'
        var titleAddress = payload.titleAddress || null
        var headerRangeAddress = payload.headerRangeAddress || null
        var startCol = typeof payload.startCol === 'number' ? payload.startCol : 0
        var titleRow = typeof payload.titleRow === 'number' ? payload.titleRow : 1
        var headerRow = typeof payload.headerRow === 'number' ? payload.headerRow : (titleRow + 1)
        var dataStartRow = typeof payload.dataStartRow === 'number' ? payload.dataStartRow : (headerRow + 1)

        var sheetName = reportCoordinates && reportCoordinates.sheetName ? String(reportCoordinates.sheetName) : null
        var oWorksheet = resolveWorksheet(sheetName)
        if (!oWorksheet) {
          return JSON.stringify({ success: false, error: 'No active worksheet' })
        }

        try {
          sheetName = typeof oWorksheet.GetName === 'function' ? (oWorksheet.GetName() || sheetName) : sheetName
        } catch (_) {}

        if (!titleAddress || !headerRangeAddress) {
          return JSON.stringify({ success: false, error: 'Missing titleAddress or headerRangeAddress' })
        }

        var headers = meta.map(function (col) {
          if (!col) return ''
          if (typeof col === 'string') return col
          return col.name || col.column_name || ''
        })

        var titleRange = oWorksheet.GetRange(titleAddress)
        titleRange.SetValue([[tableName]])
        titleRange.SetBold(true)
        titleRange.SetFontSize(12)

        var headerRange = oWorksheet.GetRange(headerRangeAddress)
        headerRange.SetValue([headers])
        headerRange.SetBold(true)

        return JSON.stringify({
          success: true,
          sheetName: sheetName,
          startCol: startCol,
          titleRow: titleRow,
          headerRow: headerRow,
          dataStartRow: dataStartRow
        })
      }

      if (type === 'APPEND') {
        var rows = payload.rows || []
        var rangeAddress = payload.rangeAddress || null
        var meta = payload.meta || []
        var sheetName = payload.sheetName || null

        var oWorksheet = resolveWorksheet(sheetName)
        if (!oWorksheet) return 'ERROR: No active worksheet'

        if (!rangeAddress) {
          return 'ERROR: Missing rangeAddress'
        }

        var convertedRows = []
        for (var i = 0; i < rows.length; i++) {
          var srcRow = rows[i]
          var converted = []
          for (var j = 0; j < srcRow.length; j++) {
            var value = srcRow[j]
            converted.push(value == null ? '' : value)
          }
          while (converted.length < meta.length) converted.push('')
          convertedRows.push(converted)
        }

        var dataRange = oWorksheet.GetRange(rangeAddress)
        dataRange.SetValue(convertedRows)

        return 'SUCCESS:' + rows.length
      }

      if (type === 'FINALIZE') {
        var tableName = payload.tableName || 'Result'
        var sheetName = payload.sheetName || null
        var tableRangeAddress = payload.tableRangeAddress || null
        var dataRangeAddress = payload.dataRangeAddress || null
        var shouldFormatAsTable = !!payload.shouldFormatAsTable
        var shouldAutoFit = !!payload.shouldAutoFit

        var oWorksheet = resolveWorksheet(sheetName)
        if (!oWorksheet) {
          return JSON.stringify({ success: false, error: 'No active worksheet' })
        }

        if (dataRangeAddress && shouldAutoFit) {
          try {
            var dataRange = oWorksheet.GetRange(dataRangeAddress)
            dataRange.AutoFit(false, true)
          } catch (_) {}
        }

        if (tableRangeAddress) {
          try {
            if (typeof oWorksheet.AddDefName === 'function') {
              oWorksheet.AddDefName(tableName, tableRangeAddress)
            }
          } catch (_) {}

          if (shouldFormatAsTable && typeof oWorksheet.FormatAsTable === 'function') {
            try {
              oWorksheet.FormatAsTable(tableRangeAddress)
            } catch (e) {
              return JSON.stringify({
                success: true,
                formatted: false,
                error: e && e.message ? e.message : String(e)
              })
            }
          }
        }

        return JSON.stringify({ success: true, formatted: shouldFormatAsTable })
      }

      return JSON.stringify({ success: false, error: 'Unknown export command type' })
    } catch (e) {
      return JSON.stringify({ success: false, error: e && e.message ? e.message : String(e) })
    }
  }

  class TableExporter {
    constructor () {
      this.CHUNK_SIZE = DEFAULT_CHUNK_SIZE
      this._commandQueue = Promise.resolve()
      this._sessions = new Map()
    }

    _enqueueCallCommand (scopePayload, runCommand, callback) {
      const payload = scopePayload || {}
      const startedAt = Date.now()

      const execute = () => new Promise((resolve) => {
        if (typeof window === 'undefined' || !window.Asc || !window.Asc.plugin || typeof window.Asc.plugin.callCommand !== 'function') {
          resolve({ success: false, error: 'OnlyOffice plugin API not available', durationMs: 0 })
          return
        }

        if (!window.Asc.scope) {
          window.Asc.scope = {}
        }

        try {
          window.Asc.scope[SCOPE_KEY] = JSON.stringify(payload)
        } catch (error) {
          resolve({ success: false, error: 'Failed to serialize export payload', durationMs: 0 })
          return
        }

        window.Asc.plugin.callCommand(runCommand, false, false, (result) => {
          try {
            if (window.Asc && window.Asc.scope) {
              delete window.Asc.scope[SCOPE_KEY]
            }
          } catch (_) {}

          const durationMs = Date.now() - startedAt

          if (typeof callback === 'function') {
            try {
              resolve(callback(result, durationMs))
            } catch (error) {
              resolve({ success: false, error: error && error.message ? error.message : String(error), durationMs })
            }
            return
          }

          resolve({ success: true, result, durationMs })
        })
      })

      this._commandQueue = this._commandQueue
        .then(execute)
        .catch((error) => {
          return {
            success: false,
            error: error && error.message ? error.message : String(error),
            durationMs: Date.now() - startedAt
          }
        })

      return this._commandQueue
    }

    /**
     * Starts a streaming export session by writing the title + header rows.
     *
     * @param {Object} options - { exportId, meta, tableName, reportCoordinates? }
     * @returns {Promise<{success:boolean,session?:Object,error?:string,durationMs:number}>}
     */
    beginTableExport (options) {
      const payload = options || {}
      const exportId = payload.exportId || ('export_' + Date.now() + '_' + Math.random().toString(36).slice(2, 9))
      const meta = Array.isArray(payload.meta) ? payload.meta : []
      const tableName = payload.tableName || 'Result'
      const reportCoordinates = payload.reportCoordinates || null

      if (!meta.length) {
        return Promise.resolve({ success: false, error: 'No columns to export', durationMs: 0 })
      }

      const coords = resolveStartCoordinates(reportCoordinates)
      const lastColLetter = getColumnLetter(coords.startCol + meta.length - 1)
      const titleAddress = getColumnLetter(coords.startCol) + String(coords.titleRow)
      const headerRangeAddress = getColumnLetter(coords.startCol) + String(coords.headerRow) + ':' + lastColLetter + String(coords.headerRow)

      const session = {
        exportId,
        meta,
        tableName,
        reportCoordinates,
        sheetName: reportCoordinates && reportCoordinates.sheetName ? String(reportCoordinates.sheetName) : null,
        startCol: coords.startCol,
        titleRow: coords.titleRow,
        headerRow: coords.headerRow,
        dataStartRow: coords.dataStartRow,
        lastColLetter,
        titleAddress,
        headerRangeAddress,
        rowsWritten: 0
      }

      this._sessions.set(exportId, session)

      return this._enqueueCallCommand({
        type: 'BEGIN',
        exportId,
        meta,
        tableName,
        reportCoordinates,
        titleAddress,
        headerRangeAddress,
        startCol: coords.startCol,
        titleRow: coords.titleRow,
        headerRow: coords.headerRow,
        dataStartRow: coords.dataStartRow
      }, runTableExporterCommand, (result, durationMs) => {
        const parsed = typeof result === 'string' ? safeParse(result) : result
        if (parsed && parsed.success) {
          const existing = this._sessions.get(exportId)
          if (existing) {
            if (parsed.sheetName) existing.sheetName = parsed.sheetName
            if (Number.isFinite(parsed.startCol)) existing.startCol = parsed.startCol
            if (Number.isFinite(parsed.titleRow)) existing.titleRow = parsed.titleRow
            if (Number.isFinite(parsed.headerRow)) existing.headerRow = parsed.headerRow
            if (Number.isFinite(parsed.dataStartRow)) existing.dataStartRow = parsed.dataStartRow

            existing.lastColLetter = getColumnLetter(existing.startCol + existing.meta.length - 1)
            existing.titleAddress = getColumnLetter(existing.startCol) + String(existing.titleRow)
            existing.headerRangeAddress = getColumnLetter(existing.startCol) + String(existing.headerRow) + ':' + existing.lastColLetter + String(existing.headerRow)
          }
          return { success: true, session: this._sessions.get(exportId), durationMs }
        }
        return { success: false, error: (parsed && parsed.error) ? parsed.error : 'Failed to start export', durationMs }
      })
    }

    /**
     * Appends a block of rows to an existing export session.
     *
     * @param {string} exportId
     * @param {Array<Array<any>>} rows
     * @returns {Promise<{success:boolean,rowsInserted:number,error?:string,durationMs:number}>}
     */
    appendTableRows (exportId, rows) {
      const session = this._sessions.get(exportId)
      if (!session) {
        return Promise.resolve({ success: false, rowsInserted: 0, error: 'Export session not found', durationMs: 0 })
      }

      const chunkRows = Array.isArray(rows) ? rows : []
      if (!chunkRows.length) {
        return Promise.resolve({ success: true, rowsInserted: 0, durationMs: 0 })
      }

      const startRow = session.dataStartRow + session.rowsWritten
      const endRow = startRow + chunkRows.length - 1
      const lastColLetter = getColumnLetter(session.startCol + session.meta.length - 1)
      const rangeAddress = getColumnLetter(session.startCol) + String(startRow) + ':' + lastColLetter + String(endRow)

      return this._enqueueCallCommand({
        type: 'APPEND',
        exportId,
        sheetName: session.sheetName,
        startCol: session.startCol,
        startRow,
        meta: session.meta,
        rows: chunkRows,
        rangeAddress
      }, runTableExporterCommand, (result, durationMs) => {
        let success = false
        let rowsInserted = chunkRows.length
        let error = null

        if (typeof result === 'string') {
          if (result.indexOf('SUCCESS:') === 0) {
            success = true
            const parsed = parseInt(result.substring('SUCCESS:'.length), 10)
            if (!isNaN(parsed)) rowsInserted = parsed
          } else if (result.indexOf('ERROR:') === 0) {
            error = result.substring('ERROR:'.length)
          } else {
            const parsed = safeParse(result)
            if (parsed && parsed.error) error = parsed.error
          }
        } else if (result && typeof result === 'object') {
          success = !!result.success
          rowsInserted = Number(result.rowsInserted || chunkRows.length)
          error = result.error || null
        }

        if (success) {
          session.rowsWritten += rowsInserted
        }

        return { success, rowsInserted, error, durationMs }
      })
    }

    /**
     * Finalizes the export: applies table formatting and defines the range.
     *
     * @param {string} exportId
     * @returns {Promise<{success:boolean,rowsInserted:number,error?:string,durationMs:number}>}
     */
    finalizeTableExport (exportId) {
      const session = this._sessions.get(exportId)
      if (!session) {
        return Promise.resolve({ success: false, rowsInserted: 0, error: 'Export session not found', durationMs: 0 })
      }

      const rowsWritten = session.rowsWritten
      const colCount = session.meta.length
      if (!rowsWritten) {
        this._sessions.delete(exportId)
        return Promise.resolve({ success: true, rowsInserted: 0, durationMs: 0 })
      }

      const dataEndRow = session.dataStartRow + rowsWritten - 1
      const tableRangeAddress = getColumnLetter(session.startCol) + String(session.headerRow) + ':' + session.lastColLetter + String(dataEndRow)
      const dataRangeAddress = getColumnLetter(session.startCol) + String(session.dataStartRow) + ':' + session.lastColLetter + String(dataEndRow)

      const shouldFormatAsTable = rowsWritten > 0
        && rowsWritten <= FORMAT_AS_TABLE_ROW_LIMIT
        && (rowsWritten * colCount) <= FORMAT_AS_TABLE_CELL_LIMIT
      const shouldAutoFit = rowsWritten > 0 && (rowsWritten * colCount) <= AUTO_FIT_CELL_LIMIT

      return this._enqueueCallCommand({
        type: 'FINALIZE',
        exportId,
        tableName: session.tableName,
        sheetName: session.sheetName,
        tableRangeAddress,
        dataRangeAddress,
        shouldFormatAsTable,
        shouldAutoFit
      }, runTableExporterCommand, (result, durationMs) => {
        const parsed = typeof result === 'string' ? safeParse(result) : result
        const formatted = !!(parsed && parsed.formatted)
        const success = !!(parsed && parsed.success)
        const error = parsed && parsed.error ? parsed.error : null

        this._sessions.delete(exportId)

        return { success, rowsInserted: rowsWritten, formatted, error, durationMs }
      })
    }

    abortTableExport (exportId) {
      this._sessions.delete(exportId)
    }

    /**
     * Inserts a table into the active sheet.
     * The implementation writes headers + all rows in one call, but keeps the
     * name `fillTableIncremental` for compatibility with existing designs.
     *
     * @param {Object} batchExportData - { meta, data, tableName, reportCoordinates? }
     * @param {Function} callback - ({ success, rowsInserted, error, durationMs })
     */
    fillTableIncremental (batchExportData, callback) {
      const payload = batchExportData || {}
      const meta = Array.isArray(payload.meta) ? payload.meta : []
      const rows = Array.isArray(payload.data) ? payload.data : []
      const tableName = payload.tableName || 'Result'
      const reportCoordinates = payload.reportCoordinates || null

      if (!meta.length || !rows.length) {
        if (typeof callback === 'function') {
          callback({ success: false, rowsInserted: 0, error: 'No data to export' })
        }
        return
      }

      const exportId = 'legacy_' + Date.now() + '_' + Math.random().toString(36).slice(2, 9)
      const startedAt = Date.now()

      this.beginTableExport({ exportId, meta, tableName, reportCoordinates })
        .then((startRes) => {
          if (!startRes || startRes.success !== true) {
            throw new Error(startRes && startRes.error ? startRes.error : 'Failed to start export')
          }

          const chunkSize = this.CHUNK_SIZE
          const chunks = []
          for (let i = 0; i < rows.length; i += chunkSize) {
            chunks.push(rows.slice(i, i + chunkSize))
          }

          const runChunks = chunks.reduce((chain, chunk) => {
            return chain.then(() => this.appendTableRows(exportId, chunk)).then((appendRes) => {
              if (!appendRes || appendRes.success !== true) {
                throw new Error(appendRes && appendRes.error ? appendRes.error : 'Failed to append export rows')
              }
            })
          }, Promise.resolve())

          return runChunks
        })
        .then(() => this.finalizeTableExport(exportId))
        .then((finalRes) => {
          const success = !!(finalRes && finalRes.success)
          const error = finalRes && finalRes.error ? finalRes.error : null

          if (typeof callback === 'function') {
            callback({
              success,
              rowsInserted: rows.length,
              error,
              durationMs: Date.now() - startedAt
            })
          }
        })
        .catch((error) => {
          this.abortTableExport(exportId)
          if (typeof callback === 'function') {
            callback({
              success: false,
              rowsInserted: 0,
              error: error && error.message ? error.message : String(error),
              durationMs: Date.now() - startedAt
            })
          }
        })
    }
  }

  if (typeof window !== 'undefined') {
    if (!window.TableExporter) {
      window.TableExporter = TableExporter
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = TableExporter
  }
})()
