;(function () {
  'use strict'

  /**
   * Compute the SQL-visible name for a table given workspace and engine
   * metadata. This keeps all naming/alias rules in one place so the tree
   * view, SQL insertion, and future macros stay consistent.
   *
   * @param {Object} params
   * @param {Object|null} params.workbookMeta Workspace-level metadata for the source
   * @param {Object|null} params.datasetMeta Engine-level dataset source metadata
   * @param {string} params.tableName Fallback table name from getDatabaseMetadata()
   * @returns {string}
   */
  function computeSqlName (params) {
    const workbookMeta = params && params.workbookMeta
    const datasetMeta = params && params.datasetMeta
    const defaultName = typeof params?.tableName === 'string' && params.tableName
      ? params.tableName
      : ''

    const technicalName = datasetMeta && datasetMeta.technicalName
    const displayName = datasetMeta && (datasetMeta.displayName || datasetMeta.sourceObjectName)

    // Current workbook sources honour the workspace alias first.
    if (workbookMeta && workbookMeta.kind === 'current-workbook') {
      return (
        workbookMeta.tableName ||
        displayName ||
        technicalName ||
        workbookMeta.objectName ||
        defaultName ||
        'table'
      )
    }

    // Current workbook datasets should prefer the engine technical name so
    // that renamed tables remain queryable even when no workspace meta is
    // available in the current render context.
    if (datasetMeta && datasetMeta.sourceType === 'current-workbook') {
      return technicalName || displayName || defaultName || 'table'
    }

    // File / project sources prefer displayName (manifest renames), then
    // the technical engine name, then the fallback from schema.
    if (displayName || technicalName || defaultName) {
      return displayName || technicalName || defaultName
    }

    return 'table'
  }

  try {
    window.SQLiteNotebookNaming = window.SQLiteNotebookNaming || {}
    if (typeof window.SQLiteNotebookNaming.computeSqlName !== 'function') {
      window.SQLiteNotebookNaming.computeSqlName = computeSqlName
    }
  } catch (_) {}
})()
