(function () {
  const DEFAULT_SETTINGS_KEY = 'macros_plugin_settings'

  function readRawSettings(storageKey) {
    try {
      const raw = localStorage.getItem(storageKey)
      return raw ? JSON.parse(raw) : {}
    } catch (_) {
      return {}
    }
  }

  async function loadConfig() {
    try {
      const resp = await fetch('./config.json');
      if (!resp.ok) return;
      const cfg = await resp.json();
      window.AppConfig = cfg;
      const settingsStore = window.SettingsStore
      const storageKey = settingsStore?.STORAGE_KEY || DEFAULT_SETTINGS_KEY
      const rawSettings = readRawSettings(storageKey)

      const configLogLevel = cfg?.logging?.level
      const configConsoleOutput = cfg?.logging?.consoleOutputLevel

      if (settingsStore && typeof settingsStore.update === 'function') {
        const patch = {}
        if (configLogLevel && !Object.prototype.hasOwnProperty.call(rawSettings, 'loggingLevel')) {
          patch.loggingLevel = configLogLevel
        }
        if (configConsoleOutput && !Object.prototype.hasOwnProperty.call(rawSettings, 'consoleOutputLevel')) {
          patch.consoleOutputLevel = configConsoleOutput
        }
        if (Object.keys(patch).length > 0) {
          settingsStore.update(patch)
        }
        return
      }

      if (configConsoleOutput) {
        try { window.__MacrosConsoleOutputLevel = String(configConsoleOutput).toUpperCase() } catch (_) {}
      }

      if (configLogLevel) {
        // Fallback: apply to logging hub and debug logger when SettingsStore is unavailable.
        try {
          if (window.LogService && typeof window.LogService.setLevel === 'function') {
            window.LogService.setLevel(configLogLevel)
          } else if (window.log4js && typeof window.log4js.setGlobalLevel === 'function') {
            window.log4js.setGlobalLevel(configLogLevel)
          }
        } catch (_) {}
        if (window.debug && window.debug.setMode) {
          const map = { OFF: 0, FATAL: 0, ERROR: 0, WARN: 1, INFO: 2, DEBUG: 3, TRACE: 4 }
          const v = map[String(configLogLevel).toUpperCase()]
          if (v != null) window.debug.setMode(true, v)
        }
      }
    } catch (e) {
      // ignore
    }
  }
  // kick
  loadConfig();
})();
