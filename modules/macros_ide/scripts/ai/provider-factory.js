(function () {
  const DEFAULT_PROVIDER = 'openai';

  function getPromptService() {
    return typeof window !== 'undefined' ? window.AIPromptService || null : null;
  }

  function normalizeProviderId(providerId) {
    const promptService = getPromptService();
    if (promptService?.normalizeProviderId) {
      try { return promptService.normalizeProviderId(providerId); } catch (_) {}
    }
    if (typeof providerId === 'string' && providerId.trim()) {
      return providerId.trim().toLowerCase();
    }
    return DEFAULT_PROVIDER;
  }

  function getProviderCatalog() {
    const promptService = getPromptService();
    if (promptService?.getProviderCatalog) {
      try { return promptService.getProviderCatalog() || []; } catch (_) {}
    }
    return [{ id: DEFAULT_PROVIDER, label: 'OpenAI', enabled: true }];
  }

  function getProviderLabel(providerId) {
    const catalog = getProviderCatalog();
    const entry = catalog.find((item) => normalizeProviderId(item.id) === providerId);
    if (entry && entry.label) return entry.label;
    return providerId.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  }

  function describeProvider(providerId, model) {
    const label = getProviderLabel(providerId);
    return model ? `${label} (${model})` : label;
  }

  function createBaseProvider(providerId) {
    switch (providerId) {
      case 'openai':
        if (!window.OpenAIProvider) throw new Error('OpenAIProvider is not available');
        return new window.OpenAIProvider();
      case 'github':
        if (!window.GitHubAIProvider) throw new Error('GitHubAIProvider is not available');
        return new window.GitHubAIProvider();
      case 'gemini':
        if (!window.GeminiAIProvider) throw new Error('GeminiAIProvider is not available');
        return new window.GeminiAIProvider();
      case 'deepseek':
        if (!window.DeepSeekAIProvider) throw new Error('DeepSeekAIProvider is not available');
        return new window.DeepSeekAIProvider();
      case 'litellm':
        if (!window.LiteLLMAIProvider) throw new Error('LiteLLMAIProvider is not available');
        return new window.LiteLLMAIProvider();
      case 'minimax':
        if (!window.MiniMaxAIProvider) throw new Error('MiniMaxAIProvider is not available');
        return new window.MiniMaxAIProvider();
      case 'ollama':
        if (!window.OllamaAIProvider) throw new Error('OllamaAIProvider is not available');
        return new window.OllamaAIProvider();
      case 'qwen-code':
        if (!window.QwenCodeAIProvider) throw new Error('QwenCodeAIProvider is not available');
        return new window.QwenCodeAIProvider();
      case 'zai':
        if (!window.ZAiAIProvider) throw new Error('ZAiAIProvider is not available');
        return new window.ZAiAIProvider();
      default:
        throw new Error(`Unsupported AI provider: ${providerId}`);
    }
  }

  function wrapWithLogging(provider) {
    if (!provider) return provider;
    if (window.LoggingAIProvider) {
      try {
        return new window.LoggingAIProvider(provider);
      } catch (error) {
        console.warn('[AIProviderFactory] Failed to wrap provider with LoggingAIProvider:', error?.message || error);
      }
    }
    return provider;
  }

  function applyApiKey(provider, apiKey) {
    if (!provider) return provider;
    if (apiKey && typeof provider.setApiKey === 'function') {
      try { provider.setApiKey(apiKey); } catch (error) {
        console.warn('[AIProviderFactory] Failed to apply API key:', error?.message || error);
      }
    } else if (!apiKey && typeof provider.ensureApiKey === 'function') {
      try { provider.ensureApiKey(); } catch (_) {}
    }
    return provider;
  }

  function createProvider(providerId, options = {}) {
    const normalized = normalizeProviderId(providerId);
    const base = createBaseProvider(normalized);
    if (options && options.connectionId) {
      base.__aiConnectionId = options.connectionId;
    }
    if (options && options.advancedLogging === true) {
      base.__aiAdvancedLogging = true;
    }
    applyApiKey(base, options.apiKey);
    return wrapWithLogging(base);
  }

  function resolveAgentContext(snapshot) {
    const promptService = getPromptService();
    const defaultProvider = promptService?.getDefaultProviderId?.() || DEFAULT_PROVIDER;
    const agent = snapshot?.agent || null;
    const providerId = normalizeProviderId(agent?.defaultProviderId || defaultProvider);
    const providerState = agent?.providers?.[providerId] || null;
    const model = providerState?.model || '';
    const setId = snapshot?.setId;

    let prompt = '';
    if (promptService?.loadPrompt) {
      try {
        prompt = promptService.loadPrompt(providerId, agent ? { agentId: agent.id, setId } : undefined) || '';
      } catch (_) {}
    }
    if (!prompt && window.settingsManager?.getTranslationPromptForProvider) {
      try { prompt = window.settingsManager.getTranslationPromptForProvider(providerId) || ''; } catch (_) {}
    }
    if (!prompt && window.settingsManager?.getTranslationPrompt) {
      try { prompt = window.settingsManager.getTranslationPrompt() || ''; } catch (_) {}
    }

    return {
      providerId,
      providerLabel: describeProvider(providerId, model),
      model,
      prompt,
      agent
    };
  }

  window.AIProviderFactory = {
    createProvider,
    resolveAgentContext,
    getProviderCatalog,
    normalizeProviderId,
    getProviderLabel
  };
})();
