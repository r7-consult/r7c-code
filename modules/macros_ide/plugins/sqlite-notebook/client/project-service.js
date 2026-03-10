;(function () {
  'use strict'

  function getWorkspaceStore () {
    return window.SQLiteNotebookWorkspaceStore || null
  }

  function getActiveWorkspaceId () {
    const store = getWorkspaceStore()
    if (!store || typeof store.getActiveWorkspace !== 'function') return null
    const ws = store.getActiveWorkspace()
    return ws && ws.id ? ws.id : null
  }

  async function openProject (manifest, fileMap) {
    const backend = window.SQLiteBackend
    const projects = backend && backend.projects
    if (!projects || typeof projects.openFromManifest !== 'function') {
      throw new Error('Project manifest import is not available in this environment')
    }
    const result = await projects.openFromManifest(manifest, fileMap)
    const sourceId = result && (result.sourceId || result.name || null)

    const store = getWorkspaceStore()
    const wsId = getActiveWorkspaceId()
    if (store && wsId && typeof store.setWorkspaceSource === 'function' && sourceId) {
      store.setWorkspaceSource(wsId, sourceId)
    }
    if (store && wsId && typeof store.setWorkspaceProject === 'function') {
      store.setWorkspaceProject(wsId, {
        projectName: manifest && manifest.projectName ? String(manifest.projectName) : null,
        manifestPath: manifest && manifest.__fileName ? String(manifest.__fileName) : null,
        lastExportedAt: null
      })
    }
    return result
  }

  async function exportProject (options) {
    const backend = window.SQLiteBackend
    const projects = backend && backend.projects
    if (!projects || typeof projects.exportManifest !== 'function') {
      return { ok: false, error: 'project-manifest-export-unavailable' }
    }
    const res = await projects.exportManifest(options || {})
    const store = getWorkspaceStore()
    const wsId = getActiveWorkspaceId()
    if (res && res.ok && store && wsId && typeof store.setWorkspaceProject === 'function') {
      store.setWorkspaceProject(wsId, {
        projectName: res.manifest && res.manifest.projectName ? String(res.manifest.projectName) : null,
        manifestPath: null,
        lastExportedAt: Date.now()
      })
    }
    return res
  }

  try {
    window.SQLiteNotebookProjectService = window.SQLiteNotebookProjectService || {}
    if (!window.SQLiteNotebookProjectService.openProject) {
      window.SQLiteNotebookProjectService.openProject = openProject
    }
    if (!window.SQLiteNotebookProjectService.exportProject) {
      window.SQLiteNotebookProjectService.exportProject = exportProject
    }
  } catch (_) {}
})()

