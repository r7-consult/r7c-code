/**
 * @fileoverview WASM-backed data service for macros
 * @description Thin wrapper around SQLiteBackend / SQLiteWASMBackend providing
 *              a stable API for loading sources and running SQL queries.
 *
 * ADR references:
 * - ADR-081: SQLite Notebook WASM Backend Integration
 * - ADR-083: SQLite Notebook Result Paging with WASM
 * - ADR-084: WASM Data Service Replaces SliderDataSDK Bridge
 */

;(function () {
  'use strict'

  const DEFAULT_PAGE_SIZE = 2000

  // Minimal empty SQLite database (4096 bytes) encoded as base64.
  // Used as a workspace-scoped container so multiple datasets can coexist
  // in a single WASM workbook/SQLite context.
  const EMPTY_SQLITE_DB_BASE64 = [
    'U1FMaXRlIGZvcm1hdCAzABAAAQEAQCAgAAAAAQAAAAEAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAC5XSg0AAAAAEAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAA=='
  ].join('')

  let emptySqliteDbBytes = null

  function decodeBase64ToUint8Array (base64) {
    const text = typeof base64 === 'string' ? base64 : ''
    if (!text) return new Uint8Array([])
    try {
      if (typeof window !== 'undefined' && typeof window.atob === 'function') {
        const binary = window.atob(text)
        const bytes = new Uint8Array(binary.length)
        for (let i = 0; i < binary.length; i++) {
          bytes[i] = binary.charCodeAt(i)
        }
        return bytes
      }
    } catch (_) {}

    try {
      if (typeof Buffer !== 'undefined') {
        const buf = Buffer.from(text, 'base64')
        return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength)
      }
    } catch (_) {}

    return new Uint8Array([])
  }

  function getEmptySqliteDbBytes () {
    if (emptySqliteDbBytes) return emptySqliteDbBytes
    emptySqliteDbBytes = decodeBase64ToUint8Array(EMPTY_SQLITE_DB_BASE64)
    return emptySqliteDbBytes
  }

  function getBackend () {
    if (typeof window === 'undefined') return null
    if (window.SQLiteBackend && typeof window.SQLiteBackend.run === 'function') {
      return window.SQLiteBackend
    }
    if (window.SQLiteWASMBackend && typeof window.SQLiteWASMBackend.run === 'function') {
      return window.SQLiteWASMBackend
    }
    return null
  }

  function normalizeError (error, code) {
    if (!error) {
      return { message: 'Unknown error', code: code || 'unknown' }
    }
    if (typeof error === 'string') {
      return { message: error, code: code || 'unknown' }
    }
    const message = error && error.message ? error.message : String(error)
    const errCode = code || error.code || 'unknown'
    const result = { message, code: errCode }
    if (error.stack) {
      result.stack = String(error.stack)
    }
    return result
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

  function toCsvFromColumnsAndRows (columns, rows) {
    const header = (Array.isArray(columns) ? columns : []).map((name) => {
      const value = name == null ? '' : String(name)
      if (value.includes(',') || value.includes('"') || value.includes('\n')) {
        return '"' + value.replace(/"/g, '""') + '"'
      }
      return value
    }).join(',')

    const lines = [header]
    if (Array.isArray(rows)) {
      rows.forEach((row) => {
        const values = Array.isArray(row) ? row : []
        const line = values.map((val) => {
          const v = val == null ? '' : String(val)
          if (v.includes(',') || v.includes('"') || v.includes('\n')) {
            return '"' + v.replace(/"/g, '""') + '"'
          }
          return v
        }).join(',')
        lines.push(line)
      })
    }
    return lines.join('\n')
  }

  function buildPagedSqlIfNeeded (sql, pagingOptions) {
    const text = typeof sql === 'string' ? sql : ''
    if (!text) {
      return { sql: text, paged: false }
    }

    const opts = pagingOptions || {}
    if (opts.auto === false) {
      return { sql: text, paged: false }
    }

    if (!looksLikeSelectQuery(text) || hasExplicitLimitClause(text)) {
      return { sql: text, paged: false }
    }

    const pageSize = Number.isFinite(opts.pageSize) && opts.pageSize > 0
      ? opts.pageSize
      : DEFAULT_PAGE_SIZE
    const page = Number.isFinite(opts.page) && opts.page >= 0
      ? opts.page
      : 0
    const offset = page * pageSize

    const wrapped = `SELECT * FROM (\n${text}\n) AS t\nLIMIT ${pageSize} OFFSET ${offset}`

    return {
      sql: wrapped,
      paged: true,
      page,
      pageSize
    }
  }

  function logDuration (eventName, t0, extra) {
    try {
      const t1 = (typeof performance !== 'undefined' && performance.now)
        ? performance.now()
        : Date.now()
      const durationMs = Math.round(t1 - t0)
      if (typeof window !== 'undefined' &&
        window.LogService &&
        typeof window.LogService.logInfo === 'function') {
        const payload = { durationMs, ...(extra || {}) }
        window.LogService.logInfo('R7DataService', eventName, payload)
      }
    } catch (_) {}
  }

  class R7DataService {
    constructor () {
      this.defaultPageSize = DEFAULT_PAGE_SIZE

      // Lightweight counter to help diagnostics understand when long‑running
      // queries are still in flight during plugin shutdown (ADR‑092).
      this._inFlightQueries = 0
    }

    async ensureBackend () {
      let backend = getBackend()
      if (!backend) {
        // Attempt lazy-load of SQLite Notebook WASM backend via ModuleRegistry
        try {
          if (typeof window !== 'undefined' && window.ModuleRegistry) {
            const registry = window.ModuleRegistry
            if (typeof registry.ensureDescriptorLoaded === 'function') {
              await registry.ensureDescriptorLoaded('sqlite-notebook')
            }
            if (typeof registry.loadModule === 'function') {
              await registry.loadModule('sqlite-notebook')
            }
            backend = getBackend()
          }
        } catch (_) {}
      }

      if (!backend) {
        try {
          if (typeof window !== 'undefined' && window.LogService && typeof window.LogService.logError === 'function') {
            window.LogService.logError('R7DataService', 'ensureBackend:backend-missing')
          }
        } catch (_) {}
        return false
      }

      const hasEnsure = typeof backend.ensureInitialized === 'function'
      try {
        if (typeof window !== 'undefined' && window.LogService && typeof window.LogService.logInfo === 'function') {
          let kind = 'unknown'
          try {
            if (typeof backend.getBackendType === 'function') {
              kind = backend.getBackendType() || 'unknown'
            }
          } catch (_) {}
          window.LogService.logInfo('R7DataService', 'ensureBackend:start', {
            hasEnsureInitialized: hasEnsure,
            backendType: kind
          })
        }
      } catch (_) {}
      if (hasEnsure) {
        try {
          const ok = await backend.ensureInitialized()
          try {
            if (typeof window !== 'undefined' && window.LogService && typeof window.LogService.logInfo === 'function') {
              window.LogService.logInfo('R7DataService', 'ensureBackend:complete', { ok: !!ok })
            }
          } catch (_) {}
          return !!ok
        } catch (error) {
          try {
            if (typeof window !== 'undefined' && window.LogService && typeof window.LogService.logError === 'function') {
              window.LogService.logError('R7DataService', 'ensureBackend:exception', {
                message: error && error.message ? error.message : String(error)
              })
            }
          } catch (_) {}
          return false
        }
      }
      return true
    }

    getBackendType () {
      const backend = getBackend()
      if (!backend) return 'none'
      if (typeof backend.getBackendType === 'function') {
        try {
          return backend.getBackendType()
        } catch (_) {
          return 'unknown'
        }
      }
      return 'unknown'
    }

    listSources () {
      const backend = getBackend()
      if (!backend || typeof backend.listSources !== 'function') {
        return []
      }
      try {
        return backend.listSources()
      } catch (_) {
        return []
      }
    }

    getActiveSource () {
      const backend = getBackend()
      if (!backend || typeof backend.getActiveSource !== 'function') {
        return null
      }
      try {
        return backend.getActiveSource()
      } catch (_) {
        return null
      }
    }

    attachSource (id) {
      const backend = getBackend()
      if (!backend || typeof backend.attachSource !== 'function') {
        return false
      }
      try {
        backend.attachSource(id)
        return true
      } catch (_) {
        return false
      }
    }

    detachSource (id) {
      const backend = getBackend()
      if (!backend || typeof backend.detachSource !== 'function') {
        return false
      }
      try {
        backend.detachSource(id)
        return true
      } catch (_) {
        return false
      }
    }

    async loadSourceFromFile (file, options) {
      const backendOk = await this.ensureBackend()
      if (!backendOk) {
        return {
          ok: false,
          error: normalizeError('SQLite backend not available', 'backend-unavailable')
        }
      }
      const backend = getBackend()
      if (!backend || typeof backend.loadFile !== 'function') {
        return {
          ok: false,
          error: normalizeError('File loading not supported by backend', 'load-unsupported')
        }
      }
      try {
        const t0 = (typeof performance !== 'undefined' && performance.now)
          ? performance.now()
          : Date.now()
        const result = await backend.loadFile(file, options || {})
        logDuration('loadSourceFromFile:duration', t0, {
          sizeBytes: file && typeof file.size === 'number' ? file.size : null
        })
        return { ok: true, source: result }
      } catch (error) {
        return { ok: false, error: normalizeError(error, 'load-failed') }
      }
    }

    async loadSourceFromBuffer (data, fileName, options) {
      const backendOk = await this.ensureBackend()
      if (!backendOk) {
        return {
          ok: false,
          error: normalizeError('SQLite backend not available', 'backend-unavailable')
        }
      }
      const backend = getBackend()
      if (!backend || typeof backend.loadFileFromBuffer !== 'function') {
        return {
          ok: false,
          error: normalizeError('Buffer loading not supported by backend', 'load-unsupported')
        }
      }
      try {
        const t0 = (typeof performance !== 'undefined' && performance.now)
          ? performance.now()
          : Date.now()
        const result = await backend.loadFileFromBuffer(data, fileName, options || {})
        logDuration('loadSourceFromBuffer:duration', t0, {
          sizeBytes: data && typeof data.length === 'number' ? data.length : null
        })
        return { ok: true, source: result }
      } catch (error) {
        return { ok: false, error: normalizeError(error, 'load-failed') }
      }
    }

    getSchema () {
      const backend = getBackend()
      if (!backend || typeof backend.getDatabaseMetadata !== 'function') {
        return { databases: [] }
      }
      try {
        return backend.getDatabaseMetadata()
      } catch (error) {
        return {
          databases: [],
          error: normalizeError(error, 'schema-failed')
        }
      }
    }

    describeDataset (name) {
      const backend = getBackend()
      if (!backend || typeof backend.describeDataset !== 'function') {
        return { columns: [], rowCount: 0 }
      }
      try {
        return backend.describeDataset(name)
      } catch (error) {
        return { columns: [], rowCount: 0, error: normalizeError(error, 'describe-failed') }
      }
    }

    profileDataset (name) {
      const backend = getBackend()
      if (!backend || typeof backend.profileDataset !== 'function') {
        return { columns: [] }
      }
      try {
        return backend.profileDataset(name)
      } catch (error) {
        return { columns: [], error: normalizeError(error, 'profile-failed') }
      }
    }

    evaluateQualityRules (name, rules) {
      const backend = getBackend()
      if (!backend || typeof backend.evaluateQualityRules !== 'function') {
        return { rules: [], summary: { total: 0, passed: 0, failed: 0 } }
      }
      try {
        return backend.evaluateQualityRules(name, rules)
      } catch (error) {
        return {
          rules: [],
          summary: { total: 0, passed: 0, failed: 0 },
          error: normalizeError(error, 'quality-rules-failed')
        }
      }
    }

    /**
     * Rename a dataset in the active workbook, when supported by the backend.
     *
     * @param {string} oldName
     * @param {string} newName
     * @returns {Promise<{ok:boolean,error?:Object}>}
     */
    async renameDataset (oldName, newName) {
      const prev = typeof oldName === 'string' ? oldName.trim() : ''
      const next = typeof newName === 'string' ? newName.trim() : ''
      if (!prev || !next || prev === next) {
        return {
          ok: false,
          error: normalizeError('Invalid rename arguments', 'rename-invalid-args')
        }
      }

      const backendOk = await this.ensureBackend()
      if (!backendOk) {
        return {
          ok: false,
          error: normalizeError('SQLite backend not available', 'backend-unavailable')
        }
      }
      const backend = getBackend()
      if (!backend || typeof backend.renameDataset !== 'function') {
        return {
          ok: false,
          error: normalizeError('Dataset rename not supported by backend', 'rename-unsupported')
        }
      }
      try {
        const res = await backend.renameDataset(prev, next)
        if (res && res.ok === false) {
          const message = res && res.error ? res.error : 'Rename dataset failed'
          return {
            ok: false,
            error: normalizeError(message, 'rename-failed')
          }
        }
        return { ok: true }
      } catch (error) {
        return {
          ok: false,
          error: normalizeError(error, 'rename-exception')
        }
      }
    }

    /**
     * Detach a physical source file from the active workbook, when supported by
     * the backend. This is primarily used for multi-file projects.
     *
     * @param {string} sourceFilePath
     * @returns {Promise<{ok:boolean,error?:Object}>}
     */
    async detachSourceFile (sourceFilePath) {
      const path = typeof sourceFilePath === 'string' ? sourceFilePath.trim() : ''
      if (!path) {
        return {
          ok: false,
          error: normalizeError('Source file path is required', 'detach-invalid-args')
        }
      }

      const backendOk = await this.ensureBackend()
      if (!backendOk) {
        return {
          ok: false,
          error: normalizeError('SQLite backend not available', 'backend-unavailable')
        }
      }
      const backend = getBackend()
      if (!backend || typeof backend.detachSourceFile !== 'function') {
        return {
          ok: false,
          error: normalizeError('Detach source is not supported by backend', 'detach-unsupported')
        }
      }
      try {
        const res = await backend.detachSourceFile(path)
        if (res && res.ok === false) {
          const message = res && res.error ? res.error : 'Detach source failed'
          return {
            ok: false,
            error: normalizeError(message, 'detach-failed')
          }
        }
        return { ok: true }
      } catch (error) {
        return {
          ok: false,
          error: normalizeError(error, 'detach-exception')
        }
      }
    }

    /**
     * Creates (or replaces) a dataset in the active WASM workbook from
     * in-memory columns/rows.
     *
     * When no workbook is active yet, the service first creates an empty
     * SQLite workbook and then imports the dataset into it, enabling
     * multi-dataset SQL queries within a single notebook workspace.
     *
     * @param {string} sourceId Logical dataset identifier (used as table name)
     * @param {Array<string>} columns Column names
     * @param {Array<Array<*>>} rows Row values
     * @param {Object} [options] Optional options ({ maxRows?, fileName? })
     * @returns {Promise<{ok:boolean,source?:Object,dataset?:Object,error?:Object}>}
     */
    async createDatasetFromArray (sourceId, columns, rows, options) {
      const cols = Array.isArray(columns) ? columns : []
      const dataRows = Array.isArray(rows) ? rows : []
      const datasetName = sourceId && String(sourceId).trim()

      if (!datasetName) {
        return {
          ok: false,
          error: normalizeError('Dataset name is required', 'invalid-args')
        }
      }

      if (!cols.length) {
        return {
          ok: false,
          error: normalizeError('At least one column is required', 'invalid-args')
        }
      }

      const maxRows = Number.isFinite(options && options.maxRows) && (options.maxRows > 0)
        ? options.maxRows
        : 50000

      if (dataRows.length > maxRows) {
        return {
          ok: false,
          error: normalizeError(
            `Too many rows for in-memory dataset (${dataRows.length} > ${maxRows})`,
            'rows-limit-exceeded'
          )
        }
      }

      const backendOk = await this.ensureBackend()
      if (!backendOk) {
        return {
          ok: false,
          error: normalizeError('SQLite backend not available', 'backend-unavailable')
        }
      }

      const backend = getBackend()

      const supportsInlineImport = backend &&
        typeof backend.createDatasetFromArray === 'function' &&
        typeof backend.getActiveSource === 'function' &&
        typeof backend.loadFileFromBuffer === 'function'

      if (supportsInlineImport) {
        const forceNewWorkbook = !!(options && options.forceNewWorkbook)
        let activeSourceId = null
        try {
          activeSourceId = forceNewWorkbook ? null : backend.getActiveSource()
        } catch (_) {
          activeSourceId = null
        }

        if (!activeSourceId) {
          const emptyDb = getEmptySqliteDbBytes()
          if (!emptyDb || !emptyDb.length) {
            return {
              ok: false,
              error: normalizeError('Failed to initialise empty SQLite workspace database', 'workspace-db-unavailable')
            }
          }

          let sqliteFormatId = 9
          try {
            if (backend.FileFormat && typeof backend.FileFormat.Sqlite === 'number') {
              sqliteFormatId = backend.FileFormat.Sqlite
            } else if (typeof backend.getSupportedFormats === 'function') {
              const formats = backend.getSupportedFormats() || []
              const fmt = Array.isArray(formats)
                ? formats.find((f) => String(f.name).toUpperCase() === 'SQLITE')
                : null
              if (fmt && typeof fmt.id === 'number') {
                sqliteFormatId = fmt.id
              }
            }
          } catch (_) {}

          const workspaceName = (options && options.workspaceFileName) ||
            `sqlite-notebook-${Date.now().toString(36)}.sqlite`
          try {
            const created = await backend.loadFileFromBuffer(emptyDb, workspaceName, { format: sqliteFormatId })
            activeSourceId = created && (created.sourceId || created.name) ? (created.sourceId || created.name) : null
          } catch (error) {
            return {
              ok: false,
              error: normalizeError(error, 'workspace-db-create-failed')
            }
          }

          if (!activeSourceId) {
            try {
              activeSourceId = backend.getActiveSource()
            } catch (_) {
              activeSourceId = null
            }
          }
        }

        try {
          if (activeSourceId && typeof backend.attachSource === 'function') {
            backend.attachSource(activeSourceId)
          }
        } catch (_) {}

        const t0 = (typeof performance !== 'undefined' && performance.now)
          ? performance.now()
          : Date.now()

        try {
          const res = await backend.createDatasetFromArray(datasetName, cols, dataRows, options || {})
          logDuration('createDatasetFromArray:duration', t0, {
            sourceId: datasetName,
            columns: cols.length,
            rows: dataRows.length
          })

          if (res && res.ok === false) {
            const message = res && res.error ? res.error : 'Create dataset failed'
            return {
              ok: false,
              error: normalizeError(message, 'create-dataset-failed')
            }
          }

          return {
            ok: true,
            source: { sourceId: activeSourceId, label: activeSourceId },
            dataset: { technicalName: datasetName }
          }
        } catch (error) {
          return {
            ok: false,
            error: normalizeError(error, 'create-dataset-exception')
          }
        }
      }

      // Fallback: generate a virtual CSV and load it as a standalone workbook.
      // This path is kept for older backends that do not expose the inline
      // snapshot import ABI.
      const csv = toCsvFromColumnsAndRows(cols, dataRows)
      let encoder = null
      try {
        encoder = new TextEncoder()
      } catch (_) {}
      const buffer = encoder ? encoder.encode(csv) : new Uint8Array([])

      const fileName = (options && options.fileName) ||
        (datasetName ? `${datasetName}.csv` : 'workbook_snapshot.csv')
      let formatId = undefined
      try {
        if (backend && typeof backend.getSupportedFormats === 'function') {
          const formats = backend.getSupportedFormats()
          const csv = Array.isArray(formats)
            ? formats.find((f) => String(f.name).toUpperCase() === 'CSV')
            : null
          if (csv && typeof csv.id === 'number') {
            formatId = csv.id
          }
        }
      } catch (_) {}

      const t0 = (typeof performance !== 'undefined' && performance.now)
        ? performance.now()
        : Date.now()
      const result = await this.loadSourceFromBuffer(buffer, fileName, {
        format: formatId,
        hasHeaderRow: true
      })
      logDuration('createDatasetFromArray:duration', t0, {
        sourceId,
        columns: cols.length,
        rows: dataRows.length
      })
      return result
    }

    /**
     * Typed variant of createDatasetFromArray.
     *
     * The current build does not yet bridge the engine-level typed ABI through
     * the SQLiteBackend facade; until that is available we fall back to the
     * text-only CSV path so callers have a stable API surface.
     *
     * @param {string} sourceId
     * @param {Array<string>} columns
     * @param {Array<Array<*>>} rows
     * @param {Array<string>} columnTypes Column-level type hints (text, number, boolean, datetime)
     * @param {Object} [options]
     * @returns {Promise<{ok:boolean,source?:Object,error?:Object}>}
     */
    async createTypedDatasetFromArray (sourceId, columns, rows, columnTypes, options) {
      void columnTypes
      return this.createDatasetFromArray(sourceId, columns, rows, options)
    }

    async runQuery (sql, options) {
      const text = typeof sql === 'string' ? sql.trim() : ''
      if (!text) {
        return {
          ok: false,
          error: normalizeError('Empty SQL query', 'empty-sql')
        }
      }

      // Respect plugin shutdown: avoid starting heavy WASM work if the
      // Macros IDE controller is in the middle of disposing resources.
      try {
        const controller = typeof window !== 'undefined' ? window.macrosPluginController : null
        if (controller && typeof controller.isShuttingDown === 'function' && controller.isShuttingDown()) {
          return {
            ok: false,
            error: normalizeError('Plugin is shutting down', 'plugin-shutdown')
          }
        }
      } catch (_) {}

      const backendOk = await this.ensureBackend()
      if (!backendOk) {
        return {
          ok: false,
          error: normalizeError('SQLite backend not available', 'backend-unavailable')
        }
      }

      const backend = getBackend()
      if (!backend || typeof backend.run !== 'function') {
        return {
          ok: false,
          error: normalizeError('Query execution not supported by backend', 'run-unsupported')
        }
      }

      const pagingOptions = options && options.paging
      const paging = buildPagedSqlIfNeeded(text, pagingOptions)
      const effectiveSql = paging.sql
      const backendOptions = options && options.backendOptions

      try {
        this._inFlightQueries++
        const t0 = (typeof performance !== 'undefined' && performance.now)
          ? performance.now()
          : Date.now()
        const result = await backend.run(effectiveSql, backendOptions || {})
        logDuration('runQuery:duration', t0, {
          paged: !!paging.paged,
          page: paging.page,
          pageSize: paging.pageSize
        })
        return {
          ok: true,
          result,
          paging: {
            enabled: !!paging.paged,
            page: paging.page,
            pageSize: paging.pageSize
          }
        }
      } catch (error) {
        return {
          ok: false,
          error: normalizeError(error, 'query-failed')
        }
      } finally {
        if (this._inFlightQueries > 0) {
          this._inFlightQueries--
        }
      }
    }

    /**
     * Returns approximate memory statistics for the current backend workbook
     * and datasets, when supported by the active backend.
     *
     * @returns {Promise<{ok:boolean,stats?:Object,error?:Object}>}
     */
    async getMemoryStats () {
      const backendOk = await this.ensureBackend()
      if (!backendOk) {
        return {
          ok: false,
          error: normalizeError('SQLite backend not available', 'backend-unavailable')
        }
      }
      const backend = getBackend()
      if (!backend || typeof backend.getMemoryStats !== 'function') {
        return {
          ok: false,
          error: normalizeError('Memory statistics are not available on this backend', 'memory-stats-unavailable')
        }
      }
      try {
        const result = await backend.getMemoryStats()
        return result || {
          ok: false,
          error: normalizeError('Memory statistics response was empty', 'memory-stats-empty')
        }
      } catch (error) {
        return {
          ok: false,
          error: normalizeError(error, 'memory-stats-failed')
        }
      }
    }

    /**
     * Optional helper to tag a dataset as originating from the current
     * workbook. This delegates to the backend when a tagging API exists;
     * otherwise it returns a structured "unsupported" error so callers can
     * fall back to workspace-only metadata.
     *
     * @param {string} sourceId
     * @param {Object} meta
     * @returns {Promise<{ok:boolean,error?:Object}>}
     */
    async tagCurrentWorkbookDataset (sourceId, meta) {
      const backendOk = await this.ensureBackend()
      if (!backendOk) {
        return {
          ok: false,
          error: normalizeError('SQLite backend not available', 'backend-unavailable')
        }
      }
      const backend = getBackend()
      if (!backend || typeof backend.tagCurrentWorkbookDataset !== 'function') {
        return {
          ok: false,
          error: normalizeError('Current-workbook tagging is not available on this backend', 'tag-current-workbook-unavailable')
        }
      }
      try {
        const result = await backend.tagCurrentWorkbookDataset(sourceId, meta || {})
        if (result && result.ok === false && result.error) {
          return {
            ok: false,
            error: normalizeError(result.error, 'tag-current-workbook-failed')
          }
        }
        return { ok: true }
      } catch (error) {
        return {
          ok: false,
          error: normalizeError(error, 'tag-current-workbook-exception')
        }
      }
    }
  }

  const singleton = new R7DataService()

  if (typeof window !== 'undefined') {
    if (!window.R7DataService) {
      window.R7DataService = singleton
    }
    // Expose into local Common.r7code namespace so contexts running
    // inside the plugin window can discover the WASM data service.
    try {
      if (!window.Common) {
        window.Common = {}
      }
      if (!window.Common.r7code) {
        window.Common.r7code = {}
      }
      if (!window.Common.r7code.R7DataService) {
        window.Common.r7code.R7DataService = singleton
      }
      // Provide a thin bridge for macros and other hosted contexts:
      // Common.r7code.WasmSqlite.runSqlFromMacro({ sql, config, options })
      if (!window.Common.r7code.WasmSqlite) {
        window.Common.r7code.WasmSqlite = {
          async runSqlFromMacro (payload) {
            const cfg = payload && payload.config
            const svc = window.R7DataService || null
            if (!svc || typeof svc.ensureBackend !== 'function') {
              return {
                ok: false,
                error: normalizeError('WASM data service not available in host', 'backend-unavailable')
              }
            }

            const text = typeof payload?.sql === 'string' ? payload.sql : ''
            if (!text || !text.trim()) {
              return {
                ok: false,
                error: normalizeError('Empty SQL query', 'empty-sql')
              }
            }

            // Respect plugin shutdown: avoid loading or querying the WASM backend
            // while the controller is disposing resources.
            try {
              const controller = typeof window !== 'undefined' ? window.macrosPluginController : null
              if (controller && typeof controller.isShuttingDown === 'function' && controller.isShuttingDown()) {
                return {
                  ok: false,
                  error: normalizeError('Plugin is shutting down', 'plugin-shutdown')
                }
              }
            } catch (_) {}

            // Ensure backend and attempt to reconstruct data sources when needed.
            const backendOk = await svc.ensureBackend()
            if (!backendOk) {
              return {
                ok: false,
                error: normalizeError('SQLite backend not available', 'backend-unavailable')
              }
            }

            let sources = typeof svc.listSources === 'function' ? (svc.listSources() || []) : []

            // If no sources are loaded yet but we have a backend source id and
            // workbook metadata, try to full-load from the current workbook.
            if (!sources.length && cfg && Array.isArray(cfg.sources)) {
              const backendSource = cfg.sources.find(function (s) {
                return s && s.kind === 'backend' && s.sourceId
              })
              if (backendSource && backendSource.sourceId && typeof window.SQLiteNotebookFullLoadSource === 'function') {
                try {
                  const ok = await window.SQLiteNotebookFullLoadSource(backendSource.sourceId)
                  if (ok) {
                    sources = typeof svc.listSources === 'function' ? (svc.listSources() || []) : []
                  }
                } catch (_) {}
              }
            }

            if (!sources.length) {
              return {
                ok: false,
                error: normalizeError(
                  'No data sources loaded. Open or refresh the original SQLite Notebook data source before running this macro.',
                  'no-sources'
                )
              }
            }

            // Re-attach the backend source used by the original cell when known.
            try {
              if (cfg && Array.isArray(cfg.sources) && typeof svc.attachSource === 'function') {
                const backendSource = cfg.sources.find(function (s) {
                  return s && s.kind === 'backend' && s.sourceId
                })
                if (backendSource && backendSource.sourceId) {
                  svc.attachSource(backendSource.sourceId)
                }
              }
            } catch (_) {}

            const options = payload && payload.options ? payload.options : { paging: { auto: false } }
            try {
              const response = await svc.runQuery(text, options)
              // R7DataService.runQuery already returns { ok, result, error? }
              return response
            } catch (error) {
              return {
                ok: false,
                error: normalizeError(error, 'query-failed')
              }
            }
          }
        }
      }
    } catch (_) {}

    // Expose into host namespace so macros and other
    // plugin contexts can discover the WASM data service via parent.Common.r7code.
    try {
      if (window.parent && window.parent !== window) {
        if (!window.parent.Common) {
          window.parent.Common = {}
        }
        if (!window.parent.Common.r7code) {
          window.parent.Common.r7code = {}
        }
        if (!window.parent.Common.r7code.R7DataService) {
          window.parent.Common.r7code.R7DataService = singleton
        }
        if (!window.parent.Common.r7code.WasmSqlite && window.Common && window.Common.r7code && window.Common.r7code.WasmSqlite) {
          window.parent.Common.r7code.WasmSqlite = window.Common.r7code.WasmSqlite
        }
      }
    } catch (_) {}
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = R7DataService
    module.exports.singleton = singleton
  }
})()
