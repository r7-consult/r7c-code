/*
 * ADR References:
 * - ADR-064-zai-provider-integration
 *
 * ZAiAIProvider - Z AI (GLM) integration
 *
 * Z AI exposes OpenAI-compatible coding endpoints:
 *   - International: https://api.z.ai/api/coding/paas/v4
 *   - China:        https://open.bigmodel.cn/api/coding/paas/v4
 *
 * This provider currently targets the international line by default and
 * uses standard OpenAI-style chat completions.
 */

const ZAI_DEFAULT_LINE = 'international_coding'
const ZAI_BASE_URLS = {
  international_coding: 'https://api.z.ai/api/coding/paas/v4',
  china_coding: 'https://open.bigmodel.cn/api/coding/paas/v4'
}

const ZAI_DEFAULT_MODEL = 'glm-4.6'

const ZAI_FALLBACK_MODELS = {
  'glm-4.5': { maxTokens: 8192, name: 'GLM-4.5' },
  'glm-4.5-air': { maxTokens: 8192, name: 'GLM-4.5 Air' },
  'glm-4.5-x': { maxTokens: 8192, name: 'GLM-4.5 X' },
  'glm-4.5-airx': { maxTokens: 8192, name: 'GLM-4.5 AirX' },
  'glm-4.5-flash': { maxTokens: 8192, name: 'GLM-4.5 Flash' },
  'glm-4.5v': { maxTokens: 8192, name: 'GLM-4.5V' },
  'glm-4.6': { maxTokens: 16384, name: 'GLM-4.6' },
  'glm-4-32b-0414-128k': { maxTokens: 16384, name: 'GLM-4 32B 128K' }
}

class ZAiAIProvider extends OpenAICompatibleChatProvider {
  constructor (options = {}) {
    let lineFromOptions = options.apiLine || options.zaiApiLine
    try {
      if (!lineFromOptions &&
        typeof window !== 'undefined' &&
        window.AIConfiguration &&
        typeof window.AIConfiguration.get === 'function') {
        lineFromOptions = window.AIConfiguration.get('zaiApiLine')
      }
    } catch (_) {}
    const apiLine = (typeof lineFromOptions === 'string' && lineFromOptions.trim())
      ? lineFromOptions.trim()
      : ZAI_DEFAULT_LINE

    const baseUrl = ZAI_BASE_URLS[apiLine] || ZAI_BASE_URLS[ZAI_DEFAULT_LINE]

    // Use empty apiVersion so the base URL already includes the version segment.
    super('Zai', baseUrl, '', { timeout: options.timeout, fallbackMaxTokens: 8192 })

    this.apiLine = apiLine
    this.models = { ...ZAI_FALLBACK_MODELS }
    this.defaultModel = this.resolveDefaultModelFromConfig('zai', ZAI_DEFAULT_MODEL)
  }
}

if (typeof window !== 'undefined') {
  window.ZAiAIProvider = ZAiAIProvider
}
