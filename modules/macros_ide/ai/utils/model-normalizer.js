/*
 * ADR References:
 * - ADR-011-openai-integration-patterns
 *
 * TASK-055: OpenAI API Improvements Phase 2 (Model Normalization)
 * ADR-011: OpenAI API Integration Patterns - Pattern 1
 *
 * Model name normalization and alias resolution for OpenAI.
 * Based on llm_hub routers/openai.py:17-38 model alias handling.
 *
 * Features:
 * - Model alias resolution (gpt5 → gpt-5, codex-mini → codex-mini-latest)
 * - Reasoning effort extraction from model names (gpt-5-medium → effort: medium)
 * - Canonical model name resolution
 *
 * External Dependencies:
 * - AIConfiguration: ../utils/configuration.js (TASK-055 Phase 1)
 * - AILogger: ../utils/logger.js (TASK-055 Phase 1)
 *
 * @task_id TASK-055 Phase 2
 * @adr_ref ADR-011 Pattern 1
 * @coding_standard Adheres to: .memory_bank/guides/coding_standards.md
 * @history
 *  - 2025-10-14: Created by Claude - TASK-055 Phase 2: Model normalization utility
 *  - 2025-10-14: Updated by Claude - Removed Claude and Gemini support, OpenAI only
 */

// =============================================================================
// 1. MODEL ALIAS DEFINITIONS
// =============================================================================

/**
 * Model aliases for OpenAI (Pattern 1 from llm_hub)
 * Maps short names to canonical model identifiers
 *
 * Based on llm_hub routers/openai.py:17-38
 */
const MODEL_ALIASES = {
	// GPT-5 family aliases
	'gpt5': 'gpt-5',
	'gpt-5-nano': 'gpt-5-nano',
	'gpt-5-mini': 'gpt-5-mini',
	'gpt-5-standard': 'gpt-5',
	'gpt-5-turbo': 'gpt-5-turbo',
	'gpt-5-max': 'gpt-5-max',

	// Reasoning model aliases (with effort indicators)
	'gpt-5-minimal': 'gpt-5',
	'gpt-5-low': 'gpt-5',
	'gpt-5-medium': 'gpt-5',
	'gpt-5-high': 'gpt-5',

	// Legacy aliases
	'gpt4': 'gpt-4',
	'gpt4-turbo': 'gpt-4-turbo',

	// Codex aliases
	'codex': 'codex-mini-latest',
	'codex-mini': 'codex-mini-latest',
	'codex-standard': 'codex-standard-latest',
	'codex-max': 'codex-max-latest',

	// Codex GPT-5 combined aliases
	'gpt-5-codex': 'gpt-5-codex',
	'gpt5-codex': 'gpt-5-codex',
	'gpt5-5-codex': 'gpt-5-codex'
};

/**
 * Reasoning effort indicators in model names
 * Pattern: model-name-{effort} → extract effort level
 *
 * Example: "gpt-5-medium" → model: "gpt-5", effort: "medium"
 */
const REASONING_EFFORT_INDICATORS = [
	'minimal',
	'low',
	'medium',
	'high'
];

// =============================================================================
// 2. MODEL NORMALIZER CLASS
// =============================================================================

/**
 * AIModelNormalizer - Model name normalization and alias resolution
 *
 * Implements ADR-011 Pattern 1: Model Name Normalization
 * Based on llm_hub routers/openai.py model handling
 */
class AIModelNormalizer {
	/**
	 * Normalize model name and extract metadata
	 *
	 * @param {string} modelName - Raw model name (may include alias or effort)
	 * @param {string} provider - Provider name (only 'openai' supported)
	 * @returns {Object} Normalized model info: { canonical, reasoning, original }
	 *
	 * @example
	 * normalize('gpt5-medium', 'openai')
	 * // Returns: { canonical: 'gpt-5', reasoning: { effort: 'medium' }, original: 'gpt5-medium' }
	 */
	static normalize(modelName, provider = 'openai') {
		if (!modelName || typeof modelName !== 'string') {
			// Log warning via AILogger if available
			if (typeof window !== 'undefined' && window.AILogger) {
				window.AILogger.warn('ModelNormalizer', `Invalid model name: ${modelName}`);
			}
			return this._getDefaultModel(provider);
		}

		const original = modelName;
		const lowerModel = modelName.toLowerCase().trim();

		// Log normalization attempt
		if (typeof window !== 'undefined' && window.AILogger) {
			window.AILogger.debug('ModelNormalizer', `Normalizing model: ${original} (provider: ${provider})`);
		}

		// Step 1: Extract reasoning effort if present
		const reasoning = this._extractReasoningEffort(lowerModel);

		// Step 2: Resolve alias to canonical name
		const canonical = this._resolveAlias(lowerModel, provider, reasoning.baseModel);

		// Step 3: Validate canonical model is supported
		const validated = this._validateModel(canonical, provider);

		const result = {
			canonical: validated,
			reasoning: reasoning.effort ? { effort: reasoning.effort } : null,
			original: original
		};

		// Log result
		if (typeof window !== 'undefined' && window.AILogger) {
			window.AILogger.debug(
				'ModelNormalizer',
				`Normalized: ${original} → ${validated}` +
				(reasoning.effort ? ` (effort: ${reasoning.effort})` : '')
			);
		}

		return result;
	}

	/**
	 * Extract reasoning effort indicator from model name
	 *
	 * @param {string} modelName - Lowercase model name
	 * @returns {Object} { baseModel, effort }
	 * @private
	 *
	 * @example
	 * _extractReasoningEffort('gpt-5-medium')
	 * // Returns: { baseModel: 'gpt-5', effort: 'medium' }
	 */
	static _extractReasoningEffort(modelName) {
		for (const effort of REASONING_EFFORT_INDICATORS) {
			// Check for pattern: model-name-{effort}
			const pattern = `-${effort}`;
			if (modelName.endsWith(pattern)) {
				const baseModel = modelName.slice(0, -pattern.length);
				return { baseModel, effort };
			}
		}

		// No reasoning effort found
		return { baseModel: modelName, effort: null };
	}

	/**
	 * Resolve model alias to canonical name
	 *
	 * @param {string} modelName - Lowercase model name (or base model after effort extraction)
	 * @param {string} provider - Provider name (only 'openai' supported)
	 * @param {string} baseModel - Base model if reasoning extracted, otherwise same as modelName
	 * @returns {string} Canonical model name
	 * @private
	 */
	static _resolveAlias(modelName, provider, baseModel) {
		const lookupName = baseModel || modelName;

		// Check if model name is an alias
		if (MODEL_ALIASES.hasOwnProperty(lookupName)) {
			return MODEL_ALIASES[lookupName];
		}

		// Return original if no alias found
		return lookupName;
	}

	/**
	 * Validate that canonical model is supported by provider
	 *
	 * @param {string} modelName - Canonical model name
	 * @param {string} provider - Provider name (only 'openai' supported)
	 * @returns {string} Validated model name (or default if unsupported)
	 * @private
	 */
	static _validateModel(modelName, provider) {
		// Get OpenAI provider instance to check supported models
		if (typeof window !== 'undefined' && window.OpenAIProvider) {
			const providerInstance = new window.OpenAIProvider();

			if (providerInstance.isModelSupported(modelName)) {
				return modelName;
			} else {
				// Model not supported, use provider's default
				if (window.AILogger) {
					window.AILogger.warn(
						'ModelNormalizer',
						`Model ${modelName} not supported, using default`
					);
				}
				return providerInstance.getDefaultModel();
			}
		}

		// If provider not available, return model as-is
		return modelName;
	}

	/**
	 * Get default model for OpenAI
	 *
	 * @param {string} provider - Provider name (ignored, always returns OpenAI default)
	 * @returns {Object} Default model info
	 * @private
	 */
	static _getDefaultModel(provider) {
		// Get default from AIConfiguration if available
		if (typeof window !== 'undefined' && window.AIConfiguration) {
			const defaultModel = window.AIConfiguration.getDefaultModel('openai');
			return {
				canonical: defaultModel,
				reasoning: null,
				original: null
			};
		}

		// Fallback default
		return {
			canonical: 'gpt-5-nano',
			reasoning: null,
			original: null
		};
	}

	/**
	 * Check if model name is an alias
	 *
	 * @param {string} modelName - Model name to check
	 * @param {string} provider - Provider name (ignored, only OpenAI supported)
	 * @returns {boolean} True if model name is an alias
	 */
	static isAlias(modelName, provider = 'openai') {
		if (!modelName) return false;

		const lowerModel = modelName.toLowerCase().trim();

		// Remove reasoning effort suffix if present
		const { baseModel } = this._extractReasoningEffort(lowerModel);

		return MODEL_ALIASES.hasOwnProperty(baseModel);
	}

	/**
	 * Get all available aliases
	 *
	 * @param {string} provider - Provider name (ignored, only OpenAI supported)
	 * @returns {Object} Alias map
	 */
	static getAliases(provider = 'openai') {
		return { ...MODEL_ALIASES };
	}
}

// =============================================================================
// 3. MODULE EXPORTS
// =============================================================================

if (typeof window !== 'undefined') {
	window.AIModelNormalizer = AIModelNormalizer;
}

if (typeof module !== 'undefined' && module.exports) {
	module.exports = { AIModelNormalizer };
}
