(function () {
  /**
   * Z AI (GLM) model metadata helper
   *
   * Reference: .memory_bank/analysis/reference/zai-api.md
   *
   * This helper provides static model lists for the two supported
   * Z AI API lines:
   *   - international_coding
   *   - china_coding
   *
   * No remote HTTP requests are performed; the goal is to expose a
   * predictable catalog for the AI Connections model picker.
   */

  const SHARED_MODELS = [
    { id: 'glm-4.5', name: 'GLM-4.5', maxTokens: 8192 },
    { id: 'glm-4.5-air', name: 'GLM-4.5 Air', maxTokens: 8192 },
    { id: 'glm-4.5-x', name: 'GLM-4.5 X', maxTokens: 8192 },
    { id: 'glm-4.5-airx', name: 'GLM-4.5 AirX', maxTokens: 8192 },
    { id: 'glm-4.5-flash', name: 'GLM-4.5 Flash', maxTokens: 8192 },
    { id: 'glm-4.5v', name: 'GLM-4.5V', maxTokens: 8192 },
    { id: 'glm-4.6', name: 'GLM-4.6', maxTokens: 16384 }
  ]

  const INTERNATIONAL_MODELS = [
    ...SHARED_MODELS,
    { id: 'glm-4-32b-0414-128k', name: 'GLM-4 32B 128K', maxTokens: 16384 }
  ]

  const MAINLAND_MODELS = SHARED_MODELS.slice()

  function normalizeLine (apiLine) {
    const value = typeof apiLine === 'string' ? apiLine.trim() : ''
    if (value === 'china_coding') return 'china_coding'
    return 'international_coding'
  }

  function getStaticModels (apiLine) {
    const line = normalizeLine(apiLine)
    const list = line === 'china_coding' ? MAINLAND_MODELS : INTERNATIONAL_MODELS
    return list.map((model) => ({
      id: model.id,
      name: model.name,
      maxTokens: model.maxTokens
    }))
  }

  const api = {
    getStaticModels,
    normalizeLine
  }

  if (typeof window !== 'undefined') {
    window.ZAiApi = window.ZAiApi || {}
    if (!window.ZAiApi.getStaticModels) {
      window.ZAiApi.getStaticModels = getStaticModels
    }
    if (!window.ZAiApi.normalizeLine) {
      window.ZAiApi.normalizeLine = normalizeLine
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api
  }
})()
