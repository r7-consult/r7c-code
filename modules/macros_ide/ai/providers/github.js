/*
 * ADR References:
 * - ADR-011-openai-integration-patterns
 * - ADR-057-github-models-api-integration
 *
 * GitHubAIProvider - GitHub Models (Copilot) integration
 *
 * Mirrors the OpenAI integration patterns from ADR-011/OpenAIProvider, but
 * targets the GitHub Models API so the plugin can talk to Copilot-style
 * models via a custom client.
 *
 * LLM inference (chat completions, OpenAI-compatible payloads):
 *   - Base URL: https://models.inference.ai.azure.com
 *   - Version:  v1
 *   - Endpoint: POST /v1/chat/completions
 *
 * Model catalog (GitHub Models list API – used by AI Sputnik):
 *   - Host: https://models.inference.ai.azure.com
 *   - Endpoint: GET /v1/models
 *
 * Provider id / storage key:
 *   - Provider name: "GitHub"
 *   - AIStorage key: "github"
 *
 * External Dependencies:
 *   - AIProvider: ../ai-provider.js
 *   - AIConfiguration: ../utils/configuration.js
 *   - AIStorage: ../storage.js
 *   - AILogger (optional): ../utils/logger.js
 *
 * Notes:
 *   - Uses the same error hierarchy and timeout logic as OpenAIProvider via
 *     the shared AIProvider base class.
 *   - getAvailableModels() calls the GitHub /models endpoint when a token is
 *     configured, falling back to a small static catalog otherwise.
 */

// =============================================================================
// 1. CONSTANTS AND CONFIGURATION
// =============================================================================

const GITHUB_BASE_URL = 'https://models.inference.ai.azure.com';
const GITHUB_API_VERSION = '';

// Static fallback model catalog used when /models is unavailable
// These IDs follow the GitHub Models documentation (OpenAI-compatible names).
const GITHUB_FALLBACK_MODELS = {
  'gpt-4.1-mini': { maxTokens: 8192, name: 'GPT-4.1 Mini (GitHub)' },
  'gpt-4.1': { maxTokens: 8192, name: 'GPT-4.1' },
  'gpt-4o-mini': { maxTokens: 8192, name: 'GPT-4o Mini (GitHub)' },
  'gpt-4o': { maxTokens: 128000, name: 'GPT-4o' },
  'gpt-5-mini': { maxTokens: 8192, name: 'GPT-5-mini' },
  'grok-code-fast': { maxTokens: 8192, name: 'Grok Code Fast' },
  'raptor-mini': { maxTokens: 8192, name: 'Raptor mini' },
  'claude-haiku-4.5': { maxTokens: 8192, name: 'Claude Haiku 4.5' },
  'claude-sonnet-4': { maxTokens: 8192, name: 'Claude Sonnet 4' },
  'claude-sonnet-4.5': { maxTokens: 8192, name: 'Claude Sonnet 4.5' },
  'gemini-2.5-pro': { maxTokens: 8192, name: 'Gemini 2.5 Pro' },
  'gpt-5': { maxTokens: 128000, name: 'GPT-5' },
  'gpt-5-codex': { maxTokens: 128000, name: 'GPT-5-Codex' },
  'gpt-5.1': { maxTokens: 128000, name: 'GPT-5.1' },
  'gpt-5.1-codex': { maxTokens: 128000, name: 'GPT-5.1-Codex' },
  'gpt-5.1-codex-mini': { maxTokens: 8192, name: 'GPT-5.1-Codex-Mini' }
};

const GITHUB_DEFAULT_MODEL = 'gpt-4.1-mini';

// =============================================================================
// 2. PROVIDER CLASS
// =============================================================================

class GitHubAIProvider extends OpenAICompatibleChatProvider {
  constructor(options = {}) {
    super('GitHub', GITHUB_BASE_URL, GITHUB_API_VERSION, { timeout: options.timeout, fallbackMaxTokens: 4096 });

    this.models = { ...GITHUB_FALLBACK_MODELS };
    this.defaultModel = this.resolveDefaultModelFromConfig('github', GITHUB_DEFAULT_MODEL);
  }

  /**
   * Override base URL builder for GitHub Models.
   * GitHub Models uses unversioned paths (e.g. /chat/completions, /models)
   * on https://models.inference.ai.azure.com, so we ignore apiVersion here.
   * @param {string} endpoint
   * @returns {string}
   */
  buildUrl(endpoint) {
    const path = typeof endpoint === 'string' ? endpoint : ''
    if (!path) return GITHUB_BASE_URL
    return `${GITHUB_BASE_URL}${path.startsWith('/') ? path : `/${path}`}`
  }

  // ---------------------------------------------------------------------------
  // MODEL MANAGEMENT
  // ---------------------------------------------------------------------------

  /**
   * Check if model id is known to this provider.
   * @param {string} modelId
   * @returns {boolean}
   */
  isModelSupported(modelId) {
    return !!(modelId && this.models && this.models[modelId]);
  }

  /**
   * Get default model id.
   * @returns {string}
   */
  getDefaultModel() {
    return this.defaultModel || GITHUB_DEFAULT_MODEL;
  }

  /**
   * Return available models as an array [{id,name,maxTokens}].
   * NOTE: This is intentionally synchronous to match existing provider usage
   * patterns in the UI (no await at call sites). For now it returns the
   * in-memory catalog, which is pre-populated with a static fallback set.
   * Remote refresh from /models can be wired separately via a dedicated
   * async hook if needed.
   * @returns {Array<{id:string,name:string,maxTokens:number}>}
   */
  getAvailableModels() {
    if (!this.models || Object.keys(this.models).length === 0) {
      this.models = { ...GITHUB_FALLBACK_MODELS };
    }
    return Object.keys(this.models).map(id => {
      const entry = this.models[id] || {};
      return {
        id,
        name: entry.name || id,
        maxTokens: typeof entry.maxTokens === 'number' ? entry.maxTokens : 4096
      };
    });
  }

  /**
   * Internal helper to call GET /models and merge into the local catalog.
   * @private
   */
  async #refreshModelsFromAPI() {
    const url = this.buildUrl('/models');
    const controller = new AbortController();
    let abortedByShutdown = false;
    const timeoutId = setTimeout(() => controller.abort(), this.timeout);
    let pluginSignal = null;
    try {
      pluginSignal = (typeof window !== 'undefined')
        ? (window.AbortUtils?.getPluginAbortSignal?.() ||
          window.__MacrosPluginAbortSignal ||
          window.__MacrosPluginAbortController?.signal ||
          window.macrosPluginController?.getAbortSignal?.() ||
          null)
        : null;
    } catch (_) {}

    const detachPluginAbort = (() => {
      if (!pluginSignal || typeof pluginSignal.addEventListener !== 'function') return null;

      if (typeof window !== 'undefined' && window.AbortUtils?.linkAbortController) {
        return window.AbortUtils.linkAbortController(controller, pluginSignal, {
          onAbort: () => {
            abortedByShutdown = true;
          }
        });
      }

      const onAbort = () => {
        abortedByShutdown = true;
        try { controller.abort(); } catch (_) {}
      };

      try {
        if (pluginSignal.aborted) {
          onAbort();
          return null;
        }
        pluginSignal.addEventListener('abort', onAbort, { once: true });
      } catch (_) {
        return null;
      }

      return () => {
        try { pluginSignal.removeEventListener('abort', onAbort); } catch (_) {}
      };
    })();

    try {
      const response = await fetch(url, {
        method: 'GET',
        headers: this.buildHeaders(),
        signal: controller.signal
      });

      clearTimeout(timeoutId);
      try { detachPluginAbort?.(); } catch (_) {}

      if (!response.ok) {
        const errorText = await response.text();
        let errorData = null;
        try { errorData = JSON.parse(errorText); } catch (_) {}
        const message = errorData?.error?.message || errorData?.message || errorText || 'Unknown error';
        if (typeof window !== 'undefined' && window.AILogger) {
          window.AILogger.warn('GitHubAI', `GET /models failed (${response.status}): ${message}`);
        } else {
          console.warn(`[GitHubAI] GET /models failed (${response.status}): ${message}`);
        }
        return;
      }

      const data = await response.json();
      const list = Array.isArray(data?.data) ? data.data : [];
      if (!list.length) return;

      const merged = { ...this.models };
      list.forEach(item => {
        if (!item) return;
        const id = item.id || item.name;
        if (!id) return;
        const maxTokens = typeof item.max_output_tokens === 'number'
          ? item.max_output_tokens
          : (typeof item.max_tokens === 'number' ? item.max_tokens : 4096);
        const name = item.display_name || item.name || id;
        merged[id] = { maxTokens, name };
      });

      this.models = merged;
    } catch (error) {
      clearTimeout(timeoutId);
      try { detachPluginAbort?.(); } catch (_) {}
      if (error.name === 'AbortError') {
        if (abortedByShutdown) return;
        if (typeof window !== 'undefined' && window.AILogger) {
          window.AILogger.warn('GitHubAI', `GET /models timeout after ${this.timeout}ms`);
        } else {
          console.warn(`[GitHubAI] GET /models timeout after ${this.timeout}ms`);
        }
        return;
      }
      if (typeof window !== 'undefined' && window.AILogger) {
        window.AILogger.error('GitHubAI', 'GET /models network error:', error);
      } else {
        console.error('[GitHubAI] GET /models network error:', error);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // REQUEST BUILDING
  // ---------------------------------------------------------------------------

  /**
   * Build chat completion payload for GitHub Models (OpenAI-compatible).
   * Adds payload-size validation mirroring OpenAIProvider and applies
   * provider-specific parameter tweaks (for example, gpt-5 family
   * models expect `max_completion_tokens` instead of `max_tokens`).
   * @param {Array} messages
   * @param {Object} options
   * @returns {Object}
   */
  buildChatRequest(messages, options = {}) {
    const model = options.model || this.getDefaultModel()
    const body = super.buildChatRequest(messages, { ...options, model })

    try {
      const id = typeof model === 'string' ? model.toLowerCase() : ''
      if (id.includes('gpt-5')) {
        if (typeof body.max_tokens !== 'undefined') {
          body.max_completion_tokens = body.max_tokens
          delete body.max_tokens
        }
        if (typeof body.temperature !== 'undefined' && body.temperature !== 1) {
          body.temperature = 1
        }
      }
    } catch (_) {}

    this.#validatePayloadSize(body)
    return body
  }

  /**
   * Validate payload size and log warnings/errors.
   * Mirrors OpenAIProvider._validatePayloadSize but logs under GitHubAI.
   * @private
   * @param {Object} payload
   */
  #validatePayloadSize(payload) {
    try {
      const jsonString = JSON.stringify(payload);
      let payloadSize = 0;

      if (typeof TextEncoder !== 'undefined') {
        payloadSize = new TextEncoder().encode(jsonString).length;
      } else {
        payloadSize = jsonString.length;
      }

      const warnThreshold = (typeof window !== 'undefined' && window.AIConfiguration)
        ? window.AIConfiguration.getPayloadWarnThreshold()
        : 50000;

      const errorThreshold = (typeof window !== 'undefined' && window.AIConfiguration)
        ? window.AIConfiguration.getPayloadErrorThreshold()
        : 100000;

      if (typeof window !== 'undefined' && window.AILogger) {
        window.AILogger.debug('GitHubAI', `Payload size: ${payloadSize} bytes (${(payloadSize / 1024).toFixed(2)} KB)`);
      }

      if (payloadSize > errorThreshold) {
        const errorMsg = `Payload too large: ${payloadSize} bytes (max ~${errorThreshold / 1000}KB). Request will likely fail.`;
        if (typeof window !== 'undefined' && window.AILogger) {
          window.AILogger.error('GitHubAI', errorMsg);
        } else {
          console.error('[GitHubAI]', errorMsg);
        }
        throw new Error(`[GitHubAI] ${errorMsg}`);
      } else if (payloadSize > warnThreshold) {
        const warnMsg = `Large payload (${payloadSize} bytes) may exceed API limits`;
        if (typeof window !== 'undefined' && window.AILogger) {
          window.AILogger.warn('GitHubAI', warnMsg);
        } else {
          console.warn('[GitHubAI]', warnMsg);
        }
      }
    } catch (error) {
      if (typeof window !== 'undefined' && window.AILogger) {
        window.AILogger.error('GitHubAI', 'Failed to validate payload size:', error);
      } else {
        console.error('[GitHubAI] Failed to validate payload size:', error);
      }
      if (error.message && error.message.includes('Payload too large')) {
        throw error;
      }
    }
  }

  // ---------------------------------------------------------------------------
  // VBA CONVERSION HELPERS (PARALLEL TO OpenAIProvider)
  // ---------------------------------------------------------------------------

  /**
   * Convert VBA code to JavaScript using GitHub Models.
   * Mirrors OpenAIProvider.convertVBAToJS but tags logs with GitHubAI.
   * @param {string} vbaCode
   * @param {Object} options
   * @returns {Promise<string>}
   */
  async convertVBAToJS(vbaCode, options = {}) {
    let systemPrompt;
    if (options.systemPrompt) {
      systemPrompt = options.systemPrompt;
    } else if (typeof window !== 'undefined' && window.AIInstructionManager) {
      const instructionVars = options.instructionVars || {};
      systemPrompt = window.AIInstructionManager.createInstruction('vba-conversion', instructionVars);
      if (window.AILogger) {
        window.AILogger.debug('GitHubAI', 'Using dynamic instruction for VBA conversion');
      }
    } else {
      systemPrompt = this.getDefaultConversionPrompt();
    }

    const model = options.model || this.getDefaultModel();

    const startTime = Date.now();
    if (typeof window !== 'undefined' && window.AILogger) {
      window.AILogger.logConversionStart('GitHubAI', vbaCode);
    }

    try {
      const messages = this.createMessages(systemPrompt, vbaCode);
      const requestOptions = {
        model,
        temperature: 0.3,
        max_tokens: options.max_tokens || 4096
      };

      if (options.reasoning && typeof window !== 'undefined' && window.AIReasoningManager) {
        const reasoningConfig = window.AIReasoningManager.getReasoningConfig(options.reasoning, 'github');
        if (window.AILogger) {
          window.AILogger.debug('GitHubAI', 'Applying reasoning configuration to VBA conversion');
        }
        requestOptions.reasoning = reasoningConfig;
      }

      const result = await this.sendMessage(messages, requestOptions);

      const duration = Date.now() - startTime;
      if (typeof window !== 'undefined' && window.AILogger) {
        window.AILogger.logConversionEnd('GitHubAI', true, duration);
      }

      return result;
    } catch (error) {
      const duration = Date.now() - startTime;
      if (typeof window !== 'undefined' && window.AILogger) {
        window.AILogger.logConversionEnd('GitHubAI', false, duration);
        window.AILogger.error('GitHubAI', 'VBA conversion failed:', error);
      }
      throw error;
    }
  }

  /**
   * Default system prompt for VBA→JS conversion (GitHub provider).
   * @returns {string}
   */
  getDefaultConversionPrompt() {
    return `You are an expert at converting VBA (Visual Basic for Applications) code to JavaScript.

Convert the provided VBA code to clean, modern JavaScript code that works with the OnlyOffice Builder API.

Guidelines:
- Maintain the same logic and functionality
- Use modern ES6+ JavaScript syntax
- Add comments explaining complex conversions
- Return only the JavaScript code, no additional explanations
- Use OnlyOffice API methods where applicable

Example conversions:
VBA: Range("A1").Value = "Hello"
JS: Api.GetActiveSheet().GetRange("A1").SetValue("Hello");

VBA: MsgBox "Hello World"
JS: console.log("Hello World"); // Or show dialog via OnlyOffice API`;
  }
}

// =============================================================================
// 3. MODULE EXPORT
// =============================================================================

if (typeof window !== 'undefined') {
  window.GitHubAIProvider = GitHubAIProvider;
}
