/*
 * ADR References:
 * - ADR-009-ai-vba-converter
 * - ADR-011-openai-integration-patterns
 * - ADR-036-ai-agent-foundations
 *
 * TASK-051: AI-Powered VBA Conversion - Phase 1 (Storage Layer)
 * ADR-009: AI-Powered VBA Conversion Architecture
 *
 * 3-tier storage system for AI provider API keys and settings.
 * Priority: Server settings > localStorage > default (none).
 * Adapted from AI Plugin (ADR-006 pattern).
 *
 * External Dependencies:
 * - Browser localStorage API: https://developer.mozilla.org/en-US/docs/Web/API/Window/localStorage
 *
 * Architecture References:
 * - ADR-006: 3-Tier Storage Architecture
 * - AI Plugin: scripts/engine/local_storage.js
 *
 * @task_id TASK-051
 * @adr_ref ADR-009
 * @coding_standard Adheres to: .memory_bank/guides/coding_standards.md
 * @history
 *  - 2025-10-13: Created by Dev-Agent - TASK-051: Simplified from AI Plugin for VBA conversion (API keys only)
 */

// =============================================================================
// 1. IMPORTS AND DEPENDENCIES
// =============================================================================
// No external imports - uses browser APIs

// =============================================================================
// 2. CONSTANTS AND CONFIGURATION
// =============================================================================

const STORAGE_KEY_PREFIX = 'onlyoffice_macros_ai_';
const STORAGE_VERSION = 1;
const SUPPORTED_PROVIDERS = ['openai', 'github', 'gemini', 'deepseek', 'litellm', 'minimax', 'ollama', 'qwen-code', 'zai'];

// =============================================================================
// 3. STORAGE CLASS DEFINITION
// =============================================================================

/**
 * AIStorage - 3-tier storage for API keys and provider settings
 *
 * Storage Priority:
 * 1. Server settings (enterprise deployments)
 * 2. User localStorage (browser-based persistence)
 * 3. Default settings (fallback - no keys for security)
 */
class AIStorage {
	constructor() {
		this.serverSettings = window.serverSettings || null;
		this.defaultSettings = null; // No default API keys for security
		this.version = STORAGE_VERSION;
	}

	// =========================================================================
	// 4. API KEY MANAGEMENT
	// =========================================================================

	/**
	 * Get API key for provider (3-tier priority)
	 * @param {string} provider - Provider name (only 'openai' supported)
	 * @returns {string|null} API key or null
	 */
	getApiKey(provider) {
		// Tier 1: Server settings (enterprise)
		if (this.serverSettings && this.serverSettings.apiKeys) {
			const serverKey = this.serverSettings.apiKeys[provider];
			if (serverKey) return serverKey;
		}

		// Tier 2: User localStorage
		try {
			const localKey = localStorage.getItem(`${STORAGE_KEY_PREFIX}${provider}_api_key`);
			if (localKey) return localKey;
		} catch (error) {
			console.error(`[AIStorage] Error reading from localStorage:`, error);
		}

		// Tier 3: Default (none for security)
		return null;
	}

	/**
	 * Validate API key format for provider (TASK-063 Phase 3)
	 * @param {string} provider - Provider name ('openai', 'anthropic', 'gemini', 'github')
	 * @returns {{valid: boolean, error?: string}} Validation result
	 */
	validateApiKey(provider) {
		const apiKey = this.getApiKey(provider);

		if (!apiKey) {
			return { valid: false, error: 'No API key configured' };
		}

		// Provider-specific format validation
		if (provider === 'openai') {
			if (!apiKey.startsWith('sk-')) {
				return { valid: false, error: 'OpenAI API keys should start with "sk-"' };
			}
			if (apiKey.length < 40) {
				return { valid: false, error: 'OpenAI API key seems too short (expected ≥40 characters)' };
			}
		} else if (provider === 'anthropic') {
			if (!apiKey.startsWith('sk-ant-')) {
				return { valid: false, error: 'Anthropic API keys should start with "sk-ant-"' };
			}
			if (apiKey.length < 40) {
				return { valid: false, error: 'Anthropic API key seems too short (expected ≥40 characters)' };
			}
		} else if (provider === 'gemini') {
			if (!apiKey.startsWith('AI')) {
				return { valid: false, error: 'Gemini API keys should start with "AI"' };
			}
			if (apiKey.length < 30) {
				return { valid: false, error: 'Gemini API key seems too short (expected ≥30 characters)' };
			}
		} else if (provider === 'github') {
			const hasKnownPrefix = apiKey.startsWith('ghp_') ||
				apiKey.startsWith('gho_') ||
				apiKey.startsWith('ghu_') ||
				apiKey.startsWith('ghs_') ||
				apiKey.startsWith('github_pat_');
			if (!hasKnownPrefix) {
				return { valid: false, error: 'GitHub tokens should start with gh* (e.g., "ghp_", "github_pat_")' };
			}
			if (apiKey.length < 40) {
				return { valid: false, error: 'GitHub token seems too short (expected ≥40 characters)' };
			}
		}

		return { valid: true };
	}

	/**
	 * Set API key for provider (only localStorage tier)
	 * @param {string} provider - Provider name (only 'openai' supported)
	 * @param {string} apiKey - API key to store
	 * @returns {boolean} Success status
	 */
	setApiKey(provider, apiKey) {
		if (!SUPPORTED_PROVIDERS.includes(provider)) {
			console.error(`[AIStorage] Unsupported provider: ${provider}`);
			return false;
		}

		try {
			localStorage.setItem(`${STORAGE_KEY_PREFIX}${provider}_api_key`, apiKey);
			return true;
		} catch (error) {
			console.error(`[AIStorage] Error writing to localStorage:`, error);
			return false;
		}
	}

	/**
	 * Remove API key for provider
	 * @param {string} provider - Provider name (only 'openai' supported)
	 * @returns {boolean} Success status
	 */
	removeApiKey(provider) {
		try {
			localStorage.removeItem(`${STORAGE_KEY_PREFIX}${provider}_api_key`);
			return true;
		} catch (error) {
			console.error(`[AIStorage] Error removing from localStorage:`, error);
			return false;
		}
	}

	/**
	 * Get all stored API keys (localStorage only)
	 * @returns {Object} Map of provider -> API key
	 */
	getAllApiKeys() {
		const keys = {};

		SUPPORTED_PROVIDERS.forEach(provider => {
			const key = this.getApiKey(provider);
			if (key) {
				keys[provider] = key;
			}
		});

		return keys;
	}

	// =========================================================================
	// 5. PROVIDER SETTINGS MANAGEMENT
	// =========================================================================

	/**
	 * Get provider-specific settings (model preferences, etc.)
	 * @param {string} provider - Provider name (only 'openai' supported)
	 * @returns {Object|null} Settings object or null
	 */
	getProviderSettings(provider) {
		try {
			const settingsJson = localStorage.getItem(`${STORAGE_KEY_PREFIX}${provider}_settings`);
			return settingsJson ? JSON.parse(settingsJson) : null;
		} catch (error) {
			console.error(`[AIStorage] Error reading provider settings:`, error);
			return null;
		}
	}

	/**
	 * Set provider-specific settings
	 * @param {string} provider - Provider name (only 'openai' supported)
	 * @param {Object} settings - Settings object
	 * @returns {boolean} Success status
	 */
	setProviderSettings(provider, settings) {
		try {
			const settingsJson = JSON.stringify(settings);
			localStorage.setItem(`${STORAGE_KEY_PREFIX}${provider}_settings`, settingsJson);
			return true;
		} catch (error) {
			console.error(`[AIStorage] Error writing provider settings:`, error);
			return false;
		}
	}

	/**
	 * Get general application setting
	 * @param {string} key - Setting key (e.g., 'ai_provider', 'auto_validate')
	 * @param {*} defaultValue - Default value if setting not found
	 * @returns {*} Setting value or default
	 */
	getSetting(key, defaultValue = null) {
		try {
			const value = localStorage.getItem(`${STORAGE_KEY_PREFIX}${key}`);
			if (value === null) return defaultValue;

			// Try to parse as JSON, fall back to raw string
			try {
				return JSON.parse(value);
			} catch {
				return value;
			}
		} catch (error) {
			console.error(`[AIStorage] Error reading setting '${key}':`, error);
			return defaultValue;
		}
	}

	/**
	 * Set general application setting
	 * @param {string} key - Setting key
	 * @param {*} value - Setting value (will be JSON stringified if not string)
	 * @returns {boolean} Success status
	 */
	setSetting(key, value) {
		try {
			const stringValue = typeof value === 'string' ? value : JSON.stringify(value);
			localStorage.setItem(`${STORAGE_KEY_PREFIX}${key}`, stringValue);
			return true;
		} catch (error) {
			console.error(`[AIStorage] Error writing setting '${key}':`, error);
			return false;
		}
	}

	// =========================================================================
	// 6. UTILITY METHODS
	// =========================================================================

	/**
	 * Check if provider has API key configured
	 * @param {string} provider - Provider name (only 'openai' supported)
	 * @returns {boolean} True if API key exists
	 */
	hasApiKey(provider) {
		return this.getApiKey(provider) !== null;
	}

	/**
	 * Clear all stored data for a provider
	 * @param {string} provider - Provider name (only 'openai' supported)
	 * @returns {boolean} Success status
	 */
	clearProvider(provider) {
		try {
			this.removeApiKey(provider);
			localStorage.removeItem(`${STORAGE_KEY_PREFIX}${provider}_settings`);
			return true;
		} catch (error) {
			console.error(`[AIStorage] Error clearing provider data:`, error);
			return false;
		}
	}

	/**
	 * Clear all AI storage data
	 * @returns {boolean} Success status
	 */
	clearAll() {
		try {
			SUPPORTED_PROVIDERS.forEach(provider => {
				this.clearProvider(provider);
			});
			return true;
		} catch (error) {
			console.error(`[AIStorage] Error clearing all data:`, error);
			return false;
		}
	}

	/**
	 * Get storage status report (for debugging)
	 * @returns {Object} Storage status
	 */
	getStatus() {
		return {
			version: this.version,
			hasServerSettings: !!this.serverSettings,
			configuredProviders: SUPPORTED_PROVIDERS.filter(p => this.hasApiKey(p)),
			supportedProviders: SUPPORTED_PROVIDERS
		};
	}
}

// =============================================================================
// 7. MODULE EXPORTS
// =============================================================================

/**
 * ⚠️ IMPORTANT: SINGLETON PATTERN - DO NOT INSTANTIATE
 *
 * This module exports AIStorage as a SINGLETON INSTANCE, not a class constructor.
 *
 * ✅ CORRECT Usage:
 * ```javascript
 * const storage = window.Storage;              // Use singleton directly
 * const apiKey = storage.getApiKey('openai');
 *
 * // Pass singleton to constructors
 * const manager = new MyManager(window.Storage);
 * ```
 *
 * ❌ INCORRECT Usage (Will throw TypeError):
 * ```javascript
 * const storage = new window.Storage();        // ❌ TypeError: not a constructor
 * const manager = new MyManager(new window.Storage()); // ❌ Same error
 * ```
 *
 * **Why Singleton?**
 * - Single source of truth for API keys and settings
 * - Consistent three-tier fallback (server → localStorage → defaults)
 * - Shared state across all plugin components
 * - No race conditions in localStorage access
 *
 * **Exports**:
 * - `window.AIStorage` → Singleton instance (primary)
 * - `window.Storage` → Alias to window.AIStorage (backward compatibility)
 * - `window.AIStorageClass` → Class constructor (testing/debugging ONLY)
 *
 * **References**:
 * - Pattern Guide: .memory_bank/patterns/singleton-storage-pattern.md
 * - Task Log: .memory_bank/logs_llm/TASK-053.log
 * - ADR: ADR-006 (Three-Tier Storage Architecture)
 *
 * @task_id TASK-052, TASK-053
 * @pattern Singleton Instance Export
 * @since 2025-10-13
 */
if (typeof window !== 'undefined') {
	window.AIStorage = new AIStorage(); // Export singleton instance
	window.AIStorageClass = AIStorage; // Export class for testing/debugging
	window.Storage = window.AIStorage; // Alias for backward compatibility (instance, not class)
}
