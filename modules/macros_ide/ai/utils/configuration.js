/**
 * ADR References:
 * - ADR-011-openai-integration-patterns
 * - ADR-032-plugin-ai-chat-and-settings
 * - ADR-035-ai-agent-architecture
 * - ADR-036-ai-agent-foundations
 *
 * AIConfiguration - Centralized configuration management for AI providers
 *
 * Single source of truth for all AI-related settings including:
 * - Logging configuration
 * - Reasoning parameters
 * - Model defaults
 * - API settings (timeout, retries)
 * - Payload limits
 * - Session management
 *
 * Based on llm_hub Pattern 9: Configuration Management via Settings
 * Reference: ADR-011, settings.py:1-16
 *
 * @module AIConfiguration
 */

class AIConfiguration {
    /**
     * Default configuration values
     * @readonly
     */
    static DEFAULT_CONFIG = {
        // === Logging Configuration ===
        verbose: false,
        logLevel: 'INFO', // DEBUG, INFO, WARN, ERROR

        // === Reasoning Parameters ===
        // Based on llm_hub Pattern 2: Reasoning Parameter Management
        reasoningEffort: 'medium', // minimal, low, medium, high
        reasoningSummary: 'auto', // auto, concise, detailed, none
        reasoningCompat: 'think-tags', // think-tags, o3, legacy, current

        // === Model Defaults ===
        defaultProvider: 'openai',
        defaultModel: {
            openai: 'gpt-4',
            github: 'gpt-4.1-mini',
            gemini: 'gemini-flash-latest',
            deepseek: 'deepseek-chat',
            litellm: 'claude-3-7-sonnet-20250219',
            minimax: 'MiniMax-M2',
            ollama: 'llama3.1',
            'qwen-code': 'qwen3-coder-plus',
            zai: 'glm-4.6'
        },
        defaultTemperature: 0.7,
        defaultMaxTokens: 4096,

        // === Provider-specific endpoints ===
        litellmBaseUrl: 'http://localhost:4000',
        minimaxBaseUrl: 'https://api.minimax.io/v1',
        zaiApiLine: 'international_coding',

        // === API Settings ===
        // Timeout increased from 30s to 60s (llm_hub upstream.py:149)
        timeout: 60000, // 60 seconds (milliseconds)
        maxRetries: 2,
        retryDelay: 1000, // 1 second between retries

        // === Payload Limits ===
        // Based on llm_hub Pattern 4: Payload Size Validation
        payloadWarnThreshold: 50000, // 50KB - log warning
        payloadErrorThreshold: 100000, // 100KB - throw error

        // === Session Management ===
        // Based on llm_hub Pattern 6: Session Management for Prompt Caching
        sessionTimeout: 3600000, // 1 hour (milliseconds)
        enablePromptCaching: true,

        // === Experimental Features ===
        enableStreaming: false,
        enableFallback: true,
        exposeReasoningModels: false,

        // === API Selection (Responses API Migration) ===
        useResponsesAPI: true,              // Prefer /v1/responses when online
        responsesDesktopStrategy: 'nonstream', // 'fallback' | 'nonstream' - TASK-072: Use nonstream for models requiring Responses API (code-mini-latest)

        // === Tools (future execution of function calls) ===
        enableTools: false
    };

    /**
     * Current configuration (mutable)
     * @type {Object}
     */
    static config = { ...AIConfiguration.DEFAULT_CONFIG };

    /**
     * Configuration storage key for LocalStorage
     * @private
     */
    static STORAGE_KEY = 'ai_configuration';

    /**
     * Load configuration from storage
     * Merges stored config with defaults (defaults take precedence for missing keys)
     */
    static load() {
        try {
            // Use AIStorage if available, otherwise fallback to localStorage
            let stored = null;

            if (typeof window !== 'undefined' && window.AIStorage) {
                stored = window.AIStorage.getSetting(this.STORAGE_KEY, null);
            } else if (typeof localStorage !== 'undefined') {
                const raw = localStorage.getItem(this.STORAGE_KEY);
                stored = raw ? JSON.parse(raw) : null;
            }

            if (stored && typeof stored === 'object') {
                // Merge stored config with defaults (preserve new default keys)
                this.config = { ...this.DEFAULT_CONFIG, ...stored };
                console.log('[AIConfiguration] Configuration loaded from storage');
            } else {
                this.config = { ...this.DEFAULT_CONFIG };
                console.log('[AIConfiguration] Using default configuration');
            }

            // TASK-072-F: Force responsesDesktopStrategy to 'nonstream' for models requiring Responses API
            // Code-mini-latest and similar models ONLY work with /v1/responses endpoint
            if (this.config.responsesDesktopStrategy === 'fallback') {
                this.config.responsesDesktopStrategy = 'nonstream';
                console.log('[AIConfiguration] TASK-072-F Migration: Updated responsesDesktopStrategy to "nonstream" for Responses API compatibility');
                this.save(); // Persist the migration
            }

            // Apply log level to AILogger if available
            if (typeof window !== 'undefined' && window.AILogger) {
                window.AILogger.setLevel(this.config.logLevel);
                window.AILogger.setEnabled(!this.config.verbose ? true : this.config.verbose);
            }
        } catch (error) {
            console.error('[AIConfiguration] Failed to load configuration:', error);
            this.config = { ...this.DEFAULT_CONFIG };
        }
    }

    /**
     * Save current configuration to storage
     */
    static save() {
        try {
            // Use AIStorage if available, otherwise fallback to localStorage
            if (typeof window !== 'undefined' && window.AIStorage) {
                window.AIStorage.setSetting(this.STORAGE_KEY, this.config);
            } else if (typeof localStorage !== 'undefined') {
                localStorage.setItem(this.STORAGE_KEY, JSON.stringify(this.config));
            }
            console.log('[AIConfiguration] Configuration saved to storage');
        } catch (error) {
            console.error('[AIConfiguration] Failed to save configuration:', error);
        }
    }

    /**
     * Get configuration value by key
     * @param {string} key - Configuration key
     * @returns {*} Configuration value
     */
    static get(key) {
        if (!this.config.hasOwnProperty(key)) {
            console.warn(`[AIConfiguration] Unknown configuration key: ${key}`);
            return undefined;
        }
        return this.config[key];
    }

    /**
     * Set configuration value by key
     * @param {string} key - Configuration key
     * @param {*} value - Configuration value
     * @param {boolean} [autoSave=true] - Whether to automatically save to storage
     */
    static set(key, value, autoSave = true) {
        if (!this.DEFAULT_CONFIG.hasOwnProperty(key)) {
            console.warn(`[AIConfiguration] Setting unknown configuration key: ${key}`);
        }

        this.config[key] = value;

        // Apply log level changes immediately
        if (key === 'logLevel' && typeof window !== 'undefined' && window.AILogger) {
            window.AILogger.setLevel(value);
        }

        if (autoSave) {
            this.save();
        }

        console.log(`[AIConfiguration] Configuration updated: ${key} = ${value}`);
    }

    /**
     * Update multiple configuration values at once
     * @param {Object} updates - Object with key-value pairs to update
     * @param {boolean} [autoSave=true] - Whether to automatically save to storage
     */
    static update(updates, autoSave = true) {
        if (!updates || typeof updates !== 'object') {
            console.warn('[AIConfiguration] Invalid updates object');
            return;
        }

        Object.keys(updates).forEach(key => {
            if (this.DEFAULT_CONFIG.hasOwnProperty(key)) {
                this.config[key] = updates[key];
            } else {
                console.warn(`[AIConfiguration] Skipping unknown configuration key: ${key}`);
            }
        });

        // Apply log level changes if updated
        if (updates.logLevel && typeof window !== 'undefined' && window.AILogger) {
            window.AILogger.setLevel(updates.logLevel);
        }

        if (autoSave) {
            this.save();
        }

        console.log('[AIConfiguration] Configuration updated (bulk)');
    }

    /**
     * Reset configuration to defaults
     * @param {boolean} [autoSave=true] - Whether to automatically save to storage
     */
    static reset(autoSave = true) {
        this.config = { ...this.DEFAULT_CONFIG };

        // Apply default log level
        if (typeof window !== 'undefined' && window.AILogger) {
            window.AILogger.setLevel(this.config.logLevel);
        }

        if (autoSave) {
            this.save();
        }

        console.log('[AIConfiguration] Configuration reset to defaults');
    }

    /**
     * Export configuration as JSON string
     * @returns {string} Configuration JSON
     */
    static exportConfig() {
        try {
            return JSON.stringify(this.config, null, 2);
        } catch (error) {
            console.error('[AIConfiguration] Failed to export configuration:', error);
            return null;
        }
    }

    /**
     * Import configuration from JSON string
     * @param {string} jsonString - Configuration JSON
     * @param {boolean} [autoSave=true] - Whether to automatically save to storage
     * @returns {boolean} Success status
     */
    static importConfig(jsonString, autoSave = true) {
        try {
            const imported = JSON.parse(jsonString);

            if (!imported || typeof imported !== 'object') {
                throw new Error('Invalid configuration format');
            }

            // Validate imported keys (only import known keys)
            const validConfig = {};
            Object.keys(this.DEFAULT_CONFIG).forEach(key => {
                if (imported.hasOwnProperty(key)) {
                    validConfig[key] = imported[key];
                } else {
                    validConfig[key] = this.DEFAULT_CONFIG[key];
                }
            });

            this.config = validConfig;

            // Apply log level
            if (typeof window !== 'undefined' && window.AILogger) {
                window.AILogger.setLevel(this.config.logLevel);
            }

            if (autoSave) {
                this.save();
            }

            console.log('[AIConfiguration] Configuration imported successfully');
            return true;
        } catch (error) {
            console.error('[AIConfiguration] Failed to import configuration:', error);
            return false;
        }
    }

    /**
     * Get default model for specified provider
     * @param {string} provider - Provider name ('openai', 'github', etc.)
     * @returns {string} Default model ID
     */
    static getDefaultModel(provider) {
        const models = this.config.defaultModel;
        if (models && models[provider]) {
            return models[provider];
        }
        // Fallback to hardcoded defaults if not in config
        if (provider === 'openai') return 'gpt-5-nano';
        if (provider === 'github') return 'gpt-4.1-mini';
        if (provider === 'gemini') return 'gemini-flash-latest';
        if (provider === 'deepseek') return 'deepseek-chat';
        if (provider === 'litellm') return 'claude-3-7-sonnet-20250219';
        if (provider === 'minimax') return 'MiniMax-M2';
        if (provider === 'ollama') return 'llama3.1';
        if (provider === 'qwen-code') return 'qwen3-coder-plus';
        if (provider === 'zai') return 'glm-4.6';
        return '';
    }

    /**
     * Set default model for specified provider
     * @param {string} provider - Provider name (only 'openai' supported)
     * @param {string} model - Model ID
     * @param {boolean} [autoSave=true] - Whether to automatically save to storage
     */
    static setDefaultModel(provider, model, autoSave = true) {
        if (!this.config.defaultModel) {
            this.config.defaultModel = {};
        }
        this.config.defaultModel[provider] = model;

        if (autoSave) {
            this.save();
        }

        console.log(`[AIConfiguration] Default model for ${provider} set to: ${model}`);
    }

    /**
     * Get current timeout value in milliseconds
     * @returns {number} Timeout in milliseconds
     */
    static getTimeout() {
        return this.config.timeout || 60000;
    }

    /**
     * Get payload warning threshold in bytes
     * @returns {number} Threshold in bytes
     */
    static getPayloadWarnThreshold() {
        return this.config.payloadWarnThreshold || 50000;
    }

    /**
     * Get payload error threshold in bytes
     * @returns {number} Threshold in bytes
     */
    static getPayloadErrorThreshold() {
        return this.config.payloadErrorThreshold || 100000;
    }

    /**
     * Check if prompt caching is enabled
     * @returns {boolean} Whether prompt caching is enabled
     */
    static isPromptCachingEnabled() {
        return this.config.enablePromptCaching !== false;
    }

    /**
     * Check if fallback strategies are enabled
     * @returns {boolean} Whether fallback is enabled
     */
    static isFallbackEnabled() {
        return this.config.enableFallback !== false;
    }

    /**
     * Get reasoning configuration
     * @returns {Object} Reasoning configuration
     */
    static getReasoningConfig() {
        return {
            effort: this.config.reasoningEffort || 'medium',
            summary: this.config.reasoningSummary || 'auto',
            compat: this.config.reasoningCompat || 'think-tags'
        };
    }

    /**
     * Whether to use OpenAI Responses API by default (online mode)
     * @returns {boolean}
     */
    static getUseResponsesAPI() {
        return this.config.useResponsesAPI !== false;
    }

    /**
     * Desktop strategy for Responses API
     * @returns {string} 'fallback' | 'nonstream'
     */
    static getResponsesDesktopStrategy() {
        const v = this.config.responsesDesktopStrategy;
        return (v === 'nonstream') ? 'nonstream' : 'fallback';
    }

    /**
     * Whether streaming is enabled (online contexts)
     * @returns {boolean}
     */
    static getEnableStreaming() {
        return this.config.enableStreaming === true;
    }

    /**
     * Whether to allow executing tool/function calls locally
     * @returns {boolean}
     */
    static getEnableTools() {
        return this.config.enableTools === true;
    }

    /**
     * Get the current default provider id.
     * @returns {string} Provider id ('openai', 'github', ...)
     */
    static getDefaultProvider() {
        const provider = this.config.defaultProvider || 'openai';
        if (typeof provider === 'string' && provider.trim()) {
            return provider.trim().toLowerCase();
        }
        return 'openai';
    }

    /**
     * Set the default provider id.
     * @param {string} provider - Provider id
     * @param {boolean} [autoSave=true]
     */
    static setDefaultProvider(provider, autoSave = true) {
        if (!provider || typeof provider !== 'string') {
            console.warn('[AIConfiguration] Ignoring invalid default provider value:', provider);
            return;
        }
        this.config.defaultProvider = provider.trim().toLowerCase();
        if (autoSave) {
            this.save();
        }
        console.log('[AIConfiguration] Default provider set to:', this.config.defaultProvider);
    }

    /**
     * Get available AI providers for UI/prompt services.
     * @returns {Array<{id:string,label:string,enabled:boolean}>}
     */
    static getAvailableProviders() {
        // Expose all first-class providers; the prompt service applies
        // additional filtering and labelling as needed.
        return [
            { id: 'openai', label: 'OpenAI', enabled: true },
            { id: 'github', label: 'GitHub Models', enabled: true },
            { id: 'gemini', label: 'Google Gemini', enabled: true },
            { id: 'deepseek', label: 'DeepSeek', enabled: true },
            { id: 'litellm', label: 'LiteLLM Router', enabled: true },
            { id: 'minimax', label: 'MiniMax', enabled: true },
            { id: 'ollama', label: 'Ollama (Local)', enabled: true },
            { id: 'qwen-code', label: 'Qwen Code', enabled: true },
            { id: 'zai', label: 'Z AI', enabled: true }
        ];
    }

}

// Auto-load configuration on module initialization
if (typeof window !== 'undefined') {
    // Load configuration when script loads
    AIConfiguration.load();

    // Export for use in other modules
    window.AIConfiguration = AIConfiguration;
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = AIConfiguration;
}
