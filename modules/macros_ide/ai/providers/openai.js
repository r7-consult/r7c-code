/*
 * ADR References:
 * - ADR-009-ai-vba-converter
 * - ADR-011-openai-integration-patterns
 * - ADR-032-plugin-ai-chat-and-settings
 *
 * TASK-051: AI-Powered VBA Conversion - Phase 1 (OpenAI Provider)
 * TASK-050: Rebuild AI Provider Using Official SDK Patterns
 * TASK-055: OpenAI API Improvements Phase 1 & 2 (llm_hub patterns)
 * ADR-009: AI-Powered VBA Conversion Architecture
 * ADR-011: OpenAI API Integration Patterns for Codex Integration
 *
 * OpenAI provider for GPT-5 family models (Nano, Mini, Standard, Turbo, Max).
 * Simplified for text completion only - removed image generation, embeddings, etc.
 *
 * External Dependencies:
 * - OpenAI API: https://platform.openai.com/docs/api-reference/chat
 * - Base AIProvider: ../ai-provider.js
 * - OpenAI SDK: https://github.com/openai/openai-node (v6.3.0)
 * - AILogger: ../utils/logger.js (TASK-055 Phase 1)
 * - AIConfiguration: ../utils/configuration.js (TASK-055 Phase 1)
 * - AIModelNormalizer: ../utils/model-normalizer.js (TASK-055 Phase 2)
 *
 * Architecture References:
 * - AI Plugin: scripts/engine/providers/internal/openai.js
 * - OpenAI Chat Completions: https://platform.openai.com/docs/guides/chat-completions
 * - llm_hub: /home/er77/_work_fodler/llm_hub (Patterns 1, 4, 5, 9)
 *
 * @task_id TASK-051, TASK-050, TASK-055 Phase 1 & 2
 * @adr_ref ADR-009, ADR-011
 * @coding_standard Adheres to: .memory_bank/guides/coding_standards.md
 * @history
 *  - 2025-10-13: Created by Dev-Agent - TASK-051: Simplified OpenAI provider for VBA conversion
 *  - 2025-10-14: Updated by Dev-Agent - TASK-050: Verified alignment with official SDK patterns
 *  - 2025-10-14: Updated by User - Model list changed to GPT-5 family only, default set to gpt-5-nano
 *  - 2025-10-14: Fixed by Dev-Agent - METHOD 5: Added GPT-5 parameter detection (max_completion_tokens vs max_tokens)
 *  - 2025-10-14: Fixed by Dev-Agent - METHOD 5: Added GPT-5 temperature restriction handling (omit parameter, warn user)
 *  - 2025-10-14: Enhanced by Dev-Agent - TASK-055 Phase 1: Added AILogger, payload validation, timeout extension (ADR-011 Pattern 4, 5, 9)
 *  - 2025-10-14: Enhanced by Claude - TASK-055 Phase 2: Added model normalization support (ADR-011 Pattern 1)
 */

// =============================================================================
// 1. IMPORTS AND DEPENDENCIES
// =============================================================================
// Requires: ../ai-provider.js, ../utils/logger.js, ../utils/configuration.js, ../utils/model-normalizer.js to be loaded first

// =============================================================================
// 2. CONSTANTS AND CONFIGURATION
// =============================================================================

const OPENAI_BASE_URL = 'https://api.openai.com';
const OPENAI_API_VERSION = 'v1';

// Supported models (extended for Responses API + Codex family)
const OPENAI_SUPPORTED_MODELS = {
	// GPT-5 family (indicative token limits)
	'gpt-5': { maxTokens: 200000, name: 'GPT-5' },
	'gpt-5-codex': { maxTokens: 200000, name: 'GPT-5 Codex' },

	// Codex mini (latest alias)
	'codex-mini-latest': { maxTokens: 128000, name: 'Codex Mini (Latest)' },
	// Keep common GPT-4 family for compatibility
	'gpt-4o-mini': { maxTokens: 128000, name: 'GPT-4o Mini' },
	'gpt-4o': { maxTokens: 128000, name: 'GPT-4o' },
	'gpt-4-turbo': { maxTokens: 128000, name: 'GPT-4 Turbo' },
	'gpt-4': { maxTokens: 8192, name: 'GPT-4' },
	'gpt-3.5-turbo': { maxTokens: 16385, name: 'GPT-3.5 Turbo' }
};

const OPENAI_DEFAULT_MODEL = 'gpt-4';

// =============================================================================
// 3. OPENAI PROVIDER CLASS
// =============================================================================

/**
 * OpenAIProvider - OpenAI-specific implementation
 *
 * Supports GPT models for VBA-to-JavaScript conversion.
 * Uses standard OpenAI Chat Completions API.
 *
 * IMPORTANT: GPT-5+ models use 'max_completion_tokens' parameter instead of 'max_tokens'.
 * This class automatically detects the model version and uses the correct parameter.
 */
class OpenAIProvider extends AIProvider {
	/**
	 * Regex pattern to detect GPT-5 and later models
	 * Matches: gpt-5, gpt-5-nano, gpt-5-turbo, gpt-6, etc.
	 * @static
	 */
	static GPT5_PATTERN = /^gpt-[5-9]/i;

	constructor(options = {}) {
		super('OpenAI', OPENAI_BASE_URL, OPENAI_API_VERSION);
		this.models = OPENAI_SUPPORTED_MODELS;
		this.defaultModel = OPENAI_DEFAULT_MODEL;

		// Apply timeout from AIConfiguration or factory options
		if (options.timeout) {
			this.timeout = options.timeout;
		} else if (typeof window !== 'undefined' && window.AIConfiguration) {
			this.timeout = window.AIConfiguration.getTimeout();
		}

		// TASK-055: Log provider initialization (ADR-011 Pattern 5)
		if (typeof window !== 'undefined' && window.AILogger) {
			window.AILogger.info('OpenAI', `Provider initialized with timeout: ${this.timeout}ms`);
		}
	}

	// =========================================================================
	// 4. MODEL MANAGEMENT
	// =========================================================================

	/**
	 * Get list of available models
	 * @returns {Array<Object>} Array of model objects
	 */
	getAvailableModels() {
		return Object.entries(this.models).map(([id, info]) => ({
			id: id,
			name: info.name,
			maxTokens: info.maxTokens
		}));
	}

	/**
	 * Check if model is supported
	 * @param {string} modelId - Model identifier
	 * @returns {boolean} True if supported
	 */
	isModelSupported(modelId) {
		return modelId in this.models;
	}

	/**
	 * Get default model for VBA conversion
	 * @returns {string} Default model ID
	 */
	getDefaultModel() {
		return this.defaultModel;
	}

	// =========================================================================
	// 5. REQUEST BUILDING (OpenAI-specific)
	// =========================================================================

	/**
	 * Determine the correct token limit parameter name based on model version
	 *
	 * GPT-5+ models use 'max_completion_tokens' while GPT-4 and earlier use 'max_tokens'.
	 * This method detects the model version and returns the appropriate parameter name.
	 *
	 * @param {string} model - Model identifier (defaults to current model)
	 * @returns {string} 'max_tokens' or 'max_completion_tokens'
	 * @private
	 */
	_getTokenLimitParameter(model = this.defaultModel) {
		// Check if model matches GPT-5+ pattern (gpt-5, gpt-5-nano, gpt-6, etc.)
		if (OpenAIProvider.GPT5_PATTERN.test(model)) {
			return 'max_completion_tokens';
		}

		// Default to legacy parameter for GPT-4 and earlier
		return 'max_tokens';
	}

	/**
	 * Build chat completion request for OpenAI
	 *
	 * Automatically handles parameter differences between GPT-4 and GPT-5 models:
	 * - GPT-5+ models require 'max_completion_tokens' instead of 'max_tokens'
	 * - GPT-5+ models only support temperature=1 (default), custom values not allowed
	 * - TASK-055 Phase 2: Model name normalization and alias resolution (ADR-011 Pattern 1)
	 *
	 * @param {Array} messages - Messages array
	 * @param {Object} options - Additional options
	 * @returns {Object} Request body
	 */
	buildChatRequest(messages, options = {}) {
		const rawModel = options.model || this.defaultModel;

		// TASK-055 Phase 2: Normalize model name and extract reasoning (ADR-011 Pattern 1)
		// Based on llm_hub routers/openai.py:17-38
		let normalizedModel = rawModel;
		let reasoningEffort = null;

		if (typeof window !== 'undefined' && window.AIModelNormalizer) {
			const normalized = window.AIModelNormalizer.normalize(rawModel, 'openai');
			normalizedModel = normalized.canonical;
			reasoningEffort = normalized.reasoning?.effort || null;

			// Log normalization if model changed
			if (normalizedModel !== rawModel && window.AILogger) {
				window.AILogger.info(
					'OpenAI',
					`Model normalized: ${rawModel} → ${normalizedModel}` +
					(reasoningEffort ? ` (reasoning: ${reasoningEffort})` : '')
				);
			}
		}

		const model = normalizedModel;

		if (!this.isModelSupported(model)) {
			throw new Error(`[OpenAI] Unsupported model: ${model}`);
		}

		// Determine correct token limit parameter name
    // Determine correct token limit parameter name
    let tokenLimitParam = this._getTokenLimitParameter(model);
    // If caller targets Chat Completions endpoint, always use 'max_tokens'
    if (options && options._endpoint === '/chat/completions') {
        tokenLimitParam = 'max_tokens';
    }

		// Detect if this is GPT-5+ model
		const isGPT5 = OpenAIProvider.GPT5_PATTERN.test(model);

		// Build request with model-appropriate parameters
		const request = {
			model: model,
			messages: messages,
			[tokenLimitParam]: options.max_tokens || 4096, // Dynamic parameter name
			top_p: options.top_p !== undefined ? options.top_p : 1.0,
			frequency_penalty: options.frequency_penalty || 0,
			presence_penalty: options.presence_penalty || 0,
			stop: options.stop || null
		};

		// GPT-5+ models only support default temperature (1)
		// GPT-4 and earlier support custom temperature values
		if (!isGPT5) {
			request.temperature = options.temperature !== undefined ? options.temperature : 0.7;
		} else if (options.temperature !== undefined && options.temperature !== 1) {
			// Log using AILogger if available, otherwise fallback to console.warn
			if (typeof window !== 'undefined' && window.AILogger) {
				window.AILogger.warn(
					'OpenAI',
					`GPT-5 models only support temperature=1 (default). Ignoring custom temperature: ${options.temperature}`
				);
			} else {
				console.warn(
					`[OpenAI] GPT-5 models only support temperature=1 (default). ` +
					`Ignoring custom temperature: ${options.temperature}`
				);
			}
		}

		// TASK-055 Phase 2: Inject reasoning parameters (ADR-011 Pattern 2)
		// Based on llm_hub reasoning.py
		if (options.reasoning && typeof window !== 'undefined' && window.AIReasoningManager) {
			const enhancedRequest = window.AIReasoningManager.injectReasoningParams(
				request,
				options.reasoning,
				'openai'
			);

			// Replace request with enhanced version
			Object.assign(request, enhancedRequest);

			if (window.AILogger) {
				window.AILogger.debug('OpenAI', 'Reasoning parameters injected into request');
			}
		}

		// TASK-055: Payload Size Validation (ADR-011 Pattern 4)
		// Based on llm_hub upstream.py:120-133
		this._validatePayloadSize(request);

		return request;
	}

	/**
	 * Validate payload size and log warnings/errors
	 *
	 * Based on llm_hub Pattern 4: Payload Size Validation
	 * Thresholds: 50KB (warning), 100KB (error)
	 *
	 * @param {Object} payload - Request payload to validate
	 * @throws {Error} If payload exceeds error threshold
	 * @private
	 */
	_validatePayloadSize(payload) {
		try {
			// Calculate payload size in bytes
			const jsonString = JSON.stringify(payload);
			let payloadSize = 0;

			if (typeof TextEncoder !== 'undefined') {
				payloadSize = new TextEncoder().encode(jsonString).length;
			} else {
				// Fallback: estimate (may be inaccurate for Unicode)
				payloadSize = jsonString.length;
			}

			// Get thresholds from configuration
			const warnThreshold = (typeof window !== 'undefined' && window.AIConfiguration)
				? window.AIConfiguration.getPayloadWarnThreshold()
				: 50000;

			const errorThreshold = (typeof window !== 'undefined' && window.AIConfiguration)
				? window.AIConfiguration.getPayloadErrorThreshold()
				: 100000;

			// Log payload size
			if (typeof window !== 'undefined' && window.AILogger) {
				window.AILogger.debug('OpenAI', `Payload size: ${payloadSize} bytes (${(payloadSize / 1024).toFixed(2)} KB)`);
			}

			// Check against thresholds
			if (payloadSize > errorThreshold) {
				// Critical: throw error
				const errorMsg = `Payload too large: ${payloadSize} bytes (max ~${errorThreshold / 1000}KB). ` +
				                `Request will likely fail.`;

				if (typeof window !== 'undefined' && window.AILogger) {
					window.AILogger.error('OpenAI', errorMsg);
				}

				throw new Error(`[OpenAI] ${errorMsg}`);
			} else if (payloadSize > warnThreshold) {
				// Warning: log but proceed
				const warnMsg = `Large payload (${payloadSize} bytes) may exceed API limits`;

				if (typeof window !== 'undefined' && window.AILogger) {
					window.AILogger.warn('OpenAI', warnMsg);
				} else {
					console.warn(`[OpenAI] ${warnMsg}`);
				}
			}
		} catch (error) {
			// If validation fails, log error but don't block request
			if (typeof window !== 'undefined' && window.AILogger) {
				window.AILogger.error('OpenAI', 'Failed to validate payload size:', error);
			} else {
				console.error('[OpenAI] Failed to validate payload size:', error);
			}

			// Re-throw if it's our payload size error
			if (error.message && error.message.includes('Payload too large')) {
				throw error;
			}
		}
	}

	// =========================================================================
	// 6. VBA CONVERSION HELPER
	// =========================================================================

	/**
	 * Convert VBA code to JavaScript using OpenAI
	 *
	 * TASK-055 Phase 2 enhancements:
	 * - Dynamic instruction generation (Pattern 3)
	 * - Reasoning parameter injection (Pattern 2)
	 * - Model normalization (Pattern 1)
	 *
	 * @param {string} vbaCode - VBA code to convert
	 * @param {Object} options - Conversion options
	 * @param {string} options.model - Model to use (supports aliases)
	 * @param {string} options.systemPrompt - Custom system prompt (overrides dynamic)
	 * @param {Object} options.instructionVars - Variables for instruction template
	 * @param {Object} options.reasoning - Reasoning configuration
	 * @param {number} options.max_tokens - Max tokens for response
	 * @returns {Promise<string>} Converted JavaScript code
	 */
	async convertVBAToJS(vbaCode, options = {}) {
		// TASK-055 Phase 2: Use dynamic instruction if no custom prompt (Pattern 3)
		let systemPrompt;
		if (options.systemPrompt) {
			systemPrompt = options.systemPrompt;
		} else if (typeof window !== 'undefined' && window.AIInstructionManager) {
			// Use instruction manager with vba-conversion template
			const instructionVars = options.instructionVars || {};
			systemPrompt = window.AIInstructionManager.createInstruction('vba-conversion', instructionVars);

			if (window.AILogger) {
				window.AILogger.debug('OpenAI', 'Using dynamic instruction for VBA conversion');
			}
		} else {
			// Fallback to static prompt
			systemPrompt = this.getDefaultConversionPrompt();
		}

		const model = options.model || this.defaultModel;

		// TASK-055: Log conversion start (ADR-011 Pattern 5)
		const startTime = Date.now();
		if (typeof window !== 'undefined' && window.AILogger) {
			window.AILogger.logConversionStart('OpenAI', vbaCode);
		}

		try {
			const messages = this.createMessages(systemPrompt, vbaCode);

			// TASK-055 Phase 2: Build request options with reasoning (Pattern 2)
			const requestOptions = {
				model: model,
				temperature: 0.3, // Lower temperature for more deterministic code conversion
				max_tokens: options.max_tokens || 4096
			};

			// Add reasoning parameters if specified
			if (options.reasoning && typeof window !== 'undefined' && window.AIReasoningManager) {
				const reasoningConfig = window.AIReasoningManager.getReasoningConfig(
					options.reasoning,
					'openai'
				);

				if (window.AILogger) {
					window.AILogger.debug('OpenAI', 'Applying reasoning configuration to VBA conversion');
				}

				// Note: Reasoning injection happens in buildChatRequest via sendMessage
				requestOptions.reasoning = reasoningConfig;
			}

			const result = await this.sendMessage(messages, requestOptions);

			// TASK-055: Log conversion success (ADR-011 Pattern 5)
			const duration = Date.now() - startTime;
			if (typeof window !== 'undefined' && window.AILogger) {
				window.AILogger.logConversionEnd('OpenAI', true, duration);
			}

			return result;
		} catch (error) {
			// TASK-055: Log conversion failure (ADR-011 Pattern 5)
			const duration = Date.now() - startTime;
			if (typeof window !== 'undefined' && window.AILogger) {
				window.AILogger.logConversionEnd('OpenAI', false, duration);
				window.AILogger.error('OpenAI', 'VBA conversion failed:', error);
			}

			throw error;
		}
	}

	/**
	 * Get default system prompt for VBA conversion
	 * @returns {string} System prompt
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

	// =========================================================================
	// 7. ERROR HANDLING
	// =========================================================================

	/**
	 * Extract error message from OpenAI response
	 * @param {Object} errorResponse - Error response from API
	 * @returns {string} Human-readable error message
	 */
	extractErrorMessage(errorResponse) {
		if (errorResponse.error) {
			if (errorResponse.error.message) {
				return errorResponse.error.message;
			}
			if (typeof errorResponse.error === 'string') {
				return errorResponse.error;
			}
		}

		return 'Unknown OpenAI API error';
	}
}

// =============================================================================
// 8. MODULE EXPORTS
// =============================================================================

if (typeof window !== 'undefined') {
	window.OpenAIProvider = OpenAIProvider;
}
