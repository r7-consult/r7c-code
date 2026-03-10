/**
 * @fileoverview BatchTransferManager for exporting large tables via localStorage
 * @description Splits tabular data into batches and streams them from the
 *              macros plugin iframe to the main OnlyOffice window using
 *              namespaced localStorage keys.
 *
 * Design references:
 * - tmp/EXPORT_TO_DOCUMENT_GUIDE_EN.md
 * - adr/current/ADR-085-export-large-tables-to-document-from-wasm.md
 */

;(function () {
  'use strict'

  const DEFAULT_BATCH_SIZE = 2000
  const DEFAULT_MAX_BATCH_JSON_SIZE = 5 * 1024 * 1024 // 5MB per batch
  const DEFAULT_TIMEOUT_MS = 120000 // 2 minutes
  const DEFAULT_POLL_INTERVAL_MS = 100
  const ESTIMATED_QUOTA_BYTES = 5 * 1024 * 1024 // 5MB total quota assumption
  const SAFETY_MARGIN = 0.1 // 10%

  const KEY_PREFIX = 'MACROS_SQL_'
  const KEY_BATCH_START = KEY_PREFIX + 'BATCH_START_'
  const KEY_BATCH_DATA = KEY_PREFIX + 'BATCH_DATA_'
  const KEY_BATCH_COMPLETE = KEY_PREFIX + 'BATCH_COMPLETE_'
  const KEY_BATCH_CANCEL = KEY_PREFIX + 'BATCH_CANCEL_'
  const KEY_RESPONSE = KEY_PREFIX + 'RESPONSE_'
  const KEY_COMMAND_TRIGGER = KEY_PREFIX + 'COMMAND_TRIGGER'

	  class BatchTransferManager {
    constructor (config) {
      const opts = config || {}
      this.BATCH_SIZE = Number.isFinite(opts.batchSize) && opts.batchSize > 0
        ? opts.batchSize
        : DEFAULT_BATCH_SIZE
      this.MAX_BATCH_JSON_SIZE = Number.isFinite(opts.maxBatchJsonSize) && opts.maxBatchJsonSize > 0
        ? opts.maxBatchJsonSize
        : DEFAULT_MAX_BATCH_JSON_SIZE
      this.TIMEOUT_MS = Number.isFinite(opts.timeoutMs) && opts.timeoutMs > 0
        ? opts.timeoutMs
        : DEFAULT_TIMEOUT_MS
      this.POLL_INTERVAL_MS = Number.isFinite(opts.pollIntervalMs) && opts.pollIntervalMs > 0
        ? opts.pollIntervalMs
        : DEFAULT_POLL_INTERVAL_MS

      this.currentBatchId = null
      this.isTransferInProgress = false
    }

	    async _waitForCommandTriggerEmpty (startedAt) {
	      while (Date.now() - startedAt < this.TIMEOUT_MS) {
	        const active = localStorage.getItem(KEY_COMMAND_TRIGGER)
	        if (!active) return true
	        await this._delay(this.POLL_INTERVAL_MS)
	      }
	      return false
	    }

	    async _setTriggerAndWait (key, value, startedAt, timeoutMessage) {
	      this._safeSetItem(key, value)
	      this._safeSetItem(KEY_COMMAND_TRIGGER, key)

	      const processed = await this._waitForCommandTriggerEmpty(startedAt)
	      if (!processed) {
	        this.cancelTransfer()
	        throw new Error(timeoutMessage || 'Command timed out')
	      }
	    }

    /**
     * Sends a large table using batched localStorage payloads.
     *
     * @param {Object} exportData - { meta, data, tableName, query?, reportCoordinates? }
     * @param {string} command - 'fillTable' or 'fillTableAndClose'
     * @param {Function} [progressCallback] - (batchNum, totalBatches, percent, stage) => void
     * @returns {Promise<Object>} Result payload written by main window
     */
	    async sendLargeTable (exportData, command, progressCallback) {
      if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
        throw new Error('localStorage is not available for batch transfer')
      }

      if (this.isTransferInProgress) {
        throw new Error('Another batch transfer is already in progress')
      }

      const meta = Array.isArray(exportData && exportData.meta) ? exportData.meta : []
      const data = Array.isArray(exportData && exportData.data) ? exportData.data : []
      const tableName = exportData && exportData.tableName ? String(exportData.tableName) : 'Result'
      const query = exportData && exportData.query ? exportData.query : null
      const reportCoordinates = exportData && exportData.reportCoordinates ? exportData.reportCoordinates : null
      const totalRows = data.length

      if (!meta.length || !totalRows) {
        return { success: true, rowsTransferred: totalRows || 0, batchesTransferred: 0 }
      }

      const batchSize = this.BATCH_SIZE
      const totalBatches = Math.ceil(totalRows / batchSize)

      try {
        // eslint-disable-next-line no-console
        console.log('[BatchTransferManager] sendLargeTable:start', {
          tableName,
          totalRows,
          batchSize,
          totalBatches,
          command
        })
      } catch (_) {}

      const sampleCount = Math.min(batchSize, totalRows)
      const sampleBatch = data.slice(0, sampleCount)
      const samplePayload = { meta, data: sampleBatch }
      const estimatedBatchBytes = this._estimateJsonBytes(samplePayload)
      if (estimatedBatchBytes > this.MAX_BATCH_JSON_SIZE) {
        throw new Error('Single batch JSON exceeds configured MAX_BATCH_JSON_SIZE')
      }
      if (!this._hasEnoughQuota(estimatedBatchBytes)) {
        throw new Error('Insufficient localStorage space for export batch')
      }

      const batchId = this._generateBatchId()
      this.currentBatchId = batchId
      this.isTransferInProgress = true

      const startedAt = Date.now()
      const slotReady = await this._waitForCommandTriggerEmpty(startedAt)
      if (!slotReady) {
        this.cancelTransfer()
        throw new Error('Export queue is busy (command slot timeout)')
      }

      const startPayload = {
        type: 'BATCH_START',
        batchId,
        totalBatches,
        totalRows,
        meta,
        tableName,
        reportCoordinates,
        query,
        command,
        timestamp: Date.now()
      }

	      const startKey = KEY_BATCH_START + batchId
	      await this._setTriggerAndWait(startKey, JSON.stringify(startPayload), startedAt, 'Export batch start timed out')

      if (typeof progressCallback === 'function') {
        try { progressCallback(0, totalBatches, 0, 'start') } catch (_) {}
      }

	      for (let i = 0; i < totalBatches; i++) {
        const batchNumber = i + 1
        const sliceStart = i * batchSize
        const sliceEnd = sliceStart + batchSize
        const batchRows = data.slice(sliceStart, sliceEnd)

        const batchPayload = {
          type: 'BATCH_DATA',
          batchId,
          batchNumber,
          totalBatches,
          data: batchRows,
          timestamp: Date.now()
        }

        const key = KEY_BATCH_DATA + batchId + '_' + batchNumber
        const json = JSON.stringify(batchPayload)
        const jsonBytes = this._estimateJsonBytes(json)
        if (jsonBytes > this.MAX_BATCH_JSON_SIZE) {
          this.cancelTransfer()
          throw new Error('Batch JSON size exceeds MAX_BATCH_JSON_SIZE during transfer')
        }

        this._safeSetItem(key, json)
        this._safeSetItem(KEY_COMMAND_TRIGGER, key)

        const processed = await this._waitForCommandTriggerEmpty(startedAt)
        if (!processed) {
          this.cancelTransfer()
          throw new Error('Export batch transfer timed out')
        }

        if (typeof progressCallback === 'function') {
          const percent = Math.round((batchNumber / totalBatches) * 100)
          try { progressCallback(batchNumber, totalBatches, percent, 'data') } catch (_) {}
        }
	      }

	      return this._sendBatchCompleteAndWaitForResponse(batchId, startedAt, {
	        progressCallback,
	        progressArgs: [totalBatches, totalBatches, 100, 'complete'],
	        logPrefix: 'sendLargeTable'
	      })
	    }

    /**
     * Streams table rows without materialising the entire dataset in memory.
     *
     * @param {Object} exportData - { meta, tableName, query?, reportCoordinates? }
     * @param {string} command - 'fillTable' or 'fillTableAndClose'
     * @param {Function} getNextBatch - async () => Array<row> | null
     * @param {Function} [progressCallback] - (batchNum, totalBatches, percent, stage) => void
     * @returns {Promise<Object>} Result payload written by main window
     */
    async sendLargeTableStream (exportData, command, getNextBatch, progressCallback) {
      if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
        throw new Error('localStorage is not available for batch transfer')
      }

      if (this.isTransferInProgress) {
        throw new Error('Another batch transfer is already in progress')
      }

      if (typeof getNextBatch !== 'function') {
        throw new Error('sendLargeTableStream requires a getNextBatch function')
      }

      const meta = Array.isArray(exportData && exportData.meta) ? exportData.meta : []
      const tableName = exportData && exportData.tableName ? String(exportData.tableName) : 'Result'
      const query = exportData && exportData.query ? exportData.query : null
      const reportCoordinates = exportData && exportData.reportCoordinates ? exportData.reportCoordinates : null

      if (!meta.length) {
        return { success: true, rowsTransferred: 0, batchesTransferred: 0 }
      }

      const batchId = this._generateBatchId()
      this.currentBatchId = batchId
      this.isTransferInProgress = true

      try {
        const startedAt = Date.now()
        const slotReady = await this._waitForCommandTriggerEmpty(startedAt)
        if (!slotReady) {
          this.cancelTransfer()
          throw new Error('Export queue is busy (command slot timeout)')
        }

        const startPayload = {
          type: 'BATCH_START',
          batchId,
          totalBatches: 0,
          totalRows: 0,
          meta,
          tableName,
          reportCoordinates,
          query,
          command,
          timestamp: Date.now()
        }

        const startKey = KEY_BATCH_START + batchId
        const startJson = JSON.stringify(startPayload)
        const startBytes = this._estimateJsonBytes(startJson)
        if (startBytes > this.MAX_BATCH_JSON_SIZE) {
          throw new Error('Start payload JSON exceeds MAX_BATCH_JSON_SIZE')
        }
        if (!this._hasEnoughQuota(startBytes)) {
          throw new Error('Insufficient localStorage space for export batch')
        }

	        await this._setTriggerAndWait(startKey, startJson, startedAt, 'Export batch start timed out')

        if (typeof progressCallback === 'function') {
          try { progressCallback(0, 0, 0, 'start') } catch (_) {}
        }

        let batchNumber = 0
        let rowsTransferred = 0

        const sendRowsChunk = async (rowsChunk) => {
          if (!Array.isArray(rowsChunk) || rowsChunk.length === 0) return

          const nextBatchNumber = batchNumber + 1
          const batchPayload = {
            type: 'BATCH_DATA',
            batchId,
            batchNumber: nextBatchNumber,
            totalBatches: 0,
            data: rowsChunk,
            timestamp: Date.now()
          }

          const json = JSON.stringify(batchPayload)
          const jsonBytes = this._estimateJsonBytes(json)
          if (jsonBytes > this.MAX_BATCH_JSON_SIZE) {
            if (rowsChunk.length <= 1) {
              this.cancelTransfer()
              throw new Error('Batch JSON size exceeds MAX_BATCH_JSON_SIZE during transfer')
            }
            const mid = Math.ceil(rowsChunk.length / 2)
            await sendRowsChunk(rowsChunk.slice(0, mid))
            await sendRowsChunk(rowsChunk.slice(mid))
            return
          }
          if (!this._hasEnoughQuota(jsonBytes)) {
            this.cancelTransfer()
            throw new Error('Insufficient localStorage space for export batch')
          }

          const key = KEY_BATCH_DATA + batchId + '_' + nextBatchNumber
          this._safeSetItem(key, json)
          this._safeSetItem(KEY_COMMAND_TRIGGER, key)

          const processed = await this._waitForCommandTriggerEmpty(startedAt)
          if (!processed) {
            this.cancelTransfer()
            throw new Error('Export batch transfer timed out')
          }

          batchNumber = nextBatchNumber
          rowsTransferred += rowsChunk.length

          if (typeof progressCallback === 'function') {
            try { progressCallback(batchNumber, 0, 0, 'data') } catch (_) {}
          }
        }

        const sendRows = async (rows) => {
          if (!Array.isArray(rows) || rows.length === 0) return
          const batchSize = this.BATCH_SIZE
          for (let offset = 0; offset < rows.length; offset += batchSize) {
            await sendRowsChunk(rows.slice(offset, offset + batchSize))
          }
        }

	        while (true) {
	          const next = await getNextBatch()
	          const rows = Array.isArray(next) ? next : []
	          if (!rows.length) break
	          await sendRows(rows)
	        }
	        return this._sendBatchCompleteAndWaitForResponse(batchId, startedAt, {
	          progressCallback,
	          progressArgs: [batchNumber, batchNumber, 100, 'complete'],
	          onResponse: (parsed) => {
	            if (parsed && typeof parsed === 'object') {
	              if (typeof parsed.rowsTransferred !== 'number') {
	                parsed.rowsTransferred = rowsTransferred
	              }
	              if (typeof parsed.batchesTransferred !== 'number') {
	                parsed.batchesTransferred = batchNumber
	              }
	            }
	          }
	        })
	      } catch (error) {
	        try { this.cancelTransfer() } catch (_) {}
	        throw error
	      }
	    }

    cancelTransfer () {
      if (!this.currentBatchId) return
      const batchId = this.currentBatchId

      this._cleanupBatchKeys(batchId)

      const cancelPayload = {
        type: 'BATCH_CANCEL',
        batchId,
        timestamp: Date.now()
      }

      const cancelKey = KEY_BATCH_CANCEL + batchId
      this._safeSetItem(cancelKey, JSON.stringify(cancelPayload))
      this._safeSetItem(KEY_COMMAND_TRIGGER, cancelKey)

      this.currentBatchId = null
      this.isTransferInProgress = false
    }

    _generateBatchId () {
      return 'BATCH_' + Date.now() + '_' + Math.random().toString(36).slice(2, 9)
    }

    _estimateJsonBytes (payload) {
      try {
        const json = typeof payload === 'string' ? payload : JSON.stringify(payload)
        return json.length * 2
      } catch (_) {
        return 0
      }
    }

    _hasEnoughQuota (requiredBytes) {
      const available = this._getAvailableSpace()
      if (!Number.isFinite(available)) return true
      return available >= requiredBytes * (1 + SAFETY_MARGIN)
    }

    _getAvailableSpace () {
      try {
        let used = 0
        for (let i = 0; i < localStorage.length; i++) {
          const key = localStorage.key(i)
          if (!key) continue
          const value = localStorage.getItem(key) || ''
          used += (key.length + value.length) * 2
        }
        const quota = ESTIMATED_QUOTA_BYTES
        const remaining = quota - used
        return remaining > 0 ? remaining : 0
      } catch (_) {
        return NaN
      }
    }

	    _cleanupBatchKeys (batchId) {
      const keysToRemove = [
        KEY_BATCH_START + batchId,
        KEY_BATCH_COMPLETE + batchId,
        KEY_RESPONSE + batchId,
        KEY_BATCH_CANCEL + batchId
      ]

      try {
        for (let i = 0; i < localStorage.length; i++) {
          const key = localStorage.key(i)
          if (!key) continue
          if (key.indexOf(KEY_BATCH_DATA + batchId + '_') === 0) {
            keysToRemove.push(key)
          }
        }
      } catch (_) {}

      keysToRemove.forEach((key) => {
        try {
          localStorage.removeItem(key)
        } catch (_) {}
      })
	    }

	    _resetTransferState () {
	      this.currentBatchId = null
	      this.isTransferInProgress = false
	    }

	    async _waitForExportResponse (batchId, options) {
	      const opts = options || {}
	      const responseKey = KEY_RESPONSE + batchId
	      let elapsed = 0

	      while (elapsed < this.TIMEOUT_MS) {
	        const raw = localStorage.getItem(responseKey)
	        if (raw) {
	          let parsed
	          try {
	            parsed = JSON.parse(raw)
	          } catch (e) {
	            parsed = { success: false, error: 'Invalid JSON in export response' }
	          }

	          try { localStorage.removeItem(responseKey) } catch (_) {}
	          this._cleanupBatchKeys(batchId)
	          this._resetTransferState()

	          if (typeof opts.onResponse === 'function') {
	            try { opts.onResponse(parsed) } catch (_) {}
	          }

	          if (opts.logPrefix) {
	            try {
	              // eslint-disable-next-line no-console
	              console.log('[BatchTransferManager] ' + opts.logPrefix + ':responseReceived', {
	                batchId,
	                response: parsed
	              })
	            } catch (_) {}
	          }

	          return parsed
	        }

	        await this._delay(this.POLL_INTERVAL_MS)
	        elapsed += this.POLL_INTERVAL_MS
	      }

	      this._cleanupBatchKeys(batchId)
	      this._resetTransferState()

	      if (opts.logPrefix) {
	        try {
	          // eslint-disable-next-line no-console
	          console.warn('[BatchTransferManager] ' + opts.logPrefix + ':timeout', {
	            batchId,
	            timeoutMs: this.TIMEOUT_MS
	          })
	        } catch (_) {}
	      }

	      throw new Error('Export to document timed out')
	    }

	    async _sendBatchCompleteAndWaitForResponse (batchId, startedAt, options) {
	      const opts = options || {}
	      const completeKey = KEY_BATCH_COMPLETE + batchId
	      this._safeSetItem(completeKey, JSON.stringify({
	        type: 'BATCH_COMPLETE',
	        batchId,
	        timestamp: Date.now()
	      }))
	      this._safeSetItem(KEY_COMMAND_TRIGGER, completeKey)

	      const completeProcessed = await this._waitForCommandTriggerEmpty(startedAt)
	      if (!completeProcessed) {
	        this.cancelTransfer()
	        throw new Error('Export batch completion timed out')
	      }

	      if (typeof opts.progressCallback === 'function' && Array.isArray(opts.progressArgs)) {
	        try { opts.progressCallback(...opts.progressArgs) } catch (_) {}
	      }

	      return this._waitForExportResponse(batchId, opts)
	    }

	    _safeSetItem (key, value) {
	      try {
	        localStorage.setItem(key, value)
	      } catch (error) {
        console.warn('[BatchTransferManager] localStorage.setItem failed', { key, error })
        throw error
      }
    }

    _delay (ms) {
      return new Promise((resolve) => setTimeout(resolve, ms))
    }
  }

  if (typeof window !== 'undefined') {
    if (!window.BatchTransferManager) {
      window.BatchTransferManager = BatchTransferManager
    }
    window.__MACROS_SQL_BATCH_KEYS = {
      KEY_PREFIX,
      KEY_BATCH_START,
      KEY_BATCH_DATA,
      KEY_BATCH_COMPLETE,
      KEY_BATCH_CANCEL,
      KEY_RESPONSE,
      KEY_COMMAND_TRIGGER
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = BatchTransferManager
  }
})()
