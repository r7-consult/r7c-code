;(function () {
  'use strict'

  /**
   * SqlNotebookApiExtension
   *
   * Provides synchronous API for executing SQL queries against
   * preloaded files in SQLite Notebook from OnlyOffice macros.
   *
   * Usage:
   *   const result = Api.SqlNotebook.query("SELECT * FROM data", "file.csv");
   *   if (result.ok) {
   *     // result.result = { columns: [...], rows: [[...]] }
   *   } else {
   *     // result.error = { code: '...', message: '...' }
   *   }
   */

  class SqlNotebookApiExtension {
    constructor () {
      this._backend = null
      this._initialized = false
      this._lazyLoadPromise = null
    }

    _looksLikeSelectQuery (sql) {
      if (!sql) return false
      const trimmed = String(sql).trimStart().toUpperCase()
      return trimmed.startsWith('SELECT') || trimmed.startsWith('WITH')
    }

    _hasExplicitLimitClause (sql) {
      if (!sql) return false
      return /\blimit\b/i.test(sql)
    }

    _buildPagedSqlIfNeeded (sql, pagingOptions) {
      const text = typeof sql === 'string' ? sql : ''
      if (!text) {
        return { sql: text, paged: false }
      }

      const opts = pagingOptions || {}
      if (opts.auto === false) {
        return { sql: text, paged: false }
      }

      if (!this._looksLikeSelectQuery(text) || this._hasExplicitLimitClause(text)) {
        return { sql: text, paged: false }
      }

      const pageSize = Number.isFinite(opts.pageSize) && opts.pageSize > 0
        ? opts.pageSize
        : 2000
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

    _resolveFileNameFromUrl (url) {
      const fallback = `downloaded-${Date.now().toString(36)}`
      const raw = typeof url === 'string' ? url.trim() : ''
      if (!raw) return fallback

      try {
        const base = typeof window !== 'undefined' && window.location
          ? window.location.href
          : undefined
        const parsed = base ? new URL(raw, base) : new URL(raw)
        const pathname = parsed.pathname || ''
        const last = pathname.split('/').filter(Boolean).pop()
        if (last) {
          try {
            return decodeURIComponent(last)
          } catch (_) {
            return last
          }
        }
      } catch (_) {}

      const simple = raw.split('?')[0].split('#')[0]
      const normalized = simple.replace(/\\/g, '/')
      const parts = normalized.split('/').filter(Boolean)
      return parts.length ? parts[parts.length - 1] : fallback
    }

    _normalizeFormat (format) {
      if (typeof format === 'number' && Number.isFinite(format)) {
        return format
      }

      if (!format || typeof format !== 'string') {
        return null
      }

      const key = format.trim().toLowerCase()
      if (!key) return null

      const formatKeyMap = {
        csv: 'Csv',
        tsv: 'Tsv',
        xlsx: 'Xlsx',
        xlsm: 'Xlsm',
        xltx: 'Xltx',
        xls: 'Xls',
        xlsb: 'Xlsb',
        ods: 'Ods',
        sqlite: 'Sqlite',
        db: 'Sqlite',
        sqlite3: 'Sqlite',
        dbf: 'Dbf',
        mdb: 'Mdb',
        accdb: 'Accdb',
        parquet: 'Parquet',
        duckdb: 'DuckDb',
        jsonl: 'Jsonl',
        ndjson: 'Jsonl',
        json: 'Json',
        xml: 'Xml',
        html: 'Html',
        htm: 'Html',
        txt: 'Txt'
      }

      if (this._backend && this._backend.FileFormat) {
        const prop = formatKeyMap[key]
        if (prop && typeof this._backend.FileFormat[prop] === 'number') {
          return this._backend.FileFormat[prop]
        }
      }

      try {
        if (this._backend && typeof this._backend.getSupportedFormats === 'function') {
          const formats = this._backend.getSupportedFormats() || []
          const match = formats.find((f) => {
            if (!f) return false
            const name = f.name ? String(f.name).toLowerCase() : ''
            const exts = Array.isArray(f.extensions) ? f.extensions.map((e) => String(e).toLowerCase()) : []
            if (name && name.includes(key)) return true
            if (exts.includes(`.${key}`)) return true
            return false
          })
          if (match && typeof match.id === 'number') {
            return match.id
          }
        }
      } catch (_) {}

      return null
    }

    _getActiveSourceId () {
      try {
        if (this._backend && typeof this._backend.getActiveSource === 'function') {
          return this._backend.getActiveSource()
        }
      } catch (_) {}
      return null
    }

    _resolveLocalPath (rawUrl) {
      if (!rawUrl || typeof rawUrl !== 'string') return null
      const trimmed = rawUrl.trim()
      if (!trimmed) return null

      if (/^file:\/\//i.test(trimmed)) {
        let path = trimmed.replace(/^file:\/\//i, '')
        if (/^\/[A-Za-z]:/.test(path)) {
          path = path.slice(1)
        }
        try {
          path = decodeURIComponent(path)
        } catch (_) {}
        return path || null
      }

      if (/^[A-Za-z]:[\\/]/.test(trimmed) || /^\\\\/.test(trimmed)) {
        return trimmed
      }

      return null
    }

    _getNodeFs () {
      try {
        if (typeof window !== 'undefined' && typeof window.require === 'function') {
          return window.require('fs')
        }
      } catch (_) {}
      try {
        if (typeof require === 'function') {
          return require('fs')
        }
      } catch (_) {}
      return null
    }

    _buildFileUrl (filePath) {
      const raw = String(filePath || '').trim()
      if (!raw) return null
      const normalized = raw.replace(/\\/g, '/')
      if (normalized.startsWith('//')) {
        return `file:${encodeURI(normalized)}`
      }
      if (/^[A-Za-z]:\//.test(normalized)) {
        return `file:///${encodeURI(normalized)}`
      }
      if (normalized.startsWith('/')) {
        return `file://${encodeURI(normalized)}`
      }
      return `file:///${encodeURI(normalized)}`
    }

    _readLocalFileViaXhr (filePath) {
      if (typeof XMLHttpRequest === 'undefined') {
        return Promise.resolve({
          ok: false,
          code: 'LOCAL_FILE_NOT_SUPPORTED',
          message: 'Local file access is not available in this environment.'
        })
      }

      const url = this._buildFileUrl(filePath)
      if (!url) {
        return Promise.resolve({
          ok: false,
          code: 'LOCAL_FILE_READ_ERROR',
          message: 'Invalid local file path.'
        })
      }

      return new Promise((resolve) => {
        const xhr = new XMLHttpRequest()
        try {
          xhr.open('GET', url, true)
        } catch (error) {
          resolve({
            ok: false,
            code: 'LOCAL_FILE_READ_ERROR',
            message: error && error.message ? error.message : 'Failed to open local file.'
          })
          return
        }
        xhr.responseType = 'arraybuffer'

        xhr.onload = function () {
          if (this.status === 200 || this.status === 0) {
            try {
              const buffer = this.response
              resolve({ ok: true, bytes: new Uint8Array(buffer || []) })
            } catch (error) {
              resolve({
                ok: false,
                code: 'LOCAL_FILE_READ_ERROR',
                message: error && error.message ? error.message : 'Failed to read local file.'
              })
            }
          } else {
            resolve({
              ok: false,
              code: 'LOCAL_FILE_READ_ERROR',
              message: `Failed to read local file (${this.status})`
            })
          }
        }

        xhr.onerror = function () {
          resolve({
            ok: false,
            code: 'LOCAL_FILE_READ_ERROR',
            message: 'Failed to read local file.'
          })
        }

        try { xhr.send(null) } catch (error) {
          resolve({
            ok: false,
            code: 'LOCAL_FILE_READ_ERROR',
            message: error && error.message ? error.message : 'Failed to read local file.'
          })
        }
      })
    }

    async _readLocalFileBytes (filePath) {
      const fs = this._getNodeFs()
      if (!fs) {
        return await this._readLocalFileViaXhr(filePath)
      }

      try {
        if (fs.promises && typeof fs.promises.readFile === 'function') {
          const buffer = await fs.promises.readFile(filePath)
          return { ok: true, bytes: new Uint8Array(buffer) }
        }
        if (typeof fs.readFileSync === 'function') {
          const buffer = fs.readFileSync(filePath)
          return { ok: true, bytes: new Uint8Array(buffer) }
        }
      } catch (error) {
        return {
          ok: false,
          code: 'LOCAL_FILE_READ_ERROR',
          message: error && error.message ? error.message : 'Failed to read local file.'
        }
      }

      return {
        ok: false,
        code: 'LOCAL_FILE_NOT_SUPPORTED',
        message: 'Local file access is not available in this environment.'
      }
    }

    async _ensureBackendAsync () {
      const initResult = this._ensureBackend()
      if (initResult.ok) {
        return await this._ensureBackendInitialized()
      }

      const code = initResult && initResult.error ? initResult.error.code : null
      if (code !== 'BACKEND_NOT_AVAILABLE' && code !== 'BACKEND_INCOMPLETE') {
        return initResult
      }

      if (code === 'BACKEND_INCOMPLETE') {
        // Reset so we can retry after lazy-load
        this._backend = null
        this._initialized = false
      }

      const loaded = await this._lazyLoadBackendModule()
      if (!loaded) {
        return this._buildErrorResponse(
          'BACKEND_NOT_AVAILABLE',
          'SQLite Notebook backend is not loaded. Please open SQLite Notebook tab first.'
        )
      }

      const retry = this._ensureBackend()
      if (!retry.ok) {
        return retry
      }

      return await this._ensureBackendInitialized()
    }

    async _ensureBackendInitialized () {
      if (this._backend && typeof this._backend.ensureInitialized === 'function') {
        try {
          const ok = await this._backend.ensureInitialized()
          if (!ok) {
            return this._buildErrorResponse(
              'BACKEND_NOT_AVAILABLE',
              'SQLite Notebook backend failed to initialize.'
            )
          }
        } catch (error) {
          return this._buildErrorResponse(
            'BACKEND_NOT_AVAILABLE',
            error && error.message ? error.message : 'SQLite Notebook backend failed to initialize.'
          )
        }
      }

      return { ok: true }
    }

    async _lazyLoadBackendModule () {
      try {
        if (this._backend) return true
        const root = typeof window !== 'undefined' ? window : null
        const registry = root && root.ModuleRegistry
        if (!registry) return false

        if (!this._lazyLoadPromise) {
          this._lazyLoadPromise = (async () => {
            if (typeof registry.ensureDescriptorLoaded === 'function') {
              await registry.ensureDescriptorLoaded('sqlite-notebook')
            }
            if (typeof registry.loadModule === 'function') {
              await registry.loadModule('sqlite-notebook')
            }
            return true
          })()
            .catch(() => false)
            .finally(() => {
              // allow retries if previous attempt failed
              if (this._backend || (typeof window !== 'undefined' && window.SQLiteWASMBackend)) {
                return
              }
              this._lazyLoadPromise = null
            })
        }

        return await this._lazyLoadPromise
      } catch (_) {
        this._lazyLoadPromise = null
        return false
      }
    }

    /**
     * Главный метод API
     * @param {string} sql - SQL запрос для выполнения
     * @param {string} filename - Имя файла (например "MOCK_DATA.csv")
     * @param {object} options - Опциональные параметры
     * @param {boolean} options.autoAttach - Автоматически прикрепить файл если не активен (default: true)
     * @param {object} options.paging - Optional paging options ({ auto, page, pageSize })
     * @returns {object} { ok: true, result: DataFrame } или { ok: false, error: {...} }
     */
    query (sql, filename, options = {}) {
      try {
        // 1. Валидация входных параметров
        if (!sql || typeof sql !== 'string' || !sql.trim()) {
          return this._buildErrorResponse('INVALID_SQL', 'SQL query is required and must be a non-empty string')
        }

        if (!filename || typeof filename !== 'string' || !filename.trim()) {
          return this._buildErrorResponse('INVALID_FILENAME', 'Filename is required and must be a non-empty string')
        }

        // 2. Инициализация backend
        const initResult = this._ensureBackend()
        if (!initResult.ok) {
          return initResult
        }

        // 3. Поиск загруженного файла
        const fileResult = this._findLoadedFile(filename)
        if (!fileResult.ok) {
          return fileResult
        }

        const sourceId = fileResult.sourceId

        // 4. Активация источника данных (если нужно)
        const autoAttach = options.autoAttach !== false // default true
        if (autoAttach) {
          const attachResult = this._attachSource(sourceId)
          if (!attachResult.ok) {
            return attachResult
          }
        }

        // 5. Выполнение SQL запроса
        const paging = options && options.paging
          ? this._buildPagedSqlIfNeeded(sql, options.paging)
          : { sql, paged: false }
        const queryResult = this._executeQuery(paging.sql)
        if (!queryResult.ok) {
          return queryResult
        }

        // 6. Нормализация результата в DataFrame формат
        const normalized = this._normalizeResult(queryResult.rawResult)

        return {
          ok: true,
          result: normalized
        }
      } catch (error) {
        console.error('[SqlNotebookApiExtension] Unexpected error in query():', error)
        return this._buildErrorResponse(
          'UNEXPECTED_ERROR',
          error && error.message ? error.message : String(error)
        )
      }
    }

    /**
     * Инициализация SQLite Backend
     * @private
     */
    /**
     * Loads a file from URL into SQLite Notebook.
     * @param {string} url - Source URL
     * @param {object} options - Optional load options
     * @returns {Promise<object>} { ok: true, result: { mode, sourceId, label, format, bytes } } or error
     */
    async loadFromUrl (url, options = {}) {
      try {
        const rawUrl = typeof url === 'string' ? url.trim() : ''
        if (!rawUrl) {
          return this._buildErrorResponse('INVALID_URL', 'URL is required and must be a non-empty string')
        }

        const initResult = await this._ensureBackendAsync()
        if (!initResult.ok) {
          return initResult
        }

        const fetchOptions = {}
        if (options && options.fetch && typeof options.fetch === 'object') {
          const cfg = options.fetch
          if (cfg.headers) fetchOptions.headers = cfg.headers
          if (cfg.credentials) fetchOptions.credentials = cfg.credentials
          if (cfg.mode) fetchOptions.mode = cfg.mode
        }

        const localPath = this._resolveLocalPath(rawUrl)
        let bytes = null

        if (localPath) {
          const localResult = await this._readLocalFileBytes(localPath)
          if (!localResult.ok) {
            return this._buildErrorResponse(localResult.code, localResult.message)
          }
          bytes = localResult.bytes
        } else {
          let response
          try {
            response = await fetch(rawUrl, fetchOptions)
          } catch (error) {
            return this._buildErrorResponse(
              'FETCH_ERROR',
              error && error.message ? error.message : 'Failed to fetch URL'
            )
          }

          if (!response || !response.ok) {
            const status = response ? response.status : 'unknown'
            const message = response && response.statusText ? response.statusText : 'Fetch failed'
            return this._buildErrorResponse('FETCH_ERROR', `Fetch failed (${status}): ${message}`)
          }

          const buffer = await response.arrayBuffer()
          bytes = new Uint8Array(buffer || [])
        }

        const fileName = options.fileName || this._resolveFileNameFromUrl(rawUrl)
        const format = this._normalizeFormat(options.format)
        const delimiter = options.delimiter && String(options.delimiter)
          ? String(options.delimiter)[0]
          : ','
        const hasHeaderRow = options.hasHeaderRow !== false

        const activeSource = this._getActiveSourceId()
        const canAttach = this._backend && typeof this._backend.attachFileToActiveWorkbook === 'function'
        const attach = options.attach !== false
        const forceNewWorkbook = options.forceNewWorkbook === true

        let mode = 'loaded'
        let sourceId = null
        let label = fileName
        let finalFormat = format

        if (attach && !forceNewWorkbook && activeSource && canAttach) {
          try {
            const result = await this._backend.attachFileToActiveWorkbook(bytes, {
              fileName,
              sourcePath: options.sourcePath || fileName,
              format: format == null ? undefined : format,
              delimiter,
              hasHeaderRow
            })
            mode = 'attached'
            sourceId = this._getActiveSourceId() || activeSource
            if (result && typeof result.sourcePath === 'string') {
              label = result.sourcePath
            }
          } catch (error) {
            return this._buildErrorResponse(
              'ATTACH_FAILED',
              error && error.message ? error.message : 'Attach failed'
            )
          }
        } else {
          if (!this._backend || typeof this._backend.loadFileFromBuffer !== 'function') {
            return this._buildErrorResponse(
              'LOAD_NOT_SUPPORTED',
              'Backend does not support loading from buffer'
            )
          }

          try {
            const result = await this._backend.loadFileFromBuffer(bytes, fileName, {
              format: format == null ? undefined : format,
              delimiter,
              hasHeaderRow
            })
            mode = 'loaded'
            sourceId = result && (result.sourceId || result.name) ? (result.sourceId || result.name) : null
            label = result && result.label ? result.label : fileName
            if (result && typeof result.format === 'number') {
              finalFormat = result.format
            }
          } catch (error) {
            return this._buildErrorResponse(
              'LOAD_FAILED',
              error && error.message ? error.message : 'Failed to load file from URL'
            )
          }
        }

        return {
          ok: true,
          result: {
            mode,
            sourceId,
            label,
            format: finalFormat,
            bytes: bytes.length
          }
        }
      } catch (error) {
        console.error('[SqlNotebookApiExtension] Unexpected error in loadFromUrl():', error)
        return this._buildErrorResponse(
          'UNEXPECTED_ERROR',
          error && error.message ? error.message : String(error)
        )
      }
    }

    /**
     * Returns database schema metadata for loaded sources.
     * @returns {object} { ok: true, databases: [...] } or error
     */
    getSchema () {
      try {
        const initResult = this._ensureBackend()
        if (!initResult.ok) {
          return initResult
        }

        if (!this._backend || typeof this._backend.getDatabaseMetadata !== 'function') {
          return this._buildErrorResponse(
            'SCHEMA_NOT_AVAILABLE',
            'Backend does not support schema metadata'
          )
        }

        const meta = this._backend.getDatabaseMetadata()
        return {
          ok: true,
          databases: meta && meta.databases ? meta.databases : []
        }
      } catch (error) {
        console.error('[SqlNotebookApiExtension] Error in getSchema():', error)
        return this._buildErrorResponse(
          'SCHEMA_ERROR',
          error && error.message ? error.message : String(error)
        )
      }
    }

    _resolveDatasetName (datasetName) {
      const raw = typeof datasetName === 'string' ? datasetName.trim() : ''
      if (!raw) return null
      const base = raw.replace(/\.[^.]+$/, '')
      const lower = raw.toLowerCase()
      const baseLower = base.toLowerCase()

      try {
        if (this._backend && typeof this._backend.getDatabaseMetadata === 'function') {
          const meta = this._backend.getDatabaseMetadata() || {}
          const databases = Array.isArray(meta.databases) ? meta.databases : []
          let fallback = null

          for (const db of databases) {
            const schemas = Array.isArray(db.schemas) ? db.schemas : []
            for (const schema of schemas) {
              const tables = Array.isArray(schema.tables) ? schema.tables : []
              for (const table of tables) {
                const name = table && table.name ? String(table.name) : ''
                if (!name) continue
                if (name === raw) return name
                if (name.toLowerCase() === lower) fallback = fallback || name
                const noExt = name.replace(/\.[^.]+$/, '')
                if (noExt === base) return name
                if (noExt.toLowerCase() === baseLower) fallback = fallback || name
              }
            }
          }

          if (fallback) return fallback
        }
      } catch (_) {}

      return null
    }

    /**
     * Returns column metadata for a dataset.
     * @param {string} name - Dataset name
     * @returns {object} { ok: true, columns: [...], rowCount } or error
     */
    describeDataset (name) {
      try {
        const datasetName = typeof name === 'string' ? name.trim() : ''
        if (!datasetName) {
          return this._buildErrorResponse(
            'INVALID_DATASET',
            'Dataset name is required and must be a non-empty string'
          )
        }

        const initResult = this._ensureBackend()
        if (!initResult.ok) {
          return initResult
        }

        if (!this._backend || typeof this._backend.describeDataset !== 'function') {
          return this._buildErrorResponse(
            'DESCRIBE_NOT_AVAILABLE',
            'Backend does not support dataset description'
          )
        }

        const resolvedName = this._resolveDatasetName(datasetName) || datasetName
        const info = this._backend.describeDataset(resolvedName) || {}
        return {
          ok: true,
          columns: Array.isArray(info.columns) ? info.columns : [],
          rowCount: typeof info.rowCount === 'number' ? info.rowCount : 0
        }
      } catch (error) {
        console.error('[SqlNotebookApiExtension] Error in describeDataset():', error)
        return this._buildErrorResponse(
          'DESCRIBE_ERROR',
          error && error.message ? error.message : String(error)
        )
      }
    }

    _ensureBackend () {
      if (this._initialized && this._backend) {
        return { ok: true }
      }

      // Поиск SQLite Backend в глобальном контексте
      const root = typeof window !== 'undefined' ? window : this

      // Приоритет: SQLiteWASMBackend > SQLiteBackend > R7DataService > MacroDataService
      this._backend =
        root.SQLiteWASMBackend ||
        root.SQLiteBackend ||
        (root.Common && root.Common.r7code && root.Common.r7code.R7DataService) ||
        (root.Common && root.Common.r7code && root.Common.r7code.MacroDataService) ||
        root.R7DataService ||
        root.MacroDataService ||
        null

      if (!this._backend) {
        return this._buildErrorResponse(
          'BACKEND_NOT_AVAILABLE',
          'SQLite Notebook backend is not loaded. Please open SQLite Notebook tab first.'
        )
      }

      // Проверка наличия необходимых методов
      const hasListSources = typeof this._backend.listSources === 'function'
      const hasRunSync = typeof this._backend.runSync === 'function'

      if (!hasListSources || !hasRunSync) {
        return this._buildErrorResponse(
          'BACKEND_INCOMPLETE',
          'SQLite backend does not support required methods (listSources, runSync)'
        )
      }

      this._initialized = true
      return { ok: true }
    }

    /**
     * Поиск загруженного файла по имени
     * @private
     */
    _findLoadedFile (filename) {
      try {
        const sources = this._backend.listSources()

        if (!sources || !Array.isArray(sources) || sources.length === 0) {
          return this._buildErrorResponse(
            'NO_FILES_LOADED',
            'No files are currently loaded in SQLite Notebook. Please load files first.'
          )
        }

        // Нормализация имени файла (убрать расширение для сравнения)
        const normalizedFilename = filename.trim()
        const filenameWithoutExt = normalizedFilename.replace(/\.[^.]+$/, '')

        // Поиск точного совпадения или по базовому имени
        let matchedSource = null

        for (const source of sources) {
          const sourceName = source.name || source.id || source.label || ''
          const sourceLabel = source.label || source.name || ''

          // Точное совпадение
          if (sourceName === normalizedFilename || sourceLabel === normalizedFilename) {
            matchedSource = source
            break
          }

          // Совпадение без расширения
          const sourceWithoutExt = sourceName.replace(/\.[^.]+$/, '')
          if (sourceWithoutExt === filenameWithoutExt) {
            matchedSource = source
            break
          }

          // Совпадение по sourceId (может содержать суффикс #1, #2)
          if (source.name && source.name.startsWith(filenameWithoutExt)) {
            matchedSource = source
            // Не break - продолжаем искать более точное совпадение
          }
        }

        if (!matchedSource) {
          // Fallback: check dataset names inside the active workbook (attached files)
          let datasetMatched = null
          try {
            if (this._backend && typeof this._backend.getDatabaseMetadata === 'function') {
              const meta = this._backend.getDatabaseMetadata() || {}
              const databases = Array.isArray(meta.databases) ? meta.databases : []
              for (const db of databases) {
                const schemas = Array.isArray(db.schemas) ? db.schemas : []
                for (const schema of schemas) {
                  const tables = Array.isArray(schema.tables) ? schema.tables : []
                  for (const table of tables) {
                    const tableName = table && table.name ? String(table.name) : ''
                    if (!tableName) continue
                    if (tableName === normalizedFilename) {
                      datasetMatched = tableName
                      break
                    }
                    const tableWithoutExt = tableName.replace(/\.[^.]+$/, '')
                    if (tableWithoutExt === filenameWithoutExt) {
                      datasetMatched = tableName
                      break
                    }
                  }
                  if (datasetMatched) break
                }
                if (datasetMatched) break
              }
            }
          } catch (_) {}

          if (datasetMatched) {
            const active = this._getActiveSourceId() ||
              (sources.find(s => s.attached === true)?.name) ||
              (sources[0] && (sources[0].name || sources[0].id))
            if (active) {
              return {
                ok: true,
                sourceId: active
              }
            }
          }

          const availableFiles = sources.map(s => s.name || s.label || s.id).join(', ')
          return this._buildErrorResponse(
            'FILE_NOT_FOUND',
            `File "${filename}" not found. Available files: ${availableFiles}`
          )
        }

        return {
          ok: true,
          sourceId: matchedSource.name || matchedSource.id
        }
      } catch (error) {
        console.error('[SqlNotebookApiExtension] Error in _findLoadedFile:', error)
        return this._buildErrorResponse(
          'FILE_SEARCH_ERROR',
          error && error.message ? error.message : String(error)
        )
      }
    }

    /**
     * Активация источника данных
     * @private
     */
    _attachSource (sourceId) {
      try {
        // Проверка: уже активен?
        const sources = this._backend.listSources()
        const activeSource = sources.find(s => s.attached === true)

        if (activeSource && (activeSource.name === sourceId || activeSource.id === sourceId)) {
          // Уже активен
          return { ok: true }
        }

        // Активация через attachSource
        if (typeof this._backend.attachSource === 'function') {
          this._backend.attachSource(sourceId)
          return { ok: true }
        }

        // Если метод недоступен, предполагаем что источник уже активен
        return { ok: true }
      } catch (error) {
        console.error('[SqlNotebookApiExtension] Error in _attachSource:', error)
        return this._buildErrorResponse(
          'ATTACH_ERROR',
          `Failed to activate data source "${sourceId}": ${error && error.message ? error.message : String(error)}`
        )
      }
    }

    /**
     * Выполнение SQL запроса через runSync
     * @private
     */
    _executeQuery (sql) {
      try {
        // Проверка доступности runSync
        if (typeof this._backend.runSync !== 'function') {
          return this._buildErrorResponse(
            'SYNC_NOT_SUPPORTED',
            'Backend does not support synchronous queries. Please update SQLiteWASMBackend.'
          )
        }

        // Синхронный вызов
        const rawResult = this._backend.runSync(sql)

        return {
          ok: true,
          rawResult: rawResult
        }
      } catch (error) {
        console.error('[SqlNotebookApiExtension] Error in _executeQuery:', error)

        const errorMessage = error && error.message ? error.message : String(error)

        return this._buildErrorResponse(
          'SQL_EXECUTION_ERROR',
          errorMessage
        )
      }
    }

    /**
     * Нормализация результата в DataFrame формат
     * @private
     */
    _normalizeResult (rawResult) {
      // rawResult уже в правильном формате из runSync
      if (!rawResult) {
        return { columns: [], rows: [] }
      }

      const columns = rawResult.columns || []
      const rows = rawResult.rows || []

      return {
        columns: columns,
        rows: rows,
        rowCount: rows.length,
        columnCount: columns.length
      }
    }

    /**
     * Выполнение пакета SQL запросов
     * @param {Array<{sql: string, filename: string, options?: object}>} queries - Массив запросов
     * @returns {object} { ok: true, results: [...] } или { ok: false, error: {...} }
     */
    batch (queries) {
      try {
        // Валидация входных данных
        if (!Array.isArray(queries)) {
          return this._buildErrorResponse('INVALID_QUERIES', 'Queries must be an array')
        }

        if (queries.length === 0) {
          return this._buildErrorResponse('EMPTY_BATCH', 'Queries array is empty')
        }

        // Выполнение всех запросов
        const results = []

        for (let i = 0; i < queries.length; i++) {
          const query = queries[i]

          // Валидация формата каждого запроса
          if (!query || typeof query !== 'object') {
            results.push(this._buildErrorResponse('INVALID_QUERY_FORMAT', `Query at index ${i} is not an object`))
            continue
          }

          if (!query.sql || !query.filename) {
            results.push(this._buildErrorResponse('MISSING_PARAMS', `Query at index ${i} missing sql or filename`))
            continue
          }

          // Выполнение запроса
          const result = this.query(query.sql, query.filename, query.options || {})
          results.push(result)
        }

        return {
          ok: true,
          results: results
        }
      } catch (error) {
        console.error('[SqlNotebookApiExtension] Unexpected error in batch():', error)
        return this._buildErrorResponse(
          'BATCH_ERROR',
          error && error.message ? error.message : String(error)
        )
      }
    }

    /**
     * Получение списка загруженных источников данных
     * @returns {object} { ok: true, sources: [...] } или { ok: false, error: {...} }
     */
    getSources () {
      try {
        // Инициализация backend
        const initResult = this._ensureBackend()
        if (!initResult.ok) {
          return initResult
        }

        // Получение списка источников
        const sources = this._backend.listSources()

        if (!sources || !Array.isArray(sources)) {
          return this._buildErrorResponse(
            'NO_SOURCES',
            'No data sources available'
          )
        }

        // Форматирование результата
        const formattedSources = sources.map(source => {
          return {
            name: source.name || source.id || 'Unknown',
            format: source.format || source.type || 'Unknown',
            active: source.attached === true,
            label: source.label || source.name || source.id
          }
        })

        return {
          ok: true,
          sources: formattedSources
        }
      } catch (error) {
        console.error('[SqlNotebookApiExtension] Error in getSources():', error)
        return this._buildErrorResponse(
          'GET_SOURCES_ERROR',
          error && error.message ? error.message : String(error)
        )
      }
    }

    /**
     * Создание объекта ошибки
     * @private
     */
    _buildErrorResponse (code, message) {
      return {
        ok: false,
        error: {
          code: code,
          message: message
        }
      }
    }
  }

  // Экспорт в глобальный контекст
  if (typeof window !== 'undefined') {
    const extension = new SqlNotebookApiExtension()
    window.SqlNotebookApiExtension = extension

    // Удобные алиасы для прямого вызова
    window.SqlNotebookApiExtension.query = extension.query.bind(extension)
    window.SqlNotebookApiExtension.batch = extension.batch.bind(extension)
    window.SqlNotebookApiExtension.getSources = extension.getSources.bind(extension)
    window.SqlNotebookApiExtension.loadFromUrl = extension.loadFromUrl.bind(extension)
    window.SqlNotebookApiExtension.getSchema = extension.getSchema.bind(extension)
    window.SqlNotebookApiExtension.describeDataset = extension.describeDataset.bind(extension)

    console.log('[SqlNotebookApiExtension] Initialized with query, batch, getSources, loadFromUrl, getSchema, and describeDataset methods')
  }
})()
