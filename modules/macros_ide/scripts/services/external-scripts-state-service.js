;(function () {
  if (typeof window === 'undefined') return

  const DEFAULT_KEY = 'macros_external_scripts_state_v1'

  function safeParse (text) {
    if (!text) return null
    try {
      return JSON.parse(text)
    } catch (_) {
      return null
    }
  }

  class ExternalScriptsStateService {
    constructor (options = {}) {
      this.key = options.key || DEFAULT_KEY
    }

    /**
     * Loads snapshot from localStorage.
     * @returns {Object|null}
     */
    loadFromStorage () {
      try {
        if (typeof localStorage === 'undefined') return null
        const raw = localStorage.getItem(this.key)
        const parsed = safeParse(raw)
        if (!parsed || typeof parsed !== 'object') return null

        // Backwards compatibility: accept older snapshots that may not have
        // an explicit version field but do contain importedMacros.
        if (typeof parsed.version !== 'number') {
          if (parsed.importedMacros && typeof parsed.importedMacros === 'object') {
            return {
              version: 0,
              persistenceMode: parsed.persistenceMode || 'full',
              sources: Array.isArray(parsed.sources) ? parsed.sources : [],
              importedMacros: parsed.importedMacros
            }
          }
          return null
        }

        return parsed
      } catch (error) {
        window.debug?.error?.('ExternalScriptsStateService', 'loadFromStorage failed', error)
        return null
      }
    }

    /**
     * Saves snapshot to localStorage.
     * Caller is responsible for enforcing size limits and persistenceMode.
     * @param {Object} snapshot
     */
    saveToStorage (snapshot) {
      try {
        if (typeof localStorage === 'undefined') return
        const text = JSON.stringify(snapshot || {})
        localStorage.setItem(this.key, text)
      } catch (error) {
        window.debug?.error?.('ExternalScriptsStateService', 'saveToStorage failed', error)
      }
    }

    /**
     * Clears stored snapshot.
     */
    resetStorage () {
      try {
        if (typeof localStorage === 'undefined') return
        localStorage.removeItem(this.key)
      } catch (error) {
        window.debug?.error?.('ExternalScriptsStateService', 'resetStorage failed', error)
      }
    }
  }

  window.ExternalScriptsStateService = ExternalScriptsStateService
})()
