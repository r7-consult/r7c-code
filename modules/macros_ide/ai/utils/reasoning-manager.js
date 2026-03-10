/*
 * ADR References:
 * - ADR-011-openai-integration-patterns
 *
 * TASK-055: OpenAI API Improvements Phase 2 (Reasoning Parameters)
 * ADR-011: OpenAI API Integration Patterns - Pattern 2
 *
 * Reasoning parameter management for AI providers.
 * Based on llm_hub reasoning.py reasoning effort and summary handling.
 *
 * Features:
 * - Reasoning effort levels (minimal, low, medium, high)
 * - Summary options (auto, concise, detailed, none)
 * - Compatibility mode (o1-style vs think-tags)
 * - Request parameter injection
 *
 * External Dependencies:
 * - AIConfiguration: ../utils/configuration.js (TASK-055 Phase 1)
 * - AILogger: ../utils/logger.js (TASK-055 Phase 1)
 *
 * @task_id TASK-055 Phase 2
 * @adr_ref ADR-011 Pattern 2
 * @coding_standard Adheres to: .memory_bank/guides/coding_standards.md
 * @history
 *  - 2025-10-14: Created by Claude - TASK-055 Phase 2: Reasoning parameter management
 */

// =============================================================================
// 1. REASONING CONFIGURATION
// =============================================================================

/**
 * Reasoning effort levels
 * Maps conceptual effort levels to provider-specific parameters
 *
 * Based on llm_hub reasoning.py:7-22
 */
const REASONING_EFFORT_LEVELS = {
	minimal: {
		name: 'Minimal',
		description: 'Quick response, minimal reasoning',
		// For o1-style models: low reasoning_effort
		o1_reasoning_effort: 'low',
		// For think-tags: short max thinking tokens
		think_max_tokens: 500
	},
	low: {
		name: 'Low',
		description: 'Basic reasoning for simple tasks',
		o1_reasoning_effort: 'low',
		think_max_tokens: 1000
	},
	medium: {
		name: 'Medium',
		description: 'Balanced reasoning (default)',
		o1_reasoning_effort: 'medium',
		think_max_tokens: 2000
	},
	high: {
		name: 'High',
		description: 'Deep reasoning for complex tasks',
		o1_reasoning_effort: 'high',
		think_max_tokens: 4000
	}
};

/**
 * Reasoning summary options
 * Controls how reasoning process is summarized in response
 */
const REASONING_SUMMARY_OPTIONS = {
	auto: {
		name: 'Auto',
		description: 'Let model decide summary format',
		instruction: null // No explicit instruction
	},
	concise: {
		name: 'Concise',
		description: 'Brief summary of key reasoning steps',
		instruction: 'Provide a concise summary of your reasoning process in 2-3 sentences.'
	},
	detailed: {
		name: 'Detailed',
		description: 'Comprehensive explanation of reasoning',
		instruction: 'Provide a detailed explanation of your reasoning process, including key decision points and alternatives considered.'
	},
	none: {
		name: 'None',
		description: 'No reasoning summary (direct answer only)',
		instruction: 'Provide your answer directly without explaining your reasoning process.'
	}
};

/**
 * Reasoning compatibility modes
 * Different models expose reasoning differently
 */
const REASONING_COMPAT_MODES = {
	'o1': {
		name: 'o1-style',
		description: 'OpenAI o1/o3 models with reasoning_effort parameter',
		supportsReasoningEffort: true,
		usesThinkTags: false
	},
	'think-tags': {
		name: 'Think Tags',
		description: 'Extended thinking via <think></think> tags',
		supportsReasoningEffort: false,
		usesThinkTags: true
	},
	'none': {
		name: 'None',
		description: 'No special reasoning support',
		supportsReasoningEffort: false,
		usesThinkTags: false
	}
};

// =============================================================================
// 2. REASONING MANAGER CLASS
// =============================================================================

/**
 * AIReasoningManager - Reasoning parameter management
 *
 * Implements ADR-011 Pattern 2: Reasoning Parameter Management
 * Based on llm_hub reasoning.py
 */
class AIReasoningManager {
	/**
	 * Get reasoning configuration for request
	 *
	 * @param {Object} options - Reasoning options
	 * @param {string} options.effort - Effort level (minimal/low/medium/high)
	 * @param {string} options.summary - Summary option (auto/concise/detailed/none)
	 * @param {string} options.compat - Compatibility mode (o1/think-tags/none)
	 * @param {string} provider - Provider name (only 'openai' supported)
	 * @returns {Object} Reasoning configuration for API request
	 *
	 * @example
	 * const config = AIReasoningManager.getReasoningConfig({
	 *   effort: 'medium',
	 *   summary: 'concise',
	 *   compat: 'o1'
	 * }, 'openai');
	 * // Returns: { reasoning_effort: 'medium', summary_instruction: '...' }
	 */
	static getReasoningConfig(options = {}, provider = 'openai') {
		// Get defaults from AIConfiguration if available
		const defaults = this._getDefaults();

		const effort = options.effort || defaults.effort;
		const summary = options.summary || defaults.summary;
		const compat = options.compat || defaults.compat;

		// Log configuration
		if (typeof window !== 'undefined' && window.AILogger) {
			window.AILogger.debug(
				'ReasoningManager',
				`Getting reasoning config: effort=${effort}, summary=${summary}, compat=${compat}`
			);
		}

		// Build configuration based on compatibility mode
		const compatMode = REASONING_COMPAT_MODES[compat] || REASONING_COMPAT_MODES['none'];
		const effortLevel = REASONING_EFFORT_LEVELS[effort] || REASONING_EFFORT_LEVELS['medium'];
		const summaryOption = REASONING_SUMMARY_OPTIONS[summary] || REASONING_SUMMARY_OPTIONS['auto'];

		const config = {};

		// Add reasoning effort parameter (if supported)
		if (compatMode.supportsReasoningEffort) {
			config.reasoning_effort = effortLevel.o1_reasoning_effort;
		}

		// Add think-tag configuration (if used)
		if (compatMode.usesThinkTags) {
			config.think_max_tokens = effortLevel.think_max_tokens;
			config.use_extended_thinking = true;
		}

		// Add summary instruction (if specified)
		if (summaryOption.instruction) {
			config.summary_instruction = summaryOption.instruction;
		}

		// Log result
		if (typeof window !== 'undefined' && window.AILogger) {
			window.AILogger.debug(
				'ReasoningManager',
				`Reasoning config: ${JSON.stringify(config)}`
			);
		}

		return config;
	}

	/**
	 * Inject reasoning parameters into API request
	 *
	 * @param {Object} request - Base API request
	 * @param {Object} reasoningConfig - Reasoning configuration from getReasoningConfig()
	 * @param {string} provider - Provider name (only 'openai' supported)
	 * @returns {Object} Request with reasoning parameters injected
	 */
	static injectReasoningParams(request, reasoningConfig, provider = 'openai') {
		if (!reasoningConfig || Object.keys(reasoningConfig).length === 0) {
			return request;
		}

		// Clone request to avoid mutation
		const enhanced = { ...request };

		// Add reasoning_effort if present (o1/o3 models)
		if (reasoningConfig.reasoning_effort) {
			enhanced.reasoning_effort = reasoningConfig.reasoning_effort;
		}

		// Add extended thinking parameters if present
		if (reasoningConfig.use_extended_thinking) {
			enhanced.use_extended_thinking = true;
			if (reasoningConfig.think_max_tokens) {
				enhanced.think_max_tokens = reasoningConfig.think_max_tokens;
			}
		}

		// Add summary instruction to system message if present
		if (reasoningConfig.summary_instruction) {
			enhanced.messages = this._addSummaryInstruction(
				enhanced.messages,
				reasoningConfig.summary_instruction
			);
		}

		// Log injection
		if (typeof window !== 'undefined' && window.AILogger) {
			window.AILogger.debug(
				'ReasoningManager',
				'Injected reasoning params into request'
			);
		}

		return enhanced;
	}

	/**
	 * Add summary instruction to messages array
	 *
	 * @param {Array} messages - Original messages array
	 * @param {string} instruction - Summary instruction text
	 * @returns {Array} Messages with summary instruction added
	 * @private
	 */
	static _addSummaryInstruction(messages, instruction) {
		if (!messages || !Array.isArray(messages)) {
			return messages;
		}

		// Clone messages array
		const enhanced = [...messages];

		// Find or create system message
		const systemMessageIndex = enhanced.findIndex(m => m.role === 'system');

		if (systemMessageIndex >= 0) {
			// Append to existing system message
			enhanced[systemMessageIndex] = {
				...enhanced[systemMessageIndex],
				content: enhanced[systemMessageIndex].content + '\n\n' + instruction
			};
		} else {
			// Prepend new system message
			enhanced.unshift({
				role: 'system',
				content: instruction
			});
		}

		return enhanced;
	}

	/**
	 * Get default reasoning configuration from AIConfiguration
	 *
	 * @returns {Object} Default configuration
	 * @private
	 */
	static _getDefaults() {
		if (typeof window !== 'undefined' && window.AIConfiguration) {
			const config = window.AIConfiguration.getReasoningConfig();
			return {
				effort: config.effort || 'medium',
				summary: config.summary || 'auto',
				compat: config.compat || 'think-tags'
			};
		}

		// Fallback defaults
		return {
			effort: 'medium',
			summary: 'auto',
			compat: 'think-tags'
		};
	}

	/**
	 * Check if model supports reasoning parameters
	 *
	 * @param {string} modelName - Model identifier
	 * @param {string} provider - Provider name (only 'openai' supported)
	 * @returns {boolean} True if model supports reasoning
	 */
	static supportsReasoning(modelName, provider = 'openai') {
		if (!modelName) return false;

		const lowerModel = modelName.toLowerCase();

		// OpenAI o1/o3 models support reasoning_effort
		// Check for o1, o3, or GPT-5 with extended thinking
		if (lowerModel.includes('o1') || lowerModel.includes('o3')) {
			return true;
		}
		if (lowerModel.startsWith('gpt-5')) {
			// GPT-5 models can use extended thinking via think tags
			return true;
		}

		return false;
	}

	/**
	 * Get recommended compatibility mode for model
	 *
	 * @param {string} modelName - Model identifier
	 * @param {string} provider - Provider name (only 'openai' supported)
	 * @returns {string} Recommended compat mode ('o1', 'think-tags', or 'none')
	 */
	static getRecommendedCompatMode(modelName, provider = 'openai') {
		if (!modelName) return 'none';

		const lowerModel = modelName.toLowerCase();

		// OpenAI o1/o3 models use reasoning_effort parameter
		if (lowerModel.includes('o1') || lowerModel.includes('o3')) {
			return 'o1';
		}
		if (lowerModel.startsWith('gpt-5')) {
			return 'think-tags';
		}

		return 'none';
	}

	/**
	 * Get available effort levels
	 *
	 * @returns {Object} Map of effort level identifiers to metadata
	 */
	static getEffortLevels() {
		return { ...REASONING_EFFORT_LEVELS };
	}

	/**
	 * Get available summary options
	 *
	 * @returns {Object} Map of summary option identifiers to metadata
	 */
	static getSummaryOptions() {
		return { ...REASONING_SUMMARY_OPTIONS };
	}

	/**
	 * Get available compatibility modes
	 *
	 * @returns {Object} Map of compat mode identifiers to metadata
	 */
	static getCompatModes() {
		return { ...REASONING_COMPAT_MODES };
	}
}

// =============================================================================
// 3. MODULE EXPORTS
// =============================================================================

if (typeof window !== 'undefined') {
	window.AIReasoningManager = AIReasoningManager;
}

if (typeof module !== 'undefined' && module.exports) {
	module.exports = { AIReasoningManager };
}
