/*
 * ADR References:
 * - ADR-059-deepseek-provider-integration
 * - ADR-011-openai-integration-patterns
 *
 * DeepSeekAIProvider - DeepSeek Models integration
 *
 * DeepSeek exposes an OpenAI-compatible HTTP API:
 *   - Base URL: https://api.deepseek.com
 *   - Version:  v1
 *   - Endpoint: POST /v1/chat/completions
 *
 * This provider is a thin wrapper over the shared AIProvider base class.
 * It reuses the standard OpenAI-style request/response handling while
 * supplying DeepSeek-specific defaults and model metadata.
 */

const DEEPSEEK_BASE_URL = 'https://api.deepseek.com'
const DEEPSEEK_API_VERSION = 'v1'
const DEEPSEEK_DEFAULT_MODEL = 'deepseek-chat'

// Static fallback model catalog used when remote discovery is unavailable
const DEEPSEEK_FALLBACK_MODELS = {
  'deepseek-chat': { maxTokens: 8192, name: 'DeepSeek Chat' },
  'deepseek-reasoner': { maxTokens: 65536, name: 'DeepSeek Reasoner' }
}

class DeepSeekAIProvider extends OpenAICompatibleChatProvider {
  constructor (options = {}) {
    super('DeepSeek', DEEPSEEK_BASE_URL, DEEPSEEK_API_VERSION, { timeout: options.timeout, fallbackMaxTokens: 4096 })

    this.models = { ...DEEPSEEK_FALLBACK_MODELS }
    this.defaultModel = this.resolveDefaultModelFromConfig('deepseek', DEEPSEEK_DEFAULT_MODEL)
  }
}

if (typeof window !== 'undefined') {
  window.DeepSeekAIProvider = DeepSeekAIProvider
}
