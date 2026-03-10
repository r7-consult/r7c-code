;(function () {
  'use strict'

  const MAX_DATASET_SOURCES_CACHE = 200

  let datasetsCache = []
  let datasetsCacheUpdatedAt = 0
  let refreshInFlight = null
  let refreshToken = 0

  function trimDatasets (input) {
    if (!Array.isArray(input)) return []
    if (input.length <= MAX_DATASET_SOURCES_CACHE) return input
    return input.slice(-MAX_DATASET_SOURCES_CACHE)
  }

  function dispose () {
    refreshToken += 1
    datasetsCache = []
    datasetsCacheUpdatedAt = 0
    refreshInFlight = null
  }

  function getCatalogSnapshot () {
    const backend = window.SQLiteBackend
    const store = window.SQLiteNotebookWorkspaceStore

    const metaApi = backend && (backend.meta || backend)
    let datasets = datasetsCache
    if (metaApi && typeof metaApi.listDatasetSources === 'function') {
      try {
        const res = metaApi.listDatasetSources()
        if (res && typeof res.then === 'function') {
          if (!refreshInFlight) {
            const token = refreshToken
            refreshInFlight = res
              .then((out) => {
                if (refreshToken !== token) return datasetsCache
                const next = out && Array.isArray(out.datasets) ? out.datasets : []
                datasetsCache = trimDatasets(next)
                datasetsCacheUpdatedAt = Date.now()
                return datasetsCache
              })
              .catch(() => datasetsCache)
              .finally(() => {
                refreshInFlight = null
              })
          }
          datasets = datasetsCache
        } else if (res && Array.isArray(res.datasets)) {
          datasetsCache = trimDatasets(res.datasets)
          datasetsCacheUpdatedAt = Date.now()
          datasets = datasetsCache
        }
      } catch (_) {}
    }

    let workbookSources = []
    if (store && typeof store.listWorkbookSources === 'function') {
      try {
        const list = store.listWorkbookSources()
        if (Array.isArray(list)) {
          workbookSources = list
        }
      } catch (_) {}
    }

    const bySourceId = {}
    datasets.forEach((d) => {
      if (!d || !d.sourceId) return
      if (!bySourceId[d.sourceId]) {
        bySourceId[d.sourceId] = d
      }
    })

    return {
      datasets,
      workbookSources,
      bySourceId,
      datasetsUpdatedAt: datasetsCacheUpdatedAt
    }
  }

  try {
    window.SQLiteNotebookCatalog = window.SQLiteNotebookCatalog || {}
    if (typeof window.SQLiteNotebookCatalog.getCatalogSnapshot !== 'function') {
      window.SQLiteNotebookCatalog.getCatalogSnapshot = getCatalogSnapshot
    }
    if (typeof window.SQLiteNotebookCatalog.dispose !== 'function') {
      window.SQLiteNotebookCatalog.dispose = dispose
    }
  } catch (_) {}
})()
