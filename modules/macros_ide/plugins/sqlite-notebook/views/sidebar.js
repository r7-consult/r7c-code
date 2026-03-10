(function () {
  window.ModuleViews = window.ModuleViews || {}

  // Prevent duplicate sidebar registration when script is injected more than once.
  try {
    if (window.ModuleViews['sqlite-notebook'] || window.ModuleViews['sqlite-notebook-sidebar']) {
      window.debug?.warn?.('SQLiteNotebook', 'Sidebar view already registered, skipping duplicate bootstrap')
      return
    }
  } catch (_) {}

  const uiState = {
    renamingId: null,
    pendingDeleteId: null,
    fileLoading: false,
    issuesVisible: false,
    accordionActiveSectionId: null,
    databasesRequestId: 0,
    sheetNamesStatus: 'idle', // idle | loading | ok | error
    sheetNamesCache: null,
    sheetNamesRequestId: 0,
    // Named ranges list starts expanded by default so users see
    // available ranges without an extra click.
    rangesCollapsed: false,
    rangesStatus: 'idle', // idle | loading | ok | error
    rangesCache: null
  }

  const WORKBOOK_LIMITS = {
    previewRows: 100,
    previewColumns: 50,
    fullRows: 100000,
    fullColumns: 200
  }

  function isNotebookDebugEnabled () {
    try {
      return !!window.ENABLE_SQLITE_NOTEBOOK_DEBUG
    } catch (_) {
      return false
    }
  }

  function removeExplorerContextMenus () {
    if (typeof window !== 'undefined' && window.SQLiteNotebookContextMenu && typeof window.SQLiteNotebookContextMenu.removeAll === 'function') {
      try {
        window.SQLiteNotebookContextMenu.removeAll()
        return
      } catch (_) {}
    }
    if (typeof document === 'undefined') return
    try {
      document.querySelectorAll('.explorer-context-menu').forEach((m) => {
        try {
          if (m && m._dismissHandler) {
            document.removeEventListener('click', m._dismissHandler)
            m._dismissHandler = null
          }
        } catch (_) {}
        try { m.remove() } catch (_) {}
      })
    } catch (_) {}
  }

  function getIssueLog () {
    if (typeof window === 'undefined') return []
    if (!Array.isArray(window.__SQLiteNotebookIssues)) {
      window.__SQLiteNotebookIssues = []
    }
    return window.__SQLiteNotebookIssues
  }

  function recordIssue (issue) {
    try {
      const list = getIssueLog()
      const entry = Object.assign({
        timestamp: Date.now()
      }, issue || {})
      list.push(entry)
      if (list.length > 100) {
        list.splice(0, list.length - 100)
      }
      // Auto-open issues popup when a new issue is recorded.
      uiState.issuesVisible = true
      try {
        const roots = document.querySelectorAll('.sqlite-notebook-sidebar-root')
        roots.forEach((root) => {
          renderIssuesUI(root)
        })
      } catch (_) {}
    } catch (_) {}
  }

  function logWorkbookDatasetDebug (phase, payload) {
    try {
      const meta = payload || {}
      const sampleRows = Array.isArray(meta.rows) ? meta.rows.slice(0, 5) : []
      const sampleColumns = Array.isArray(meta.columns) ? meta.columns : []
      const summary = {
        phase,
        kind: meta.kind || null,
        objectType: meta.objectType || null,
        objectName: meta.objectName || null,
        sheetName: meta.sheetName || null,
        rangeName: meta.rangeName || null,
        address: meta.address || null,
        sourceId: meta.sourceId || null,
        rowCount: typeof meta.rowCount === 'number' ? meta.rowCount : null,
        columnCount: typeof meta.columnCount === 'number' ? meta.columnCount : null,
        previewRowCount: typeof meta.previewRowCount === 'number' ? meta.previewRowCount : null,
        previewColumnCount: typeof meta.previewColumnCount === 'number' ? meta.previewColumnCount : null,
        columns: sampleColumns,
        sampleRows
      }
      if (isNotebookDebugEnabled()) {
        window.debug?.info?.('WorkbookDataSource', phase, summary)
      }
      window.LogService?.logInfo?.('WorkbookDataSource', phase, summary)
    } catch (_) {}
  }

  function isCurrentWorkbookFeatureEnabled () {
    try {
      return !!window.ENABLE_CURRENT_WORKBOOK_DATASOURCE
    } catch (_) {
      return false
    }
  }

  function setupSidebarAccordion (root) {
    if (!root || root._sqliteNotebookAccordionReady) return
    root._sqliteNotebookAccordionReady = true

    const sections = [
      {
        id: 'workspaces',
        title: root.querySelector('.sqlite-notebook-sidebar-section-title[data-section="workspaces"]'),
        contents: [
          root.querySelector('.sqlite-notebook-workspace-list'),
          root.querySelector('.sqlite-notebook-workspace-actions')
        ]
      },
      {
        id: 'sources',
        title: root.querySelector('.sqlite-notebook-sidebar-section-title[data-section="sources"]'),
        contents: [
          root.querySelector('.sqlite-notebook-sources'),
          root.querySelector('.sqlite-notebook-workbook-actions'),
          root.querySelector('.sqlite-notebook-sheets-group'),
          root.querySelector('.sqlite-notebook-ranges-group')
        ]
      },
      {
        id: 'databases',
        title: root.querySelector('.sqlite-notebook-sidebar-section-title[data-section="databases"]'),
        contents: [
          root.querySelector('.sqlite-notebook-db-tree'),
          root.querySelector('.sqlite-notebook-sources-actions')
        ]
      }
    ].filter((section) => section.title && section.contents.some(Boolean))

    if (!sections.length) return

    let lastActiveId = uiState.accordionActiveSectionId || null

    function applyAccordionState () {
      const activeId = uiState.accordionActiveSectionId
      try {
        window.LogService?.logInfo?.('SQLiteNotebookSidebar', 'accordion:state', {
          activeId,
          lastActiveId
        })
      } catch (_) {}
      sections.forEach((section) => {
        // Honour accordionActiveSectionId for all sections so
        // "Workbook sources" can remain collapsed by default.
        const isActive = !!activeId && section.id === activeId
        if (section.title) {
          if (isActive) {
            section.title.classList.remove('sqlite-notebook-sidebar-section-collapsed')
          } else {
            section.title.classList.add('sqlite-notebook-sidebar-section-collapsed')
          }
        }
        section.contents.forEach((node) => {
          if (!node) return
          node.style.display = isActive ? '' : 'none'
        })
      })

      // When the "Workbook sources" section transitions from collapsed
      // to expanded (active), ensure workbook sheets and named ranges
      // lists are rendered. For sheets we re-use any in-flight preload
      // or successful cache instead of starting a new host call on open;
      // for named ranges we always trigger a fresh refresh so the list
      // reflects the current Name Manager state without requiring a
      // manual click.
      if (activeId === 'sources' && lastActiveId !== 'sources') {
        try {
          window.LogService?.logInfo?.('SQLiteNotebookSidebar', 'accordion:sources-activated', {
            from: lastActiveId,
            to: activeId
          })
        } catch (_) {}
        // Sheets: do not reset status here. We allow any existing
        // preload (status === "loading") or successful cache
        // (status === "ok") to stand so opening the accordion does not
        // trigger a second expensive listSheets() call.
        // Named ranges: always refresh on open and ensure the group is
        // expanded so rows are visible without extra clicks.
        uiState.rangesStatus = 'idle'
        uiState.rangesCache = null
        uiState.rangesCollapsed = false
        if (typeof renderWorkbookSheets === 'function') {
          void renderWorkbookSheets(root)
        }
        if (typeof renderWorkbookNamedRanges === 'function') {
          void renderWorkbookNamedRanges(root)
          try {
            const rangesGroup = root.querySelector('.sqlite-notebook-ranges-group')
            if (rangesGroup) {
              const header = rangesGroup.querySelector('.sqlite-notebook-sheets-header')
              const list = rangesGroup.querySelector('.sqlite-notebook-sheets-list')
              if (header && list) {
                header.classList.remove('collapsed')
                list.classList.remove('collapsed')
              }
            }
          } catch (_) {}
        }
      }

      lastActiveId = activeId
    }

    sections.forEach((section) => {
      section.title.addEventListener('click', (event) => {
        event.preventDefault()
        event.stopPropagation()
        const current = uiState.accordionActiveSectionId
        const next = current === section.id ? null : section.id
        try {
          window.LogService?.logInfo?.('SQLiteNotebookSidebar', 'accordion:click', {
            sectionId: section.id,
            current,
            next
          })
        } catch (_) {}
        uiState.accordionActiveSectionId = next
        applyAccordionState()
      })
    })

    applyAccordionState()
  }

  // ═══════════════════════════════════════════════════════════════════
  // FILE DROP ZONE (ADR-081)
  // ═══════════════════════════════════════════════════════════════════

  function renderFileLoader (root) {
    let dropZone = root.querySelector('.sqlite-notebook-file-drop')
    if (dropZone) return // Already rendered

    dropZone = document.createElement('div')
    dropZone.className = 'sqlite-notebook-file-drop'
    dropZone.innerHTML = `
      <div class="sqlite-notebook-drop-icon">📁</div>
      <p class="sqlite-notebook-drop-text">Drop file here or click to browse</p>
      <p class="sqlite-notebook-drop-formats">
        CSV, Excel, JSON, XML, SQLite, Parquet...
      </p>
      <input type="file" class="sqlite-notebook-file-input"
             multiple
             accept=".csv,.tsv,.xlsx,.xls,.xlsm,.xlsb,.ods,.json,.jsonl,.xml,.html,.sqlite,.db,.parquet,.dbf,.mdb,.accdb"
             style="display:none">
    `

    const input = dropZone.querySelector('.sqlite-notebook-file-input')

    dropZone.addEventListener('click', (e) => {
      if (e.target !== input) {
        input.click()
      }
    })

    dropZone.addEventListener('dragover', (e) => {
      e.preventDefault()
      e.stopPropagation()
      dropZone.classList.add('sqlite-notebook-drop-active')
    })

    dropZone.addEventListener('dragleave', (e) => {
      e.preventDefault()
      e.stopPropagation()
      dropZone.classList.remove('sqlite-notebook-drop-active')
    })

    dropZone.addEventListener('drop', async (e) => {
      e.preventDefault()
      e.stopPropagation()
      dropZone.classList.remove('sqlite-notebook-drop-active')
      const files = e.dataTransfer && e.dataTransfer.files ? e.dataTransfer.files : null
      if (files && files.length) await handleFileLoad(files, root, dropZone)
    })

    input.addEventListener('change', async () => {
      const files = input.files
      if (files && files.length) await handleFileLoad(files, root, dropZone)
      try { input.value = '' } catch (_) {}
    })

    // Insert at top of sidebar (before header or first section title)
    const header = root.querySelector('.sqlite-notebook-sidebar-header')
    if (header && header.nextSibling) {
      root.insertBefore(dropZone, header.nextSibling)
    } else {
      root.insertBefore(dropZone, root.firstChild)
    }
  }

  function normalizeFileList (input) {
    if (!input) return []
    if (Array.isArray(input)) return input.filter(Boolean)
    if (typeof FileList !== 'undefined' && input instanceof FileList) {
      return Array.from(input).filter(Boolean)
    }
    if (typeof DataTransferItemList !== 'undefined' && input instanceof DataTransferItemList) {
      const out = []
      for (let i = 0; i < input.length; i++) {
        const item = input[i]
        if (!item || item.kind !== 'file') continue
        try {
          const f = item.getAsFile()
          if (f) out.push(f)
        } catch (_) {}
      }
      return out
    }
    if (typeof File !== 'undefined' && input instanceof File) return [input]
    return []
  }

  async function handleFileLoad (filesInput, root, dropZone) {
    const filesList = normalizeFileList(filesInput)
    if (!filesList.length) return
    const backend = window.SQLiteBackend
    if (!backend) {
      console.warn('[SQLiteNotebook] SQLiteBackend not available')
      try {
        window.LogService?.logWarn?.('SQLiteNotebookSidebar', 'handleFileLoad:noBackend', {})
      } catch (_) {}
      recordIssue({
        type: 'backend-unavailable',
        where: 'handleFileLoad',
        message: 'SQLite backend not available when loading file',
        sourceLabel: filesList[0] && filesList[0].name
      })
      return
    }

    if (typeof backend.loadFile !== 'function') {
      console.warn('[SQLiteNotebook] loadFile not available - WASM backend may not be loaded')
      window.alert('File loading requires WASM backend. Please ensure it is loaded.')
      recordIssue({
        type: 'load-unsupported',
        where: 'handleFileLoad',
        message: 'File loading API not available on backend',
        sourceLabel: filesList[0] && filesList[0].name
      })
      return
    }

    const textEl = dropZone && dropZone.querySelector('.sqlite-notebook-drop-text')
    const store = getWorkspaceStore()
    const activeWorkspace = store && typeof store.getActiveWorkspace === 'function'
      ? store.getActiveWorkspace()
      : null
    const workspaceId = activeWorkspace && activeWorkspace.id ? String(activeWorkspace.id) : null
    const workspaceSourceId = activeWorkspace && activeWorkspace.sourceId ? String(activeWorkspace.sourceId) : null

    try {
      // Show loading state
      uiState.fileLoading = true
      if (dropZone) {
        dropZone.classList.add('sqlite-notebook-drop-loading')
      }
      if (textEl) {
        const suffix = filesList.length > 1 ? ` (${filesList.length} files)` : ''
        const label = filesList[0] && filesList[0].name ? filesList[0].name : 'file'
        textEl.textContent = `Loading ${label}${suffix}...`
      }

      // Ensure WASM is initialized
      if (typeof backend.ensureInitialized === 'function') {
        const ok = await backend.ensureInitialized()
        if (ok === false) {
          const lastError = typeof backend.getLastError === 'function'
            ? backend.getLastError()
            : null
          const message = lastError || 'WASM backend failed to initialize'
          recordIssue({
            type: 'backend-init-failed',
            where: 'handleFileLoad',
            message,
            sourceLabel: filesList[0] && filesList[0].name
          })
          throw new Error(message)
        }
      }

      const canAttach = typeof backend.attachFileToActiveWorkbook === 'function'
      let effectiveWorkspaceSourceId = workspaceSourceId || null
      let backendActiveBefore = null
      let backendActiveAfter = null
      try {
        backendActiveBefore = typeof backend.getActiveSource === 'function'
          ? backend.getActiveSource()
          : null
      } catch (_) {
        backendActiveBefore = null
      }

      if (effectiveWorkspaceSourceId && typeof backend.attachSource === 'function') {
        try {
          backend.attachSource(effectiveWorkspaceSourceId)
        } catch (_) {}
        try {
          backendActiveAfter = typeof backend.getActiveSource === 'function'
            ? backend.getActiveSource()
            : null
        } catch (_) {
          backendActiveAfter = null
        }
        if (backendActiveAfter !== effectiveWorkspaceSourceId) {
          try {
            window.LogService?.logWarn?.('SQLiteNotebookSidebar', 'handleFileLoad:workspaceSourceMissing', {
              workspaceId,
              workspaceSourceId: effectiveWorkspaceSourceId,
              backendActiveBefore,
              backendActiveAfter
            })
          } catch (_) {}
          effectiveWorkspaceSourceId = null
        }
      }

      const shouldOpenNewWorkbook = !effectiveWorkspaceSourceId

      let baseResult = null
      let baseSourceId = effectiveWorkspaceSourceId || null
      const attached = []
      const failed = []

      // One data space: first file opens a new workbook only if the
      // active workspace has no source yet; otherwise all files are
      // attached into the workspace workbook (README_release.md +
      // excel_loader.html handleFiles()).
      if (shouldOpenNewWorkbook) {
        baseResult = await backend.loadFile(filesList[0])
        baseSourceId = baseResult && (baseResult.sourceId || baseResult.name) ? (baseResult.sourceId || baseResult.name) : null
        if (workspaceId && baseSourceId && store && typeof store.setWorkspaceSource === 'function') {
          store.setWorkspaceSource(workspaceId, baseSourceId)
        }
      } else if (!canAttach && filesList.length) {
        // Fallback for older builds: open the first file as a new source.
        baseResult = await backend.loadFile(filesList[0])
        baseSourceId = baseResult && (baseResult.sourceId || baseResult.name) ? (baseResult.sourceId || baseResult.name) : null
        if (workspaceId && baseSourceId && store && typeof store.setWorkspaceSource === 'function') {
          store.setWorkspaceSource(workspaceId, baseSourceId)
        }
      }

      // Attach remaining files to the active workbook.
      const attachStartIndex = shouldOpenNewWorkbook ? 1 : 0
      if (canAttach) {
        for (let i = attachStartIndex; i < filesList.length; i++) {
          const file = filesList[i]
          if (!file) continue
          try {
            await backend.attachFileToActiveWorkbook(file, { fileName: file.name })
            attached.push(file.name || `file_${i + 1}`)
          } catch (error) {
            const msg = error && error.message ? error.message : String(error)
            failed.push({ name: file && file.name, message: msg })
            recordIssue({
              type: 'load-failed',
              where: 'handleFileLoad:attachFileToActiveWorkbook',
              message: msg,
              sourceLabel: file && file.name
            })
          }
        }
      }

      // Ensure backend active source matches workspace source after load/attach.
      try {
        if (baseSourceId && typeof backend.attachSource === 'function') {
          backend.attachSource(baseSourceId)
        }
      } catch (_) {}

      // Refresh UI
      renderSources(root)
      renderDatabases(root)

      // Success feedback
      if (textEl) {
        const baseName = (filesList[0] && filesList[0].name) ? filesList[0].name : 'file'
        const didLoadBaseWorkbook = !!baseResult
        const opened = didLoadBaseWorkbook
          ? `✓ Loaded ${baseName}`
          : `✓ Attached ${filesList.length} file(s)`
        const attachNote = didLoadBaseWorkbook && attached.length ? ` (+${attached.length} attached)` : ''
        const failNote = failed.length ? ` (${failed.length} failed)` : ''
        textEl.textContent = `${opened}${attachNote}${failNote}`
      }

      console.log(`[SQLiteNotebook] Loaded files: ${filesList.map(f => f && f.name).filter(Boolean).join(', ')}`)
      try {
        window.LogService?.logInfo?.('SQLiteNotebookSidebar', 'handleFileLoad:success', {
          filesCount: filesList.length,
          baseName: filesList[0] && filesList[0].name,
          attachedCount: attached.length,
          failedCount: failed.length,
          workspaceId,
          workspaceSourceId: baseSourceId
        })
      } catch (_) {}

      // Reset drop zone text after delay
      setTimeout(() => {
        if (textEl) {
          textEl.textContent = 'Drop file here or click to browse'
        }
      }, 3000)

    } catch (error) {
      console.error('[SQLiteNotebook] File load failed:', error)
      const msg = error && error.message ? error.message : String(error)
      window.alert(`Failed to load file: ${msg}`)
      recordIssue({
        type: 'load-failed',
        where: 'handleFileLoad',
        message: msg,
        sourceLabel: filesList[0] && filesList[0].name
      })
      try {
        window.LogService?.logError?.('SQLiteNotebookSidebar', 'handleFileLoad:failed', error, {
          name: filesList[0] && filesList[0].name,
          message: msg
        })
      } catch (_) {}

      if (textEl) {
        textEl.textContent = 'Drop file here or click to browse'
      }
    } finally {
      uiState.fileLoading = false
      if (dropZone) {
        dropZone.classList.remove('sqlite-notebook-drop-loading')
      }
    }
  }

  function normalizeIdSegment (value) {
    const raw = value == null ? '' : String(value)
    const trimmed = raw.trim()
    if (!trimmed) return 'unnamed'
    const cleaned = trimmed.replace(/[^a-zA-Z0-9_.-]+/g, '_')
    return cleaned || 'unnamed'
  }

  function normalizeColumnName (value, index) {
    const raw = value == null ? '' : String(value).trim()
    if (raw) return raw
    const safeIndex = Number.isFinite(index) ? index : 0
    return `col_${safeIndex + 1}`
  }

  function normalizeSnapshotToDatasetInput (snapshot, options) {
    const mode = options && options.mode === 'preview' ? 'preview' : 'full'
    const rowsRaw = Array.isArray(snapshot && snapshot.rows) ? snapshot.rows : []
    const sourceRowCount = typeof snapshot?.rowCount === 'number'
      ? snapshot.rowCount
      : rowsRaw.length
    const rowCount = rowsRaw.length
    let maxCols = 0
    for (let i = 0; i < rowsRaw.length; i++) {
      const row = rowsRaw[i]
      if (Array.isArray(row) && row.length > maxCols) {
        maxCols = row.length
      }
    }
    if (!maxCols && typeof snapshot?.columnCount === 'number' && snapshot.columnCount > 0) {
      maxCols = snapshot.columnCount
    }

    const enforceLimits = mode === 'full'

    if (enforceLimits && rowCount > WORKBOOK_LIMITS.fullRows) {
      return {
        error: {
          code: 'rows-limit-exceeded',
          message: `Selected range has too many rows (${rowCount} > ${WORKBOOK_LIMITS.fullRows})`
        }
      }
    }
    if (enforceLimits && maxCols > WORKBOOK_LIMITS.fullColumns) {
      return {
        error: {
          code: 'columns-limit-exceeded',
          message: `Selected range has too many columns (${maxCols} > ${WORKBOOK_LIMITS.fullColumns})`
        }
      }
    }

    let columnCount = maxCols || 1
    if (mode === 'preview' && columnCount > WORKBOOK_LIMITS.previewColumns) {
      columnCount = WORKBOOK_LIMITS.previewColumns
    }
    if (!rowCount || !maxCols) {
      const columns = []
      for (let i = 0; i < columnCount; i++) {
        columns.push(`col_${i + 1}`)
      }
      return {
        columns,
        rows: [],
        rowCount: 0,
        columnCount
      }
    }

    const sanitizeCell = (value) => {
      if (value == null) return ''
      let s = String(value)
      s = s.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
      s = s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]+/g, '')
      return s
    }

    const maxRowsToSanitize = mode === 'preview'
      ? Math.min(rowCount, WORKBOOK_LIMITS.previewRows + 1)
      : rowCount

    const sanitizedRows = []
    for (let r = 0; r < maxRowsToSanitize; r++) {
      const srcRow = Array.isArray(rowsRaw[r]) ? rowsRaw[r] : []
      const out = []
      for (let c = 0; c < columnCount; c++) {
        const val = c < srcRow.length ? srcRow[c] : ''
        out.push(sanitizeCell(val))
      }
      sanitizedRows.push(out)
    }

    const headerRow = sanitizedRows.length ? sanitizedRows[0] : []
    let nonEmpty = 0
    let nonNumeric = 0
    for (let i = 0; i < headerRow.length; i++) {
      const v = headerRow[i]
      const s = v == null ? '' : String(v).trim()
      if (!s) continue
      nonEmpty++
      if (isNaN(Number(s))) {
        nonNumeric++
      }
    }
    const treatAsHeader = nonEmpty > 0 && (nonNumeric / nonEmpty) >= 0.5

    const columns = []
    if (treatAsHeader) {
      for (let i = 0; i < columnCount; i++) {
        const raw = i < headerRow.length ? headerRow[i] : ''
        columns.push(normalizeColumnName(raw, i))
      }
    } else {
      for (let i = 0; i < columnCount; i++) {
        columns.push(`col_${i + 1}`)
      }
    }

    let dataRows = treatAsHeader ? sanitizedRows.slice(1) : sanitizedRows.slice()
    if (mode === 'preview' && dataRows.length > WORKBOOK_LIMITS.previewRows) {
      dataRows = dataRows.slice(0, WORKBOOK_LIMITS.previewRows)
    }

    const normalizedRows = dataRows

    return {
      columns,
      rows: normalizedRows,
      rowCount: mode === 'preview'
        ? normalizedRows.length
        : sourceRowCount,
      columnCount
    }
  }

  function getWorkspaceStore () {
    return window.SQLiteNotebookWorkspaceStore || null
  }

  async function debugDatasetNameState (tag, extra) {
    try {
      const backend = window.SQLiteBackend
      const meta = backend && typeof backend.getDatabaseMetadata === 'function'
        ? backend.getDatabaseMetadata()
        : { databases: [] }

      const metaApi = backend && (backend.meta || backend)
      let datasets = []
      if (metaApi && typeof metaApi.listDatasetSources === 'function') {
        try {
          const dsResult = await metaApi.listDatasetSources()
          datasets = dsResult && Array.isArray(dsResult.datasets) ? dsResult.datasets : []
        } catch (_) {}
      }

      const store = getWorkspaceStore()
      let activeWorkspace = null
      let activeWorkbookMeta = null
      if (store && typeof store.getActiveWorkspace === 'function') {
        activeWorkspace = store.getActiveWorkspace()
        if (activeWorkspace && activeWorkspace.sourceId && typeof store.getWorkbookSourceMeta === 'function') {
          activeWorkbookMeta = store.getWorkbookSourceMeta(activeWorkspace.sourceId)
        }
      }

      window.LogService?.logInfo?.('SQLiteNotebookSidebar', 'debugDatasetNameState', {
        tag,
        extra: extra || {},
        activeWorkspaceId: activeWorkspace && activeWorkspace.id,
        activeSourceId: activeWorkspace && activeWorkspace.sourceId,
        activeWorkbookMeta,
        databases: meta && meta.databases,
        datasetSources: datasets
      })
    } catch (_) {}
  }

  try {
    window.SQLiteNotebookDebugState = window.SQLiteNotebookDebugState || {}
    if (typeof window.SQLiteNotebookDebugState.debugDatasetNameState !== 'function') {
      window.SQLiteNotebookDebugState.debugDatasetNameState = debugDatasetNameState
    }
  } catch (_) {}

  function getTableNameForSourceId (sourceId) {
    if (!sourceId) return null
    // Prefer the catalog helper backed by listDatasetSources when available.
    try {
      const catalog = window.SQLiteNotebookCatalog
      if (catalog && typeof catalog.getCatalogSnapshot === 'function') {
        const snap = catalog.getCatalogSnapshot()
        const bySourceId = snap && snap.bySourceId
        const ds = bySourceId && bySourceId[sourceId]
        if (ds && ds.technicalName) {
          return ds.technicalName
        }
      }
    } catch (_) {}

    const backend = window.SQLiteBackend
    if (!backend || typeof backend.getDatabaseMetadata !== 'function') return null
    let meta = null
    try {
      meta = backend.getDatabaseMetadata() || {}
    } catch (_) {
      return null
    }
    const databases = Array.isArray(meta.databases) ? meta.databases : []
    for (let i = 0; i < databases.length; i++) {
      const db = databases[i]
      if (!db || db.name !== sourceId) continue
      const schemas = Array.isArray(db.schemas) ? db.schemas : []
      for (let j = 0; j < schemas.length; j++) {
        const schema = schemas[j]
        const tables = Array.isArray(schema && schema.tables) ? schema.tables : []
        if (tables.length && tables[0] && tables[0].name) {
          return tables[0].name
        }
      }
    }
    return null
  }

  function collectTableNamesForSourceId (sourceId) {
    const names = new Set()
    const id = typeof sourceId === 'string' ? sourceId.trim() : ''
    if (!id) return names

    const backend = window.SQLiteBackend
    if (!backend || typeof backend.getDatabaseMetadata !== 'function') return names

    let meta = null
    try {
      meta = backend.getDatabaseMetadata() || {}
    } catch (_) {
      return names
    }

    const databases = Array.isArray(meta.databases) ? meta.databases : []
    const db = databases.find((d) => d && String(d.name) === id)
    if (!db) return names

    const schemas = Array.isArray(db.schemas) ? db.schemas : []
    schemas.forEach((schema) => {
      const tables = Array.isArray(schema && schema.tables) ? schema.tables : []
      tables.forEach((table) => {
        if (!table || table.name == null) return
        const name = String(table.name)
        if (name) names.add(name)
      })
    })

    return names
  }

  function pickUniqueTableName (baseName, existingNames) {
    const name = typeof baseName === 'string' ? baseName.trim() : ''
    if (!name) return ''
    const set = existingNames instanceof Set ? existingNames : new Set()
    if (!set.has(name)) return name

    let suffix = 2
    let candidate = `${name}_${suffix}`
    while (set.has(candidate) && suffix < 1000) {
      suffix += 1
      candidate = `${name}_${suffix}`
    }
    return candidate
  }

  function setActiveNotebookSource (root, sourceId, reason) {
    const trimmed = typeof sourceId === 'string' ? sourceId.trim() : ''
    if (!trimmed) return false

    try {
      const backend = window.SQLiteBackend
      if (backend && typeof backend.attachSource === 'function') {
        backend.attachSource(trimmed)
      }
    } catch (_) {}

    try {
      const store = getWorkspaceStore()
      if (store && typeof store.getActiveWorkspace === 'function' &&
        typeof store.setWorkspaceSource === 'function') {
        const ws = store.getActiveWorkspace()
        if (ws && ws.id) {
          store.setWorkspaceSource(ws.id, trimmed)
        }
      }
    } catch (_) {}

    try {
      window.LogService?.logInfo?.('SQLiteNotebookSidebar', 'activeSource:set', {
        sourceId: trimmed,
        reason: reason || null
      })
    } catch (_) {}

    try {
      if (root) {
        renderSources(root)
        renderDatabases(root)
      }
    } catch (_) {}

    return true
  }

  async function importWorkbookActiveSheet (root, sheetName) {
    if (!isCurrentWorkbookFeatureEnabled()) {
      window.alert('Current workbook data source feature is disabled.')
      return
    }
    const api = window.CurrentDocumentAPI
    const dataService = window.R7DataService
    if (!api || typeof api.getSheetSnapshot !== 'function') {
      window.alert('CurrentDocumentAPI.getSheetSnapshot is not available in this context.')
      recordIssue({
        type: 'workbook-import-unsupported',
        where: 'importWorkbookActiveSheet',
        message: 'CurrentDocumentAPI.getSheetSnapshot not available'
      })
      return
    }
    if (!dataService || typeof dataService.createDatasetFromArray !== 'function') {
      window.alert('WASM data service is not available for workbook import.')
      recordIssue({
        type: 'workbook-import-unsupported',
        where: 'importWorkbookActiveSheet',
        message: 'R7DataService.createDatasetFromArray not available'
      })
      return
    }

    let result
    try {
      result = await api.getSheetSnapshot(sheetName)
    } catch (error) {
      const msg = error && error.message ? error.message : String(error)
      window.alert('Failed to read sheet: ' + msg)
      recordIssue({
        type: 'workbook-import-failed',
        where: 'importWorkbookActiveSheet',
        message: msg
      })
      return
    }

    if (!result || result.ok === false) {
      const msg = result && result.error && result.error.message
        ? result.error.message
        : 'Unknown sheet snapshot error'
      window.alert('Failed to read sheet: ' + msg)
      recordIssue({
        type: 'workbook-import-failed',
        where: 'importWorkbookActiveSheet',
        message: msg
      })
      return
    }

    const snapshot = result.snapshot || {}
    const normalized = normalizeSnapshotToDatasetInput(snapshot, { mode: 'preview' })
    if (normalized.error) {
      window.alert(normalized.error.message)
      recordIssue({
        type: 'workbook-import-size-limit',
        where: 'importWorkbookActiveSheet',
        message: normalized.error.message,
        sourceLabel: snapshot.sheetName || null
      })
      return
    }

    const objectName = snapshot.sheetName || 'Sheet'
    const sourceId = `doc.sheet.${normalizeIdSegment(objectName)}`
    const store = getWorkspaceStore()
    const existingMeta = store && typeof store.getWorkbookSourceMeta === 'function'
      ? store.getWorkbookSourceMeta(sourceId)
      : null
    const preferredDatasetName = existingMeta && (existingMeta.tableName || existingMeta.technicalName)
      ? String(existingMeta.tableName || existingMeta.technicalName)
      : String(objectName || '')
    let datasetName = preferredDatasetName.trim() || sourceId

    const ws = store && typeof store.getActiveWorkspace === 'function'
      ? store.getActiveWorkspace()
      : null
    const needsNewWorkbook = !!(ws && !ws.sourceId)

    try {
      if (ws && ws.sourceId) {
        applyWorkspaceSource(ws)
      }
    } catch (_) {}

    if (!existingMeta && !needsNewWorkbook) {
      try {
        const backend = window.SQLiteBackend
        const activeSourceId = backend && typeof backend.getActiveSource === 'function'
          ? backend.getActiveSource()
          : null
        const existingTables = collectTableNamesForSourceId(activeSourceId)
        const unique = pickUniqueTableName(datasetName, existingTables)
        if (unique && unique !== datasetName) {
          window.LogService?.logWarn?.('SQLiteNotebookSidebar', 'importWorkbookActiveSheet:datasetNameCollision', {
            desired: datasetName,
            unique,
            activeSourceId
          })
          datasetName = unique
        }
      } catch (_) {}
    }

    try {
      logWorkbookDatasetDebug('import-active-sheet:normalized', {
        kind: 'current-workbook',
        objectType: 'sheet',
        objectName,
        sheetName: snapshot.sheetName || null,
        address: snapshot.address || '',
        sourceId,
        datasetName,
        rowCount: typeof snapshot.rowCount === 'number' ? snapshot.rowCount : null,
        columnCount: typeof snapshot.columnCount === 'number' ? snapshot.columnCount : normalized.columnCount,
        previewRowCount: normalized.rowCount,
        previewColumnCount: normalized.columnCount,
        columns: normalized.columns,
        rows: normalized.rows
      })
    } catch (_) {}

    let resp
    try {
      const columnTypes = Array.isArray(normalized.columns)
        ? normalized.columns.map(() => 'text')
        : []
      if (typeof dataService.createTypedDatasetFromArray === 'function') {
        resp = await dataService.createTypedDatasetFromArray(
          datasetName,
          normalized.columns,
          normalized.rows,
          columnTypes,
          { maxRows: WORKBOOK_LIMITS.fullRows, fileName: datasetName }
        )
      } else {
        resp = await dataService.createDatasetFromArray(
          datasetName,
          normalized.columns,
          normalized.rows,
          { maxRows: WORKBOOK_LIMITS.fullRows, fileName: datasetName }
        )
      }
    } catch (error) {
      const msg = error && error.message ? error.message : String(error)
      window.alert('Failed to create dataset from sheet: ' + msg)
      recordIssue({
        type: 'workbook-import-failed',
        where: 'importWorkbookActiveSheet',
        message: msg,
        sourceLabel: objectName
      })
      return
    }

    if (!resp || resp.ok === false) {
      const msg = resp && resp.error && resp.error.message
        ? resp.error.message
        : 'Unknown dataset creation error'
      window.alert('Failed to create dataset from sheet: ' + msg)
      recordIssue({
        type: 'workbook-import-failed',
        where: 'importWorkbookActiveSheet',
        message: msg,
        sourceLabel: objectName
      })
      return
    }

    const source = resp.source || {}
    const backendSourceId = source.sourceId || source.name || sourceId

    try {
      if (store && typeof store.getActiveWorkspace === 'function' &&
        typeof store.setWorkspaceSource === 'function') {
        const ws = store.getActiveWorkspace()
        if (ws && ws.id && backendSourceId) {
          store.setWorkspaceSource(ws.id, backendSourceId)
        }
      }
      if (store && typeof store.setWorkbookSourceMeta === 'function') {
        store.setWorkbookSourceMeta({
          id: sourceId,
          workspaceSourceId: backendSourceId,
          label: `${objectName} (current workbook)`,
          kind: 'current-workbook',
          objectType: 'sheet',
          objectName,
          address: snapshot.address || '',
          rowCount: typeof snapshot.rowCount === 'number' ? snapshot.rowCount : normalized.rowCount,
          columnCount: typeof snapshot.columnCount === 'number' ? snapshot.columnCount : normalized.columnCount,
          previewRowCount: normalized.rowCount,
          previewColumnCount: normalized.columnCount,
          technicalName: datasetName,
          tableName: datasetName,
          loadMode: 'preview',
          importedAt: Date.now()
        })
      }
      try {
        if (dataService && typeof dataService.tagCurrentWorkbookDataset === 'function') {
          void dataService.tagCurrentWorkbookDataset(datasetName, {
            objectType: 'sheet',
            objectName,
            address: snapshot.address || '',
            sourceType: 'current-workbook'
          })
        }
      } catch (_) {}
      try {
        window.SQLiteNotebookDebugState &&
          typeof window.SQLiteNotebookDebugState.debugDatasetNameState === 'function' &&
          window.SQLiteNotebookDebugState.debugDatasetNameState('after-import-active-sheet', {
            sourceId,
            datasetName,
            workspaceSourceId: backendSourceId
          })
      } catch (_) {}
    } catch (_) {}

    try {
      window.LogService?.logInfo?.('SQLiteNotebookSidebar', 'importWorkbookActiveSheet:success', {
        sheetName: objectName,
        sourceId,
        datasetName,
        workspaceSourceId: backendSourceId,
        rowCount: normalized.rowCount,
        columnCount: normalized.columnCount
      })
    } catch (_) {}

    renderSources(root)
    renderDatabases(root)
  }

  async function importWorkbookNamedRange (root, rangeNameOverride) {
    if (!isCurrentWorkbookFeatureEnabled()) {
      window.alert('Current workbook data source feature is disabled.')
      return
    }
    const api = window.CurrentDocumentAPI
    const dataService = window.R7DataService
    if (!api || typeof api.getNamedRangeSnapshot !== 'function') {
      window.alert('CurrentDocumentAPI.getNamedRangeSnapshot is not available in this context.')
      recordIssue({
        type: 'workbook-import-unsupported',
        where: 'importWorkbookNamedRange',
        message: 'CurrentDocumentAPI.getNamedRangeSnapshot not available'
      })
      return
    }
    if (!dataService || typeof dataService.createDatasetFromArray !== 'function') {
      window.alert('WASM data service is not available for workbook import.')
      recordIssue({
        type: 'workbook-import-unsupported',
        where: 'importWorkbookNamedRange',
        message: 'R7DataService.createDatasetFromArray not available'
      })
      return
    }

    try {
      window.debug?.info?.('SQLiteNotebookSidebar', 'importWorkbookNamedRange:click', {})
      window.LogService?.logInfo?.('SQLiteNotebookSidebar', 'importWorkbookNamedRange:click', {})
    } catch (_) {}

    let rangeName = ''
    const input = root && root.querySelector
      ? root.querySelector('#sqlite-notebook-named-range-input')
      : null

    if (rangeNameOverride && typeof rangeNameOverride === 'string' && rangeNameOverride.trim()) {
      rangeName = rangeNameOverride.trim()
    } else if (input && typeof input.value === 'string' && input.value.trim()) {
      rangeName = input.value.trim()
    } else {
      try {
        rangeName = window.prompt('Named range to import (DefName as shown in OnlyOffice Name Manager)', '') || ''
      } catch (_) {
        rangeName = ''
      }
    }

    rangeName = String(rangeName).trim()
    if (!rangeName) {
      window.alert('Named range name is required to import from the current workbook.')
      recordIssue({
        type: 'workbook-import-aborted',
        where: 'importWorkbookNamedRange',
        message: 'Named range prompt cancelled or empty'
      })
      if (input && input.focus) {
        try { input.focus() } catch (_) {}
      }
      return
    }

    let result
    try {
      result = await api.getNamedRangeSnapshot(rangeName)
    } catch (error) {
      const msg = error && error.message ? error.message : String(error)
      window.alert('Failed to read named range: ' + msg)
      recordIssue({
        type: 'workbook-import-failed',
        where: 'importWorkbookNamedRange',
        message: msg,
        sourceLabel: rangeName
      })
      return
    }

    if (!result || result.ok === false) {
      const msg = result && result.error && result.error.message
        ? result.error.message
        : 'Unknown named range error'
      window.alert('Failed to read named range: ' + msg)
      recordIssue({
        type: 'workbook-import-failed',
        where: 'importWorkbookNamedRange',
        message: msg,
        sourceLabel: rangeName
      })
      return
    }

    const snapshot = result.snapshot || {}
    const normalized = normalizeSnapshotToDatasetInput(snapshot, { mode: 'preview' })
    if (normalized.error) {
      window.alert(normalized.error.message)
      recordIssue({
        type: 'workbook-import-size-limit',
        where: 'importWorkbookNamedRange',
        message: normalized.error.message,
        sourceLabel: rangeName
      })
      return
    }

    const objectName = snapshot.rangeName || rangeName
    const sourceId = `doc.range.${normalizeIdSegment(objectName)}`
    const store = getWorkspaceStore()
    const existingMeta = store && typeof store.getWorkbookSourceMeta === 'function'
      ? store.getWorkbookSourceMeta(sourceId)
      : null
    const preferredDatasetName = existingMeta && (existingMeta.tableName || existingMeta.technicalName)
      ? String(existingMeta.tableName || existingMeta.technicalName)
      : String(objectName || '')
    let datasetName = preferredDatasetName.trim() || sourceId

    const ws = store && typeof store.getActiveWorkspace === 'function'
      ? store.getActiveWorkspace()
      : null
    const needsNewWorkbook = !!(ws && !ws.sourceId)

    try {
      if (ws && ws.sourceId) {
        applyWorkspaceSource(ws)
      }
    } catch (_) {}

    if (!existingMeta && !needsNewWorkbook) {
      try {
        const backend = window.SQLiteBackend
        const activeSourceId = backend && typeof backend.getActiveSource === 'function'
          ? backend.getActiveSource()
          : null
        const existingTables = collectTableNamesForSourceId(activeSourceId)
        const unique = pickUniqueTableName(datasetName, existingTables)
        if (unique && unique !== datasetName) {
          window.LogService?.logWarn?.('SQLiteNotebookSidebar', 'importWorkbookNamedRange:datasetNameCollision', {
            desired: datasetName,
            unique,
            activeSourceId
          })
          datasetName = unique
        }
      } catch (_) {}
    }

    try {
      logWorkbookDatasetDebug('import-named-range:normalized', {
        kind: 'current-workbook',
        objectType: 'named-range',
        objectName,
        sheetName: snapshot.sheetName || null,
        rangeName: snapshot.rangeName || rangeName,
        address: snapshot.address || '',
        sourceId,
        datasetName,
        rowCount: typeof snapshot.rowCount === 'number' ? snapshot.rowCount : null,
        columnCount: typeof snapshot.columnCount === 'number' ? snapshot.columnCount : normalized.columnCount,
        previewRowCount: normalized.rowCount,
        previewColumnCount: normalized.columnCount,
        columns: normalized.columns,
        rows: normalized.rows
      })
    } catch (_) {}

    let resp
    try {
      const columnTypes = Array.isArray(normalized.columns)
        ? normalized.columns.map(() => 'text')
        : []
      if (typeof dataService.createTypedDatasetFromArray === 'function') {
        resp = await dataService.createTypedDatasetFromArray(
          datasetName,
          normalized.columns,
          normalized.rows,
          columnTypes,
          { maxRows: WORKBOOK_LIMITS.fullRows, fileName: datasetName, forceNewWorkbook: needsNewWorkbook }
        )
      } else {
        resp = await dataService.createDatasetFromArray(
          datasetName,
          normalized.columns,
          normalized.rows,
          { maxRows: WORKBOOK_LIMITS.fullRows, fileName: datasetName, forceNewWorkbook: needsNewWorkbook }
        )
      }
    } catch (error) {
      const msg = error && error.message ? error.message : String(error)
      window.alert('Failed to create dataset from named range: ' + msg)
      recordIssue({
        type: 'workbook-import-failed',
        where: 'importWorkbookNamedRange',
        message: msg,
        sourceLabel: objectName
      })
      return
    }

    if (!resp || resp.ok === false) {
      const msg = resp && resp.error && resp.error.message
        ? resp.error.message
        : 'Unknown dataset creation error'
      window.alert('Failed to create dataset from named range: ' + msg)
      recordIssue({
        type: 'workbook-import-failed',
        where: 'importWorkbookNamedRange',
        message: msg,
        sourceLabel: objectName
      })
      return
    }

    const source = resp.source || {}
    const backendSourceId = source.sourceId || source.name || sourceId

    try {
      if (store && typeof store.getActiveWorkspace === 'function' &&
        typeof store.setWorkspaceSource === 'function') {
        const ws = store.getActiveWorkspace()
        if (ws && ws.id) {
          store.setWorkspaceSource(ws.id, backendSourceId)
        }
      }
      if (store && typeof store.setWorkbookSourceMeta === 'function') {
        store.setWorkbookSourceMeta({
          id: sourceId,
          workspaceSourceId: backendSourceId,
          label: `${objectName} (current workbook)`,
          kind: 'current-workbook',
          objectType: 'named-range',
          objectName,
          address: snapshot.address || '',
          rowCount: typeof snapshot.rowCount === 'number' ? snapshot.rowCount : normalized.rowCount,
          columnCount: typeof snapshot.columnCount === 'number' ? snapshot.columnCount : normalized.columnCount,
          previewRowCount: normalized.rowCount,
          previewColumnCount: normalized.columnCount,
          technicalName: datasetName,
          tableName: datasetName,
          loadMode: 'preview',
          importedAt: Date.now()
        })
      }
      try {
        window.SQLiteNotebookDebugState &&
          typeof window.SQLiteNotebookDebugState.debugDatasetNameState === 'function' &&
          window.SQLiteNotebookDebugState.debugDatasetNameState('after-import-named-range', {
            sourceId,
            datasetName,
            workspaceSourceId: backendSourceId
          })
      } catch (_) {}
      try {
        if (dataService && typeof dataService.tagCurrentWorkbookDataset === 'function') {
          void dataService.tagCurrentWorkbookDataset(datasetName, {
            objectType: 'named-range',
            objectName,
            address: snapshot.address || '',
            sourceType: 'current-workbook'
          })
        }
      } catch (_) {}
    } catch (_) {}

    try {
      window.LogService?.logInfo?.('SQLiteNotebookSidebar', 'importWorkbookNamedRange:success', {
        rangeName: objectName,
        sourceId,
        datasetName,
        workspaceSourceId: backendSourceId,
        rowCount: normalized.rowCount,
        columnCount: normalized.columnCount
      })
    } catch (_) {}

    renderSources(root)
    renderDatabases(root)
    void renderWorkbookNamedRanges(root)
  }

  async function refreshWorkbookSource (root, sourceId) {
    if (!isCurrentWorkbookFeatureEnabled()) return
    const store = getWorkspaceStore()
    const meta = store && typeof store.getWorkbookSourceMeta === 'function'
      ? store.getWorkbookSourceMeta(sourceId)
      : null
    if (!meta || meta.kind !== 'current-workbook') {
      window.alert('Selected source is not a current workbook data source.')
      return
    }

    const api = window.CurrentDocumentAPI
    const dataService = window.R7DataService
    if (!api || (typeof api.getSheetSnapshot !== 'function' && typeof api.getNamedRangeSnapshot !== 'function')) {
      window.alert('CurrentDocumentAPI helpers are not available for refresh.')
      recordIssue({
        type: 'workbook-refresh-unsupported',
        where: 'refreshWorkbookSource',
        message: 'CurrentDocumentAPI helpers not available',
        sourceLabel: meta.label || meta.objectName
      })
      return
    }
    if (!dataService || typeof dataService.createDatasetFromArray !== 'function') {
      window.alert('WASM data service is not available for workbook refresh.')
      recordIssue({
        type: 'workbook-refresh-unsupported',
        where: 'refreshWorkbookSource',
        message: 'R7DataService.createDatasetFromArray not available',
        sourceLabel: meta.label || meta.objectName
      })
      return
    }

    let result
    try {
      if (meta.objectType === 'sheet') {
        result = await api.getSheetSnapshot(meta.objectName)
      } else if (meta.objectType === 'named-range') {
        result = await api.getNamedRangeSnapshot(meta.objectName)
      } else {
        window.alert('Unsupported workbook object type for refresh.')
        return
      }
    } catch (error) {
      const msg = error && error.message ? error.message : String(error)
      window.alert('Failed to refresh from workbook: ' + msg)
      recordIssue({
        type: 'workbook-refresh-failed',
        where: 'refreshWorkbookSource',
        message: msg,
        sourceLabel: meta.label || meta.objectName
      })
      return
    }

    if (!result || result.ok === false) {
      const msg = result && result.error && result.error.message
        ? result.error.message
        : 'Unknown workbook refresh error'
      window.alert('Failed to refresh from workbook: ' + msg)
      recordIssue({
        type: 'workbook-refresh-failed',
        where: 'refreshWorkbookSource',
        message: msg,
        sourceLabel: meta.label || meta.objectName
      })
      return
    }

    const snapshot = result.snapshot || {}
    const mode = meta.loadMode === 'full' ? 'full' : 'preview'
    const normalized = normalizeSnapshotToDatasetInput(snapshot, { mode })
    if (normalized.error) {
      window.alert(normalized.error.message)
      recordIssue({
        type: 'workbook-refresh-size-limit',
        where: 'refreshWorkbookSource',
        message: normalized.error.message,
        sourceLabel: meta.label || meta.objectName
      })
      return
    }

    const datasetName = meta && (meta.tableName || meta.technicalName)
      ? String(meta.tableName || meta.technicalName)
      : String(meta.objectName || sourceId || '')

    let resp
    try {
      try {
        const backend = window.SQLiteBackend
        const ws = store && typeof store.getActiveWorkspace === 'function'
          ? store.getActiveWorkspace()
          : null
        const preferredSourceId = meta.workspaceSourceId || (ws && ws.sourceId) || null
        if (backend && typeof backend.attachSource === 'function' && preferredSourceId) {
          backend.attachSource(preferredSourceId)
        }
        if (ws && ws.id && preferredSourceId && typeof store.setWorkspaceSource === 'function') {
          store.setWorkspaceSource(ws.id, preferredSourceId)
        }
      } catch (_) {}

      resp = await dataService.createDatasetFromArray(
        datasetName,
        normalized.columns,
        normalized.rows,
        { maxRows: WORKBOOK_LIMITS.fullRows, fileName: datasetName }
      )
    } catch (error) {
      const msg = error && error.message ? error.message : String(error)
      window.alert('Failed to refresh dataset: ' + msg)
      recordIssue({
        type: 'workbook-refresh-failed',
        where: 'refreshWorkbookSource',
        message: msg,
        sourceLabel: meta.label || meta.objectName
      })
      return
    }

    if (!resp || resp.ok === false) {
      const msg = resp && resp.error && resp.error.message
        ? resp.error.message
        : 'Unknown dataset refresh error'
      window.alert('Failed to refresh dataset: ' + msg)
      recordIssue({
        type: 'workbook-refresh-failed',
        where: 'refreshWorkbookSource',
        message: msg,
        sourceLabel: meta.label || meta.objectName
      })
      return
    }

    try {
      if (store && typeof store.setWorkbookSourceMeta === 'function') {
        const backendSourceId = resp && resp.source && (resp.source.sourceId || resp.source.name)
          ? (resp.source.sourceId || resp.source.name)
          : meta.workspaceSourceId || null
        try {
          if (backendSourceId && typeof store.getActiveWorkspace === 'function' &&
            typeof store.setWorkspaceSource === 'function') {
            const ws = store.getActiveWorkspace()
            if (ws && ws.id) {
              store.setWorkspaceSource(ws.id, backendSourceId)
            }
          }
        } catch (_) {}
        const next = Object.assign({}, meta, {
          workspaceSourceId: backendSourceId || meta.workspaceSourceId || null,
          technicalName: datasetName,
          tableName: datasetName,
          importedAt: Date.now()
        })
        if (mode === 'full') {
          next.rowCount = normalized.rowCount
          next.columnCount = normalized.columnCount
          next.loadMode = 'full'
        } else {
          next.previewRowCount = normalized.rowCount
          next.previewColumnCount = normalized.columnCount
          if (typeof snapshot.rowCount === 'number') {
            next.rowCount = snapshot.rowCount
          }
          if (typeof snapshot.columnCount === 'number') {
            next.columnCount = snapshot.columnCount
          }
          next.loadMode = 'preview'
        }
        store.setWorkbookSourceMeta(next)
      }
      try {
        if (dataService && typeof dataService.tagCurrentWorkbookDataset === 'function') {
          void dataService.tagCurrentWorkbookDataset(datasetName, {
            objectType: meta.objectType,
            objectName: meta.objectName,
            address: snapshot.address || meta.address || '',
            sourceType: 'current-workbook'
          })
        }
      } catch (_) {}
    } catch (_) {}

    try {
      window.LogService?.logInfo?.('SQLiteNotebookSidebar', 'refreshWorkbookSource:success', {
        sourceId,
        datasetName,
        objectType: meta.objectType,
        objectName: meta.objectName,
        rowCount: normalized.rowCount,
        columnCount: normalized.columnCount
      })
    } catch (_) {}

    renderSources(root)
    renderDatabases(root)
  }

  async function fullLoadWorkbookSource (root, sourceId) {
    const effectiveRoot = root || document.querySelector('.sqlite-notebook-sidebar-root')
    if (!isCurrentWorkbookFeatureEnabled()) return false
    const store = getWorkspaceStore()
    const meta = store && typeof store.getWorkbookSourceMeta === 'function'
      ? store.getWorkbookSourceMeta(sourceId)
      : null
    if (!meta || meta.kind !== 'current-workbook') {
      window.alert('Selected source is not a current workbook data source.')
      return false
    }

    const api = window.CurrentDocumentAPI
    const dataService = window.R7DataService
    if (!api || (typeof api.getSheetSnapshot !== 'function' && typeof api.getNamedRangeSnapshot !== 'function')) {
      window.alert('CurrentDocumentAPI helpers are not available for full load.')
      recordIssue({
        type: 'workbook-fullload-unsupported',
        where: 'fullLoadWorkbookSource',
        message: 'CurrentDocumentAPI helpers not available',
        sourceLabel: meta.label || meta.objectName
      })
      return false
    }
    if (!dataService || typeof dataService.createDatasetFromArray !== 'function') {
      window.alert('WASM data service is not available for full load.')
      recordIssue({
        type: 'workbook-fullload-unsupported',
        where: 'fullLoadWorkbookSource',
        message: 'R7DataService.createDatasetFromArray not available',
        sourceLabel: meta.label || meta.objectName
      })
      return false
    }

    let result
    try {
      if (meta.objectType === 'sheet') {
        result = await api.getSheetSnapshot(meta.objectName)
      } else if (meta.objectType === 'named-range') {
        result = await api.getNamedRangeSnapshot(meta.objectName)
      } else {
        window.alert('Unsupported workbook object type for full load.')
        return
      }
    } catch (error) {
      const msg = error && error.message ? error.message : String(error)
      window.alert('Failed to load full data from workbook: ' + msg)
      recordIssue({
        type: 'workbook-fullload-failed',
        where: 'fullLoadWorkbookSource',
        message: msg,
        sourceLabel: meta.label || meta.objectName
      })
      return false
    }

    if (!result || result.ok === false) {
      const msg = result && result.error && result.error.message
        ? result.error.message
        : 'Unknown workbook full-load error'
      window.alert('Failed to load full data from workbook: ' + msg)
      recordIssue({
        type: 'workbook-fullload-failed',
        where: 'fullLoadWorkbookSource',
        message: msg,
        sourceLabel: meta.label || meta.objectName
      })
      return false
    }

    const snapshot = result.snapshot || {}
    const normalized = normalizeSnapshotToDatasetInput(snapshot, { mode: 'full' })
    if (normalized.error) {
      window.alert(normalized.error.message)
      recordIssue({
        type: 'workbook-fullload-size-limit',
        where: 'fullLoadWorkbookSource',
        message: normalized.error.message,
        sourceLabel: meta.label || meta.objectName
      })
      return false
    }

    const datasetName = meta && (meta.tableName || meta.technicalName)
      ? String(meta.tableName || meta.technicalName)
      : String(meta.objectName || sourceId || '')

    let resp
    try {
      try {
        const backend = window.SQLiteBackend
        const ws = store && typeof store.getActiveWorkspace === 'function'
          ? store.getActiveWorkspace()
          : null
        const preferredSourceId = meta.workspaceSourceId || (ws && ws.sourceId) || null
        if (backend && typeof backend.attachSource === 'function' && preferredSourceId) {
          backend.attachSource(preferredSourceId)
        }
        if (ws && ws.id && preferredSourceId && typeof store.setWorkspaceSource === 'function') {
          store.setWorkspaceSource(ws.id, preferredSourceId)
        }
      } catch (_) {}

      resp = await dataService.createDatasetFromArray(
        datasetName,
        normalized.columns,
        normalized.rows,
        { maxRows: WORKBOOK_LIMITS.fullRows, fileName: datasetName }
      )
    } catch (error) {
      const msg = error && error.message ? error.message : String(error)
      window.alert('Failed to create full dataset: ' + msg)
      recordIssue({
        type: 'workbook-fullload-failed',
        where: 'fullLoadWorkbookSource',
        message: msg,
        sourceLabel: meta.label || meta.objectName
      })
      return false
    }

    if (!resp || resp.ok === false) {
      const msg = resp && resp.error && resp.error.message
        ? resp.error.message
        : 'Unknown dataset full-load error'
      window.alert('Failed to create full dataset: ' + msg)
      recordIssue({
        type: 'workbook-fullload-failed',
        where: 'fullLoadWorkbookSource',
        message: msg,
        sourceLabel: meta.label || meta.objectName
      })
      return false
    }

    try {
      if (store && typeof store.setWorkbookSourceMeta === 'function') {
        const backendSourceId = resp && resp.source && (resp.source.sourceId || resp.source.name)
          ? (resp.source.sourceId || resp.source.name)
          : meta.workspaceSourceId || null
        try {
          if (backendSourceId && typeof store.getActiveWorkspace === 'function' &&
            typeof store.setWorkspaceSource === 'function') {
            const ws = store.getActiveWorkspace()
            if (ws && ws.id) {
              store.setWorkspaceSource(ws.id, backendSourceId)
            }
          }
        } catch (_) {}
        const next = Object.assign({}, meta, {
          workspaceSourceId: backendSourceId || meta.workspaceSourceId || null,
          technicalName: datasetName,
          tableName: datasetName,
          rowCount: normalized.rowCount,
          columnCount: normalized.columnCount,
          loadMode: 'full',
          importedAt: Date.now()
        })
        store.setWorkbookSourceMeta(next)
      }
      try {
        if (dataService && typeof dataService.tagCurrentWorkbookDataset === 'function') {
          void dataService.tagCurrentWorkbookDataset(datasetName, {
            objectType: meta.objectType,
            objectName: meta.objectName,
            address: snapshot.address || meta.address || '',
            sourceType: 'current-workbook'
          })
        }
      } catch (_) {}
      try {
        window.SQLiteNotebookDebugState &&
          typeof window.SQLiteNotebookDebugState.debugDatasetNameState === 'function' &&
          window.SQLiteNotebookDebugState.debugDatasetNameState('after-full-load-workbook-source', {
            sourceId,
            datasetName
          })
      } catch (_) {}
    } catch (_) {}

    try {
      window.LogService?.logInfo?.('SQLiteNotebookSidebar', 'fullLoadWorkbookSource:success', {
        sourceId,
        datasetName,
        objectType: meta.objectType,
        objectName: meta.objectName,
        rowCount: normalized.rowCount,
        columnCount: normalized.columnCount
      })
    } catch (_) {}

    if (effectiveRoot) {
      renderSources(effectiveRoot)
      renderDatabases(effectiveRoot)
    }
    return true
  }

  function syncWorkspaceCells () {
    try {
      const host = window.SQLiteNotebookNotebookHost
      const store = getWorkspaceStore()
      if (host && store && typeof host.getCells === 'function' && typeof store.saveCellsForActive === 'function') {
        const cells = host.getCells()
        store.saveCellsForActive(cells)
      }
    } catch (_) {}
  }

  function insertTableNameIntoSql (tableName) {
    if (!tableName) return
    const safeName = String(tableName).replace(/"/g, '""')
    const snippet = `"${safeName}"`
    const cmApi = window.CodeMirrorEditor
    const activeKey = typeof window.__SQLiteNotebookActiveEditorKey === 'string'
      ? window.__SQLiteNotebookActiveEditorKey
      : null

    if (cmApi && typeof cmApi.getEditor === 'function' && activeKey) {
      try {
        const editor = cmApi.getEditor(activeKey)
        if (editor && typeof editor.replaceSelection === 'function') {
          editor.replaceSelection(snippet, 'around')
          editor.focus && editor.focus()
          // Let right-pane debounce and persist via codemirror-change handler
          return
        }
      } catch (_) {}
    }

    // Fallback: insert into the first or focused textarea
    let target = document.activeElement
    if (!target || !target.classList || !target.classList.contains('sqlite-notebook-sql')) {
      target = document.querySelector('.sqlite-notebook-sql')
    }
    if (!target || typeof target.value !== 'string') return
    const textarea = target
    try {
      const start = typeof textarea.selectionStart === 'number' ? textarea.selectionStart : textarea.value.length
      const end = typeof textarea.selectionEnd === 'number' ? textarea.selectionEnd : textarea.value.length
      const before = textarea.value.slice(0, start)
      const after = textarea.value.slice(end)
      textarea.value = before + snippet + after
      const caret = before.length + snippet.length
      if (typeof textarea.setSelectionRange === 'function') {
        textarea.setSelectionRange(caret, caret)
      }
      syncWorkspaceCells()
    } catch (_) {}
  }

  function applyWorkspaceSource (workspace) {
    if (!workspace || !workspace.id) return
    const backend = window.SQLiteBackend
    if (!backend || typeof backend.attachSource !== 'function') return
    const sourceId = workspace.sourceId
    if (!sourceId) return
    try {
      backend.attachSource(sourceId)
    } catch (_) {}
  }

  function renderWorkspaceList (root) {
    const list = root.querySelector('.sqlite-notebook-workspace-list')
    const store = getWorkspaceStore()
    if (!list) return
    list.textContent = ''

    if (!store) {
      const empty = document.createElement('div')
      empty.className = 'sqlite-notebook-empty'
      empty.textContent = 'Workspaces unavailable'
      list.appendChild(empty)
      return
    }

    const snapshot = store.getState()
    let workspaces = Array.isArray(snapshot.workspaces) ? snapshot.workspaces.slice() : []
    if (!workspaces.length) {
      const created = store.createWorkspace('Workspace')
      workspaces = [created]
    }

    workspaces.forEach((ws) => {
      const row = document.createElement('div')
      row.className = 'sqlite-notebook-workspace-item'
      if (ws.id === snapshot.activeWorkspaceId) {
        row.classList.add('sqlite-notebook-workspace-active')
      }

      const nameWrap = document.createElement('div')
      nameWrap.className = 'sqlite-notebook-workspace-name'
      if (uiState.renamingId === ws.id) {
        const input = document.createElement('input')
        input.type = 'text'
        input.className = 'sqlite-notebook-workspace-rename-input'
        input.value = ws.name || 'Workspace'

        const commit = () => {
          const nextName = String(input.value || '').trim()
          uiState.renamingId = null
          if (!nextName) {
            renderWorkspaceList(root)
            return
          }
          try {
            if (isNotebookDebugEnabled()) {
              window.debug?.info?.('SQLiteNotebookSidebar', 'renameWorkspace:inlineCommit', { id: ws.id, prevName: ws.name, nextName })
            }
            window.LogService?.logInfo?.('SQLiteNotebookSidebar', 'renameWorkspace:inlineCommit', { id: ws.id, prevName: ws.name, nextName })
          } catch (_) {}
          try {
            store.renameWorkspace(ws.id, nextName)
          } catch (_) {}
          renderWorkspaceList(root)
          try { window.tabBar?.render?.() } catch (_) {}
        }

        input.addEventListener('keydown', (event) => {
          if (event.key === 'Enter') {
            event.preventDefault()
            commit()
          } else if (event.key === 'Escape') {
            event.preventDefault()
            uiState.renamingId = null
            renderWorkspaceList(root)
          }
        })
        input.addEventListener('blur', () => {
          if (uiState.renamingId === ws.id) commit()
        })

        nameWrap.appendChild(input)
        setTimeout(() => {
          try {
            input.focus()
            input.select()
          } catch (_) {}
        }, 0)
      } else {
        const nameBtn = document.createElement('button')
        nameBtn.type = 'button'
        nameBtn.className = 'sqlite-notebook-workspace-chip'
        nameBtn.textContent = ws.name || 'Workspace'
          nameBtn.addEventListener('click', () => {
          syncWorkspaceCells()
          try {
            if (window.tabBar && typeof window.tabBar.openObject === 'function') {
          try {
            if (isNotebookDebugEnabled()) {
              window.debug?.info?.('SQLiteNotebookSidebar', 'workspaceChipClick:openTab', { workspaceId: ws.id })
            }
            window.LogService?.logInfo?.('SQLiteNotebookSidebar', 'workspaceChipClick:openTab', { workspaceId: ws.id })
              } catch (_) {}
              window.tabBar.openObject({
                type: 'sqlite-notebook',
                workspaceId: ws.id,
                guid: ws.id,
                index: workspaces.indexOf(ws)
              })
            } else {
              store.setActiveWorkspace(ws.id)
              window.SQLiteNotebookNotebookHost?.reloadFromActiveWorkspace?.()
            }
          } catch (_) {}
          applyWorkspaceSource(ws)
          renderWorkspaceList(root)
        })
        nameWrap.appendChild(nameBtn)
      }

      const actions = document.createElement('div')
      actions.className = 'sqlite-notebook-workspace-actions-inline'

      const renameBtn = document.createElement('button')
      renameBtn.type = 'button'
      renameBtn.className = 'sqlite-notebook-workspace-icon-btn'
      renameBtn.title = 'Rename workspace'
      renameBtn.textContent = '✏'
      renameBtn.addEventListener('click', (event) => {
        event.stopPropagation()
        uiState.renamingId = ws.id
        uiState.pendingDeleteId = null
        try {
          if (isNotebookDebugEnabled()) {
            window.debug?.info?.('SQLiteNotebookSidebar', 'renameWorkspace:click', { id: ws.id })
          }
          window.LogService?.logInfo?.('SQLiteNotebookSidebar', 'renameWorkspace:click', { id: ws.id })
        } catch (_) {}
        renderWorkspaceList(root)
      })

      const duplicateBtn = document.createElement('button')
      duplicateBtn.type = 'button'
      duplicateBtn.className = 'sqlite-notebook-workspace-icon-btn'
      duplicateBtn.title = 'Duplicate workspace'
      duplicateBtn.textContent = '⧉'
      duplicateBtn.addEventListener('click', (event) => {
        event.stopPropagation()
        syncWorkspaceCells()
        try {
          if (isNotebookDebugEnabled()) {
            window.debug?.info?.('SQLiteNotebookSidebar', 'duplicateWorkspace:click', { id: ws.id })
          }
          window.LogService?.logInfo?.('SQLiteNotebookSidebar', 'duplicateWorkspace:click', { id: ws.id })
        } catch (_) {}
        try {
          store.duplicateWorkspace(ws.id)
        } catch (_) {}
        renderWorkspaceList(root)
        try {
          window.SQLiteNotebookNotebookHost?.reloadFromActiveWorkspace?.()
        } catch (_) {}
        try { window.tabBar?.render?.() } catch (_) {}
      })

      const deleteBtn = document.createElement('button')
      deleteBtn.type = 'button'
      deleteBtn.className = 'sqlite-notebook-workspace-icon-btn'
      deleteBtn.title = uiState.pendingDeleteId === ws.id
        ? 'Click to confirm delete'
        : 'Delete workspace'
      deleteBtn.textContent = uiState.pendingDeleteId === ws.id ? 'Confirm' : '🗑'
      deleteBtn.addEventListener('click', (event) => {
        event.stopPropagation()
        if (uiState.pendingDeleteId === ws.id) {
          uiState.pendingDeleteId = null
          try {
            if (isNotebookDebugEnabled()) {
              window.debug?.info?.('SQLiteNotebookSidebar', 'deleteWorkspace:confirm', { id: ws.id })
            }
            window.LogService?.logInfo?.('SQLiteNotebookSidebar', 'deleteWorkspace:confirm', { id: ws.id })
          } catch (_) {}
          try {
            store.deleteWorkspace(ws.id)
          } catch (_) {}
          renderWorkspaceList(root)
          try {
            window.SQLiteNotebookNotebookHost?.reloadFromActiveWorkspace?.()
          } catch (_) {}
          try { window.tabBar?.render?.() } catch (_) {}
        } else {
          uiState.pendingDeleteId = ws.id
          uiState.renamingId = null
          try {
            if (isNotebookDebugEnabled()) {
              window.debug?.info?.('SQLiteNotebookSidebar', 'deleteWorkspace:click', { id: ws.id })
            }
            window.LogService?.logInfo?.('SQLiteNotebookSidebar', 'deleteWorkspace:click', { id: ws.id })
          } catch (_) {}
          renderWorkspaceList(root)
        }
      })

      actions.appendChild(renameBtn)
      actions.appendChild(duplicateBtn)
      actions.appendChild(deleteBtn)

      row.appendChild(nameWrap)
      row.appendChild(actions)
      list.appendChild(row)
    })
  }

  function attachWorkspaceActions (root) {
    const store = getWorkspaceStore()
    if (!store) return
    if (root.dataset.sqliteNotebookWorkspaceHandlers === 'true') return
    root.dataset.sqliteNotebookWorkspaceHandlers = 'true'

    const addBtn = root.querySelector('#sqlite-notebook-workspace-add-btn')
    const exportBtn = root.querySelector('#sqlite-notebook-workspace-export-btn')
    const importBtn = root.querySelector('#sqlite-notebook-workspace-import-btn')
    const importInput = root.querySelector('#sqlite-notebook-workspace-import-input')

    if (addBtn) {
      addBtn.addEventListener('click', () => {
        syncWorkspaceCells()
        try {
          store.createWorkspace('Workspace')
        } catch (_) {}
        renderWorkspaceList(root)
        try {
          window.SQLiteNotebookNotebookHost?.reloadFromActiveWorkspace?.()
        } catch (_) {}
        try { window.tabBar?.render?.() } catch (_) {}
      })
    }

    if (exportBtn) {
      exportBtn.addEventListener('click', () => {
        try {
          syncWorkspaceCells()
          const payload = store.buildExportPayload()
          const json = JSON.stringify(payload, null, 2)
          const blob = new Blob([json], { type: 'application/json' })
          const url = URL.createObjectURL(blob)
          const a = document.createElement('a')
          a.href = url
          a.download = 'sqlite-notebook-workspaces.json'
          document.body.appendChild(a)
          a.click()
          setTimeout(() => {
            try {
              document.body.removeChild(a)
              URL.revokeObjectURL(url)
            } catch (_) {}
          }, 0)
        } catch (error) {
          window.alert('Unable to export workspaces in this environment')
          try {
            // eslint-disable-next-line no-console
            console.log('[SQLiteNotebook] Workspace export payload', store.buildExportPayload())
          } catch (_) {}
        }
      })
    }

    if (importBtn && importInput) {
      importBtn.addEventListener('click', () => {
        try { importInput.value = '' } catch (_) {}
        importInput.click()
      })

      importInput.addEventListener('change', (event) => {
        const file = event.target && event.target.files && event.target.files[0]
        if (!file) return
        const reader = new FileReader()
        reader.onload = function () {
          try {
            const text = String(reader.result || '')
            const payload = JSON.parse(text)
            const ok = store.importFromPayload(payload)
            if (!ok) {
              window.alert('Selected file does not look like a SQLite Notebook workspace export.')
              return
            }
            renderWorkspaceList(root)
            try {
              window.SQLiteNotebookNotebookHost?.reloadFromActiveWorkspace?.()
            } catch (_) {}
            try { window.tabBar?.render?.() } catch (_) {}
          } catch (error) {
            window.alert('Failed to import workspaces')
            // eslint-disable-next-line no-console
            console.error('[SQLiteNotebook] Workspace import failed', error)
          }
        }
        reader.readAsText(file)
      })
    }
  }

  function renderSources (root) {
    const container = root.querySelector('.sqlite-notebook-sources')
    if (!container) return
    const backend = window.SQLiteBackend
    const store = getWorkspaceStore()
    const sources = backend && typeof backend.listSources === 'function'
      ? backend.listSources()
      : []

    container.textContent = ''
    const frag = document.createDocumentFragment()
    if (!sources.length) {
      const empty = document.createElement('div')
      empty.className = 'sqlite-notebook-empty'
      empty.textContent = 'No sources configured'
      frag.appendChild(empty)
      container.appendChild(frag)
      return
    }

    sources.forEach((src) => {
      const row = document.createElement('div')
      row.className = 'sqlite-notebook-source-row'

      const meta = store && typeof store.getWorkbookSourceMeta === 'function'
        ? store.getWorkbookSourceMeta(src.name)
        : null

      const name = document.createElement('div')
      name.className = 'sqlite-notebook-source-name'
      name.textContent = meta && meta.label ? meta.label : (src.label || src.name)

       const metaLine = document.createElement('div')
       metaLine.className = 'sqlite-notebook-source-meta'
       if (meta && meta.kind === 'current-workbook') {
         let kindLabel = 'Sheet'
         if (meta.objectType === 'named-range') kindLabel = 'Named range'
         else if (meta.objectType === 'table') kindLabel = 'Table'
         const sizeLabel = Number.isFinite(meta.rowCount) && Number.isFinite(meta.columnCount)
           ? `${meta.rowCount.toLocaleString()} × ${meta.columnCount}`
           : ''
         const tableLabel = meta.tableName ? `table "${meta.tableName}"` : ''
         const parts = [kindLabel, meta.objectName || '', sizeLabel, tableLabel].filter(Boolean)
         metaLine.textContent = parts.join(' • ')
         if (meta.importedAt) {
           const when = new Date(meta.importedAt)
           name.title = `Imported from current workbook at ${when.toLocaleString()}`
         }
       }

      const actions = document.createElement('div')
      actions.className = 'sqlite-notebook-source-actions'

      const toggleBtn = document.createElement('button')
      toggleBtn.type = 'button'
      toggleBtn.className = 'sqlite-notebook-source-toggle'
      toggleBtn.textContent = src.attached ? 'Detach' : 'Attach'
      toggleBtn.addEventListener('click', () => {
        try {
          if (src.attached) {
            window.SQLiteBackend?.detachSource?.(src.name)
          } else {
            window.SQLiteBackend?.attachSource?.(src.name)
          }
        } catch (_) {}
        renderSources(root)
        renderDatabases(root)
      })

      actions.appendChild(toggleBtn)

      if (meta && meta.kind === 'current-workbook' && isCurrentWorkbookFeatureEnabled()) {
        const refreshBtn = document.createElement('button')
        refreshBtn.type = 'button'
        refreshBtn.className = 'sqlite-notebook-btn-secondary sqlite-notebook-source-refresh'
        refreshBtn.textContent = 'Refresh'
        refreshBtn.title = 'Refresh from current workbook'
        refreshBtn.addEventListener('click', () => {
          refreshWorkbookSource(root, src.name)
        })
        actions.appendChild(refreshBtn)
      }

      const canAttachAdditionalFiles = window.SQLiteBackend &&
        typeof window.SQLiteBackend.attachFileToActiveWorkbook === 'function' &&
        (!meta || meta.kind !== 'current-workbook')

      if (canAttachAdditionalFiles) {
        const attachBtn = document.createElement('button')
        attachBtn.type = 'button'
        attachBtn.className = 'sqlite-notebook-btn-secondary sqlite-notebook-source-attach'
        attachBtn.textContent = 'Attach file'

        const attachInput = document.createElement('input')
        attachInput.type = 'file'
        attachInput.multiple = true
        attachInput.style.display = 'none'

        attachBtn.addEventListener('click', (event) => {
          event.preventDefault()
          event.stopPropagation()
          try { attachInput.value = '' } catch (_) {}
          attachInput.click()
        })

        attachInput.addEventListener('change', async () => {
          const backend = window.SQLiteBackend
          const files = attachInput.files
          if (!backend || !files || !files.length) return

          try {
            backend.attachSource && backend.attachSource(src.name)
          } catch (_) {}

          for (let i = 0; i < files.length; i++) {
            const f = files[i]
            if (!f) continue
            try {
              await backend.attachFileToActiveWorkbook(f, { fileName: f.name })
            } catch (error) {
              const msg = error && error.message ? error.message : String(error)
              try {
                window.__SQLiteNotebookRecordIssue?.({
                  type: 'attach-file-failed',
                  where: 'renderSources.attachInput',
                  message: msg,
                  sourceLabel: f && f.name
                })
              } catch (_) {}
            }
          }

          renderSources(root)
          renderDatabases(root)
        })

        actions.appendChild(attachBtn)
        row.appendChild(attachInput)
      }

      row.appendChild(name)
      if (metaLine.textContent) {
        row.appendChild(metaLine)
      }
      row.appendChild(actions)
      frag.appendChild(row)

      row.addEventListener('contextmenu', (event) => {
        try {
          const target = event.target
          if (target && target.closest && target.closest('input, textarea, [contenteditable="true"]')) return
        } catch (_) {}

        const items = []
        const isWorkbookSource = meta && meta.kind === 'current-workbook' && isCurrentWorkbookFeatureEnabled()

        items.push({
          key: src.attached ? 'detach-source' : 'attach-source',
          label: src.attached ? 'Detach source' : 'Attach source'
        })

        if (isWorkbookSource) {
          items.push({ key: 'refresh-workbook', label: 'Refresh from workbook' })
          items.push({ key: 'full-load', label: 'Full load' })
        }

        if (canAttachAdditionalFiles) {
          items.push({ key: 'attach-file', label: 'Attach file…' })
        }

        if (!items.length) return

        event.preventDefault()
        event.stopPropagation()
        removeExplorerContextMenus()

        try {
          window.LogService?.logInfo?.('SQLiteNotebookSidebar', 'contextmenu:source-row', {
            sourceId: src && src.name,
            kind: meta && meta.kind ? meta.kind : null,
            items: items.map(i => i.key)
          })
        } catch (_) {}

        const menu = document.createElement('div')
        menu.className = 'explorer-context-menu'
        menu.style.left = `${event.clientX}px`
        menu.style.top = `${event.clientY}px`
        menu.innerHTML = items.map(i => `<div class="menu-item" data-action="${i.key}">${i.label}</div>`).join('')

        menu.addEventListener('click', (e) => {
          const action = e.target && e.target.getAttribute && e.target.getAttribute('data-action')
          if (!action) return

          if (action === 'attach-source') {
            try { window.SQLiteBackend?.attachSource?.(src.name) } catch (_) {}
            renderSources(root)
            renderDatabases(root)
          } else if (action === 'detach-source') {
            try { window.SQLiteBackend?.detachSource?.(src.name) } catch (_) {}
            renderSources(root)
            renderDatabases(root)
          } else if (action === 'refresh-workbook') {
            refreshWorkbookSource(root, src.name)
          } else if (action === 'full-load') {
            fullLoadWorkbookSource(root, src.name)
          } else if (action === 'attach-file') {
            const input = row.querySelector('input[type="file"]')
            if (input) {
              try { input.value = '' } catch (_) {}
              input.click()
            }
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
      })
    })

    container.appendChild(frag)
  }

  async function renderWorkbookSheets (root) {
    try {
      window.LogService?.logInfo?.('SQLiteNotebookSidebar', 'renderWorkbookSheets:entry', {
        hasRoot: !!root,
        featureEnabled: isCurrentWorkbookFeatureEnabled(),
        activeSectionId: uiState.accordionActiveSectionId
      })
    } catch (_) {}
    const enabled = isCurrentWorkbookFeatureEnabled()
    let group = root.querySelector('.sqlite-notebook-sheets-group')
    if (!enabled) {
      if (group) {
        group.style.display = 'none'
      }
      return
    }

    if (!group) {
      group = document.createElement('div')
      group.className = 'sqlite-notebook-sheets-group'
      group.innerHTML = `
        <div class="sqlite-notebook-sheets-header">
          <span>Sheets</span>
          <button type="button" class="sqlite-notebook-sheets-refresh" title="Refresh workbook sheets">↻</button>
        </div>
        <div class="sqlite-notebook-sheets-list"></div>
      `
      const workbookActions = root.querySelector('.sqlite-notebook-workbook-actions')
      const sourcesContainer = root.querySelector('.sqlite-notebook-sources')
      const anchor = workbookActions || sourcesContainer
      if (anchor && anchor.parentNode) {
        const parent = anchor.parentNode
        if (anchor.nextSibling) {
          parent.insertBefore(group, anchor.nextSibling)
        } else {
          parent.appendChild(group)
        }
      } else {
        root.appendChild(group)
      }

      const header = group.querySelector('.sqlite-notebook-sheets-header')
      const list = group.querySelector('.sqlite-notebook-sheets-list')
      const refreshBtn = group.querySelector('.sqlite-notebook-sheets-refresh')
      if (header && list) {
        header.classList.remove('collapsed')
        list.classList.remove('collapsed')
      }
      if (refreshBtn && !refreshBtn._sqliteNotebookSheetsRefreshBound) {
        refreshBtn._sqliteNotebookSheetsRefreshBound = true
        refreshBtn.addEventListener('click', (event) => {
          event.preventDefault()
          event.stopPropagation()
          uiState.sheetNamesStatus = 'idle'
          uiState.sheetNamesCache = null
          void renderWorkbookSheets(root)
        })
      }
    } else {
      group.style.display = ''
    }

    const listEl = group.querySelector('.sqlite-notebook-sheets-list')
    if (!listEl) return

    listEl.textContent = ''

    const api = window.CurrentDocumentAPI
    if (!api || typeof api.listSheets !== 'function') {
      try {
        window.debug?.warn?.('SQLiteNotebookSidebar', 'renderWorkbookSheets:noSnapshotApi', {
          hasApi: !!api,
          hasListSheets: api && typeof api.listSheets === 'function'
        })
        window.LogService?.logWarn?.('SQLiteNotebookSidebar', 'renderWorkbookSheets:noListSheetsApi', {
          hasApi: !!api
        })
      } catch (_) {}
      const empty = document.createElement('div')
      empty.className = 'sqlite-notebook-empty'
      empty.textContent = 'Workbook sheets unavailable'
      listEl.appendChild(empty)
      return
    }

    // Use cached sheet names when available to avoid repeated host calls.
    if (uiState.sheetNamesStatus === 'ok' && Array.isArray(uiState.sheetNamesCache)) {
      window.LogService?.logInfo?.('SQLiteNotebookSidebar', 'renderWorkbookSheets:useCache', {
        sheetCount: uiState.sheetNamesCache.length
      })
      renderSheetsFromNames(root, listEl, uiState.sheetNamesCache)
      return
    }

    // If a preload is already in progress (status === "loading"), just
    // show the placeholder and allow the original host call to
    // complete instead of starting a second listSheets() request.
    const loading = document.createElement('div')
    loading.className = 'sqlite-notebook-empty'
    loading.textContent = 'Loading sheets…'
    listEl.appendChild(loading)

    if (uiState.sheetNamesStatus === 'loading') {
      try {
        window.LogService?.logInfo?.('SQLiteNotebookSidebar', 'renderWorkbookSheets:reuse-loading', {
          requestId: uiState.sheetNamesRequestId || null
        })
      } catch (_) {}
      return
    }

    uiState.sheetNamesStatus = 'loading'

    // Track request id so we can detect stale results and implement a
    // single automatic retry when the host call appears to stall.
    const requestId = (uiState.sheetNamesRequestId || 0) + 1
    uiState.sheetNamesRequestId = requestId

    // Fallback: if the host call has not completed within a reasonable
    // window, automatically reset the status and trigger a retry as if
    // the user had pressed the "Refresh workbook sheets" button. This
    // mirrors the observed behaviour where the first call occasionally
    // stalls but a manual refresh succeeds.
    setTimeout(() => {
      try {
        if (uiState.sheetNamesRequestId !== requestId) return
        if (uiState.sheetNamesStatus !== 'loading') return
        window.LogService?.logWarn?.('SQLiteNotebookSidebar', 'renderWorkbookSheets:listSheets:timeout-retry', {
          requestId
        })
        uiState.sheetNamesStatus = 'idle'
        uiState.sheetNamesCache = null
        void renderWorkbookSheets(root)
      } catch (_) {}
    }, 8000)

    let listResult
    try {
      window.LogService?.logInfo?.('SQLiteNotebookSidebar', 'renderWorkbookSheets:listSheets:start', {})
      listResult = await api.listSheets()
    } catch (error) {
      const msg = error && error.message ? error.message : String(error)
      uiState.sheetNamesStatus = 'error'
      try {
        window.LogService?.logError?.('SQLiteNotebookSidebar', 'renderWorkbookSheets:listSheets:exception', error, {
          message: msg
        })
      } catch (_) {}
      listEl.textContent = ''
      const empty = document.createElement('div')
      empty.className = 'sqlite-notebook-empty'
      empty.textContent = 'Failed to read workbook sheets: ' + msg
      listEl.appendChild(empty)
      return
    }

    if (!listResult || listResult.ok === false) {
      const msg = listResult && listResult.error && listResult.error.message
        ? listResult.error.message
        : 'Unknown workbook sheets error'
      uiState.sheetNamesStatus = 'error'
      try {
        window.LogService?.logError?.('SQLiteNotebookSidebar', 'renderWorkbookSheets:listSheets:failed', {
          message: msg
        })
      } catch (_) {}
      listEl.textContent = ''
      const empty = document.createElement('div')
      empty.className = 'sqlite-notebook-empty'
      empty.textContent = 'Failed to read workbook sheets: ' + msg
      listEl.appendChild(empty)
      return
    }

    // Ignore results from older, superseded requests (for example if the
    // user pressed "Refresh workbook sheets" while a previous call was
    // still in flight).
    if (requestId !== uiState.sheetNamesRequestId) {
      try {
        window.LogService?.logInfo?.('SQLiteNotebookSidebar', 'renderWorkbookSheets:listSheets:stale', {
          requestId,
          latestRequestId: uiState.sheetNamesRequestId
        })
      } catch (_) {}
      return
    }

    const sheetNames = Array.isArray(listResult.sheets) ? listResult.sheets : []

    if (!sheetNames.length) {
      uiState.sheetNamesStatus = 'ok'
      uiState.sheetNamesCache = []
      try {
        window.LogService?.logInfo?.('SQLiteNotebookSidebar', 'renderWorkbookSheets:noSheets', {})
      } catch (_) {}
      listEl.textContent = ''
      const empty = document.createElement('div')
      empty.className = 'sqlite-notebook-empty'
      empty.textContent = 'No sheets detected in workbook'
      listEl.appendChild(empty)
      return
    }

    uiState.sheetNamesStatus = 'ok'
    uiState.sheetNamesCache = sheetNames.slice()

    listEl.textContent = ''

    renderSheetsFromNames(root, listEl, sheetNames)
  }

  function renderSheetsFromNames (root, listEl, sheetNames) {
    listEl.textContent = ''

    const store = getWorkspaceStore()
    const workbookSources = store && typeof store.listWorkbookSources === 'function'
      ? store.listWorkbookSources() || []
      : []

    const sourceBySheetName = {}
    if (Array.isArray(workbookSources)) {
      workbookSources.forEach((meta) => {
        if (!meta || meta.kind !== 'current-workbook' || meta.objectType !== 'sheet') return
        if (!meta.objectName || !meta.id) return
        const key = String(meta.objectName)
        if (!sourceBySheetName[key]) {
          sourceBySheetName[key] = meta
        }
      })
    }

    try {
      window.LogService?.logInfo?.('SQLiteNotebookSidebar', 'renderWorkbookSheets:renderRows', {
        sheetCount: sheetNames.length,
        workbookSourceCount: Array.isArray(workbookSources) ? workbookSources.length : null,
        mappedSheets: Object.keys(sourceBySheetName)
      })
    } catch (_) {}

    sheetNames.forEach((name) => {
      const row = document.createElement('div')
      row.className = 'sqlite-notebook-sheets-row'

      const left = document.createElement('div')
      const title = document.createElement('span')
      title.className = 'sqlite-notebook-sheets-name'
      title.textContent = name || '(unnamed)'
      left.appendChild(title)

      const existingMeta = sourceBySheetName[name]
      if (existingMeta) {
        const status = document.createElement('span')
        status.className = 'sqlite-notebook-sheets-status'
        status.textContent = '(imported)'
        left.appendChild(status)
      }

      const actions = document.createElement('div')
      actions.className = 'sqlite-notebook-sheets-actions'

      if (!existingMeta) {
        const importBtn = document.createElement('button')
        importBtn.type = 'button'
        importBtn.className = 'sqlite-notebook-btn-secondary'
        importBtn.textContent = 'Import'
        importBtn.addEventListener('click', async (event) => {
          event.preventDefault()
          event.stopPropagation()
          await importWorkbookActiveSheet(root, name)
          renderSources(root)
          renderDatabases(root)
          void renderWorkbookSheets(root)
        })
        actions.appendChild(importBtn)
      } else {
        const refreshBtn = document.createElement('button')
        refreshBtn.type = 'button'
        refreshBtn.className = 'sqlite-notebook-btn-secondary'
        refreshBtn.textContent = 'Refresh'
        refreshBtn.addEventListener('click', (event) => {
          event.preventDefault()
          event.stopPropagation()
          refreshWorkbookSource(root, existingMeta.id)
        })
        actions.appendChild(refreshBtn)
      }

      row.appendChild(left)
      row.appendChild(actions)
      listEl.appendChild(row)
    })
  }

  function renderNamedRangesFromList (root, listEl, ranges) {
    listEl.textContent = ''

    const store = getWorkspaceStore()
    const workbookSources = store && typeof store.listWorkbookSources === 'function'
      ? store.listWorkbookSources() || []
      : []

    const sourceByRangeName = {}
    if (Array.isArray(workbookSources)) {
      workbookSources.forEach((meta) => {
        if (!meta || meta.kind !== 'current-workbook' || meta.objectType !== 'named-range') return
        if (!meta.objectName || !meta.id) return
        const key = String(meta.objectName)
        if (!sourceByRangeName[key]) {
          sourceByRangeName[key] = meta
        }
      })
    }

    try {
      window.LogService?.logInfo?.('SQLiteNotebookSidebar', 'renderNamedRangesFromList:renderRows', {
        rangesCount: Array.isArray(ranges) ? ranges.length : null,
        workbookSourceCount: Array.isArray(workbookSources) ? workbookSources.length : null,
        mappedRanges: Object.keys(sourceByRangeName)
      })
    } catch (_) {}

    ranges.forEach((item) => {
      const name = item && item.name ? String(item.name) : ''
      if (!name) return

      const row = document.createElement('div')
      row.className = 'sqlite-notebook-sheets-row'

      const left = document.createElement('div')
      const title = document.createElement('span')
      title.className = 'sqlite-notebook-sheets-name'
      title.textContent = name
      left.appendChild(title)

      const existingMeta = sourceByRangeName[name]
      if (existingMeta) {
        const status = document.createElement('span')
        status.className = 'sqlite-notebook-sheets-status'
        status.textContent = '(imported)'
        left.appendChild(status)
      }

      const actions = document.createElement('div')
      actions.className = 'sqlite-notebook-sheets-actions'

      if (!existingMeta) {
        const importBtn = document.createElement('button')
        importBtn.type = 'button'
        importBtn.className = 'sqlite-notebook-btn-secondary'
        importBtn.textContent = 'Import'
        importBtn.addEventListener('click', async (event) => {
          event.preventDefault()
          event.stopPropagation()
          await importWorkbookNamedRange(root, name)
          renderSources(root)
          renderDatabases(root)
          void renderWorkbookNamedRanges(root)
        })
        actions.appendChild(importBtn)
      } else {
        const refreshBtn = document.createElement('button')
        refreshBtn.type = 'button'
        refreshBtn.className = 'sqlite-notebook-btn-secondary'
        refreshBtn.textContent = 'Refresh'
        refreshBtn.addEventListener('click', (event) => {
          event.preventDefault()
          event.stopPropagation()
          refreshWorkbookSource(root, existingMeta.id)
        })
        actions.appendChild(refreshBtn)
      }

      row.appendChild(left)
      row.appendChild(actions)
      listEl.appendChild(row)
    })
  }

  async function renderWorkbookNamedRanges (root) {
    const enabled = isCurrentWorkbookFeatureEnabled()
    try {
      window.LogService?.logInfo?.('SQLiteNotebookSidebar', 'renderWorkbookNamedRanges:entry', {
        hasRoot: !!root,
        featureEnabled: enabled,
        rangesCollapsed: !!uiState.rangesCollapsed,
        rangesStatus: uiState.rangesStatus
      })
    } catch (_) {}
    let group = root.querySelector('.sqlite-notebook-ranges-group')
    if (!enabled) {
      if (group) {
        group.style.display = 'none'
      }
      return
    }

    if (!group) {
      group = document.createElement('div')
      group.className = 'sqlite-notebook-sheets-group sqlite-notebook-ranges-group'
      group.innerHTML = `
        <div class="sqlite-notebook-sheets-header">
          <span>Named ranges</span>
          <button type="button" class="sqlite-notebook-sheets-refresh" title="Refresh named ranges">↻</button>
        </div>
        <div class="sqlite-notebook-sheets-list"></div>
      `
      const sheetsGroup = root.querySelector('.sqlite-notebook-sheets-group')
      const workbookActions = root.querySelector('.sqlite-notebook-workbook-actions')
      const sourcesContainer = root.querySelector('.sqlite-notebook-sources')
      const anchor = sheetsGroup || workbookActions || sourcesContainer
      if (anchor && anchor.parentNode) {
        const parent = anchor.parentNode
        if (anchor.nextSibling) {
          parent.insertBefore(group, anchor.nextSibling)
        } else {
          parent.appendChild(group)
        }
      } else {
        root.appendChild(group)
      }

      const header = group.querySelector('.sqlite-notebook-sheets-header')
      const list = group.querySelector('.sqlite-notebook-sheets-list')
      const refreshBtn = group.querySelector('.sqlite-notebook-sheets-refresh')
      if (header && list) {
        if (uiState.rangesCollapsed) {
          header.classList.add('collapsed')
          list.classList.add('collapsed')
        }
        header.addEventListener('click', (event) => {
          event.preventDefault()
          event.stopPropagation()
          const isCollapsed = header.classList.toggle('collapsed')
          if (isCollapsed) {
            list.classList.add('collapsed')
          } else {
            list.classList.remove('collapsed')
            if (!uiState.rangesCache || uiState.rangesStatus === 'error') {
              void renderWorkbookNamedRanges(root)
            }
          }
          uiState.rangesCollapsed = isCollapsed
        })
      }
      if (refreshBtn && !refreshBtn._sqliteNotebookRangesRefreshBound) {
        refreshBtn._sqliteNotebookRangesRefreshBound = true
        refreshBtn.addEventListener('click', (event) => {
          event.preventDefault()
          event.stopPropagation()
          uiState.rangesStatus = 'idle'
          uiState.rangesCache = null
          void renderWorkbookNamedRanges(root)
        })
      }
    } else {
      group.style.display = ''
    }

    const listEl = group.querySelector('.sqlite-notebook-sheets-list')
    if (!listEl) return

    listEl.textContent = ''

    const api = window.CurrentDocumentAPI

    if (uiState.rangesStatus === 'ok' && Array.isArray(uiState.rangesCache)) {
      try {
        window.LogService?.logInfo?.('SQLiteNotebookSidebar', 'renderWorkbookNamedRanges:useCache', {
          count: uiState.rangesCache.length
        })
      } catch (_) {}
      renderNamedRangesFromList(root, listEl, uiState.rangesCache)
      return
    }

    if (!api || typeof api.listNamedRanges !== 'function') {
      uiState.rangesStatus = 'error'
      const empty = document.createElement('div')
      empty.className = 'sqlite-notebook-empty'
      empty.textContent = 'Named ranges unavailable'
      listEl.appendChild(empty)
      return
    }

    uiState.rangesStatus = 'loading'
    const loading = document.createElement('div')
    loading.className = 'sqlite-notebook-empty'
    loading.textContent = 'Loading named ranges…'
    listEl.appendChild(loading)

    let result
    try {
      // Initially request all named ranges; prefix filtering can be added later.
      window.LogService?.logInfo?.('SQLiteNotebookSidebar', 'renderWorkbookNamedRanges:listNamedRanges:start', {})
      result = await api.listNamedRanges({ prefix: null })
    } catch (error) {
      uiState.rangesStatus = 'error'
      const msg = error && error.message ? error.message : String(error)
      listEl.textContent = ''
      const empty = document.createElement('div')
      empty.className = 'sqlite-notebook-empty'
      empty.textContent = 'Failed to read named ranges: ' + msg
      listEl.appendChild(empty)
      return
    }

    if (!result || result.ok === false) {
      uiState.rangesStatus = 'error'
      const msg = result && result.error && result.error.message
        ? result.error.message
        : 'Unknown named ranges error'
      try {
        window.LogService?.logError?.('SQLiteNotebookSidebar', 'renderWorkbookNamedRanges:listNamedRanges:failed', {
          message: msg
        })
      } catch (_) {}
      listEl.textContent = ''
      const empty = document.createElement('div')
      empty.className = 'sqlite-notebook-empty'
      empty.textContent = 'Failed to read named ranges: ' + msg
      listEl.appendChild(empty)
      return
    }

    const ranges = Array.isArray(result.ranges) ? result.ranges : []
    if (!ranges.length) {
      uiState.rangesStatus = 'ok'
      uiState.rangesCache = []
      listEl.textContent = ''
      const empty = document.createElement('div')
      empty.className = 'sqlite-notebook-empty'
      empty.textContent = 'No named ranges defined'
      listEl.appendChild(empty)
      return
    }

    uiState.rangesStatus = 'ok'
    uiState.rangesCache = ranges.slice()
    try {
      window.LogService?.logInfo?.('SQLiteNotebookSidebar', 'renderWorkbookNamedRanges:listNamedRanges:success', {
        count: ranges.length
      })
    } catch (_) {}
    listEl.textContent = ''

    renderNamedRangesFromList(root, listEl, ranges)
  }

  async function renderDatabases (root) {
    const container = root.querySelector('.sqlite-notebook-db-tree')
    if (!container) return
    uiState.databasesRequestId = (uiState.databasesRequestId || 0) + 1
    const requestId = uiState.databasesRequestId
    const meta = window.SQLiteBackend?.getDatabaseMetadata?.() || { databases: [] }
    let activeSourceId = null
    try {
      activeSourceId = window.SQLiteBackend && typeof window.SQLiteBackend.getActiveSource === 'function'
        ? window.SQLiteBackend.getActiveSource()
        : null
    } catch (_) {
      activeSourceId = null
    }
    const store = getWorkspaceStore()
    const workbookSources = store && typeof store.listWorkbookSources === 'function'
      ? store.listWorkbookSources()
      : []
    const workbookById = {}
    const workbookMetaByObjectKey = {}
    const workbookMetaByTableName = {}
    if (Array.isArray(workbookSources)) {
      workbookSources.forEach((s) => {
        if (s && s.id) {
          workbookById[s.id] = s
        }
        if (!s || s.kind !== 'current-workbook') return
        const objectType = s.objectType ? String(s.objectType) : ''
        const objectName = s.objectName ? String(s.objectName) : ''
        if (objectType && objectName) {
          const key = `${objectType}:${objectName}`
          if (!workbookMetaByObjectKey[key]) {
            workbookMetaByObjectKey[key] = s
          }
        }
        if (s.tableName) {
          const tableKey = String(s.tableName)
          if (tableKey && !workbookMetaByTableName[tableKey]) {
            workbookMetaByTableName[tableKey] = s
          }
        }
      })
    }

    try {
      if (isNotebookDebugEnabled()) {
        window.debug?.info?.('SQLiteNotebookSidebar', 'renderDatabases:metadata', {
          databasesCount: Array.isArray(meta.databases) ? meta.databases.length : 0,
          activeSourceId,
          databases: meta.databases,
          workbookSources
        })
      }
      const metaPayload = {
        databasesCount: Array.isArray(meta.databases) ? meta.databases.length : 0,
        activeSourceId
      }
      if (metaPayload.databasesCount > 1 && Array.isArray(meta.databases)) {
        metaPayload.databaseNames = meta.databases
          .map((db) => db && db.name)
          .filter(Boolean)
          .slice(0, 10)
      }
      window.LogService?.logInfo?.('SQLiteNotebookSidebar', 'renderDatabases:metadata', metaPayload)
    } catch (_) {}

    container.textContent = ''

    const inspector = ensureTableInspector(root)

    let datasetSourceByName = {}
    let datasetSourcesRaw = []
    try {
      const backend = window.SQLiteBackend
      const metaApi = backend && (backend.meta || backend)
      const dsResult = metaApi && typeof metaApi.listDatasetSources === 'function'
        ? await metaApi.listDatasetSources()
        : null
      if (requestId !== uiState.databasesRequestId) {
        try {
          window.LogService?.logInfo?.('SQLiteNotebookSidebar', 'renderDatabases:stale', {
            requestId,
            activeRequestId: uiState.databasesRequestId,
            where: 'after-listDatasetSources'
          })
        } catch (_) {}
        return
      }
      const datasets = dsResult && Array.isArray(dsResult.datasets) ? dsResult.datasets : []
      datasetSourcesRaw = datasets
      const map = {}
      datasets.forEach((d) => {
        if (!d) return
        const technicalName = d.technicalName
        const displayName = d.displayName
        const sourceId = d.sourceId
        const sourceFilePath = d.sourceFilePath
        const sourceObjectName = d.sourceObjectName

        if (technicalName) {
          map[technicalName] = d
        }
        if (displayName) {
          map[displayName] = d
        }
        if (sourceObjectName) {
          map[sourceObjectName] = d
        }
        if (sourceId && technicalName) {
          map[`${sourceId}:${technicalName}`] = d
        }
        if (sourceId && displayName) {
          map[`${sourceId}:${displayName}`] = d
        }
        if (sourceId && sourceObjectName) {
          map[`${sourceId}:${sourceObjectName}`] = d
        }
        if (sourceFilePath && technicalName) {
          map[`${sourceFilePath}:${technicalName}`] = d
        }
        if (sourceFilePath && displayName) {
          map[`${sourceFilePath}:${displayName}`] = d
        }
        if (technicalName && sourceFilePath && sourceObjectName) {
          map[`${sourceFilePath}:${sourceObjectName}`] = d
        }
      })
      datasetSourceByName = map

      if (isNotebookDebugEnabled()) {
        try {
          window.debug?.info?.('SQLiteNotebookSidebar', 'renderDatabases:datasetSources', {
            keys: Object.keys(datasetSourceByName),
            datasets
          })
        } catch (_) {}
      }
    } catch (_) {}

    // Best-effort alignment of workspace workbook source metadata with the
    // richer dataset source catalog from the WASM engine. This keeps fields
    // such as technicalName, sourceType, objectType, and address up to date
    // without forcing callers to manage them manually for every import path.
    try {
      const storeForCatalog = store
      if (storeForCatalog && typeof storeForCatalog.setWorkbookSourceMeta === 'function' &&
        Array.isArray(workbookSources) && datasetSourcesRaw.length) {
        const byId = {}
        datasetSourcesRaw.forEach((d) => {
          if (!d) return
          if (d.sourceId) {
            byId[d.sourceId] = d
          }
        })

        workbookSources.forEach((wsMeta) => {
          if (!wsMeta || !wsMeta.id) return
          const id = wsMeta.id
          const existing = workbookById[id] || wsMeta
          const candidates = [
            byId[id],
            datasetSourceByName[existing.tableName],
            datasetSourceByName[existing.objectName],
            datasetSourceByName[existing.label]
          ].filter(Boolean)
          const ds = candidates[0]
          if (!ds) return

          const next = {
            id,
            technicalName: ds.technicalName || existing.technicalName || existing.tableName || null,
            sourceType: ds.sourceType || existing.sourceType || null,
            objectType: ds.objectType || existing.objectType || null,
            objectName: existing.objectName || ds.sourceObjectName || existing.label || null,
            address: ds.address || existing.address || null,
            sourceFilePath: ds.sourceFilePath || existing.sourceFilePath || null
          }

          // Only persist when we actually add new catalog-related fields to
          // avoid excessive churn in localStorage/service macro payloads.
          const hasNewInfo =
            !existing.technicalName && next.technicalName ||
            !existing.sourceType && next.sourceType ||
            !existing.objectType && next.objectType ||
            !existing.address && next.address ||
            !existing.sourceFilePath && next.sourceFilePath

          if (hasNewInfo) {
            storeForCatalog.setWorkbookSourceMeta(next)
          }
        })
      }
    } catch (_) {}

    const databasesRaw = Array.isArray(meta.databases) ? meta.databases : []
    const databases = []
    const seenDbNames = {}
    const seenWorkbookObjects = {}
    const dropped = []

    databasesRaw.forEach((db) => {
      if (!db) return
      const dbName = db && db.name != null ? String(db.name) : ''
      if (dbName && seenDbNames[dbName]) {
        dropped.push({ reason: 'duplicate-db-name', dbName })
        return
      }
      if (dbName) {
        seenDbNames[dbName] = true
      }

      const workbookMeta = dbName ? workbookById[dbName] : null
      if (workbookMeta && workbookMeta.kind === 'current-workbook') {
        const objectKey = `${workbookMeta.objectType || ''}:${workbookMeta.objectName || ''}`
        if (objectKey && seenWorkbookObjects[objectKey]) {
          dropped.push({ reason: 'duplicate-workbook-object', dbName, objectKey })
          return
        }
        if (objectKey) {
          seenWorkbookObjects[objectKey] = true
        }
      }

      databases.push(db)
    })

    if (dropped.length) {
      try {
        window.LogService?.logWarn?.('SQLiteNotebookSidebar', 'renderDatabases:dedupeDatabases', {
          rawCount: databasesRaw.length,
          uniqueCount: databases.length,
          droppedCount: dropped.length,
          sample: dropped.slice(0, 5)
        })
      } catch (_) {}
    }

    const frag = document.createDocumentFragment()
    if (!databases.length) {
      const empty = document.createElement('div')
      empty.className = 'sqlite-notebook-empty'
      empty.textContent = 'No databases attached'
      frag.appendChild(empty)
      if (requestId === uiState.databasesRequestId) {
        container.appendChild(frag)
      }
      return
    }

    databases.forEach((db) => {
      const dbDiv = document.createElement('div')
      dbDiv.className = 'sqlite-notebook-node sqlite-notebook-node--database'
      const workbookMeta = db && workbookById[db.name]
      const dbIcon = document.createElement('span')
      dbIcon.className = 'sqlite-notebook-node-icon sqlite-notebook-node-icon--db'
      const dbLabel = document.createElement('span')
      dbLabel.className = 'sqlite-notebook-node-label'
      dbLabel.textContent = workbookMeta && workbookMeta.label ? workbookMeta.label : db.name
      if (activeSourceId && db && db.name === activeSourceId) {
        dbDiv.classList.add('sqlite-notebook-node--database-active')
      }
      if (workbookMeta && workbookMeta.kind === 'current-workbook') {
        dbDiv.classList.add('sqlite-notebook-node--database-workbook')
        let origin = 'Sheet'
        if (workbookMeta.objectType === 'named-range') origin = 'Named range'
        else if (workbookMeta.objectType === 'table') origin = 'Table'
        const size = Number.isFinite(workbookMeta.rowCount) && Number.isFinite(workbookMeta.columnCount)
          ? `${workbookMeta.rowCount.toLocaleString()} × ${workbookMeta.columnCount}`
          : ''
        const parts = [origin, workbookMeta.objectName || '', size].filter(Boolean)
        if (parts.length) {
          dbLabel.title = parts.join(' • ')
        }
      }
      dbDiv.appendChild(dbIcon)
      dbDiv.appendChild(dbLabel)
      frag.appendChild(dbDiv)

      dbDiv.addEventListener('click', (event) => {
        event.preventDefault()
        event.stopPropagation()
        if (!db || !db.name) return
        setActiveNotebookSource(root, db.name, 'db-tree:click')
      })

      const schemas = Array.isArray(db.schemas) ? db.schemas : []
      schemas.forEach((schema) => {
        const schemaDiv = document.createElement('div')
        schemaDiv.className = 'sqlite-notebook-node sqlite-notebook-node--schema'
        const schemaIcon = document.createElement('span')
        schemaIcon.className = 'sqlite-notebook-node-icon sqlite-notebook-node-icon--schema'
        const schemaLabel = document.createElement('span')
        schemaLabel.className = 'sqlite-notebook-node-label'
        schemaLabel.textContent = schema && schema.name ? schema.name : 'main'
        schemaDiv.appendChild(schemaIcon)
        schemaDiv.appendChild(schemaLabel)
        frag.appendChild(schemaDiv)

        const tables = Array.isArray(schema.tables) ? schema.tables : []
        const seenTableNames = new Set()
        tables.forEach((table) => {
          const rawTableName = table && table.name != null ? String(table.name) : ''
          if (!rawTableName) return
          if (seenTableNames.has(rawTableName)) {
            try {
              window.LogService?.logWarn?.('SQLiteNotebookSidebar', 'renderDatabases:dedupeTable', {
                dbName: db && db.name,
                schemaName: schema && schema.name,
                tableName: rawTableName
              })
            } catch (_) {}
            return
          }
          seenTableNames.add(rawTableName)
          const tableDiv = document.createElement('div')
          tableDiv.className = 'sqlite-notebook-node sqlite-notebook-node--table'
          tableDiv.dataset.tableName = rawTableName

          const tableIcon = document.createElement('span')
          tableIcon.className = 'sqlite-notebook-node-icon sqlite-notebook-node-icon--table'
          const label = document.createElement('span')
          label.className = 'sqlite-notebook-node-label'
          const sourceKey = db && db.name ? `${db.name}:${rawTableName}` : null
          const dsMeta = (sourceKey && datasetSourceByName[sourceKey]) || datasetSourceByName[rawTableName]

          let workbookMetaForTable = null
          try {
            if (dsMeta && dsMeta.sourceType === 'current-workbook') {
              const objectType = dsMeta.objectType ? String(dsMeta.objectType) : ''
              const objectName = dsMeta.sourceObjectName
                ? String(dsMeta.sourceObjectName)
                : (dsMeta.displayName ? String(dsMeta.displayName) : '')
              const key = `${objectType}:${objectName}`
              workbookMetaForTable = workbookMetaByObjectKey[key] || null
            }
            if (!workbookMetaForTable && dsMeta && dsMeta.technicalName) {
              workbookMetaForTable = workbookMetaByTableName[String(dsMeta.technicalName)] || null
            }
            if (!workbookMetaForTable) {
              workbookMetaForTable = workbookMetaByTableName[rawTableName] || null
            }
          } catch (_) {}

          const naming = window.SQLiteNotebookNaming
          const sqlName = naming && typeof naming.computeSqlName === 'function'
            ? naming.computeSqlName({ workbookMeta: workbookMetaForTable, datasetMeta: dsMeta, tableName: rawTableName })
            : rawTableName

          label.textContent = sqlName

          tableDiv.dataset.sqlName = sqlName
          if (workbookMetaForTable && workbookMetaForTable.id) {
            tableDiv.dataset.workbookSourceId = String(workbookMetaForTable.id)
          }
          if (dsMeta && dsMeta.technicalName) {
            tableDiv.dataset.technicalName = dsMeta.technicalName
          }
          if (dsMeta && (dsMeta.displayName || dsMeta.sourceObjectName)) {
            tableDiv.dataset.displayName = dsMeta.displayName || dsMeta.sourceObjectName
          }

          if (dsMeta) {
            const parts = []
            if (dsMeta.sourceType === 'current-workbook') {
              parts.push('Current workbook')
            } else if (dsMeta.sourceType === 'file') {
              parts.push('File source')
            } else if (dsMeta.sourceType === 'inline-snapshot') {
              parts.push('Snapshot')
            }
            if (dsMeta.sourceFilePath) parts.push(dsMeta.sourceFilePath)
            if (dsMeta.sourceObjectName) parts.push(dsMeta.sourceObjectName)
            const title = parts.join(' • ')
            if (title) {
              label.title = title
            }

            if (dsMeta.sourceType === 'current-workbook') {
              tableDiv.classList.add('sqlite-notebook-node--table-current-workbook')
            } else if (dsMeta.sourceType === 'file') {
              tableDiv.classList.add('sqlite-notebook-node--table-file')
            } else if (dsMeta.sourceType === 'inline-snapshot') {
              tableDiv.classList.add('sqlite-notebook-node--table-snapshot')
            }
          }
          const badge = document.createElement('span')
          badge.className = 'sqlite-notebook-table-badge'
          badge.textContent = table.rowCount != null ? `${table.rowCount.toLocaleString()} rows` : ''

          tableDiv.appendChild(tableIcon)
          tableDiv.appendChild(label)
          tableDiv.appendChild(badge)

          tableDiv.addEventListener('dblclick', () => {
            const dbName = db && db.name ? String(db.name) : ''
            if (dbName) {
              try {
                const backend = window.SQLiteBackend
                if (backend && typeof backend.attachSource === 'function') {
                  backend.attachSource(dbName)
                }
              } catch (_) {}
              try {
                const store = getWorkspaceStore()
                if (store && typeof store.getActiveWorkspace === 'function' &&
                  typeof store.setWorkspaceSource === 'function') {
                  const ws = store.getActiveWorkspace()
                  if (ws && ws.id) {
                    store.setWorkspaceSource(ws.id, dbName)
                  }
                }
              } catch (_) {}
              try {
                window.LogService?.logInfo?.('SQLiteNotebookSidebar', 'activeSource:set', {
                  sourceId: dbName,
                  reason: 'db-tree:table-dblclick'
                })
              } catch (_) {}
              try {
                setTimeout(() => {
                  try {
                    renderSources(root)
                    renderDatabases(root)
                  } catch (_) {}
                }, 0)
              } catch (_) {}
            }
            const nameForSql = tableDiv.dataset.sqlName || rawTableName
            insertTableNameIntoSql(nameForSql)
          })

          tableDiv.addEventListener('contextmenu', (event) => {
            event.preventDefault()
            event.stopPropagation()
            removeExplorerContextMenus()
            const menu = document.createElement('div')
            menu.className = 'explorer-context-menu'
            const x = event.clientX
            const y = event.clientY
            menu.style.left = x + 'px'
            menu.style.top = y + 'px'
            const dsMetaForMenu = dsMeta || datasetSourceByName[rawTableName] || null
            const backend = window.SQLiteBackend
            const dataService = window.R7DataService
            const hasServiceRename = dataService && typeof dataService.renameDataset === 'function'
            const hasBackendRename = backend && typeof backend.renameDataset === 'function'
            const items = [
              '<div class="menu-item" data-action="show-table-stats">Statistic</div>'
            ]
            if ((hasServiceRename || hasBackendRename) && (rawTableName || (dsMetaForMenu && dsMetaForMenu.technicalName))) {
              items.push('<div class="menu-item" data-action="rename-dataset">Rename dataset…</div>')
            }
            if (dsMetaForMenu && dsMetaForMenu.sourceFilePath) {
              items.push('<div class="menu-item" data-action="detach-source-file">Detach source file…</div>')
            }
            menu.innerHTML = items.join('')
            menu.addEventListener('click', (e) => {
              const action = e.target && e.target.getAttribute && e.target.getAttribute('data-action')
              if (!action) return
              if (action === 'show-table-stats') {
                const dbName = db && db.name
                if (dbName) {
                  try {
                    if (dataService && typeof dataService.attachSource === 'function') {
                      dataService.attachSource(dbName)
                    } else if (backend && typeof backend.attachSource === 'function') {
                      backend.attachSource(dbName)
                    }
                  } catch (_) {}
                }
                showTableInspector(inspector, tableDiv, rawTableName)
              } else if (action === 'rename-dataset') {
                const currentName = dsMetaForMenu && dsMetaForMenu.technicalName
                  ? dsMetaForMenu.technicalName
                  : rawTableName
                if ((!hasServiceRename && !hasBackendRename) || !currentName) return
                const dbName = db && db.name
                if (dbName) {
                  try {
                    if (dataService && typeof dataService.attachSource === 'function') {
                      dataService.attachSource(dbName)
                    } else if (backend && typeof backend.attachSource === 'function') {
                      backend.attachSource(dbName)
                    }
                  } catch (_) {}
                }
                const labelEl = tableDiv.querySelector('.sqlite-notebook-node-label')
                if (!labelEl) return

                if (tableDiv._renameInput) {
                  try { tableDiv._renameInput.focus() } catch (_) {}
                  return
                }

                const input = document.createElement('input')
                input.type = 'text'
                input.className = 'sqlite-notebook-rename-input'
                input.value = currentName
                tableDiv._renameInput = input

                labelEl.style.display = 'none'
                tableDiv.insertBefore(input, labelEl)
                try {
                  input.focus()
                  input.select()
                } catch (_) {}

                const cancelInlineRename = () => {
                  if (!tableDiv._renameInput) return
                  try {
                    tableDiv.removeChild(tableDiv._renameInput)
                  } catch (_) {}
                  tableDiv._renameInput = null
                  labelEl.style.display = ''
                }

                let renameInProgress = false

                const commitInlineRename = () => {
                  if (!tableDiv._renameInput) return
                  if (renameInProgress) return
                  renameInProgress = true
                  const next = input.value.trim()
                  if (!next || next === currentName) {
                    cancelInlineRename()
                    renameInProgress = false
                    return
                  }
                  const renameFn = (oldName, newName) => {
                    if (dataService && typeof dataService.renameDataset === 'function') {
                      return dataService.renameDataset(oldName, newName)
                    }
                    if (backend && typeof backend.renameDataset === 'function') {
                      return backend.renameDataset(oldName, newName)
                    }
                    return Promise.resolve({ ok: false, error: 'rename-unsupported' })
                  }
                  renameFn(currentName, next)
                    .then((res) => {
                      const ok = !res || res.ok !== false
                      if (!ok) {
                        const err = res && res.error
                        const msg = err && (err.message || err.code || String(err))
                          ? (err.message || err.code || String(err))
                          : 'Rename failed'
                        window.alert(msg)
                        try {
                          window.LogService?.logError?.('SQLiteNotebookSidebar', 'renameDataset:failed', null, {
                            oldName: currentName,
                            newName: next,
                            backendError: msg
                          })
                        } catch (_) {}
                      } else {
                        try {
                          window.LogService?.logInfo?.('SQLiteNotebookSidebar', 'renameDataset:success', {
                            oldName: currentName,
                            newName: next
                          })
                        } catch (_) {}
                        try {
                          const store = getWorkspaceStore()
                          if (store && typeof store.setWorkbookSourceMeta === 'function' &&
                            tableDiv && tableDiv.dataset && tableDiv.dataset.workbookSourceId) {
                            store.setWorkbookSourceMeta({
                              id: tableDiv.dataset.workbookSourceId,
                              technicalName: next,
                              tableName: next
                            })
                          }
                        } catch (_) {}
                      }
                      try {
                        window.SQLiteNotebookDebugState &&
                          typeof window.SQLiteNotebookDebugState.debugDatasetNameState === 'function' &&
                          window.SQLiteNotebookDebugState.debugDatasetNameState('after-rename-dataset', {
                            oldName: currentName,
                            newName: next
                          })
                      } catch (_) {}
                      renderDatabases(root)
                    })
                    .catch((error) => {
                      const msg = error && error.message ? error.message : String(error)
                      window.alert('Rename failed: ' + msg)
                      try {
                        window.LogService?.logError?.('SQLiteNotebookSidebar', 'renameDataset:exception', error, {
                          oldName: currentName,
                          newName: next,
                          message: msg
                        })
                      } catch (_) {}
                    })
                    .finally(() => {
                      renameInProgress = false
                      cancelInlineRename()
                    })
                }

                input.addEventListener('keydown', (evt) => {
                  if (evt.key === 'Enter') {
                    evt.preventDefault()
                    commitInlineRename()
                  } else if (evt.key === 'Escape') {
                    evt.preventDefault()
                    cancelInlineRename()
                  }
                })

                input.addEventListener('blur', () => {
                  // Delay slightly to allow Enter key commit to run first
                  setTimeout(() => {
                    if (!tableDiv._renameInput) return
                    if (renameInProgress) return
                    const next = input.value.trim()
                    if (!next || next === currentName) {
                      cancelInlineRename()
                    } else {
                      commitInlineRename()
                    }
                  }, 20)
                })
              } else if (action === 'detach-source-file') {
                const path = dsMetaForMenu && dsMetaForMenu.sourceFilePath
                const hasServiceDetach = dataService && typeof dataService.detachSourceFile === 'function'
                const hasBackendDetach = backend && typeof backend.detachSourceFile === 'function'
                if ((!hasServiceDetach && !hasBackendDetach) || !path) return
                const dbName = db && db.name
                if (dbName) {
                  try {
                    if (dataService && typeof dataService.attachSource === 'function') {
                      dataService.attachSource(dbName)
                    } else if (backend && typeof backend.attachSource === 'function') {
                      backend.attachSource(dbName)
                    }
                  } catch (_) {}
                }
                const confirmed = window.confirm(`Detach source file "${path}" from current workbook?`)
                if (!confirmed) return
                const detachFn = (sourcePath) => {
                  if (dataService && typeof dataService.detachSourceFile === 'function') {
                    return dataService.detachSourceFile(sourcePath)
                  }
                  if (backend && typeof backend.detachSourceFile === 'function') {
                    return backend.detachSourceFile(sourcePath)
                  }
                  return Promise.resolve({ ok: false, error: 'detach-unsupported' })
                }
                detachFn(path)
                  .then((res) => {
                    const ok = !res || res.ok !== false
                    if (!ok) {
                      const err = res && res.error
                      const msg = err && (err.message || err.code || String(err))
                        ? (err.message || err.code || String(err))
                        : 'Detach source failed'
                      window.alert(msg)
                    }
                    renderSources(root)
                    renderDatabases(root)
                  })
                  .catch((error) => {
                    const msg = error && error.message ? error.message : String(error)
                    window.alert('Detach source failed: ' + msg)
                  })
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
          })

          frag.appendChild(tableDiv)
        })
      })
    })

    if (requestId !== uiState.databasesRequestId) {
      try {
        window.LogService?.logInfo?.('SQLiteNotebookSidebar', 'renderDatabases:stale', {
          requestId,
          activeRequestId: uiState.databasesRequestId,
          where: 'before-append'
        })
      } catch (_) {}
      return
    }

    container.appendChild(frag)
  }

  function renderIssuesUI (root) {
    const issues = getIssueLog()
    const countEl = root.querySelector('#sqlite-notebook-issues-count')
    const toggle = root.querySelector('#sqlite-notebook-issues-toggle')
    if (countEl) {
      countEl.textContent = issues.length ? `(${issues.length})` : ''
    }
    if (toggle && !toggle._sqliteNotebookIssuesBound) {
      toggle._sqliteNotebookIssuesBound = true
      toggle.addEventListener('click', (event) => {
        event.preventDefault()
        event.stopPropagation()
        uiState.issuesVisible = !uiState.issuesVisible
        updateIssuesPopup(root)
      })
    }
    updateIssuesPopup(root)
  }

  function updateIssuesPopup (root) {
    let popup = root.querySelector('.sqlite-notebook-issues-popup')
    if (!uiState.issuesVisible) {
      if (popup) popup.style.display = 'none'
      return
    }
    const issues = getIssueLog()
    if (!popup) {
      popup = document.createElement('div')
      popup.className = 'sqlite-notebook-issues-popup'
      root.appendChild(popup)
    }
    popup.style.display = 'block'
    popup.textContent = ''

    const title = document.createElement('div')
    title.className = 'sqlite-notebook-issues-popup-title'
    const titleText = document.createElement('span')
    titleText.textContent = 'Data source issues'
    const closeBtn = document.createElement('button')
    closeBtn.type = 'button'
    closeBtn.className = 'sqlite-notebook-issues-close'
    closeBtn.textContent = '×'
    closeBtn.title = 'Close issues'
    closeBtn.addEventListener('click', (event) => {
      event.preventDefault()
      event.stopPropagation()
      uiState.issuesVisible = false
      updateIssuesPopup(root)
    })
    title.appendChild(titleText)
    title.appendChild(closeBtn)
    popup.appendChild(title)

    if (!issues.length) {
      const empty = document.createElement('div')
      empty.className = 'sqlite-notebook-issues-item'
      empty.textContent = 'No issues recorded in this session.'
      popup.appendChild(empty)
      return
    }

    issues.slice().reverse().forEach((issue) => {
      const item = document.createElement('div')
      item.className = 'sqlite-notebook-issues-item'
      const when = issue.timestamp
        ? new Date(issue.timestamp).toLocaleTimeString()
        : ''
      const label = issue.sourceLabel || issue.sourceId || ''
      const prefix = label ? `[${label}] ` : ''
      const where = issue.where ? `(${issue.where}) ` : ''
      item.textContent = `${when} ${issue.type || 'issue'} – ${where}${prefix}${issue.message || ''}`
      popup.appendChild(item)
    })
  }

  function ensureTableInspector (root) {
    let inspector = root.querySelector('.sqlite-notebook-table-inspector')
    if (!inspector) {
      inspector = document.createElement('div')
      inspector.className = 'sqlite-notebook-table-inspector'
      inspector.style.display = 'none'

      const title = document.createElement('div')
      title.className = 'sqlite-notebook-table-inspector-title'
      title.textContent = 'Table inspector'
      const list = document.createElement('div')
      list.className = 'sqlite-notebook-table-inspector-list'

      inspector.appendChild(title)
      inspector.appendChild(list)
      root.appendChild(inspector)

      inspector.addEventListener('mouseenter', () => {
        if (inspector.__hideTimeout) {
          clearTimeout(inspector.__hideTimeout)
          inspector.__hideTimeout = null
        }
      })
      inspector.addEventListener('mouseleave', () => {
        scheduleHideTableInspector(inspector)
      })
    }
    return inspector
  }

  function hideTableInspector (inspector) {
    if (!inspector) return
    inspector.style.display = 'none'
  }

  function scheduleHideTableInspector (inspector) {
    if (!inspector) return
    if (inspector.__hideTimeout) {
      clearTimeout(inspector.__hideTimeout)
    }
    inspector.__hideTimeout = setTimeout(() => {
      hideTableInspector(inspector)
      inspector.__hideTimeout = null
    }, 200)
  }

  function showTableInspector (inspector, tableNode, tableName) {
    if (!inspector || !tableNode) return
    const backend = window.SQLiteBackend
    const stats = backend && typeof backend.getTableInspectorData === 'function'
      ? backend.getTableInspectorData(tableName)
      : []

    const titleEl = inspector.querySelector('.sqlite-notebook-table-inspector-title')
    const listEl = inspector.querySelector('.sqlite-notebook-table-inspector-list')
    if (titleEl) {
      titleEl.textContent = tableName || 'Table inspector'
    }
    if (listEl) {
      listEl.textContent = ''
      if (!stats || !stats.length) {
        const p = document.createElement('div')
        p.className = 'sqlite-notebook-table-inspector-row'
        p.textContent = 'No mocked statistics for this table.'
        listEl.appendChild(p)
      } else {
        stats.forEach((col) => {
          const row = document.createElement('div')
          row.className = 'sqlite-notebook-table-inspector-row'

          const nameWrap = document.createElement('div')
          nameWrap.className = 'sqlite-notebook-table-inspector-name-wrap'
          const icon = document.createElement('span')
          icon.className = 'sqlite-notebook-column-icon sqlite-notebook-column-icon--generic'
          const nameEl = document.createElement('span')
          nameEl.className = 'sqlite-notebook-table-inspector-column-name'
          nameEl.textContent = col.name
          nameWrap.appendChild(icon)
          nameWrap.appendChild(nameEl)

          const metricsEl = document.createElement('div')
          metricsEl.className = 'sqlite-notebook-table-inspector-column-metrics'

          const formatCount = (value) => {
            const n = Number(value)
            if (!Number.isFinite(n)) return String(value)
            if (n >= 1000000) return `${(n / 1000000).toFixed(1)}M`
            if (n >= 1000) return `${Math.round(n / 1000)}K`
            return n.toLocaleString()
          }

          const approxDistinct = formatCount(col.approxDistinct)
          const percent = Number.isFinite(col.percent) ? `${col.percent}%` : ''
          metricsEl.textContent = `≈ ${approxDistinct} distinct • ${percent} of rows`

          row.appendChild(nameWrap)
          row.appendChild(metricsEl)
          listEl.appendChild(row)
        })
      }
    }

    const root = inspector.parentElement
    if (root && root.getBoundingClientRect && tableNode.getBoundingClientRect) {
      try {
        const sidebarRect = root.getBoundingClientRect()
        const tableRect = tableNode.getBoundingClientRect()
        const top = tableRect.top - sidebarRect.top + 20
        inspector.style.top = `${top}px`
      } catch (_) {}
    }

    inspector.style.display = 'block'
  }

  function attachWorkbookActions (root) {
    // Legacy named range input + button has been removed in favour of the
    // dedicated "Named ranges" catalog section (ADR-086). If an old bar
    // exists in the DOM from a previous render, remove it.
    const bar = root.querySelector('.sqlite-notebook-workbook-actions')
    if (!bar) return
    try {
      bar.style.display = 'none'
      if (bar.parentNode) {
        bar.parentNode.removeChild(bar)
      }
    } catch (_) {}
  }

  function attachDebugMemoryButton (root) {
    const header = root.querySelector('.sqlite-notebook-sidebar-header')
    if (!header) return
    const enabled = isNotebookDebugEnabled()
    let btn = header.querySelector('#sqlite-notebook-wasm-memory-btn')

    if (!enabled) {
      if (btn) {
        btn.style.display = 'none'
      }
      return
    }

    if (!btn) {
      btn = document.createElement('button')
      btn.type = 'button'
      btn.id = 'sqlite-notebook-wasm-memory-btn'
      btn.className = 'sqlite-notebook-issues-toggle'
      btn.textContent = 'WASM mem'
      btn.title = 'Show WASM memory statistics in console'
      header.appendChild(btn)
    } else {
      btn.style.display = ''
    }

    if (btn._sqliteNotebookMemoryBound) return
    btn._sqliteNotebookMemoryBound = true

    btn.addEventListener('click', async (event) => {
      event.preventDefault()
      event.stopPropagation()
      try {
        const dataService = window.R7DataService
        let res = null
        if (dataService && typeof dataService.getMemoryStats === 'function') {
          res = await dataService.getMemoryStats()
        } else {
          const backend = window.SQLiteBackend
          if (!backend || typeof backend.getMemoryStats !== 'function') {
            window.alert('Memory statistics are not available in this build.')
            return
          }
          res = await backend.getMemoryStats()
        }
        if (!res || res.ok === false) {
          const msg = res && res.error ? res.error : 'Unable to read memory statistics.'
          window.alert(msg)
          return
        }
        const stats = res.stats || {}
        // eslint-disable-next-line no-console
        console.log('[SQLiteNotebook] WASM memory stats', stats)
        try {
          const approxTotalBytes = stats.workbook && stats.workbook.approxTotalBytes
          window.LogService?.logInfo?.('SQLiteNotebookSidebar', 'wasmMemoryStats', {
            approxTotalBytes: typeof approxTotalBytes === 'number' ? approxTotalBytes : null
          })
        } catch (_) {}
      } catch (error) {
        const msg = error && error.message ? error.message : String(error)
        window.alert('Failed to query memory statistics: ' + msg)
      }
    })
  }

  function attachSidebarRootContextMenu (root) {
    if (!root || root._sqliteNotebookRootContextMenuBound) return
    root._sqliteNotebookRootContextMenuBound = true

    root.addEventListener('contextmenu', (event) => {
      try {
        if (event.defaultPrevented) return
        const target = event.target
        if (!target || !target.closest) return
        if (target.closest('input, textarea, [contenteditable="true"]')) return
        // Allow node-specific menus to handle these areas.
        if (
          target.closest('.sqlite-notebook-node--table') ||
          target.closest('.sqlite-notebook-source-row') ||
          target.closest('.sqlite-notebook-sources-actions')
        ) {
          return
        }
      } catch (_) {}

      const items = []
      items.push({ label: 'Refresh sources', action: () => { renderSources(root); renderDatabases(root) } })
      items.push({ label: 'Refresh databases', action: () => { renderDatabases(root) } })
      if (isCurrentWorkbookFeatureEnabled()) {
        items.push({
          label: 'Refresh workbook sheets',
          action: () => {
            uiState.sheetNamesStatus = 'idle'
            uiState.sheetNamesCache = null
            void renderWorkbookSheets(root)
          }
        })
        items.push({
          label: 'Refresh named ranges',
          action: () => {
            uiState.rangesStatus = 'idle'
            uiState.rangesCache = null
            void renderWorkbookNamedRanges(root)
          }
        })
      }
      items.push({
        label: uiState.issuesVisible ? 'Hide issues' : 'Show issues',
        action: () => {
          uiState.issuesVisible = !uiState.issuesVisible
          renderIssuesUI(root)
        }
      })

      if (!items.length) return

      event.preventDefault()
      event.stopPropagation()
      removeExplorerContextMenus()

      try {
        window.LogService?.logInfo?.('SQLiteNotebookSidebar', 'contextmenu:root', {
          items: items.map(i => i.label)
        })
      } catch (_) {}

      const sidebarUtils = window.MacroSidebarUtils
      if (sidebarUtils && typeof sidebarUtils.showContextMenu === 'function') {
        sidebarUtils.showContextMenu({ x: event.clientX, y: event.clientY, items })
        return
      }

      const menu = document.createElement('div')
      menu.className = 'explorer-context-menu'
      menu.style.left = `${event.clientX}px`
      menu.style.top = `${event.clientY}px`
      menu.innerHTML = items.map(item => `<div class="menu-item">${item.label}</div>`).join('')
      document.body.appendChild(menu)

      Array.from(menu.children).forEach((child, idx) => {
        child.addEventListener('click', () => {
          try { items[idx]?.action?.() } catch (_) {}
          try { menu.remove() } catch (_) {}
        })
      })

      setTimeout(() => {
        function dismiss () {
          try { menu.remove() } catch (_) {}
          try { document.removeEventListener('click', dismiss) } catch (_) {}
        }
        document.addEventListener('click', dismiss, { once: true })
      }, 0)
    }, true)
  }

 		  function attachSourcesActions (root) {
		    const backend = window.SQLiteBackend
		    const projectService = window.SQLiteNotebookProjectService
		    if ((!backend || !backend.projects) && (!projectService || !projectService.openProject || !projectService.exportProject)) {
		      return
	    }

    let bar = root.querySelector('.sqlite-notebook-sources-actions')
    if (!bar) {
      bar = document.createElement('div')
      bar.className = 'sqlite-notebook-sources-actions'
      bar.innerHTML = `
        <button type="button" id="sqlite-notebook-import-project-btn" class="sqlite-notebook-btn-secondary">Import project…</button>
        <button type="button" id="sqlite-notebook-export-project-btn" class="sqlite-notebook-btn-secondary">Export project</button>
        <button type="button" id="sqlite-notebook-reconnect-project-btn" class="sqlite-notebook-btn-secondary">Reconnect project…</button>
        <input type="file" id="sqlite-notebook-project-manifest-input" accept=".json,application/json" style="display:none">
        <input type="file" id="sqlite-notebook-project-folder-input" webkitdirectory directory style="display:none">
      `
      const dbTree = root.querySelector('.sqlite-notebook-db-tree')
      if (dbTree && dbTree.parentNode) {
        const parent = dbTree.parentNode
        if (dbTree.nextSibling) {
          parent.insertBefore(bar, dbTree.nextSibling)
        } else {
          parent.appendChild(bar)
        }
      } else {
        root.appendChild(bar)
      }
	    }
	
	    const importBtn = bar.querySelector('#sqlite-notebook-import-project-btn')
	    const exportBtn = bar.querySelector('#sqlite-notebook-export-project-btn')
	    const reconnectBtn = bar.querySelector('#sqlite-notebook-reconnect-project-btn')
	    const manifestInput = bar.querySelector('#sqlite-notebook-project-manifest-input')
	    const folderInput = bar.querySelector('#sqlite-notebook-project-folder-input')
	
		    // Context menu (right click) for project actions. Without this, desktop builds
		    // show the default DevTools menu which hides our UX affordances.
		    if (!bar._sqliteNotebookProjectMenuBound) {
	      bar._sqliteNotebookProjectMenuBound = true
	      bar.addEventListener('contextmenu', (event) => {
	        try {
	          const target = event.target
	          if (target && target.closest && target.closest('input[type="file"]')) return
	        } catch (_) {}

	        const items = []
	        if (importBtn) {
	          items.push({ label: 'Import project…', action: () => importBtn.click() })
	        }
	        if (exportBtn) {
	          items.push({ label: 'Export project', action: () => exportBtn.click() })
	        }
	        if (reconnectBtn) {
	          items.push({ label: 'Reconnect project…', action: () => reconnectBtn.click() })
	        }
	        if (!items.length) return

	        event.preventDefault()
	        event.stopPropagation()
	        removeExplorerContextMenus()
	        try {
	          window.LogService?.logInfo?.('SQLiteNotebookSidebar', 'contextmenu:project-actions', {
	            items: items.map(i => i.label)
	          })
	        } catch (_) {}

	        const sidebarUtils = window.MacroSidebarUtils
	        if (sidebarUtils && typeof sidebarUtils.showContextMenu === 'function') {
	          sidebarUtils.showContextMenu({ x: event.clientX, y: event.clientY, items })
	          return
	        }

	        const menu = document.createElement('div')
	        menu.className = 'explorer-context-menu'
	        menu.style.left = `${event.clientX}px`
	        menu.style.top = `${event.clientY}px`
	        menu.innerHTML = items.map(item => `<div class="menu-item">${item.label}</div>`).join('')
	        document.body.appendChild(menu)

	        Array.from(menu.children).forEach((child, idx) => {
	          child.addEventListener('click', () => {
	            try { items[idx]?.action?.() } catch (_) {}
	            try { menu.remove() } catch (_) {}
	          })
	        })

	        setTimeout(() => {
	          function dismiss () {
	            try { menu.remove() } catch (_) {}
	            try { document.removeEventListener('click', dismiss) } catch (_) {}
	          }
	          document.addEventListener('click', dismiss, { once: true })
	        }, 0)
		      })
		    }
	
	    if (bar._sqliteNotebookSourcesBound) return
	    bar._sqliteNotebookSourcesBound = true
	
	    let currentManifest = null
	
		    if (importBtn && manifestInput && folderInput) {
		      importBtn.addEventListener('click', (event) => {
		        event.preventDefault()
	        event.stopPropagation()
        try { manifestInput.value = '' } catch (_) {}
        try { folderInput.value = '' } catch (_) {}
        currentManifest = null
        manifestInput.click()
      })

      manifestInput.addEventListener('change', (event) => {
        const file = event.target && event.target.files && event.target.files[0]
        if (!file) return
        const reader = new FileReader()
        reader.onload = function () {
          try {
            const text = String(reader.result || '')
            const parsed = JSON.parse(text)
            try {
              parsed.__fileName = file && file.name ? String(file.name) : null
            } catch (_) {}
            currentManifest = parsed
            folderInput.click()
          } catch (error) {
            const msg = error && error.message ? error.message : String(error)
            window.alert('Invalid project manifest JSON: ' + msg)
            currentManifest = null
          }
        }
        reader.readAsText(file)
      })

      folderInput.addEventListener('change', async (event) => {
        const files = event.target && event.target.files
        if (!currentManifest || !files || !files.length) return
        try {
          const svc = window.SQLiteNotebookProjectService
          if (svc && typeof svc.openProject === 'function') {
            await svc.openProject(currentManifest, files)
          } else {
            const backendFacade = window.SQLiteBackend
            if (!backendFacade || !backendFacade.projects || typeof backendFacade.projects.openFromManifest !== 'function') {
              window.alert('Project manifests are not supported in this environment.')
              return
            }
            const result = await backendFacade.projects.openFromManifest(currentManifest, files)
            const sourceId = result && (result.sourceId || result.name || null)
            try {
              const store = getWorkspaceStore()
              if (store && typeof store.getActiveWorkspace === 'function' &&
                typeof store.setWorkspaceSource === 'function' && sourceId) {
                const ws = store.getActiveWorkspace()
                if (ws && ws.id) {
                  store.setWorkspaceSource(ws.id, sourceId)
                }
              }
            } catch (_) {}
          }
          renderSources(root)
          renderDatabases(root)
        } catch (error) {
          const msg = error && error.message ? error.message : String(error)
          window.alert('Failed to open project manifest: ' + msg)
          try {
            const norm = String(msg || '').toLowerCase()
            const issueType = norm.includes('missing') || norm.includes('not found')
              ? 'project-files-missing'
              : 'project-import-failed'
            window.__SQLiteNotebookRecordIssue?.({
              type: issueType,
              where: 'attachSourcesActions.openProject',
              message: msg
            })
          } catch (_) {}
        } finally {
          currentManifest = null
        }
      })
    }

    if (exportBtn) {
      exportBtn.addEventListener('click', async (event) => {
        event.preventDefault()
        event.stopPropagation()
        try {
          const backendFacade = window.SQLiteBackend
          const activeSource = backendFacade && backendFacade.getActiveSource
            ? backendFacade.getActiveSource()
            : null
          if (!activeSource) {
            window.alert('No active source selected for export.')
            return
          }
          const svc = window.SQLiteNotebookProjectService
          let res = null
          if (svc && typeof svc.exportProject === 'function') {
            res = await svc.exportProject({ projectName: activeSource })
          } else if (backendFacade && backendFacade.projects && typeof backendFacade.projects.exportManifest === 'function') {
            res = await backendFacade.projects.exportManifest({ projectName: activeSource })
          } else {
            window.alert('Project manifest export is not available in this environment.')
            return
          }
          if (!res || res.ok === false) {
            const msg = res && res.error ? res.error : 'Unable to export project manifest.'
            window.alert(msg)
            return
          }
          const manifest = res.manifest || {}
          const json = JSON.stringify(manifest, null, 2)
          const blob = new Blob([json], { type: 'application/json' })
          const url = URL.createObjectURL(blob)
          const a = document.createElement('a')
          a.href = url
          a.download = (manifest.projectName || activeSource || 'project') + '.json'
          document.body.appendChild(a)
          a.click()
          setTimeout(() => {
            try {
              document.body.removeChild(a)
              URL.revokeObjectURL(url)
            } catch (_) {}
          }, 0)
        } catch (error) {
          const msg = error && error.message ? error.message : String(error)
          window.alert('Failed to export project manifest: ' + msg)
        }
      })
    }

    if (reconnectBtn && manifestInput && folderInput) {
      reconnectBtn.addEventListener('click', (event) => {
        event.preventDefault()
        event.stopPropagation()
        try { manifestInput.value = '' } catch (_) {}
        try { folderInput.value = '' } catch (_) {}
        const store = getWorkspaceStore()
        const ws = store && typeof store.getActiveWorkspace === 'function'
          ? store.getActiveWorkspace()
          : null
        const project = ws && ws.project
        if (!project || !project.projectName) {
          window.alert('No project information recorded for the active workspace. Use "Import project…" to attach a manifest.')
        } else {
          try {
            window.LogService?.logInfo?.('SQLiteNotebookSidebar', 'reconnectProject:click', {
              workspaceId: ws && ws.id,
              projectName: project.projectName,
              manifestPath: project.manifestPath || null
            })
          } catch (_) {}
        }
        // Reuse the standard import flow so the user can reselect the
        // manifest and underlying folder when reconnecting a project.
        currentManifest = null
        manifestInput.click()
      })
    }
  }

  function renderSidebar (container) {
    if (!container) return
    let root = container.querySelector('.sqlite-notebook-sidebar-root')
    if (!root) {
      root = document.createElement('div')
      root.className = 'sqlite-notebook-sidebar-root'
      root.innerHTML = `
        <div class="sqlite-notebook-sidebar-header">
          <span>SQLite Notebook</span>
          <span class="sqlite-notebook-issues-header">
            <button type="button" id="sqlite-notebook-issues-toggle" class="sqlite-notebook-issues-toggle" title="Show data source issues">Issues</button>
            <span id="sqlite-notebook-issues-count" class="sqlite-notebook-issues-count"></span>
          </span>
        </div>
        <div class="sqlite-notebook-sidebar-section-title" data-section="workspaces">Workspaces</div>
        <div class="sqlite-notebook-workspace-list"></div>
        <div class="sqlite-notebook-workspace-actions">
          <button type="button" id="sqlite-notebook-workspace-add-btn" class="sqlite-notebook-btn-secondary">+ New</button>
          <button type="button" id="sqlite-notebook-workspace-export-btn" class="sqlite-notebook-btn-secondary">Export</button>
          <button type="button" id="sqlite-notebook-workspace-import-btn" class="sqlite-notebook-btn-secondary">Import</button>
          <input type="file" id="sqlite-notebook-workspace-import-input" accept=".json,application/json" style="display:none">
        </div>
        <div class="sqlite-notebook-sidebar-section-title" data-section="sources">Workbook sources</div>
        <div class="sqlite-notebook-sources"></div>
        <div class="sqlite-notebook-sidebar-section-title" data-section="databases">Databases</div>
        <div class="sqlite-notebook-db-tree"></div>
      `
      container.appendChild(root)
    }

    renderFileLoader(root)  // ADR-081: File drop zone for WASM loading
    renderIssuesUI(root)
    attachSidebarRootContextMenu(root)
    renderWorkspaceList(root)
    attachWorkspaceActions(root)
    attachWorkbookActions(root)
    attachSourcesActions(root)
    attachDebugMemoryButton(root)
    renderSources(root)
    renderDatabases(root)
    // Preload workbook catalog (Sheets + Named ranges) so that when the
    // user opens the "Workbook sources" section the lists are typically
    // already available and served from cache.
    void renderWorkbookSheets(root)
    void renderWorkbookNamedRanges(root)
    // Default accordion focus to "Workspaces"; "Workbook sources" remains
    // collapsed until the user explicitly expands it.
    if (!uiState.accordionActiveSectionId) {
      uiState.accordionActiveSectionId = 'workspaces'
    }
    setupSidebarAccordion(root)

    if (typeof window !== 'undefined') {
      window.SQLiteNotebookTestHooks = window.SQLiteNotebookTestHooks || {}
      window.SQLiteNotebookTestHooks.normalizeSnapshotToDatasetInput = normalizeSnapshotToDatasetInput
      window.SQLiteNotebookFullLoadSource = function (sourceId) {
        return fullLoadWorkbookSource(null, sourceId)
      }
    }
  }

  const sqliteNotebookView = {
    mount (container, ctx) {
      void ctx
      const node = document.getElementById('sqlite-notebook-tree-node')
      if (node) node.style.display = 'block'
      const target = document.getElementById('sqlite-notebook-children') || container
      if (!target) return
      renderSidebar(target)
    },
    update (ctx) {
      void ctx
      const container = document.getElementById('sqlite-notebook-children')
      if (!container) return
      renderSidebar(container)
    },
    unmount (container) {
      void container
      try {
        removeExplorerContextMenus()
      } catch (_) {}
      uiState.renamingId = null
      uiState.pendingDeleteId = null
      uiState.fileLoading = false
      uiState.issuesVisible = false
      try {
        const roots = document.querySelectorAll('.sqlite-notebook-sidebar-root')
        roots.forEach((root) => {
          try {
            root.remove()
          } catch (_) {}
        })
      } catch (_) {}
    }
  }

  window.ModuleViews['sqlite-notebook'] = sqliteNotebookView
  window.ModuleViews['sqlite-notebook-sidebar'] = sqliteNotebookView
  try {
    window.__SQLiteNotebookRecordIssue = recordIssue
  } catch (_) {}

  ;(function registerSQLiteNotebookTreeSlot () {
    if (typeof window === 'undefined') return
    const registry = window.treeRegistry || window.resolveSharedTreeRegistry?.()
    if (!registry || typeof registry.register !== 'function') return

    function isModuleEnabled () {
      const moduleRegistry = window.ModuleRegistry
      if (!moduleRegistry || typeof moduleRegistry.isEnabled !== 'function') return true
      try {
        return !!moduleRegistry.isEnabled('sqlite-notebook')
      } catch (_) {
        return true
      }
    }

    function notifyTreeHost () {
      try {
        window.treeHostManager?.updateSlot?.('sqlite-notebook', {
          pluginState: window.pluginState
        })
      } catch (_) {}
    }

    function createModulesChangedHandle () {
      let started = false

      const start = () => {
        if (started) return
        started = true
        try { window.addEventListener('modules:changed', notifyTreeHost) } catch (_) {}
        try { window.__SQLiteNotebookSlotModuleChangedBound = true } catch (_) {}
      }

      const dispose = () => {
        if (!started) return
        started = false
        try { window.removeEventListener('modules:changed', notifyTreeHost) } catch (_) {}
        try { window.__SQLiteNotebookSlotModuleChangedBound = false } catch (_) {}
      }

      return { start, dispose }
    }

    try { window.__SQLiteNotebookSlotModuleChangedHandle?.dispose?.() } catch (_) {}
    window.__SQLiteNotebookSlotModuleChangedHandle = createModulesChangedHandle()
    try { window.__SQLiteNotebookSlotModuleChangedHandle.start() } catch (_) {}

    if (typeof registry.getDescriptor === 'function' && registry.getDescriptor('sqlite-notebook')) {
      try { notifyTreeHost() } catch (_) {}
      return
    }

    try {
      registry.register({
        id: 'sqlite-notebook',
        priority: 95,
        requiresData: false,
        activateOnView: ['sqlite-notebook'],
        getPresence: () => ({ hasContent: isModuleEnabled() }),
        factory: () => ({
          mount: (domRefs, context) => {
            try {
              if (!isModuleEnabled()) return
              window.ModuleViews?.['sqlite-notebook']?.mount?.(domRefs?.container, context)
            } catch (error) {
              console.error('[SQLiteNotebook] Failed to mount tree slot', error)
            }
          },
          update: (context) => {
            try {
              if (!isModuleEnabled()) return
              window.ModuleViews?.['sqlite-notebook']?.update?.(context)
            } catch (error) {
              console.error('[SQLiteNotebook] Failed to update tree slot', error)
            }
          },
          unmount: (domRefs) => {
            try {
              window.ModuleViews?.['sqlite-notebook']?.unmount?.(domRefs?.container)
            } catch (error) {
              console.error('[SQLiteNotebook] Failed to unmount tree slot', error)
            }
          }
        })
      })
      notifyTreeHost()
    } catch (error) {
      console.error('[SQLiteNotebook] Tree slot registration failed', error)
    }
  })()
})()
