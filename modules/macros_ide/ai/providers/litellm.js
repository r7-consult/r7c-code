/*
 * ADR References:
 * - ADR-060-litellm-provider-integration
 * - ADR-011-openai-integration-patterns
 *
 * LiteLLMAIProvider - LiteLLM Router integration
 *
 * LiteLLM exposes an OpenAI-compatible HTTP API that proxies requests
 * to many upstream providers. From this plugin's perspective it behaves
 * like a standard OpenAI-style /v1/chat/completions endpoint.
 */

const LITELLM_DEFAULT_BASE_URL = 'http://localhost:4000'
const LITELLM_API_VERSION = 'v1'
const LITELLM_DEFAULT_MODEL = 'claude-3-7-sonnet-20250219'

// Minimal static catalog used when the LiteLLM server does not expose
// a models endpoint or when discovery fails. Real deployments are free
// to override this via connection-specific model ids.
const LITELLM_FALLBACK_MODELS = {
  'claude-3-7-sonnet-20250219': {
    maxTokens: 8192,
    name: 'Claude 3.7 Sonnet (via LiteLLM)'
  }
}

class LiteLLMAIProvider extends OpenAICompatibleChatProvider {
  constructor (options = {}) {
    const baseFromOptions = options.baseUrl || options.baseURL
    let configuredBase = baseFromOptions
    try {
      if (!configuredBase &&
        typeof window !== 'undefined' &&
        window.AIConfiguration &&
        typeof window.AIConfiguration.get === 'function') {
        configuredBase = window.AIConfiguration.get('litellmBaseUrl')
      }
    } catch (_) {}
    const baseUrl = (typeof configuredBase === 'string' && configuredBase.trim())
      ? configuredBase.trim().replace(/\/+$/, '')
      : LITELLM_DEFAULT_BASE_URL

    super('LiteLLM', baseUrl, LITELLM_API_VERSION, { timeout: options.timeout, fallbackMaxTokens: 4096 })

    this.models = { ...LITELLM_FALLBACK_MODELS }
    this.defaultModel = this.resolveDefaultModelFromConfig('litellm', LITELLM_DEFAULT_MODEL)
  }
}

if (typeof window !== 'undefined') {
  window.LiteLLMAIProvider = LiteLLMAIProvider
}
