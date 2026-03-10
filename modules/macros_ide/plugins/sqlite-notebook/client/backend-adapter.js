;(function () {
  'use strict'

  // Guard against duplicate facade registration (e.g. hot reload or double script include)
  try {
    if (typeof window !== 'undefined' && window.SQLiteBackend) {
      window.debug?.warn?.('SQLiteBackend', 'Facade already initialized, skipping duplicate bootstrap')
      return
    }
  } catch (_) {}

  /**
   * SQLiteBackend - Facade that delegates to WASM backend.
   * Per ADR-081: WASM backend provides real SQL execution.
   */

  function getBackend () {
    if (window.SQLiteWASMBackend) {
      return window.SQLiteWASMBackend
    }
    return null
  }

  // ═══════════════════════════════════════════════════════════════════
  // CORE OPERATIONS
  // ═══════════════════════════════════════════════════════════════════

  async function run (sql, options) {
    const backend = getBackend()
    if (!backend || typeof backend.run !== 'function') {
      const error = new Error('SQLite backend not available')
      try {
        window.LogService?.logError?.('SQLiteBackend', 'run:backendUnavailable', error, { hasBackend: !!backend })
      } catch (_) {}
      throw error
    }
    return backend.run(sql, options)
  }

  async function tokenize (sql) {
    const backend = getBackend()
    if (!backend || typeof backend.tokenize !== 'function') {
      return { tokens: [] }
    }
    return backend.tokenize(sql)
  }

  // ═══════════════════════════════════════════════════════════════════
  // SOURCE MANAGEMENT
  // ═══════════════════════════════════════════════════════════════════

  function listSources () {
    const backend = getBackend()
    if (!backend || typeof backend.listSources !== 'function') {
      return []
    }
    return backend.listSources()
  }

  function attachSource (name) {
    const backend = getBackend()
    if (!backend || typeof backend.attachSource !== 'function') {
      return
    }
    return backend.attachSource(name)
  }

  function detachSource (name) {
    const backend = getBackend()
    if (!backend || typeof backend.detachSource !== 'function') {
      return
    }
    return backend.detachSource(name)
  }

  function getActiveSource () {
    const backend = getBackend()
    if (!backend || typeof backend.getActiveSource !== 'function') {
      return null
    }
    return backend.getActiveSource()
  }

  async function attachFileToActiveWorkbook (file, options) {
    const backend = getBackend()
    if (!backend || typeof backend.attachFileToActiveWorkbook !== 'function') {
      const error = new Error('attachFileToActiveWorkbook not available on current backend')
      try {
        window.LogService?.logWarn?.('SQLiteBackend', 'attachFileToActiveWorkbook:notAvailable', {
          hasBackend: !!backend
        })
      } catch (_) {}
      throw error
    }
    return backend.attachFileToActiveWorkbook(file, options || {})
  }

  async function listDatasetSources () {
    const backend = getBackend()
    if (!backend || typeof backend.listDatasetSources !== 'function') {
      return { datasets: [] }
    }
    return backend.listDatasetSources()
  }

  async function getWorkbookSourcePaths () {
    const backend = getBackend()
    if (!backend || typeof backend.getWorkbookSourcePaths !== 'function') {
      return { paths: [] }
    }
    return backend.getWorkbookSourcePaths()
  }

  async function renameDataset (oldName, newName) {
    const backend = getBackend()
    if (!backend || typeof backend.renameDataset !== 'function') {
      return { ok: false, error: 'rename-dataset-unavailable' }
    }
    return backend.renameDataset(oldName, newName)
  }

  async function detachSourceFile (sourceFilePath) {
    const backend = getBackend()
    if (!backend || typeof backend.detachSourceFile !== 'function') {
      return { ok: false, error: 'detach-source-unavailable' }
    }
    return backend.detachSourceFile(sourceFilePath)
  }

  async function createDatasetFromArray (datasetName, columns, rows, options) {
    const backend = getBackend()
    if (!backend || typeof backend.createDatasetFromArray !== 'function') {
      return { ok: false, error: 'create-dataset-unavailable' }
    }
    return backend.createDatasetFromArray(datasetName, columns, rows, options || {})
  }

  async function tagCurrentWorkbookDataset (datasetName, meta) {
    const backend = getBackend()
    if (!backend || typeof backend.tagCurrentWorkbookDataset !== 'function') {
      return { ok: false, error: 'tag-current-workbook-unavailable' }
    }
    return backend.tagCurrentWorkbookDataset(datasetName, meta || {})
  }

  // ═══════════════════════════════════════════════════════════════════
  // FILE LOADING
  // ═══════════════════════════════════════════════════════════════════

  async function loadFile (file, options) {
    const backend = getBackend()
    if (!backend || typeof backend.loadFile !== 'function') {
      console.warn('[SQLiteBackend] loadFile not available on current backend')
      try {
        window.LogService?.logWarn?.('SQLiteBackend', 'loadFile:notAvailable', { hasBackend: !!backend })
      } catch (_) {}
      return null
    }
    return backend.loadFile(file, options)
  }

  async function loadFileFromBuffer (data, fileName, options) {
    const backend = getBackend()
    if (!backend || typeof backend.loadFileFromBuffer !== 'function') {
      console.warn('[SQLiteBackend] loadFileFromBuffer not available on current backend')
      try {
        window.LogService?.logWarn?.('SQLiteBackend', 'loadFileFromBuffer:notAvailable', { hasBackend: !!backend })
      } catch (_) {}
      return null
    }
    return backend.loadFileFromBuffer(data, fileName, options)
  }

  function getSupportedFormats () {
    const backend = getBackend()
    if (!backend || typeof backend.getSupportedFormats !== 'function') {
      return []
    }
    return backend.getSupportedFormats()
  }

  // ═══════════════════════════════════════════════════════════════════
  // METADATA & SCHEMA
  // ═══════════════════════════════════════════════════════════════════

  function getDatabaseMetadata () {
    const backend = getBackend()
    if (!backend || typeof backend.getDatabaseMetadata !== 'function') {
      return { databases: [] }
    }
    return backend.getDatabaseMetadata()
  }

  function describeDataset (datasetName) {
    const backend = getBackend()
    if (!backend || typeof backend.describeDataset !== 'function') {
      return { columns: [], rowCount: 0 }
    }
    return backend.describeDataset(datasetName)
  }

  // ═══════════════════════════════════════════════════════════════════
  // DATA PROFILING
  // ═══════════════════════════════════════════════════════════════════

  function getTableInspectorData (tableName) {
    const backend = getBackend()
    if (!backend || typeof backend.getTableInspectorData !== 'function') {
      return []
    }
    return backend.getTableInspectorData(tableName)
  }

  function profileDataset (datasetName) {
    const backend = getBackend()
    if (!backend || typeof backend.profileDataset !== 'function') {
      return { columns: [] }
    }
    return backend.profileDataset(datasetName)
  }

  // ═══════════════════════════════════════════════════════════════════
  // DATA QUALITY RULES
  // ═══════════════════════════════════════════════════════════════════

  function evaluateQualityRules (datasetName, rules) {
    const backend = getBackend()
    if (!backend || typeof backend.evaluateQualityRules !== 'function') {
      return { rules: [], summary: { total: 0, passed: 0, failed: 0 } }
    }
    return backend.evaluateQualityRules(datasetName, rules)
  }

  async function getFailureSamples (sampleViewName, limit) {
    const backend = getBackend()
    if (!backend || typeof backend.getFailureSamples !== 'function') {
      return { columns: [], rows: [] }
    }
    return backend.getFailureSamples(sampleViewName, limit)
  }

  // ═══════════════════════════════════════════════════════════════════
  // DATAFRAME OPERATIONS
  // ═══════════════════════════════════════════════════════════════════

  function createDataFrame (data) {
    const backend = getBackend()
    if (!backend || typeof backend.createDataFrame !== 'function') {
      // Return simple object if no DataFrame support
      return {
        columns: data.columns || [],
        rows: data.rows || [],
        length: (data.rows || []).length
      }
    }
    return backend.createDataFrame(data)
  }

  function transformDataFrame (df, operations) {
    const backend = getBackend()
    if (!backend || typeof backend.transformDataFrame !== 'function') {
      return df
    }
    return backend.transformDataFrame(df, operations)
  }

  // ═══════════════════════════════════════════════════════════════════
  // EXPORT FUNCTIONS
  // ═══════════════════════════════════════════════════════════════════

  function exportToCsv (result) {
    const backend = getBackend()
    if (!backend || typeof backend.exportToCsv !== 'function') {
      // Fallback CSV export
      const escape = (val) => {
        if (val === null || val === undefined) return ''
        const str = String(val)
        if (str.includes(',') || str.includes('"') || str.includes('\n')) {
          return '"' + str.replace(/"/g, '""') + '"'
        }
        return str
      }
      const header = (result.columns || []).map(escape).join(',')
      const rows = (result.rows || []).map(row => row.map(escape).join(','))
      return [header, ...rows].join('\n')
    }
    return backend.exportToCsv(result)
  }

  function exportToJson (result, pretty) {
    const backend = getBackend()
    if (!backend || typeof backend.exportToJson !== 'function') {
      const data = { columns: result.columns || [], rows: result.rows || [] }
      return pretty !== false ? JSON.stringify(data, null, 2) : JSON.stringify(data)
    }
    return backend.exportToJson(result, pretty)
  }

  function exportToObjects (result) {
    const backend = getBackend()
    if (!backend || typeof backend.exportToObjects !== 'function') {
      const columns = result.columns || []
      return (result.rows || []).map(row => {
        const obj = {}
        columns.forEach((col, i) => { obj[col] = row[i] })
        return obj
      })
    }
    return backend.exportToObjects(result)
  }

  function downloadAs (result, format, fileName) {
    const backend = getBackend()
    if (!backend || typeof backend.downloadAs !== 'function') {
      // Fallback download
      let content, mimeType, ext
      if (format === 'csv') {
        content = exportToCsv(result)
        mimeType = 'text/csv'
        ext = '.csv'
      } else {
        content = exportToJson(result)
        mimeType = 'application/json'
        ext = '.json'
      }
      const blob = new Blob([content], { type: mimeType })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = fileName || `export${ext}`
      document.body.appendChild(a)
      a.click()
      setTimeout(() => {
        document.body.removeChild(a)
        URL.revokeObjectURL(url)
      }, 0)
      return
    }
    return backend.downloadAs(result, format, fileName)
  }

  // ═══════════════════════════════════════════════════════════════════
  // WASM LIFECYCLE
  // ═══════════════════════════════════════════════════════════════════

  async function ensureInitialized () {
    const backend = getBackend()
    if (!backend || typeof backend.ensureInitialized !== 'function') {
      try {
        window.LogService?.logError?.('SQLiteBackend', 'ensureInitialized:backend-missing-or-no-method', {
          hasBackend: !!backend
        })
      } catch (_) {}
      return false
    }
    try {
      window.LogService?.logInfo?.('SQLiteBackend', 'ensureInitialized:start')
    } catch (_) {}
    try {
      const ok = await backend.ensureInitialized()
      try {
        window.LogService?.logInfo?.('SQLiteBackend', 'ensureInitialized:complete', { ok: !!ok })
      } catch (_) {}
      return !!ok
    } catch (error) {
      try {
        window.LogService?.logError?.('SQLiteBackend', 'ensureInitialized:exception', {
          message: error && error.message ? error.message : String(error)
        })
      } catch (_) {}
      return false
    }
  }

  function isWASMAvailable () {
    const backend = getBackend()
    if (!backend || typeof backend.isWASMAvailable !== 'function') {
      return false
    }
    return backend.isWASMAvailable()
  }

  function getBackendType () {
    const backend = getBackend()
    if (!backend) return 'none'
    if (typeof backend.getBackendType === 'function') {
      return backend.getBackendType()
    }
    if (backend === window.SQLiteWASMBackend) return 'wasm'
    return 'unknown'
  }

  function getLastError () {
    const backend = getBackend()
    if (!backend || typeof backend.getLastError !== 'function') {
      return null
    }
    return backend.getLastError()
  }

  function destroy () {
    const backend = getBackend()
    if (!backend || typeof backend.destroy !== 'function') {
      return
    }
    return backend.destroy()
  }

  // ═══════════════════════════════════════════════════════════════════
  // ADVANCED METADATA / MEMORY
  // ═══════════════════════════════════════════════════════════════════

  async function getMemoryStats () {
    const backend = getBackend()
    if (!backend) {
      return { ok: false, error: 'backend-unavailable' }
    }

    const hasWorkbookStats = typeof backend.getWorkbookMemoryStats === 'function'
    const hasDatasetStats = typeof backend.listDatasetMemoryStats === 'function'

    if (!hasWorkbookStats && !hasDatasetStats) {
      return { ok: false, error: 'memory-stats-unavailable' }
    }

    try {
      const workbookStats = hasWorkbookStats ? await backend.getWorkbookMemoryStats() : null
      const datasetStats = hasDatasetStats ? await backend.listDatasetMemoryStats() : { datasets: [] }
      return {
        ok: true,
        stats: {
          workbook: workbookStats,
          datasets: datasetStats && Array.isArray(datasetStats.datasets) ? datasetStats.datasets : []
        }
      }
    } catch (error) {
      const message = error && error.message ? error.message : String(error)
      try {
        window.LogService?.logError?.('SQLiteBackend', 'getMemoryStats:failed', error, { message })
      } catch (_) {}
      return { ok: false, error: message }
    }
  }

  // ═══════════════════════════════════════════════════════════════════
  // PROJECT MANIFEST HELPERS
  // ═══════════════════════════════════════════════════════════════════

  async function openProjectFromManifest (manifest, fileMap) {
    const backend = getBackend()
    const projects = backend && backend.projects
    if (!projects || typeof projects.openFromManifest !== 'function') {
      const error = new Error('Project manifest import not available on current backend')
      try {
        window.LogService?.logWarn?.('SQLiteBackend', 'openProjectFromManifest:notAvailable', {
          hasBackend: !!backend
        })
      } catch (_) {}
      throw error
    }
    return projects.openFromManifest(manifest, fileMap)
  }

  async function exportProjectManifest (options) {
    const backend = getBackend()
    const projects = backend && backend.projects
    if (!projects || typeof projects.exportManifest !== 'function') {
      return { ok: false, error: 'project-manifest-export-unavailable' }
    }
    return projects.exportManifest(options || {})
  }

  // ═══════════════════════════════════════════════════════════════════
  // EXPORT PUBLIC API
  // ═══════════════════════════════════════════════════════════════════

  const SQLiteBackend = {
    // Core
    run,
    tokenize,

    // Sources
    listSources,
    attachSource,
    detachSource,
    getActiveSource,
    attachFileToActiveWorkbook,
    listDatasetSources,
    getWorkbookSourcePaths,
    renameDataset,
    detachSourceFile,
    createDatasetFromArray,
    tagCurrentWorkbookDataset,

    // File Loading
    loadFile,
    loadFileFromBuffer,
    getSupportedFormats,

    // Metadata
    getDatabaseMetadata,
    describeDataset,

    // Profiling
    getTableInspectorData,
    profileDataset,

    // Quality Rules
    evaluateQualityRules,
    getFailureSamples,

    // DataFrame
    createDataFrame,
    transformDataFrame,

    // Export
    exportToCsv,
    exportToJson,
    exportToObjects,
    downloadAs,

    // Lifecycle
    ensureInitialized,
    isWASMAvailable,
    getBackendType,
    getLastError,
    getMemoryStats,
    destroy
  }

  // Expose FileFormat enum from WASM backend if available
  Object.defineProperty(SQLiteBackend, 'FileFormat', {
    get: function () {
      const backend = getBackend()
      if (backend && backend.FileFormat) {
        return backend.FileFormat
      }
      // Default enum
      return {
        Auto: 0, Csv: 1, Tsv: 2, Xlsx: 3, Xlsm: 4, Xltx: 5, Xls: 6, Xlsb: 7,
        Ods: 8, Sqlite: 9, Dbf: 10, Mdb: 11, Accdb: 12, Parquet: 13,
        DuckDb: 14, Jsonl: 15, Json: 16, Xml: 17, Html: 18, Txt: 19
      }
    }
  })

  // Advanced namespaces for discoverability
  SQLiteBackend.meta = {
    listDatasetSources,
    getWorkbookSourcePaths,
    getMemoryStats
  }

  SQLiteBackend.projects = {
    openFromManifest: openProjectFromManifest,
    exportManifest: exportProjectManifest
  }

  window.SQLiteBackend = SQLiteBackend

  console.log('[SQLiteBackend] Facade registered')

  try {
    if (typeof window !== 'undefined') {
      window.__sqliteWasmDebug = window.__sqliteWasmDebug || {}
      if (!window.__sqliteWasmDebug.getMemoryStats) {
        window.__sqliteWasmDebug.getMemoryStats = function () {
          return SQLiteBackend.getMemoryStats()
        }
      }
      if (!window.__sqliteWasmDebug.listDatasetSources) {
        window.__sqliteWasmDebug.listDatasetSources = function () {
          const meta = SQLiteBackend.meta || SQLiteBackend
          return meta.listDatasetSources ? meta.listDatasetSources() : { datasets: [] }
        }
      }
    }
  } catch (_) {}
})()
