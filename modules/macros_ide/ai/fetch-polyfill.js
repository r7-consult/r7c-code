/*
 * ADR References:
 * - ADR-009-ai-vba-converter
 * - ADR-011-openai-integration-patterns
 *
 * TASK-051: AI-Powered VBA Conversion - Phase 1 (Fetch Polyfill)
 * ADR-009: AI-Powered VBA Conversion Architecture
 *
 * Fetch API polyfill for OnlyOffice Desktop mode (< v7.5) using XMLHttpRequest.
 * Adapted from AI Plugin (ADR-004 pattern).
 *
 * External Dependencies:
 * - OnlyOffice Plugin API: https://api.onlyoffice.com/plugin/basic
 *
 * Architecture References:
 * - ADR-004: Fetch Polyfill for Desktop Mode
 * - AI Plugin: scripts/engine/engine.js
 *
 * @task_id TASK-051
 * @adr_ref ADR-009
 * @coding_standard Adheres to: .memory_bank/guides/coding_standards.md
 * @history
 *  - 2025-10-13: Created by Dev-Agent - TASK-051: Copied and simplified from AI Plugin for VBA conversion
 */

// =============================================================================
// 1. IMPORTS AND DEPENDENCIES
// =============================================================================
// No external imports - standalone polyfill

// =============================================================================
// 2. DESKTOP MODE DETECTION
// =============================================================================

/**
 * Detect if running from file:// origin (needs XHR-based fetch for CORS)
 *
 * Modern browsers always have native fetch, but it fails CORS from file:// origins.
 * OnlyOffice Desktop runs from file:// protocol, so we must override native fetch
 * with XMLHttpRequest-based implementation.
 *
 * OLD logic (BROKEN): !window.fetch - only worked in IE11/old Edge
 * NEW logic (FIXED): Check for file:// origin, override even when native fetch exists
 */
const isFileOrigin = typeof window !== 'undefined' &&
                      window.location &&
                      window.location.protocol === 'file:';

const isDesktopMode = typeof window.Asc !== 'undefined' &&
                       window.Asc.plugin &&
                       isFileOrigin;  // Override fetch for file:// origins

// =============================================================================
// 3. RESPONSE WRAPPER CLASS
// =============================================================================

/**
 * TextResponse class mimics native fetch Response interface
 */
function TextResponse(text, isOk, xhr) {
	if (isOk) {
		this.textResponse = text;
	} else {
		this.message = text;
	}

	/**
	 * Return response as text (Promise)
	 */
	this.text = function() {
		return new Promise(function(resolve) {
			resolve(text);
		});
	};

	/**
	 * Parse response as JSON (Promise)
	 */
	this.json = function() {
		return new Promise(function(resolve, reject) {
			try {
				resolve(JSON.parse(text));
			} catch (error) {
				reject(error);
			}
		});
	};

	/**
	 * Implement Headers API compatibility
	 * ai-provider.js expects response.headers.get() method
	 */
	this.headers = {
		get: function(name) {
			if (!xhr) return null;
			try {
				return xhr.getResponseHeader(name);
			} catch (e) {
				return null;
			}
		},
		has: function(name) {
			return this.get(name) !== null;
		}
	};

	this.ok = isOk;
	this.status = xhr ? xhr.status : (isOk ? 200 : 500);
}

// =============================================================================
// 4. FETCH POLYFILL IMPLEMENTATION
// =============================================================================

/**
 * Polyfill fetch() using XMLHttpRequest for Desktop mode
 * @param {string} url - Request URL
 * @param {Object} obj - Request options (method, headers, body)
 * @returns {Promise<TextResponse>}
 */
function fetchPolyfill(url, obj) {
    obj = obj || {};
    return new Promise(function(resolve, reject) {
        const xhr = new XMLHttpRequest();
        try { xhr.open(obj.method || 'GET', url, true); } catch (e) { xhr.open('GET', url, true); }

		// Set request headers
        if (obj.headers) {
            for (let h in obj.headers) {
                if (obj.headers.hasOwnProperty(h)) {
                    xhr.setRequestHeader(h, obj.headers[h]);
                }
            }
        }

		// Handle successful response
		xhr.onload = function() {
			if (this.status === 200 || this.status === 0) {
				resolve(new TextResponse(this.response, true, this));
			} else {
				resolve(new TextResponse(this.response, false, this));
			}
		};

		// Handle network errors
		xhr.onerror = function() {
			reject(new TextResponse(this.response || 'Failed to fetch.', false, this));
		};

		// Send request
        try { xhr.send(obj.body || null); } catch (e) { xhr.send(null); }
    });
}

// =============================================================================
// 5. POLYFILL INSTALLATION
// =============================================================================

/**
 * Install fetch polyfill for file:// origins (OnlyOffice Desktop mode)
 *
 * This OVERRIDES native fetch (if it exists) because:
 * - Native fetch fails CORS from file:// origins
 * - XMLHttpRequest can make cross-origin requests from file://
 * - OnlyOffice Desktop REQUIRES file:// protocol support
 */
if (isDesktopMode) {
	const hadNativeFetch = typeof window.fetch !== 'undefined';
	window.fetch = fetchPolyfill;

	if (hadNativeFetch) {
		console.log('[AI Engine] Fetch polyfill installed for file:// origin (overriding native fetch for CORS)');
	} else {
		console.log('[AI Engine] Fetch polyfill installed for Desktop mode');
	}
}

// =============================================================================
// 6. MODULE EXPORTS
// =============================================================================

if (typeof window !== 'undefined') {
	window.AIFetchPolyfill = {
		isDesktopMode: isDesktopMode,
		fetchPolyfill: fetchPolyfill,
		TextResponse: TextResponse
	};
}
