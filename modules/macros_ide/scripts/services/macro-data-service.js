/**
 * @fileoverview Macro-friendly adapter for R7DataService
 * @description Provides convenience helpers for macros to load sources and run
 *              SQL against the WASM-backed SQLite data service.
 *
 * ADR references:
 * - ADR-084: WASM Data Service Replaces SliderDataSDK Bridge
 */

;(function () {
  'use strict'

  function getService () {
    if (typeof window === 'undefined') return null
    return window.R7DataService || null
  }

  function normalizeResult (response) {
    if (!response || typeof response !== 'object') {
      return {
        ok: false,
        error: { message: 'Unknown response from data service', code: 'invalid-response' }
      }
    }
    if (response.ok === false) {
      return {
        ok: false,
        error: response.error || { message: 'Unknown error', code: 'unknown' }
      }
    }
    return response
  }

  const MacroDataService = {
    /**
     * Loads a new data source from a File and makes it available to the backend.
     *
     * @param {File} file - File object selected by the user
     * @param {Object} [options] - Optional loader options
     * @returns {Promise<{ok:boolean,source?:Object,error?:Object}>}
     */
    async loadSourceFromFile (file, options) {
      const svc = getService()
      if (!svc) {
        return {
          ok: false,
          error: { message: 'R7DataService not available', code: 'service-missing' }
        }
      }
      const response = await svc.loadSourceFromFile(file, options || {})
      return normalizeResult(response)
    },

    /**
     * Ensures the WASM backend is ready and some source is available.
     * If no active source is attached but sources exist, attaches the first.
     * Returns a normalized { ok, error? } result.
     */
    async ensureReady () {
      const svc = getService()
      if (!svc) {
        return {
          ok: false,
          error: { message: 'R7DataService not available', code: 'service-missing' }
        }
      }

      const backendOk = await svc.ensureBackend()
      if (!backendOk) {
        return {
          ok: false,
          error: { message: 'SQLite backend not available', code: 'backend-unavailable' }
        }
      }

      const sources = svc.listSources() || []
      if (!sources.length) {
        return {
          ok: false,
          error: { message: 'No data sources loaded', code: 'no-sources' }
        }
      }

      const active = svc.getActiveSource()
      if (!active && sources[0] && sources[0].name) {
        svc.attachSource(sources[0].name)
      }

      return { ok: true }
    },

    /**
     * Runs SQL against the current active source.
     * Applies automatic paging unless options.paging.auto === false.
     *
     * @param {string} sql SQL text
     * @param {Object} [options] Additional options
     * @returns {Promise<{ok:boolean,result?:Object,error?:Object,paging?:Object}>}
     */
    async runSql (sql, options) {
      const ready = await this.ensureReady()
      if (!ready.ok) return ready

      const svc = getService()
      if (!svc) {
        return {
          ok: false,
          error: { message: 'R7DataService not available', code: 'service-missing' }
        }
      }

      const response = await svc.runQuery(sql, options || {})
      return normalizeResult(response)
    },

    /**
     * Returns a small preview of a table by name using a SELECT with paging.
     *
     * @param {string} tableName Table or dataset name
     * @param {Object} [options] Optional options ({ page?, pageSize? })
     * @returns {Promise<{ok:boolean,result?:Object,error?:Object,paging?:Object}>}
     */
    async previewTable (tableName, options) {
      if (!tableName) {
        return {
          ok: false,
          error: { message: 'Table name is required', code: 'invalid-args' }
        }
      }
      const escaped = String(tableName).replace(/\"/g, '""')
      const sql = `SELECT * FROM "${escaped}"`
      const paging = Object.assign({ page: 0, pageSize: 100, auto: true }, options && options.paging)
      return this.runSql(sql, { paging })
    }
  }

  if (typeof window !== 'undefined') {
    if (!window.MacroDataService) {
      window.MacroDataService = MacroDataService
    }
    try { window.CommonNamespaceUtils?.exposeToCommonR7Code?.('MacroDataService', MacroDataService) } catch (_) {}
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = MacroDataService
  }
})()
