/*
 * ADR References:
 * - ADR-061-minimax-provider-integration
 * - ADR-011-openai-integration-patterns
 *
 * MiniMaxAIProvider - MiniMax M2 models integration
 *
 * MiniMax provides an OpenAI-compatible text API:
 *   - International base: https://api.minimax.io/v1
 *   - China base:        https://api.minimaxi.com/v1
 *
 * This provider targets the OpenAI-compatible /v1/chat/completions
 * endpoint and exposes a small static model catalog for M2 models.
 */

const MINIMAX_DEFAULT_BASE_URL = 'https://api.minimax.io/v1'
const MINIMAX_API_VERSION = '' // base already includes /v1
const MINIMAX_DEFAULT_MODEL = 'MiniMax-M2'

const MINIMAX_FALLBACK_MODELS = {
  'MiniMax-M2': { maxTokens: 16384, name: 'MiniMax M2' },
  'MiniMax-M2-Stable': { maxTokens: 16384, name: 'MiniMax M2 Stable' }
}

class MiniMaxAIProvider extends OpenAICompatibleChatProvider {
  constructor (options = {}) {
    let configuredBase = options.baseUrl || options.baseURL
    try {
      if (!configuredBase &&
        typeof window !== 'undefined' &&
        window.AIConfiguration &&
        typeof window.AIConfiguration.get === 'function') {
        configuredBase = window.AIConfiguration.get('minimaxBaseUrl')
      }
    } catch (_) {}
    const baseUrl = (typeof configuredBase === 'string' && configuredBase.trim())
      ? configuredBase.trim().replace(/\/+$/, '')
      : MINIMAX_DEFAULT_BASE_URL

    super('MiniMax', baseUrl, MINIMAX_API_VERSION, { timeout: options.timeout, fallbackMaxTokens: 16384 })

    this.models = { ...MINIMAX_FALLBACK_MODELS }
    this.defaultModel = this.resolveDefaultModelFromConfig('minimax', MINIMAX_DEFAULT_MODEL)
  }
}

if (typeof window !== 'undefined') {
  window.MiniMaxAIProvider = MiniMaxAIProvider
}
