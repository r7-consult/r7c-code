(function () {
  if (typeof window === 'undefined') return

  if (!window.ExternalScriptsSettings) {
    window.ExternalScriptsSettings = {
      // Allowed: 'none' | 'metadata' | 'full'
      // Default to 'full' in development; deployments can override to 'metadata' or 'none'.
      persistenceMode: 'full'
    }
  }
})()

