(function () {
  /**
   * ADR References:
   * - ADR-011-openai-integration-patterns
   * - ADR-057-github-models-api-integration
   */
  const GITHUB_MODELS_CATALOG_URL = 'https://models.inference.ai.azure.com/models'

  function normalizeGitHubModelPayload (payload) {
    const raw = typeof window !== 'undefined'
      ? (window.AIModelCatalogFetcher?.extractEntries?.(payload, {
          objectKey: 'models',
          mapEntry: (key, entry) => {
            if (!entry || typeof entry !== 'object') return null
            const id = typeof entry.id === 'string' ? entry.id : key
            return Object.assign({ id }, entry)
          }
        }) || [])
      : []

    const models = []
    raw.forEach((item) => {
      if (!item || typeof item.id !== 'string') return
      const id = item.id
      const name = (typeof item.display_name === 'string' && item.display_name.trim())
        ? item.display_name
        : ((typeof item.name === 'string' && item.name.trim()) ? item.name : id)
      const ownedBy = (typeof item.owner === 'string')
        ? item.owner
        : ((typeof item.owned_by === 'string') ? item.owned_by : undefined)
      models.push({ id, name, ownedBy })
    })
    return models
  }

  async function fetchModelsCatalog (apiKey) {
    const token = typeof apiKey === 'string' ? apiKey.trim() : ''
    if (!token || typeof window === 'undefined' || !window.AIModelCatalogFetcher) return []
    const payload = await window.AIModelCatalogFetcher.fetchJson(GITHUB_MODELS_CATALOG_URL, {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      requestLabel: 'GitHubModels',
      fetchErrorLabel: 'GitHub Models'
    })
    return normalizeGitHubModelPayload(payload)
  }

  const api = {
    fetchModelsCatalog,
    normalizeGitHubModelPayload
  }

  if (typeof window !== 'undefined') {
    window.GitHubApi = window.GitHubApi || {}
    if (!window.GitHubApi.fetchModelsCatalog) {
      window.GitHubApi.fetchModelsCatalog = fetchModelsCatalog
    }
    if (!window.GitHubApi.normalizeGitHubModelPayload) {
      window.GitHubApi.normalizeGitHubModelPayload = normalizeGitHubModelPayload
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api
  }
})()
