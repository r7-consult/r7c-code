/**
 * @fileoverview BatchOperationHandler for macros batch export
 * @description Consumes MACROS_SQL_* localStorage commands and delegates
 *              assembled export payloads to TableExporter.
 *
 * Design references:
 * - tmp/EXPORT_TO_DOCUMENT_GUIDE_EN.md
 * - tmp/xldb/modules/sql/scripts/common/BatchOperationHandler.js
 */

;(function () {
  'use strict'

  const KEY_PREFIX = 'MACROS_SQL_'
  const KEY_RESPONSE = KEY_PREFIX + 'RESPONSE_'

  class BatchOperationHandler {
    constructor (tableExporter) {
      this.tableExporter = tableExporter
      this.activeBatches = new Map()
    }

    handleBatchStart (data, triggerKey) {
      if (!data || !data.batchId) return
      const op = {
        batchId: data.batchId,
        totalBatches: data.totalBatches || 0,
        receivedBatches: 0,
        meta: data.meta || [],
        tableName: data.tableName || 'Result',
        reportCoordinates: data.reportCoordinates || null,
        command: data.command || 'fillTable',
        query: data.query || null,
        startTime: Date.now(),
        rowsTransferred: 0,
        startPromise: null
      }
      this.activeBatches.set(op.batchId, op)

      const exporter = this.tableExporter
      if (exporter && typeof exporter.beginTableExport === 'function') {
        op.startPromise = exporter.beginTableExport({
          exportId: op.batchId,
          meta: op.meta,
          tableName: op.tableName,
          reportCoordinates: op.reportCoordinates
        })
        return op.startPromise
      }
    }

    handleBatchData (data, triggerKey) {
      if (!data || !data.batchId) return
      const op = this.activeBatches.get(data.batchId)
      if (!op) return
      const rows = Array.isArray(data.data) ? data.data : []

      const exporter = this.tableExporter
      if (exporter && typeof exporter.appendTableRows === 'function') {
        const chain = op.startPromise && typeof op.startPromise.then === 'function'
          ? op.startPromise
          : Promise.resolve()

        return chain
          .then(() => exporter.appendTableRows(op.batchId, rows))
          .then((result) => {
            op.receivedBatches++
            if (result && result.success) {
              op.rowsTransferred += Number(result.rowsInserted || rows.length)
            }
            return result
          })
      }

      // Legacy fallback: keep data in memory and export on BATCH_COMPLETE.
      if (!op.batches) op.batches = new Map()
      const batchNumber = data.batchNumber || 0
      op.batches.set(batchNumber, rows)
      op.receivedBatches++
    }

    handleBatchComplete (data, triggerKey) {
      if (!data || !data.batchId) return
      const op = this.activeBatches.get(data.batchId)
      if (!op) return

      const exporter = this.tableExporter
      if (!exporter) {
        this._writeResponse(data.batchId, {
          success: false,
          rowsTransferred: 0,
          batchesTransferred: op.totalBatches,
          error: 'TableExporter not available'
        })
        return
      }

      const startChain = op.startPromise && typeof op.startPromise.then === 'function'
        ? op.startPromise
        : Promise.resolve()

      if (typeof exporter.finalizeTableExport === 'function') {
        return startChain
          .then(() => exporter.finalizeTableExport(op.batchId))
          .then((result) => {
            this.activeBatches.delete(op.batchId)
            const success = !!(result && result.success)
            const rowsTransferred = success
              ? Number(result.rowsInserted || op.rowsTransferred)
              : op.rowsTransferred
            const error = result && result.error ? result.error : null
            this._writeResponse(data.batchId, {
              success,
              rowsTransferred,
              batchesTransferred: op.totalBatches,
              error
            })
            return result
          })
          .catch((error) => {
            try { exporter.abortTableExport?.(op.batchId) } catch (_) {}
            this.activeBatches.delete(op.batchId)
            this._writeResponse(data.batchId, {
              success: false,
              rowsTransferred: op.rowsTransferred,
              batchesTransferred: op.totalBatches,
              error: error && error.message ? error.message : String(error)
            })
            return { success: false, error }
          })
      }

      // Legacy fallback: assemble all rows and export in one shot.
      const allRows = []
      for (let i = 1; i <= op.totalBatches; i++) {
        const batchRows = op.batches.get(i)
        if (Array.isArray(batchRows) && batchRows.length) {
          for (let j = 0; j < batchRows.length; j++) {
            allRows.push(batchRows[j])
          }
        }
      }

      this.activeBatches.delete(op.batchId)

      if (typeof exporter.fillTableIncremental !== 'function') {
        this._writeResponse(data.batchId, {
          success: false,
          rowsTransferred: 0,
          batchesTransferred: op.totalBatches,
          error: 'TableExporter not available'
        })
        return
      }

      const exportPayload = {
        meta: op.meta,
        data: allRows,
        tableName: op.tableName,
        reportCoordinates: op.reportCoordinates,
        command: op.command,
        query: op.query
      }

      exporter.fillTableIncremental(exportPayload, (result) => {
        const success = !!(result && result.success)
        const rowsTransferred = (result && result.rowsInserted) || allRows.length
        const error = result && result.error ? result.error : null
        this._writeResponse(data.batchId, {
          success,
          rowsTransferred,
          batchesTransferred: op.totalBatches,
          error
        })
      })
    }

    handleBatchCancel (data, triggerKey) {
      if (!data || !data.batchId) return
      const op = this.activeBatches.get(data.batchId)
      if (op) {
        try { this.tableExporter?.abortTableExport?.(op.batchId) } catch (_) {}
      }
      this.activeBatches.delete(data.batchId)
    }

    _writeResponse (batchId, payload) {
      if (typeof window === 'undefined' || typeof localStorage === 'undefined') return
      const base = payload || {}
      const responseKey = KEY_RESPONSE + batchId
      const body = {
        success: !!base.success,
        rowsTransferred: Number(base.rowsTransferred || 0),
        batchesTransferred: Number(base.batchesTransferred || 0),
        error: base.error || null,
        timestamp: Date.now()
      }
      try {
        localStorage.setItem(responseKey, JSON.stringify(body))
      } catch (error) {
        try {
          console.warn('[BatchOperationHandler] Failed to write response', error)
        } catch (_) {}
      }
    }
  }

  if (typeof window !== 'undefined') {
    if (!window.BatchOperationHandler) {
      window.BatchOperationHandler = BatchOperationHandler
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = BatchOperationHandler
  }
})()
