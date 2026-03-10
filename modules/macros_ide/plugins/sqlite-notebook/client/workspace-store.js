;(function () {
  const WORKSPACES_KEY = 'sqliteNotebook.workspaces.v1'
  const WORKSPACES_META_KEY = 'sqliteNotebook.workspaces.meta.v1'
  const ACTIVE_KEY = 'sqliteNotebook.activeWorkspaceId.v1'
  const WORKBOOK_SOURCES_KEY = 'sqliteNotebook.workbookSources.v1'
  const SERVICE_MACRO_NAME = 'wrk_srv_sqlite_notebook'
  const MAX_WORKBOOK_SOURCES = 200

  const state = {
    workspaces: [],
    workbookSourcesById: {},
    activeWorkspaceId: null,
    initialized: false
  }

  let macroPersistTimer = null
  let pendingMacroSnapshot = null

  function makeWorkspaceId () {
    try {
      return `ws-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
    } catch (_) {
      return `ws-${Date.now()}`
    }
  }

  function getMacroWorkspace () {
    if (typeof window === 'undefined') return null
    return window.MacroWorkspace || null
  }

  function normalizeWorkspace (ws) {
    return {
      id: ws && ws.id ? String(ws.id) : makeWorkspaceId(),
      name: typeof ws?.name === 'string' && ws.name.trim() ? ws.name.trim() : 'Workspace',
      // Optional default data source for this workspace (multi-source workflows).
      sourceId: typeof ws?.sourceId === 'string' && ws.sourceId.trim() ? ws.sourceId.trim() : null,
      cells: normalizeCellsArray(ws?.cells),
      project: ws && typeof ws.project === 'object' && ws.project !== null
        ? {
            projectName: typeof ws.project.projectName === 'string' ? ws.project.projectName : null,
            manifestPath: typeof ws.project.manifestPath === 'string' ? ws.project.manifestPath : null,
            lastExportedAt: typeof ws.project.lastExportedAt === 'number' ? ws.project.lastExportedAt : null
          }
        : null
    }
  }

  function normalizeCellsArray (cells) {
    if (!Array.isArray(cells)) return []
    return cells.map((c) => ({
      sql: typeof c?.sql === 'string' ? c.sql : ''
    }))
  }

  function snapshotWorkspace (ws) {
    return {
      id: ws.id,
      name: ws.name,
      sourceId: ws.sourceId || null,
      cells: normalizeCellsArray(ws.cells),
      project: ws.project || null
    }
  }

  function loadFromServiceMacro () {
    const macroWorkspace = getMacroWorkspace()
    if (!macroWorkspace || typeof macroWorkspace.readMacroSourceByName !== 'function') {
      return null
    }
    try {
      const src = macroWorkspace.readMacroSourceByName(SERVICE_MACRO_NAME)
      if (!src || typeof src.code !== 'string' || !src.code.trim()) {
        return null
      }
      const parsed = JSON.parse(src.code)
      if (!parsed || parsed.kind !== 'sqlite-notebook-workspaces') {
        return null
      }
      const updatedAt = typeof parsed.updatedAt === 'number' ? parsed.updatedAt : null
      const list = Array.isArray(parsed.workspaces) ? parsed.workspaces : []
      if (!list.length) return null
      const activeId = typeof parsed.activeWorkspaceId === 'string' ? parsed.activeWorkspaceId : null
      const workbookSourcesById = parsed && typeof parsed.workbookSourcesById === 'object'
        ? parsed.workbookSourcesById
        : {}
      return {
        activeWorkspaceId: activeId,
        workspaces: list,
        workbookSourcesById,
        updatedAt
      }
    } catch (_) {
      return null
    }
  }

  function saveToServiceMacro (snapshot) {
    const macroWorkspace = getMacroWorkspace()
    if (!macroWorkspace || typeof macroWorkspace.writeMacroSourceByName !== 'function') {
      return
    }
    const workspaces = Array.isArray(snapshot && snapshot.workspaces) ? snapshot.workspaces : []
    const workbookSourcesById = snapshot && typeof snapshot.workbookSourcesById === 'object'
      ? snapshot.workbookSourcesById
      : null
    const activeId = snapshot && typeof snapshot.activeWorkspaceId === 'string'
      ? snapshot.activeWorkspaceId
      : null
    let code = ''
    try {
      const payload = {
        kind: 'sqlite-notebook-workspaces',
        version: 1,
        updatedAt: Date.now(),
        activeWorkspaceId: activeId,
        workspaces
      }
      if (workbookSourcesById && Object.keys(workbookSourcesById).length) {
        payload.workbookSourcesById = workbookSourcesById
      }
      code = JSON.stringify(payload, null, 2)
    } catch (_) {
      return
    }
    try {
      const result = macroWorkspace.writeMacroSourceByName(SERVICE_MACRO_NAME, code)
      if (result && typeof result.then === 'function') {
        result.then(function () {}).catch(function () {})
      }
    } catch (_) {}
  }

  function ensureInitialized () {
    if (state.initialized) return
    state.initialized = true
    state.workspaces = []
    state.workbookSourcesById = {}
    state.activeWorkspaceId = null

    let localUpdatedAt = 0

    try {
      const raw = window.localStorage?.getItem(WORKSPACES_KEY)
      if (raw) {
        const parsed = JSON.parse(raw)
        if (Array.isArray(parsed)) {
          state.workspaces = parsed.map((ws) => normalizeWorkspace(ws))
        }
      }
    } catch (_) {}

    try {
      const active = window.localStorage?.getItem(ACTIVE_KEY)
      if (active && typeof active === 'string') {
        state.activeWorkspaceId = active
      }
    } catch (_) {}

    try {
      const metaRaw = window.localStorage?.getItem(WORKSPACES_META_KEY)
      if (metaRaw) {
        const meta = JSON.parse(metaRaw)
        if (meta && typeof meta.updatedAt === 'number') {
          localUpdatedAt = meta.updatedAt
        }
      }
    } catch (_) {}

    try {
      const sourcesRaw = window.localStorage?.getItem(WORKBOOK_SOURCES_KEY)
      if (sourcesRaw) {
        const parsedSources = JSON.parse(sourcesRaw)
        if (parsedSources && typeof parsedSources === 'object') {
          state.workbookSourcesById = parsedSources
        }
      }
    } catch (_) {}

    // Best-effort hydration from document-scoped service macro.
    // If macro data exists, prefer it over localStorage when it is newer so
    // workspaces travel with the document but recent browser-only edits are preserved.
    try {
      const macroSnapshot = loadFromServiceMacro()
      if (macroSnapshot && Array.isArray(macroSnapshot.workspaces) && macroSnapshot.workspaces.length) {
        const macroUpdatedAt = typeof macroSnapshot.updatedAt === 'number' ? macroSnapshot.updatedAt : 0
        const shouldUseMacro = !state.workspaces.length || macroUpdatedAt >= localUpdatedAt
        if (shouldUseMacro) {
          state.workspaces = macroSnapshot.workspaces.map((ws) => normalizeWorkspace(ws))
          if (macroSnapshot.workbookSourcesById && typeof macroSnapshot.workbookSourcesById === 'object') {
            state.workbookSourcesById = macroSnapshot.workbookSourcesById
          }
          if (macroSnapshot.activeWorkspaceId &&
            state.workspaces.some((ws) => ws.id === macroSnapshot.activeWorkspaceId)) {
            state.activeWorkspaceId = macroSnapshot.activeWorkspaceId
          }
          try {
            window.debug?.info?.('SQLiteNotebookWorkspaceStore', 'ensureInitialized:hydrateFromMacro', {
              macroUpdatedAt,
              localUpdatedAt,
              count: state.workspaces.length,
              activeWorkspaceId: state.activeWorkspaceId
            })
            window.LogService?.logInfo?.('SQLiteNotebookWorkspaceStore', 'ensureInitialized:hydrateFromMacro', {
              macroUpdatedAt,
              localUpdatedAt,
              count: state.workspaces.length,
              activeWorkspaceId: state.activeWorkspaceId
            })
          } catch (_) {}
        } else {
          try {
            window.debug?.info?.('SQLiteNotebookWorkspaceStore', 'ensureInitialized:keepLocalOverMacro', {
              macroUpdatedAt,
              localUpdatedAt,
              count: state.workspaces.length,
              activeWorkspaceId: state.activeWorkspaceId
            })
            window.LogService?.logInfo?.('SQLiteNotebookWorkspaceStore', 'ensureInitialized:keepLocalOverMacro', {
              macroUpdatedAt,
              localUpdatedAt,
              count: state.workspaces.length,
              activeWorkspaceId: state.activeWorkspaceId
            })
          } catch (_) {}
        }
      }
    } catch (_) {}

    if (!state.workspaces.length) {
      const ws = {
        id: makeWorkspaceId(),
        name: 'Default',
        cells: []
      }
      state.workspaces.push(ws)
      state.activeWorkspaceId = ws.id
      try {
        window.debug?.info?.('SQLiteNotebookWorkspaceStore', 'ensureInitialized:createDefault', { id: ws.id })
        window.LogService?.logInfo?.('SQLiteNotebookWorkspaceStore', 'ensureInitialized:createDefault', { id: ws.id })
      } catch (_) {}
      persist()
    } else if (!state.workspaces.some((ws) => ws.id === state.activeWorkspaceId)) {
      state.activeWorkspaceId = state.workspaces[0].id
      try {
        window.debug?.info?.('SQLiteNotebookWorkspaceStore', 'ensureInitialized:repairActiveId', { activeWorkspaceId: state.activeWorkspaceId })
        window.LogService?.logInfo?.('SQLiteNotebookWorkspaceStore', 'ensureInitialized:repairActiveId', { activeWorkspaceId: state.activeWorkspaceId })
      } catch (_) {}
      persist()
    }
  }

  function persist () {
    let snapshot = null
    try {
      const now = Date.now()
      const payload = state.workspaces.map((ws) => snapshotWorkspace(ws))
      window.localStorage?.setItem(WORKSPACES_KEY, JSON.stringify(payload))
      try {
        const sourcesSnapshot = cloneWorkbookSources()
        window.localStorage?.setItem(WORKBOOK_SOURCES_KEY, JSON.stringify(sourcesSnapshot))
      } catch (_) {}
      if (state.activeWorkspaceId) {
        window.localStorage?.setItem(ACTIVE_KEY, state.activeWorkspaceId)
      }
      try {
        window.localStorage?.setItem(WORKSPACES_META_KEY, JSON.stringify({ updatedAt: now }))
      } catch (_) {}
      snapshot = {
        activeWorkspaceId: state.activeWorkspaceId,
        workspaces: payload,
        workbookSourcesById: cloneWorkbookSources(),
        updatedAt: now
      }
      try {
        window.debug?.info?.('SQLiteNotebookWorkspaceStore', 'persist:localStorage', { count: payload.length, activeWorkspaceId: state.activeWorkspaceId })
        window.LogService?.logInfo?.('SQLiteNotebookWorkspaceStore', 'persist:localStorage', { count: payload.length, activeWorkspaceId: state.activeWorkspaceId })
      } catch (_) {}
    } catch (_) {}
    try {
      if (!snapshot) {
        const now = Date.now()
        snapshot = {
          activeWorkspaceId: state.activeWorkspaceId,
          workspaces: cloneWorkspaces(),
          workbookSourcesById: cloneWorkbookSources(),
          updatedAt: now
        }
      }
      pendingMacroSnapshot = snapshot
      if (macroPersistTimer) {
        clearTimeout(macroPersistTimer)
      }
      macroPersistTimer = setTimeout(() => {
        try {
          if (pendingMacroSnapshot) {
            saveToServiceMacro(pendingMacroSnapshot)
          }
        } catch (_) {}
        macroPersistTimer = null
      }, 300)
    } catch (_) {}
  }

  function cloneWorkspaces () {
    return state.workspaces.map((ws) => snapshotWorkspace(ws))
  }

  function cloneWorkbookSources () {
    const sources = state.workbookSourcesById && typeof state.workbookSourcesById === 'object'
      ? state.workbookSourcesById
      : {}
    const copy = {}
    Object.keys(sources).forEach((id) => {
      const meta = sources[id] || {}
      const next = Object.assign({}, meta)
      if (!next.id) {
        next.id = id
      }
      copy[id] = next
    })
    return copy
  }

  function getState () {
    ensureInitialized()
    return {
      workspaces: cloneWorkspaces(),
      activeWorkspaceId: state.activeWorkspaceId
    }
  }

  function getActiveWorkspace () {
    ensureInitialized()
    if (!state.workspaces.length) return null
    let ws = state.workspaces.find((w) => w.id === state.activeWorkspaceId) || null
    if (!ws) {
      ws = state.workspaces[0]
      state.activeWorkspaceId = ws.id
      persist()
    }
    return snapshotWorkspace(ws)
  }

  function pruneWorkbookSources () {
    const sources = state.workbookSourcesById
    if (!sources || typeof sources !== 'object') return
    const ids = Object.keys(sources)
    if (ids.length <= MAX_WORKBOOK_SOURCES) return
    ids.sort((a, b) => {
      const av = sources[a] && typeof sources[a].updatedAt === 'number' ? sources[a].updatedAt : 0
      const bv = sources[b] && typeof sources[b].updatedAt === 'number' ? sources[b].updatedAt : 0
      return av - bv
    })
    const removeCount = ids.length - MAX_WORKBOOK_SOURCES
    for (let i = 0; i < removeCount; i++) {
      try { delete sources[ids[i]] } catch (_) {}
    }
  }

  function setActiveWorkspace (id) {
    ensureInitialized()
    if (!id) return
    const exists = state.workspaces.some((ws) => ws.id === id)
    if (!exists) return
    state.activeWorkspaceId = id
    try {
      window.debug?.info?.('SQLiteNotebookWorkspaceStore', 'setActiveWorkspace', { id })
      window.LogService?.logInfo?.('SQLiteNotebookWorkspaceStore', 'setActiveWorkspace', { id })
    } catch (_) {}
    persist()
  }

  function createWorkspace (name) {
    ensureInitialized()
    const ws = {
      id: makeWorkspaceId(),
      name: typeof name === 'string' && name.trim() ? name.trim() : 'Workspace',
      sourceId: null,
      cells: []
    }
    state.workspaces.push(ws)
    state.activeWorkspaceId = ws.id
    try {
      window.debug?.info?.('SQLiteNotebookWorkspaceStore', 'createWorkspace', { id: ws.id, name: ws.name })
      window.LogService?.logInfo?.('SQLiteNotebookWorkspaceStore', 'createWorkspace', { id: ws.id, name: ws.name })
    } catch (_) {}
    persist()
    return getActiveWorkspace()
  }

  function renameWorkspace (id, name) {
    ensureInitialized()
    if (!id || !name) return
    const ws = state.workspaces.find((w) => w.id === id)
    if (!ws) return
    const prevName = ws.name
    ws.name = name.trim() || 'Workspace'
    try {
      window.debug?.info?.('SQLiteNotebookWorkspaceStore', 'renameWorkspace', { id, prevName, nextName: ws.name })
      window.LogService?.logInfo?.('SQLiteNotebookWorkspaceStore', 'renameWorkspace', { id, prevName, nextName: ws.name })
    } catch (_) {}
    persist()
  }

  function duplicateWorkspace (id) {
    ensureInitialized()
    const ws = state.workspaces.find((w) => w.id === id)
    if (!ws) return null
    const clone = {
      id: makeWorkspaceId(),
      name: `${ws.name || 'Workspace'} (copy)`,
      sourceId: ws.sourceId || null,
      cells: normalizeCellsArray(ws.cells),
      project: ws.project || null
    }
    state.workspaces.push(clone)
    state.activeWorkspaceId = clone.id
    try {
      window.debug?.info?.('SQLiteNotebookWorkspaceStore', 'duplicateWorkspace', { sourceId: id, cloneId: clone.id })
      window.LogService?.logInfo?.('SQLiteNotebookWorkspaceStore', 'duplicateWorkspace', { sourceId: id, cloneId: clone.id })
    } catch (_) {}
    persist()
    return getActiveWorkspace()
  }

  function deleteWorkspace (id) {
    ensureInitialized()
    if (!id) return
    const total = state.workspaces.length
    if (!total) return
    const idx = state.workspaces.findIndex((w) => w.id === id)
    if (idx === -1) return

    if (total === 1) {
      // Replace the last workspace with a fresh default so "delete" behaves intuitively.
      const ws = {
        id: makeWorkspaceId(),
        name: 'Default',
        cells: []
      }
      state.workspaces = [ws]
      state.activeWorkspaceId = ws.id
      try {
        window.debug?.info?.('SQLiteNotebookWorkspaceStore', 'deleteWorkspace:resetToDefault', { deletedId: id, newId: ws.id })
        window.LogService?.logInfo?.('SQLiteNotebookWorkspaceStore', 'deleteWorkspace:resetToDefault', { deletedId: id, newId: ws.id })
      } catch (_) {}
      persist()
      return
    }

    const remaining = state.workspaces.filter((w) => w.id !== id)
    if (!remaining.length) return
    state.workspaces = remaining
    if (!state.workspaces.some((w) => w.id === state.activeWorkspaceId)) {
      state.activeWorkspaceId = state.workspaces[0].id
    }
    try {
      window.debug?.info?.('SQLiteNotebookWorkspaceStore', 'deleteWorkspace:remove', { deletedId: id, activeWorkspaceId: state.activeWorkspaceId, remaining: state.workspaces.length })
      window.LogService?.logInfo?.('SQLiteNotebookWorkspaceStore', 'deleteWorkspace:remove', { deletedId: id, activeWorkspaceId: state.activeWorkspaceId, remaining: state.workspaces.length })
    } catch (_) {}
    persist()
  }

  function saveCellsForActive (cells) {
    ensureInitialized()
    const ws = state.workspaces.find((w) => w.id === state.activeWorkspaceId)
    if (!ws) return
    ws.cells = normalizeCellsArray(cells)
    persist()
  }

  function buildExportPayload () {
    ensureInitialized()
    const payload = {
      kind: 'sqlite-notebook-workspaces',
      version: 1,
      exportedAt: new Date().toISOString(),
      activeWorkspaceId: state.activeWorkspaceId,
      workspaces: cloneWorkspaces()
    }
    const sources = cloneWorkbookSources()
    if (Object.keys(sources).length) {
      payload.workbookSourcesById = sources
    }
    return payload
  }

  function importFromPayload (payload) {
    ensureInitialized()
    if (!payload || payload.kind !== 'sqlite-notebook-workspaces') return false
    const list = Array.isArray(payload.workspaces) ? payload.workspaces : []
    const importedSources = payload && typeof payload.workbookSourcesById === 'object'
      ? payload.workbookSourcesById
      : null
    if (!list.length) return false

    const imported = list.map((ws) => normalizeWorkspace({
      id: makeWorkspaceId(),
      name: typeof ws?.name === 'string' && ws.name.trim() ? ws.name.trim() : 'Imported workspace',
      sourceId: ws && ws.sourceId,
      cells: ws && ws.cells,
      project: ws && ws.project
    }))

    if (!imported.length) return false

    state.workspaces = state.workspaces.concat(imported)
    if (importedSources) {
      state.workbookSourcesById = Object.assign({}, state.workbookSourcesById, importedSources)
    }
    if (!state.activeWorkspaceId && imported[0]) {
      state.activeWorkspaceId = imported[0].id
    }
    persist()
    return true
  }

  function setWorkspaceSource (id, sourceId) {
    ensureInitialized()
    if (!id) return
    const ws = state.workspaces.find((w) => w.id === id)
    if (!ws) return
    const prev = ws.sourceId || null
    const next = typeof sourceId === 'string' && sourceId.trim() ? sourceId.trim() : null
    if (prev === next) return
    ws.sourceId = next
    try {
      window.debug?.info?.('SQLiteNotebookWorkspaceStore', 'setWorkspaceSource', { id, prevSourceId: prev, nextSourceId: next })
      window.LogService?.logInfo?.('SQLiteNotebookWorkspaceStore', 'setWorkspaceSource', { id, prevSourceId: prev, nextSourceId: next })
    } catch (_) {}
    persist()
  }

  function setWorkspaceProject (id, project) {
    ensureInitialized()
    if (!id) return
    const ws = state.workspaces.find((w) => w.id === id)
    if (!ws) return
    const prev = ws.project || null
    const next = project && typeof project === 'object'
      ? {
          projectName: typeof project.projectName === 'string' ? project.projectName : null,
          manifestPath: typeof project.manifestPath === 'string' ? project.manifestPath : null,
          lastExportedAt: typeof project.lastExportedAt === 'number' ? project.lastExportedAt : null
        }
      : null
    ws.project = next
    try {
      window.debug?.info?.('SQLiteNotebookWorkspaceStore', 'setWorkspaceProject', { id, prev, next })
      window.LogService?.logInfo?.('SQLiteNotebookWorkspaceStore', 'setWorkspaceProject', {
        id,
        hasProject: !!next,
        projectName: next && next.projectName
      })
    } catch (_) {}
    persist()
  }

  function setWorkbookSourceMeta (meta) {
    ensureInitialized()
    if (!meta || !meta.id) return
    const id = String(meta.id)
    const prev = state.workbookSourcesById && state.workbookSourcesById[id]
    const next = Object.assign({}, prev || {}, meta, { id, updatedAt: Date.now() })
    state.workbookSourcesById[id] = next
    pruneWorkbookSources()
    try {
      window.debug?.info?.('SQLiteNotebookWorkspaceStore', 'setWorkbookSourceMeta', { id, meta: next })
      window.LogService?.logInfo?.('SQLiteNotebookWorkspaceStore', 'setWorkbookSourceMeta', { id, objectType: next.objectType, kind: next.kind })
    } catch (_) {}
    persist()
  }

  function getWorkbookSourceMeta (id) {
    ensureInitialized()
    if (!id) return null
    const key = String(id)
    const meta = state.workbookSourcesById && state.workbookSourcesById[key]
    return meta ? Object.assign({}, meta) : null
  }

  function listWorkbookSources () {
    ensureInitialized()
    const sources = cloneWorkbookSources()
    return Object.keys(sources).map((id) => sources[id])
  }

  const api = {
    getState,
    getActiveWorkspace,
    setActiveWorkspace,
    setWorkspaceSource,
    setWorkspaceProject,
    setWorkbookSourceMeta,
    getWorkbookSourceMeta,
    listWorkbookSources,
    createWorkspace,
    renameWorkspace,
    duplicateWorkspace,
    deleteWorkspace,
    saveCellsForActive,
    buildExportPayload,
    importFromPayload,
    // Debug/helper APIs for host-side validation (GLOBAL-LIFECYCLE-HOST-VALIDATION)
    hasPendingMacroPersist: function () {
      return !!macroPersistTimer
    },
    getDebugSnapshot: function () {
      return {
        workspacesCount: state.workspaces.length,
        activeWorkspaceId: state.activeWorkspaceId,
        hasPendingMacroPersist: !!macroPersistTimer
      }
    },
    dispose: function () {
      if (macroPersistTimer) {
        try { clearTimeout(macroPersistTimer) } catch (_) {}
        macroPersistTimer = null
      }
      pendingMacroSnapshot = null
      state.workspaces = []
      state.workbookSourcesById = {}
      state.activeWorkspaceId = null
      state.initialized = false
    }
  }

  try {
    window.SQLiteNotebookWorkspaceStore = api
  } catch (_) {}
})()
