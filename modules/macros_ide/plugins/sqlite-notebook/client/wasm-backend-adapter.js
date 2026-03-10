;(function () {
  'use strict'

  // Guard against duplicate script execution (e.g. hot reload or accidental re-injection)
  try {
    if (typeof window !== 'undefined' && window.SQLiteWASMBackend) {
      window.debug?.warn?.('SQLiteWASMBackend', 'Adapter already initialized, skipping duplicate bootstrap')
      return
    }
  } catch (_) {}

  const WASM_PATH = 'modules/macros_ide/plugins/sqlite-notebook/wasm/'
  const DEFAULT_MAX_FILE_SIZE_MB = 100
  const DEFAULT_WARN_FILE_SIZE_MB = 50
  const MB = 1024 * 1024

  function getFileSizePolicy () {
    const store = typeof window !== 'undefined' ? window.SettingsStore : null
    let state = null
    try {
      state = store && typeof store.getState === 'function' ? store.getState() : null
    } catch (_) {
      state = null
    }

    const enforce = state && Object.prototype.hasOwnProperty.call(state, 'sqliteNotebookEnforceFileSizeLimit')
      ? !!state.sqliteNotebookEnforceFileSizeLimit
      : true

    const rawMax = state && Number.isFinite(state.sqliteNotebookMaxFileSizeMb)
      ? state.sqliteNotebookMaxFileSizeMb
      : DEFAULT_MAX_FILE_SIZE_MB
    const maxMb = Math.min(2048, Math.max(1, Math.floor(rawMax)))

    const rawWarn = state && Number.isFinite(state.sqliteNotebookWarnFileSizeMb)
      ? state.sqliteNotebookWarnFileSizeMb
      : DEFAULT_WARN_FILE_SIZE_MB
    const warnMb = Math.min(maxMb, Math.max(0, Math.floor(rawWarn)))

    return {
      enforce,
      maxMb,
      maxBytes: maxMb * MB,
      warnMb,
      warnBytes: warnMb > 0 ? warnMb * MB : null
    }
  }

  // ═══════════════════════════════════════════════════════════════════
  // STATE
  // ═══════════════════════════════════════════════════════════════════

  let loader = null
  let wasmInitialized = false
  let lastError = null
  const workbooks = new Map() // id → { workbook: Workbook, format: number, label: string }
  let activeWorkbookName = null

  // ═══════════════════════════════════════════════════════════════════
  // SUPPORTED FORMATS
  // ═══════════════════════════════════════════════════════════════════

  const FileFormat = Object.freeze({
    Auto: 0, Csv: 1, Tsv: 2, Xlsx: 3, Xlsm: 4, Xltx: 5, Xls: 6, Xlsb: 7,
    Ods: 8, Sqlite: 9, Dbf: 10, Mdb: 11, Accdb: 12, Parquet: 13,
    DuckDb: 14, Jsonl: 15, Json: 16, Xml: 17, Html: 18, Txt: 19
  })

  const FORMAT_INFO = [
    { id: 0, name: 'Auto-detect', extensions: [] },
    { id: 1, name: 'CSV', extensions: ['.csv'] },
    { id: 2, name: 'TSV', extensions: ['.tsv', '.tab'] },
    { id: 3, name: 'Excel 2007+', extensions: ['.xlsx'] },
    { id: 4, name: 'Excel Macro', extensions: ['.xlsm'] },
    { id: 5, name: 'Excel Template', extensions: ['.xltx'] },
    { id: 6, name: 'Excel 97-2003', extensions: ['.xls'] },
    { id: 7, name: 'Excel Binary', extensions: ['.xlsb'] },
    { id: 8, name: 'OpenDocument', extensions: ['.ods'] },
    { id: 9, name: 'SQLite', extensions: ['.sqlite', '.db', '.sqlite3'] },
    { id: 10, name: 'dBASE', extensions: ['.dbf'] },
    { id: 11, name: 'Access 97-2003', extensions: ['.mdb'] },
    { id: 12, name: 'Access 2007+', extensions: ['.accdb'] },
    { id: 13, name: 'Parquet', extensions: ['.parquet'] },
    { id: 14, name: 'DuckDB', extensions: ['.duckdb'] },
    { id: 15, name: 'JSON Lines', extensions: ['.jsonl', '.ndjson'] },
    { id: 16, name: 'JSON', extensions: ['.json'] },
    { id: 17, name: 'XML', extensions: ['.xml'] },
    { id: 18, name: 'HTML Tables', extensions: ['.html', '.htm'] },
    { id: 19, name: 'Plain Text', extensions: ['.txt'] }
  ]

  // ═══════════════════════════════════════════════════════════════════
  // WASM INITIALIZATION
  // ═══════════════════════════════════════════════════════════════════

  async function ensureInitialized () {
    const hasPerf = typeof performance !== 'undefined' &&
      typeof performance.mark === 'function' &&
      typeof performance.measure === 'function'
    const isFirstInit = !wasmInitialized
    if (hasPerf && isFirstInit) {
      try { performance.mark('notebook:wasm:init:start') } catch (_) {}
    }
    if (wasmInitialized && loader) return true

    try {
      // Load WASM glue script
      if (typeof Module === 'undefined' || !Module.calledRun) {
        await loadScript(`${WASM_PATH}excel_loader_wasm.js`)
      }

      // Load JS wrapper
      if (typeof ExcelLoaderModule === 'undefined') {
        await loadScript(`${WASM_PATH}excel_loader.js`)
      }

      // Wait for WASM module initialization
      if (typeof Module !== 'undefined') {
        if (Module.ready) {
          await Module.ready
        } else if (!Module.calledRun) {
          await new Promise(resolve => {
            Module.onRuntimeInitialized = resolve
          })
        }
      }

      // Create loader instance
      if (typeof ExcelLoaderModule !== 'undefined') {
        loader = ExcelLoaderModule.create(Module)
        wasmInitialized = true
        console.log('[WASMBackend] Initialized successfully')
        try {
          window.LogService?.logInfo?.('SQLiteWASMBackend', 'initialize:success', {})
        } catch (_) {}
        if (hasPerf && isFirstInit) {
          try {
            performance.mark('notebook:wasm:init:end')
            performance.measure('notebook:wasm:init', 'notebook:wasm:init:start', 'notebook:wasm:init:end')
          } catch (_) {}
        }
        return true
      }

      throw new Error('ExcelLoaderModule not available')
    } catch (error) {
      lastError = error.message
      console.error('[WASMBackend] Initialization failed:', error)
      try {
        window.LogService?.logError?.('SQLiteWASMBackend', 'initialize:failed', error, { message: error && error.message })
      } catch (_) {}
      return false
    }
  }

  function loadScript (src) {
    return new Promise((resolve, reject) => {
      // Check if script already loaded
      const existing = document.querySelector(`script[src="${src}"]`)
      if (existing) {
        resolve()
        return
      }

      const script = document.createElement('script')
      script.src = src
      script.onload = resolve
      script.onerror = () => reject(new Error(`Failed to load ${src}`))
      document.head.appendChild(script)
    })
  }

  function isWASMAvailable () {
    return wasmInitialized && loader !== null
  }

  function getBackendType () {
    return isWASMAvailable() ? 'wasm' : 'mock'
  }

  function getLastError () {
    if (lastError) return lastError
    if (loader) {
      try {
        return loader.getLastError()
      } catch (_) {}
    }
    return null
  }

  // ═══════════════════════════════════════════════════════════════════
  // FILE LOADING
  // ═══════════════════════════════════════════════════════════════════

  async function loadFile (file, options = {}) {
    const hasPerf = typeof performance !== 'undefined' &&
      typeof performance.mark === 'function' &&
      typeof performance.measure === 'function'
    const t0 = (typeof performance !== 'undefined' && performance.now)
      ? performance.now()
      : Date.now()
    if (hasPerf) {
      try { performance.mark('notebook:wasm:loadFile:start') } catch (_) {}
    }
    await ensureInitialized()
    if (!loader) throw new Error('WASM not initialized')

    // File size validation
    const policy = getFileSizePolicy()
    if (policy.enforce && file.size > policy.maxBytes) {
      throw new Error(`File too large (${(file.size / 1024 / 1024).toFixed(1)}MB). Maximum: ${policy.maxMb}MB`)
    }
    if (policy.warnBytes && file.size > policy.warnBytes) {
      console.warn(`[WASMBackend] Large file (${(file.size / 1024 / 1024).toFixed(1)}MB) may impact performance`)
      try {
        window.LogService?.logWarn?.('SQLiteWASMBackend', 'loadFile:largeFile', {
          sizeMb: Number((file.size / 1024 / 1024).toFixed(1)),
          name: file.name || null,
          warnMb: policy.warnMb,
          maxMb: policy.maxMb
        })
      } catch (_) {}
    }

    try {
      const wb = await loader.openFileAsync(file, options)
      const baseLabel = file.name || 'file'
      let name = baseLabel
      let suffix = 1
      while (workbooks.has(name)) {
        name = `${baseLabel}#${++suffix}`
      }
      const format = options.format ?? FileFormat.Auto

      workbooks.set(name, { workbook: wb, format, label: baseLabel })
      activeWorkbookName = name

      console.log(`[WASMBackend] Loaded file: ${name}`)
      try {
        window.LogService?.logInfo?.('SQLiteWASMBackend', 'loadFile:success', { sourceId: name, label: baseLabel, format })
        window.LogService?.logInfo?.('SQLiteWASMBackend', 'loadFile:state', {
          activeSource: activeWorkbookName,
          sourcesCount: workbooks.size
        })
      } catch (_) {}
      try {
        const t1 = (typeof performance !== 'undefined' && performance.now)
          ? performance.now()
          : Date.now()
        const durationMs = Math.round(t1 - t0)
        window.LogService?.logInfo?.('SQLiteWASMBackend', 'loadFile:duration', {
          sizeBytes: file && typeof file.size === 'number' ? file.size : null,
          durationMs
        })
        if (hasPerf) {
          try {
            performance.mark('notebook:wasm:loadFile:end')
            performance.measure('notebook:wasm:loadFile', 'notebook:wasm:loadFile:start', 'notebook:wasm:loadFile:end')
          } catch (_) {}
        }
      } catch (_) {}
      return { workbook: wb, sourceId: name, label: baseLabel, format }
    } catch (error) {
      lastError = error.message
      try {
        window.LogService?.logError?.('SQLiteWASMBackend', 'loadFile:failed', error, {
          name: file && file.name,
          message: error && error.message
        })
      } catch (_) {}
      throw error
    }
  }

  async function loadFileFromBuffer (data, fileName, options = {}) {
    const hasPerf = typeof performance !== 'undefined' &&
      typeof performance.mark === 'function' &&
      typeof performance.measure === 'function'
    const t0 = (typeof performance !== 'undefined' && performance.now)
      ? performance.now()
      : Date.now()
    if (hasPerf) {
      try { performance.mark('notebook:wasm:loadBuffer:start') } catch (_) {}
    }
    await ensureInitialized()
    if (!loader) throw new Error('WASM not initialized')

    const policy = getFileSizePolicy()
    if (policy.enforce && data.length > policy.maxBytes) {
      throw new Error(`Data too large (${(data.length / 1024 / 1024).toFixed(1)}MB). Maximum: ${policy.maxMb}MB`)
    }
    if (policy.warnBytes && data.length > policy.warnBytes) {
      console.warn(`[WASMBackend] Large buffer (${(data.length / 1024 / 1024).toFixed(1)}MB) may impact performance`)
      try {
        window.LogService?.logWarn?.('SQLiteWASMBackend', 'loadFileFromBuffer:largeBuffer', {
          sizeMb: Number((data.length / 1024 / 1024).toFixed(1)),
          name: fileName || null,
          warnMb: policy.warnMb,
          maxMb: policy.maxMb
        })
      } catch (_) {}
    }

    try {
      const wb = loader.openFile(data, fileName, options)
      const baseLabel = fileName || 'buffer'
      let name = baseLabel
      let suffix = 1
      while (workbooks.has(name)) {
        name = `${baseLabel}#${++suffix}`
      }
      const format = options.format ?? FileFormat.Auto

      workbooks.set(name, { workbook: wb, format, label: baseLabel })
      activeWorkbookName = name

      console.log(`[WASMBackend] Loaded buffer: ${name}`)
      try {
        window.LogService?.logInfo?.('SQLiteWASMBackend', 'loadFileFromBuffer:success', { sourceId: name, label: baseLabel, format })
        window.LogService?.logInfo?.('SQLiteWASMBackend', 'loadFileFromBuffer:state', {
          activeSource: activeWorkbookName,
          sourcesCount: workbooks.size
        })
      } catch (_) {}
      try {
        const t1 = (typeof performance !== 'undefined' && performance.now)
          ? performance.now()
          : Date.now()
        const durationMs = Math.round(t1 - t0)
        window.LogService?.logInfo?.('SQLiteWASMBackend', 'loadFileFromBuffer:duration', {
          sizeBytes: data && typeof data.length === 'number' ? data.length : null,
          durationMs
        })
        if (hasPerf) {
          try {
            performance.mark('notebook:wasm:loadBuffer:end')
            performance.measure('notebook:wasm:loadBuffer', 'notebook:wasm:loadBuffer:start', 'notebook:wasm:loadBuffer:end')
          } catch (_) {}
        }
      } catch (_) {}
      return { workbook: wb, sourceId: name, label: baseLabel, format }
    } catch (error) {
      lastError = error.message
      try {
        window.LogService?.logError?.('SQLiteWASMBackend', 'loadFileFromBuffer:failed', error, {
          name: fileName || null,
          message: error && error.message
        })
      } catch (_) {}
      throw error
    }
  }

  function getSupportedFormats () {
    return FORMAT_INFO.slice()
  }

  // ═══════════════════════════════════════════════════════════════════
  // MULTI-FILE ATTACH & METADATA (ADVANCED)
  // ═══════════════════════════════════════════════════════════════════

  function getActiveWorkbookEntry () {
    if (!activeWorkbookName) return null
    const entry = workbooks.get(activeWorkbookName)
    return entry || null
  }

  async function attachFileToActiveWorkbook (file, options = {}) {
    const entry = getActiveWorkbookEntry()
    const activeWorkbook = entry && entry.workbook
    if (!activeWorkbook) {
      const error = new Error('No active workbook to attach file to')
      try {
        window.LogService?.logWarn?.('SQLiteWASMBackend', 'attachFileToActiveWorkbook:noActiveWorkbook', {
          sourcesCount: workbooks.size
        })
      } catch (_) {}
      throw error
    }

    await ensureInitialized()
    if (!loader || !loader._module) {
      const error = new Error('WASM not initialized')
      lastError = error.message
      try {
        window.LogService?.logError?.('SQLiteWASMBackend', 'attachFileToActiveWorkbook:notInitialized', error, {})
      } catch (_) {}
      throw error
    }

    let data
    let fileName
    const policy = getFileSizePolicy()
    const sourceLabel = (options && (options.sourcePath || options.fileName)) ||
      (file && file.name) ||
      'attached'
    let sizeBytes = null
    try {
      if (file && typeof file.size === 'number') {
        sizeBytes = file.size
      } else if (file instanceof Uint8Array) {
        sizeBytes = file.length
      }
    } catch (_) {
      sizeBytes = null
    }
    if (policy.enforce && Number.isFinite(sizeBytes) && sizeBytes > policy.maxBytes) {
      const error = new Error(`File too large (${(sizeBytes / 1024 / 1024).toFixed(1)}MB). Maximum: ${policy.maxMb}MB`)
      lastError = error.message
      try {
        window.LogService?.logWarn?.('SQLiteWASMBackend', 'attachFileToActiveWorkbook:fileTooLarge', {
          name: sourceLabel,
          sizeMb: Number((sizeBytes / 1024 / 1024).toFixed(1)),
          maxMb: policy.maxMb
        })
      } catch (_) {}
      throw error
    }
    if (policy.warnBytes && Number.isFinite(sizeBytes) && sizeBytes > policy.warnBytes) {
      console.warn(`[WASMBackend] Large file (${(sizeBytes / 1024 / 1024).toFixed(1)}MB) may impact performance`)
      try {
        window.LogService?.logWarn?.('SQLiteWASMBackend', 'attachFileToActiveWorkbook:largeFile', {
          name: sourceLabel,
          sizeMb: Number((sizeBytes / 1024 / 1024).toFixed(1)),
          warnMb: policy.warnMb,
          maxMb: policy.maxMb
        })
      } catch (_) {}
    }

    if (typeof File !== 'undefined' && file instanceof File) {
      fileName = file.name
      const arrayBuffer = await file.arrayBuffer()
      data = new Uint8Array(arrayBuffer)
    } else if (typeof Blob !== 'undefined' && file instanceof Blob) {
      fileName = options.fileName || 'blob'
      const arrayBuffer = await file.arrayBuffer()
      data = new Uint8Array(arrayBuffer)
    } else if (file instanceof Uint8Array) {
      fileName = options.fileName || 'buffer'
      data = file
    } else {
      const error = new Error('Unsupported file type for attachFileToActiveWorkbook')
      lastError = error.message
      try {
        window.LogService?.logError?.('SQLiteWASMBackend', 'attachFileToActiveWorkbook:unsupportedType', error, {})
      } catch (_) {}
      throw error
    }

    if (policy.enforce && data.length > policy.maxBytes) {
      const error = new Error(`File too large (${(data.length / 1024 / 1024).toFixed(1)}MB). Maximum: ${policy.maxMb}MB`)
      lastError = error.message
      try {
        window.LogService?.logWarn?.('SQLiteWASMBackend', 'attachFileToActiveWorkbook:dataTooLarge', {
          name: sourceLabel,
          sizeMb: Number((data.length / 1024 / 1024).toFixed(1)),
          maxMb: policy.maxMb
        })
      } catch (_) {}
      throw error
    }

    const module = loader._module
    if (typeof module._ff_attachFile !== 'function') {
      const error = new Error('attachFile API not available in current WASM build')
      lastError = error.message
      try {
        window.LogService?.logWarn?.('SQLiteWASMBackend', 'attachFileToActiveWorkbook:apiMissing', {
          hasAttach: false
        })
      } catch (_) {}
      throw error
    }

    const delimiterChar = (options.delimiter && String(options.delimiter)[0]) || ','
    const hasHeaderRow = options.hasHeaderRow !== false
    const format = typeof options.format === 'number' ? options.format : FileFormat.Auto

    const dataPtr = module._malloc(data.length)
    const heap = new Uint8Array(module.HEAPU8.buffer, dataPtr, data.length)
    heap.set(data)

    const sourcePath = options.sourcePath || fileName || 'attached'
    const namePtr = loader._allocateString(sourcePath)

    let rc = 0
    try {
      rc = module._ff_attachFile(
        activeWorkbook.handleId,
        dataPtr,
        data.length,
        namePtr,
        format,
        delimiterChar.charCodeAt(0),
        hasHeaderRow ? 1 : 0
      )
    } finally {
      module._free(dataPtr)
      module._free(namePtr)
    }

    if (rc !== 0) {
      const engineError = loader.getLastError && loader.getLastError()
      const error = new Error(engineError || 'Attach failed')
      lastError = error.message
      try {
        window.LogService?.logError?.('SQLiteWASMBackend', 'attachFileToActiveWorkbook:failed', error, {
          sourcePath,
          format,
          sizeBytes: data.length
        })
      } catch (_) {}
      throw error
    }

    try {
      window.LogService?.logInfo?.('SQLiteWASMBackend', 'attachFileToActiveWorkbook:success', {
        sourcePath,
        format,
        sizeBytes: data.length,
        activeSource: activeWorkbookName
      })
    } catch (_) {}

    return {
      ok: true,
      sourcePath,
      bytesAttached: data.length
    }
  }

  async function listDatasetSources () {
    const wb = getActiveWorkbook()
    const module = loader && loader._module
    if (!wb || !module || typeof module._ff_listDatasetSources !== 'function') {
      return { datasets: [] }
    }

    try {
      const ptr = module._ff_listDatasetSources(wb.handleId)
      const json = module.UTF8ToString(ptr)
      const parsed = json ? JSON.parse(json) : {}
      const datasets = Array.isArray(parsed.datasets) ? parsed.datasets : []
      return { datasets }
    } catch (error) {
      lastError = error.message
      try {
        window.LogService?.logError?.('SQLiteWASMBackend', 'listDatasetSources:failed', error, {})
      } catch (_) {}
      return { datasets: [] }
    }
  }

  async function getWorkbookSourcePaths () {
    const wb = getActiveWorkbook()
    const module = loader && loader._module
    if (!wb || !module || typeof module._ff_getWorkbookSourcePaths !== 'function') {
      return { paths: [] }
    }

    try {
      const ptr = module._ff_getWorkbookSourcePaths(wb.handleId)
      const json = module.UTF8ToString(ptr)
      const parsed = json ? JSON.parse(json) : {}
      const paths = Array.isArray(parsed.paths) ? parsed.paths : []
      return { paths }
    } catch (error) {
      lastError = error.message
      try {
        window.LogService?.logError?.('SQLiteWASMBackend', 'getWorkbookSourcePaths:failed', error, {})
      } catch (_) {}
      return { paths: [] }
    }
  }

  function quoteSqliteIdentifier (name) {
    const raw = name == null ? '' : String(name)
    return '"' + raw.replace(/"/g, '""') + '"'
  }

  function makeUniqueColumnNames (columns) {
    const raw = Array.isArray(columns) ? columns : []
    const seen = {}
    return raw.map((col, idx) => {
      const base = (col == null ? '' : String(col)).trim() || `col_${idx + 1}`
      const key = base.toLowerCase()
      if (!seen[key]) {
        seen[key] = 1
        return base
      }
      seen[key] += 1
      return `${base}_${seen[key]}`
    })
  }

  function growUint8Buffer (buffer, minSize) {
    const nextSize = Math.max(minSize, buffer.length * 2, 1024)
    const next = new Uint8Array(nextSize)
    next.set(buffer)
    return next
  }

  async function createDatasetFromArray (datasetName, columns, rows, options = {}) {
    void options
    await ensureInitialized()
    const entry = getActiveWorkbookEntry()
    const wb = entry && entry.workbook
    const module = loader && loader._module
    if (!wb || !module || typeof module._ff_createDatasetFromArray !== 'function') {
      return { ok: false, error: 'create-dataset-unavailable' }
    }

    const name = typeof datasetName === 'string' ? datasetName.trim() : ''
    if (!name) {
      return { ok: false, error: 'invalid-dataset-name' }
    }

    const cols = makeUniqueColumnNames(columns)
    if (!cols.length) {
      return { ok: false, error: 'invalid-columns' }
    }

    const colCount = cols.length
    const dataRows = Array.isArray(rows) ? rows : []
    const rowCount = dataRows.length

    const quotedName = quoteSqliteIdentifier(name)

    // Always drop an existing table so refresh/import is idempotent.
    try {
      wb.query(`DROP TABLE IF EXISTS ${quotedName}`)
    } catch (error) {
      lastError = error && error.message ? error.message : String(error)
      try {
        window.LogService?.logError?.('SQLiteWASMBackend', 'createDatasetFromArray:dropFailed', error, {
          datasetName: name
        })
      } catch (_) {}
      return { ok: false, error: lastError || 'drop-table-failed' }
    }

    // Empty dataset: create table schema only.
    if (!rowCount) {
      try {
        const defs = cols.map((c) => `${quoteSqliteIdentifier(c)} TEXT`).join(', ')
        wb.query(`CREATE TABLE ${quotedName} (${defs})`)
        return { ok: true, technicalName: name, rowCount: 0, columnCount: colCount }
      } catch (error) {
        lastError = error && error.message ? error.message : String(error)
        try {
          window.LogService?.logError?.('SQLiteWASMBackend', 'createDatasetFromArray:createEmptyFailed', error, {
            datasetName: name,
            columnCount: colCount
          })
        } catch (_) {}
        return { ok: false, error: lastError || 'create-empty-table-failed' }
      }
    }

    const cellCount = rowCount * colCount
    const offsets = new Uint32Array(cellCount)

    let encoder = null
    try { encoder = new TextEncoder() } catch (_) {}
    if (!encoder) {
      return { ok: false, error: 'text-encoder-unavailable' }
    }

    let buffer = new Uint8Array(1024)
    let writeOffset = 0
    let cellIndex = 0

    for (let r = 0; r < rowCount; r++) {
      const row = Array.isArray(dataRows[r]) ? dataRows[r] : []
      for (let c = 0; c < colCount; c++) {
        offsets[cellIndex++] = writeOffset
        const value = c < row.length && row[c] != null ? String(row[c]) : ''
        const maxBytes = value.length * 4 + 1
        const needed = writeOffset + maxBytes
        if (needed > buffer.length) {
          buffer = growUint8Buffer(buffer, needed)
        }

        let written = 0
        if (typeof encoder.encodeInto === 'function') {
          const view = buffer.subarray(writeOffset)
          const res = encoder.encodeInto(value, view)
          written = res && typeof res.written === 'number' ? res.written : 0
        } else {
          const bytes = encoder.encode(value)
          buffer.set(bytes, writeOffset)
          written = bytes.length
        }
        writeOffset += written
        buffer[writeOffset++] = 0
      }
    }

    const payload = buffer.subarray(0, writeOffset)
    const dataPtr = module._malloc(payload.length)
    const offsetsPtr = module._malloc(offsets.byteLength)
    const namePtr = loader._allocateString(name)

    try {
      new Uint8Array(module.HEAPU8.buffer, dataPtr, payload.length).set(payload)
      new Uint32Array(module.HEAPU8.buffer, offsetsPtr, offsets.length).set(offsets)

      const rc = module._ff_createDatasetFromArray(
        wb.handleId,
        namePtr,
        dataPtr,
        offsetsPtr,
        rowCount,
        colCount
      )

      if (rc !== 0) {
        const engineError = loader.getLastError && loader.getLastError()
        const error = new Error(engineError || 'Create dataset failed')
        lastError = error.message
        try {
          window.LogService?.logError?.('SQLiteWASMBackend', 'createDatasetFromArray:failed', error, {
            datasetName: name,
            rowCount,
            columnCount: colCount
          })
        } catch (_) {}
        return { ok: false, error: lastError }
      }
    } finally {
      module._free(dataPtr)
      module._free(offsetsPtr)
      module._free(namePtr)
    }

    // Rename c1..cN columns to the desired names for better SQL UX.
    try {
      for (let i = 0; i < colCount; i++) {
        const from = quoteSqliteIdentifier(`c${i + 1}`)
        const to = quoteSqliteIdentifier(cols[i])
        if (from === to) continue
        wb.query(`ALTER TABLE ${quotedName} RENAME COLUMN ${from} TO ${to}`)
      }
    } catch (error) {
      // Column rename failures should not invalidate the dataset import; log only.
      lastError = error && error.message ? error.message : String(error)
      try {
        window.LogService?.logWarn?.('SQLiteWASMBackend', 'createDatasetFromArray:renameColumnsFailed', {
          datasetName: name,
          message: lastError
        })
      } catch (_) {}
    }

    try {
      window.LogService?.logInfo?.('SQLiteWASMBackend', 'createDatasetFromArray:success', {
        datasetName: name,
        rowCount,
        columnCount: colCount,
        activeSource: activeWorkbookName
      })
    } catch (_) {}

    return { ok: true, technicalName: name, rowCount, columnCount: colCount }
  }

  async function tagCurrentWorkbookDataset (datasetName, meta = {}) {
    await ensureInitialized()
    const wb = getActiveWorkbook()
    const module = loader && loader._module
    if (!wb || !module || typeof module._ff_tagCurrentWorkbookDataset !== 'function') {
      return { ok: false, error: 'tag-current-workbook-unavailable' }
    }

    const name = typeof datasetName === 'string' ? datasetName.trim() : ''
    if (!name) {
      return { ok: false, error: 'invalid-dataset-name' }
    }

    const objectType = meta && meta.objectType != null ? String(meta.objectType) : ''
    const objectName = meta && meta.objectName != null ? String(meta.objectName) : ''
    const address = meta && meta.address != null ? String(meta.address) : ''

    const namePtr = loader._allocateString(name)
    const objectTypePtr = loader._allocateString(objectType)
    const objectNamePtr = loader._allocateString(objectName)
    const addressPtr = loader._allocateString(address)

    let rc = 0
    try {
      rc = module._ff_tagCurrentWorkbookDataset(
        wb.handleId,
        namePtr,
        objectTypePtr,
        objectNamePtr,
        addressPtr
      )
    } finally {
      module._free(namePtr)
      module._free(objectTypePtr)
      module._free(objectNamePtr)
      module._free(addressPtr)
    }

    if (rc !== 0) {
      const engineError = loader.getLastError && loader.getLastError()
      const error = new Error(engineError || 'Tag current workbook dataset failed')
      lastError = error.message
      try {
        window.LogService?.logError?.('SQLiteWASMBackend', 'tagCurrentWorkbookDataset:failed', error, {
          datasetName: name,
          objectType,
          objectName,
          address
        })
      } catch (_) {}
      return { ok: false, error: lastError }
    }

    try {
      window.LogService?.logInfo?.('SQLiteWASMBackend', 'tagCurrentWorkbookDataset:success', {
        datasetName: name,
        objectType,
        objectName,
        address,
        activeSource: activeWorkbookName
      })
    } catch (_) {}

    return { ok: true }
  }

  async function renameDataset (oldName, newName) {
    const wb = getActiveWorkbook()
    const module = loader && loader._module
    if (!wb || !module || typeof module._ff_renameDataset !== 'function') {
      return { ok: false, error: 'rename-dataset-unavailable' }
    }
    if (!oldName || !newName || oldName === newName) {
      return { ok: false, error: 'invalid-rename-arguments' }
    }

    const oldPtr = loader._allocateString(String(oldName))
    const newPtr = loader._allocateString(String(newName))

    let rc = 0
    try {
      rc = module._ff_renameDataset(wb.handleId, oldPtr, newPtr)
    } finally {
      module._free(oldPtr)
      module._free(newPtr)
    }

    if (rc !== 0) {
      const engineError = loader.getLastError && loader.getLastError()
      const error = new Error(engineError || 'Rename dataset failed')
      lastError = error.message
      try {
        window.LogService?.logError?.('SQLiteWASMBackend', 'renameDataset:failed', error, {
          oldName,
          newName
        })
      } catch (_) {}
      return { ok: false, error: error.message }
    }

    try {
      window.LogService?.logInfo?.('SQLiteWASMBackend', 'renameDataset:success', {
        oldName,
        newName
      })
    } catch (_) {}

    return { ok: true }
  }

  async function detachSourceFile (sourceFilePath) {
    const wb = getActiveWorkbook()
    const module = loader && loader._module
    if (!wb || !module || typeof module._ff_detachSource !== 'function') {
      return { ok: false, error: 'detach-source-unavailable' }
    }
    if (!sourceFilePath) {
      return { ok: false, error: 'invalid-source-path' }
    }

    const pathPtr = loader._allocateString(String(sourceFilePath))
    let rc = 0
    try {
      rc = module._ff_detachSource(wb.handleId, pathPtr)
    } finally {
      module._free(pathPtr)
    }

    if (rc !== 0) {
      const engineError = loader.getLastError && loader.getLastError()
      const error = new Error(engineError || 'Detach source failed')
      lastError = error.message
      try {
        window.LogService?.logError?.('SQLiteWASMBackend', 'detachSourceFile:failed', error, {
          sourceFilePath
        })
      } catch (_) {}
      return { ok: false, error: error.message }
    }

    try {
      window.LogService?.logInfo?.('SQLiteWASMBackend', 'detachSourceFile:success', {
        sourceFilePath
      })
    } catch (_) {}

    return { ok: true }
  }

  async function getWorkbookMemoryStats () {
    const wb = getActiveWorkbook()
    const module = loader && loader._module
    if (!wb || !module || typeof module._ff_getWorkbookMemoryStats !== 'function') {
      return null
    }

    try {
      const ptr = module._ff_getWorkbookMemoryStats(wb.handleId)
      const json = module.UTF8ToString(ptr)
      const parsed = json ? JSON.parse(json) : {}
      return parsed && Object.keys(parsed).length ? parsed : null
    } catch (error) {
      lastError = error.message
      try {
        window.LogService?.logError?.('SQLiteWASMBackend', 'getWorkbookMemoryStats:failed', error, {})
      } catch (_) {}
      return null
    }
  }

  async function listDatasetMemoryStats () {
    const wb = getActiveWorkbook()
    const module = loader && loader._module
    if (!wb || !module || typeof module._ff_listDatasetMemoryStats !== 'function') {
      return { datasets: [] }
    }

    try {
      const ptr = module._ff_listDatasetMemoryStats(wb.handleId)
      const json = module.UTF8ToString(ptr)
      const parsed = json ? JSON.parse(json) : {}
      const datasets = Array.isArray(parsed.datasets) ? parsed.datasets : []
      return { datasets }
    } catch (error) {
      lastError = error.message
      try {
        window.LogService?.logError?.('SQLiteWASMBackend', 'listDatasetMemoryStats:failed', error, {})
      } catch (_) {}
      return { datasets: [] }
    }
  }

  async function exportProjectManifest (options = {}) {
    const wb = getActiveWorkbook()
    const module = loader && loader._module
    if (!wb || !module || typeof module._ff_exportProjectManifest !== 'function') {
      return { ok: false, error: 'project-manifest-export-unavailable' }
    }

    const projectName = options.projectName || (wb.fileName || 'project')
    const namePtr = loader._allocateString(String(projectName))
    try {
      const ptr = module._ff_exportProjectManifest(wb.handleId, namePtr)
      const json = module.UTF8ToString(ptr)
      const manifest = json ? JSON.parse(json) : {}
      try {
        window.LogService?.logInfo?.('SQLiteWASMBackend', 'exportProjectManifest:success', {
          projectName
        })
      } catch (_) {}
      return { ok: true, manifest }
    } catch (error) {
      lastError = error.message
      try {
        window.LogService?.logError?.('SQLiteWASMBackend', 'exportProjectManifest:failed', error, {
          projectName
        })
      } catch (_) {}
      return { ok: false, error: error.message }
    } finally {
      const moduleRef = loader && loader._module
      if (moduleRef && typeof moduleRef._free === 'function') {
        try {
          moduleRef._free(namePtr)
        } catch (_) {}
      }
    }
  }

  async function openProjectFromManifest (manifest, fileMap) {
    await ensureInitialized()
    if (!loader || typeof ExcelLoaderModule === 'undefined' || typeof ExcelLoaderModule.openProjectFromManifest !== 'function') {
      const error = new Error('Project manifest import not available')
      lastError = error.message
      try {
        window.LogService?.logError?.('SQLiteWASMBackend', 'openProjectFromManifest:notAvailable', error, {})
      } catch (_) {}
      throw error
    }

    const workbook = await ExcelLoaderModule.openProjectFromManifest(loader, manifest, fileMap)
    const manifestName = manifest && manifest.projectName ? String(manifest.projectName) : 'project'
    const baseLabel = manifestName || 'project'
    let name = baseLabel
    let suffix = 1
    while (workbooks.has(name)) {
      name = `${baseLabel}#${++suffix}`
    }

    const format = FileFormat.Auto
    workbooks.set(name, { workbook, format, label: baseLabel })
    activeWorkbookName = name

    try {
      window.LogService?.logInfo?.('SQLiteWASMBackend', 'openProjectFromManifest:success', {
        sourceId: name,
        label: baseLabel,
        sourcesCount: workbooks.size
      })
    } catch (_) {}

    return { workbook, sourceId: name, label: baseLabel, format }
  }

  // ═══════════════════════════════════════════════════════════════════
  // SOURCE MANAGEMENT
  // ═══════════════════════════════════════════════════════════════════

  function listSources () {
    return Array.from(workbooks.entries()).map(([name, entry]) => ({
      name,
      label: entry && entry.label ? entry.label : name,
      attached: name === activeWorkbookName,
      format: entry.format
    }))
  }

  function attachSource (name) {
    if (workbooks.has(name)) {
      const prev = activeWorkbookName
      activeWorkbookName = name
      if (prev !== activeWorkbookName) {
        try {
          window.LogService?.logInfo?.('SQLiteWASMBackend', 'attachSource:state', {
            prevSource: prev,
            activeSource: activeWorkbookName,
            sourcesCount: workbooks.size
          })
        } catch (_) {}
      }
    }
  }

  function detachSource (name) {
    const entry = workbooks.get(name)
    if (entry) {
      try {
        entry.workbook.close()
      } catch (_) {}
      workbooks.delete(name)
      if (activeWorkbookName === name) {
        activeWorkbookName = workbooks.size > 0
          ? workbooks.keys().next().value
          : null
      }
      try {
        window.LogService?.logInfo?.('SQLiteWASMBackend', 'detachSource:state', {
          detached: name,
          activeSource: activeWorkbookName,
          sourcesCount: workbooks.size
        })
      } catch (_) {}
    }
  }

  function getActiveSource () {
    return activeWorkbookName
  }

  function getActiveWorkbook () {
    const entry = getActiveWorkbookEntry()
    return entry ? entry.workbook : null
  }

  function getDebugState () {
    return {
      sourcesCount: workbooks.size,
      activeSourceId: activeWorkbookName
    }
  }

  // ═══════════════════════════════════════════════════════════════════
  // QUERY EXECUTION
  // ═══════════════════════════════════════════════════════════════════

  async function run (sql, options = {}) {
    const t0 = (typeof performance !== 'undefined' && performance.now)
      ? performance.now()
      : Date.now()
    const wb = getActiveWorkbook()
    if (!wb) {
      const error = new Error('No active data source')
      try {
        window.LogService?.logWarn?.('SQLiteWASMBackend', 'run:noActiveWorkbook', { hasWorkbooks: workbooks.size > 0 })
      } catch (_) {}
      throw error
    }

    try {
      const result = wb.query(sql)
      try {
        const t1 = (typeof performance !== 'undefined' && performance.now)
          ? performance.now()
          : Date.now()
        const durationMs = Math.round(t1 - t0)
        window.LogService?.logInfo?.('SQLiteWASMBackend', 'run:duration', {
          durationMs,
          rowCount: typeof result.rowCount === 'number' ? result.rowCount : (Array.isArray(result.rows) ? result.rows.length : null),
          columnCount: typeof result.columnCount === 'number' ? result.columnCount : (Array.isArray(result.columns) ? result.columns.length : null)
        })
      } catch (_) {}
      return {
        columns: result.columns,
        rows: result.rows,
        rowCount: result.rowCount,
        columnCount: result.columnCount,
        viewName: result.viewName || null
      }
    } catch (error) {
      lastError = error.message
      console.error('[WASMBackend] Query failed:', error)
      try {
        window.LogService?.logError?.('SQLiteWASMBackend', 'run:queryFailed', error, {
          message: error && error.message
        })
      } catch (_) {}
      try {
        if (window.SQLiteNotebookDebugState &&
          typeof window.SQLiteNotebookDebugState.debugDatasetNameState === 'function') {
          window.SQLiteNotebookDebugState.debugDatasetNameState('run-sql-error', {
            message: error && error.message,
            sql
          })
        }
      } catch (_) {}
      return { columns: ['error'], rows: [[error.message]] }
    }
  }

  async function tokenize (sql) {
    const text = typeof sql === 'string' ? sql.trim() : ''
    if (!text) return { tokens: [] }

    const tokens = []
    const keywords = new Set([
      'SELECT', 'FROM', 'WHERE', 'AND', 'OR', 'NOT', 'IN', 'LIKE', 'BETWEEN',
      'JOIN', 'LEFT', 'RIGHT', 'INNER', 'OUTER', 'ON', 'AS', 'GROUP', 'BY',
      'ORDER', 'ASC', 'DESC', 'LIMIT', 'OFFSET', 'HAVING', 'DISTINCT', 'COUNT',
      'SUM', 'AVG', 'MIN', 'MAX', 'NULL', 'IS', 'CASE', 'WHEN', 'THEN', 'ELSE', 'END',
      'INSERT', 'UPDATE', 'DELETE', 'CREATE', 'DROP', 'ALTER', 'TABLE', 'INDEX',
      'PRIMARY', 'KEY', 'FOREIGN', 'REFERENCES', 'UNIQUE', 'DEFAULT', 'VALUES',
      'SET', 'INTO', 'UNION', 'ALL', 'EXISTS', 'CAST', 'COALESCE', 'NULLIF'
    ])

    const words = text.split(/(\s+|[(),;])/).filter(w => w.trim())
    let offset = 0
    words.forEach(word => {
      const start = text.indexOf(word, offset)
      const end = start + word.length
      tokens.push({
        text: word,
        start,
        end,
        type: keywords.has(word.toUpperCase()) ? 'keyword' : 'identifier'
      })
      offset = end
    })
    return { tokens }
  }

  // ═══════════════════════════════════════════════════════════════════
  // METADATA & SCHEMA
  // ═══════════════════════════════════════════════════════════════════

  function getDatabaseMetadata () {
    try {
      if (workbooks.size === 0) {
        return { databases: [] }
      }

      const module = loader && loader._module
      const canListDatasetSources = module &&
        typeof module._ff_listDatasetSources === 'function' &&
        typeof module.UTF8ToString === 'function'

      const entries = Array.from(workbooks.entries())
      entries.sort(([a], [b]) => {
        if (a === activeWorkbookName && b !== activeWorkbookName) return -1
        if (b === activeWorkbookName && a !== activeWorkbookName) return 1
        return 0
      })

      const ambiguousTotal = {}
      const databases = []

      entries.forEach(([dbName, entry]) => {
        const wb = entry && entry.workbook
        if (!wb) return

        let datasets = null
        try {
          datasets = wb.listDatasets()
        } catch (_) {
          return
        }
        const sheets = datasets && Array.isArray(datasets.sheets) ? datasets.sheets : []

        // Build a mapping from sourceObjectName → technicalName so that
        // table names stay in sync with the engine even after renames.
        const techByObjectName = {}
        const ambiguousObjectNames = {}
        if (canListDatasetSources) {
          try {
            const ptr = module._ff_listDatasetSources(wb.handleId)
            const json = module.UTF8ToString(ptr)
            const parsed = json ? JSON.parse(json) : {}
            const srcDatasets = Array.isArray(parsed.datasets) ? parsed.datasets : []
            srcDatasets.forEach(d => {
              if (!d) return
              const tech = d.technicalName
              const obj = d.sourceObjectName
              if (!tech || !obj) return
              if (!techByObjectName[obj]) {
                techByObjectName[obj] = tech
                return
              }
              if (techByObjectName[obj] !== tech) {
                ambiguousObjectNames[obj] = true
                ambiguousTotal[obj] = true
              }
            })
          } catch (_) {}
        }

        databases.push({
          name: dbName,
          attached: dbName === activeWorkbookName,
          schemas: [{
            name: 'main',
            tables: sheets.map(sheet => ({
              // Prefer the technical dataset name when available; fall
              // back to the object/sheet name otherwise.
              name: (function () {
                const key = sheet && sheet.name ? sheet.name : ''
                if (!key) return sheet && sheet.name
                if (ambiguousObjectNames[key]) return sheet.name
                return techByObjectName[key] || sheet.name
              })(),
              rowCount: sheet && typeof sheet.rowCount === 'number'
                ? sheet.rowCount
                : (sheet && typeof sheet.rows === 'number' ? sheet.rows : 0)
            }))
          }]
        })
      })

      try {
        const ambiguous = Object.keys(ambiguousTotal)
        if (ambiguous.length && !getDatabaseMetadata._loggedAmbiguousObjectNames) {
          getDatabaseMetadata._loggedAmbiguousObjectNames = true
          window.LogService?.logWarn?.('SQLiteWASMBackend', 'getDatabaseMetadata:ambiguousObjectNames', {
            count: ambiguous.length,
            sample: ambiguous.slice(0, 10)
          })
        }
      } catch (_) {}

      try {
        if (workbooks.size > 1 && getDatabaseMetadata._loggedMultiSourceCount !== workbooks.size) {
          getDatabaseMetadata._loggedMultiSourceCount = workbooks.size
          window.LogService?.logInfo?.('SQLiteWASMBackend', 'getDatabaseMetadata:multiSource', {
            sourcesCount: workbooks.size,
            databasesCount: databases.length,
            activeSource: activeWorkbookName
          })
        }
      } catch (_) {}

      return {
        databases
      }
    } catch (error) {
      lastError = error.message
      console.error('[WASMBackend] getDatabaseMetadata failed:', error)
      return { databases: [] }
    }
  }

  function describeDataset (datasetName) {
    const wb = getActiveWorkbook()
    if (!wb) {
      return { columns: [], rowCount: 0 }
    }

    try {
      const desc = wb.describeDataset(datasetName)
      return {
        columns: (desc.columns || []).map(col => ({
          name: typeof col === 'string' ? col : col.name,
          type: col.type || 'TEXT',
          nullable: col.nullable !== false
        })),
        rowCount: desc.rowCount || 0
      }
    } catch (error) {
      lastError = error.message
      console.error('[WASMBackend] describeDataset failed:', error)
      return { columns: [], rowCount: 0 }
    }
  }

  // ═══════════════════════════════════════════════════════════════════
  // DATA PROFILING
  // ═══════════════════════════════════════════════════════════════════

  function getTableInspectorData (tableName) {
    const wb = getActiveWorkbook()
    if (!wb) return []

    try {
      const profile = wb.profileDataset(tableName)
      const columns = profile.columns || []
      return columns.map(col => ({
        name: col.name,
        approxDistinct: col.distinctCount || 0,
        percent: col.distinctPercent ? Math.round(col.distinctPercent) : 100
      }))
    } catch (error) {
      lastError = error.message
      console.error('[WASMBackend] getTableInspectorData failed:', error)
      return []
    }
  }

  function profileDataset (datasetName) {
    const wb = getActiveWorkbook()
    if (!wb) {
      return { columns: [] }
    }

    try {
      const profile = wb.profileDataset(datasetName)
      return {
        columns: (profile.columns || []).map(col => ({
          index: col.index,
          name: col.name,
          rowCount: col.rowCount || 0,
          nullCount: col.nullCount || 0,
          distinctCount: col.distinctCount || 0,
          distinctPercent: col.distinctPercent || 0,
          numeric: col.numeric || false,
          min: col.min,
          max: col.max
        }))
      }
    } catch (error) {
      lastError = error.message
      console.error('[WASMBackend] profileDataset failed:', error)
      return { columns: [] }
    }
  }

  // ═══════════════════════════════════════════════════════════════════
  // DATA QUALITY RULES
  // ═══════════════════════════════════════════════════════════════════

  function evaluateQualityRules (datasetName, rules) {
    const wb = getActiveWorkbook()
    if (!wb) {
      return { rules: [], summary: { total: 0, passed: 0, failed: 0 } }
    }

    try {
      const result = wb.evaluateQualityRules(datasetName, rules)
      const ruleResults = (result.rules || []).map(r => ({
        id: r.id,
        description: r.description,
        total: r.total || 0,
        passed: r.passed || 0,
        failed: r.failed || 0,
        passRate: r.total > 0 ? ((r.passed / r.total) * 100).toFixed(1) : '100.0',
        sampleViewName: r.sampleViewName || null
      }))

      const totalPassed = ruleResults.filter(r => r.failed === 0).length
      return {
        rules: ruleResults,
        summary: {
          total: ruleResults.length,
          passed: totalPassed,
          failed: ruleResults.length - totalPassed
        }
      }
    } catch (error) {
      lastError = error.message
      console.error('[WASMBackend] evaluateQualityRules failed:', error)
      return { rules: [], summary: { total: 0, passed: 0, failed: 0 } }
    }
  }

  async function getFailureSamples (sampleViewName, limit = 100) {
    if (!sampleViewName) {
      return { columns: [], rows: [] }
    }
    return run(`SELECT * FROM "${sampleViewName}" LIMIT ${limit}`)
  }

  // ═══════════════════════════════════════════════════════════════════
  // DATAFRAME OPERATIONS
  // ═══════════════════════════════════════════════════════════════════

  function createDataFrame (data) {
    if (typeof ExcelLoaderModule !== 'undefined' && ExcelLoaderModule.DataFrame) {
      return new ExcelLoaderModule.DataFrame(data)
    }

    // Fallback simple DataFrame
    return {
      columns: data.columns || [],
      _data: data.rows || [],
      get length () { return this._data.length },
      get shape () { return [this._data.length, this.columns.length] },
      head (n = 5) { return createDataFrame({ columns: this.columns, rows: this._data.slice(0, n) }) },
      tail (n = 5) { return createDataFrame({ columns: this.columns, rows: this._data.slice(-n) }) },
      select (cols) {
        const indices = cols.map(c => this.columns.indexOf(c)).filter(i => i >= 0)
        return createDataFrame({
          columns: cols.filter((_, i) => indices[i] >= 0),
          rows: this._data.map(row => indices.map(i => row[i]))
        })
      },
      filter (predicate) {
        const filtered = this._data.filter(row => {
          const obj = {}
          this.columns.forEach((col, i) => { obj[col] = row[i] })
          return predicate(obj)
        })
        return createDataFrame({ columns: this.columns, rows: filtered })
      },
      sortBy (column, ascending = true) {
        const idx = this.columns.indexOf(column)
        if (idx < 0) return this
        const sorted = [...this._data].sort((a, b) => {
          const va = a[idx], vb = b[idx]
          if (va === vb) return 0
          if (va === null) return 1
          if (vb === null) return -1
          const cmp = va < vb ? -1 : 1
          return ascending ? cmp : -cmp
        })
        return createDataFrame({ columns: this.columns, rows: sorted })
      },
      toObjects () {
        return this._data.map(row => {
          const obj = {}
          this.columns.forEach((col, i) => { obj[col] = row[i] })
          return obj
        })
      },
      toArray () {
        return [this.columns, ...this._data]
      },
      toString () {
        const widths = this.columns.map((col, i) => {
          const values = [col, ...this._data.map(row => String(row[i] ?? ''))]
          return Math.max(...values.map(v => v.length))
        })
        const sep = '+' + widths.map(w => '-'.repeat(w + 2)).join('+') + '+'
        const formatRow = row => '| ' + row.map((v, i) => String(v ?? '').padEnd(widths[i])).join(' | ') + ' |'
        return [sep, formatRow(this.columns), sep, ...this._data.map(formatRow), sep].join('\n')
      }
    }
  }

  function transformDataFrame (df, operations) {
    let result = df
    for (const op of operations) {
      switch (op.op) {
        case 'head':
          result = result.head(op.n || 5)
          break
        case 'tail':
          result = result.tail(op.n || 5)
          break
        case 'select':
          if (result.select) result = result.select(op.columns)
          break
        case 'filter':
          if (result.filter) result = result.filter(op.predicate)
          break
        case 'sortBy':
          if (result.sortBy) result = result.sortBy(op.column, op.ascending !== false)
          break
        case 'groupBy':
          if (result.groupBy) result = result.groupBy(op.column, op.aggs || {})
          break
      }
    }
    return result
  }

  // ═══════════════════════════════════════════════════════════════════
  // EXPORT FUNCTIONS
  // ═══════════════════════════════════════════════════════════════════

  function exportToCsv (result) {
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

  function exportToJson (result, pretty = true) {
    const data = {
      columns: result.columns || [],
      rows: result.rows || [],
      rowCount: result.rowCount || (result.rows || []).length,
      columnCount: result.columnCount || (result.columns || []).length
    }
    return pretty ? JSON.stringify(data, null, 2) : JSON.stringify(data)
  }

  function exportToObjects (result) {
    const columns = result.columns || []
    return (result.rows || []).map(row => {
      const obj = {}
      columns.forEach((col, i) => { obj[col] = row[i] })
      return obj
    })
  }

  function downloadAs (result, format, fileName) {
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
  }

  // ═══════════════════════════════════════════════════════════════════
  // CLEANUP
  // ═══════════════════════════════════════════════════════════════════

  function destroy () {
    for (const [name, entry] of workbooks) {
      try {
        entry.workbook.close()
      } catch (_) {}
    }
    workbooks.clear()
    activeWorkbookName = null

    if (loader) {
      try {
        loader.destroy()
      } catch (_) {}
      loader = null
    }
    wasmInitialized = false
    console.log('[WASMBackend] Destroyed')
    try {
      window.LogService?.logInfo?.('SQLiteWASMBackend', 'destroy:state', {
        sourcesCount: workbooks.size,
        activeSource: activeWorkbookName
      })
    } catch (_) {}
  }

  /**
   * Синхронный вызов SQL запроса
   * ВНИМАНИЕ: Блокирует UI thread
   * @param {string} sql - SQL запрос
   * @returns {{ columns: string[], rows: any[][], rowCount: number, columnCount: number }}
   */
  function runSync (sql) {
    if (!wasmInitialized || !loader) {
      throw new Error('WASM backend not initialized')
    }

    if (!activeWorkbookName || !workbooks.has(activeWorkbookName)) {
      throw new Error('No active workbook. Load a file first.')
    }

    const { workbook } = workbooks.get(activeWorkbookName)

    try {
      // Прямой синхронный вызов WASM
      const queryResult = workbook.query(sql)

      return {
        columns: queryResult.columns || [],
        rows: queryResult.rows || [],
        rowCount: queryResult.rowCount || 0,
        columnCount: queryResult.columnCount || 0
      }
    } catch (error) {
      console.error('[SQLiteWASMBackend] SQL execution error:', error)
      lastError = error.message
      throw error
    }
  }

  // ═══════════════════════════════════════════════════════════════════
  // EXPORT
  // ═══════════════════════════════════════════════════════════════════

  window.SQLiteWASMBackend = {
    // Core
    run,
    runSync,
    tokenize,

    // Sources
    listSources,
    attachSource,
    detachSource,
    getActiveSource,
    getActiveWorkbook,

    // File Loading
    loadFile,
    loadFileFromBuffer,
    getSupportedFormats,
    FileFormat,

    // Multi-file / metadata
    attachFileToActiveWorkbook,
    listDatasetSources,
    getWorkbookSourcePaths,
    renameDataset,
    detachSourceFile,
    getWorkbookMemoryStats,
    listDatasetMemoryStats,
    createDatasetFromArray,
    tagCurrentWorkbookDataset,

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
    getDebugState,
    destroy,

    // Projects
    projects: {
      openFromManifest: openProjectFromManifest,
      exportManifest: exportProjectManifest
    }
  }

  console.log('[WASMBackend] Module registered')
})()
