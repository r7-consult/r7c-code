/**
 * ADR References:
 * - ADR-010-modular-directory-structure
 * - ADR-013-dark-theme-inline-style-override
 *
 * TASK 1.1: VSCode Theme Manager
 * Manages VSCode/Monaco theme application (forced stable theme policy)
 *
 * Based on: TRINITY-ANALYSIS-vscode-ui-redesign-2025-01-21.md
 * ADR: ADR-015-vscode-theme-system.md
 *
 * Responsibilities:
 * - Apply VSCode theme via data-vscode-theme attribute
 * - Sync Monaco Editor theme automatically
 * - Provide manual hooks for tests/late init (setTheme/syncMonaco)
 */

class VSCodeThemeManager {
	#currentTheme = 'dark-plus'; // 'dark-plus', 'light-plus', 'hc-black'
	#initialized = false;

	/**
	 * OnlyOffice theme class → VSCode theme mapping
	 * OnlyOffice uses these classes on document.body:
	 * - theme-type-light: Light theme
	 * - theme-type-dark: Dark theme
	 * - theme-contrast-dark: High Contrast Black theme
	 */
	/**
	 * Monaco Editor theme mapping
	 * VSCode theme → Monaco Editor theme
	 */
	#monacoThemeMap = {
		'light-plus': 'vs',
		'dark-plus': 'vs-dark',
		'hc-black': 'hc-black'
	};

	/**
	 * Initialize theme manager
	 * @async
	 */
	async initialize() {
		if (this.#initialized) {
			window.debug?.warn?.('VSCodeTheme', 'Theme manager already initialized');
			return;
		}

		// Detect current OnlyOffice theme (forced to dark)
		await this.#detectOnlyOfficeTheme();

		// Apply initial VSCode theme
		this.#applyVSCodeTheme();

		// Sync Monaco Editor theme (if editor ready)
		this.#syncMonacoTheme();

		this.#initialized = true;
		window.debug?.info?.('VSCodeTheme', 'Theme manager initialized', { theme: this.#currentTheme });
	}

	/**
	 * Detect OnlyOffice theme from document.body classes
	 * @private
	 * @async
	 */
	async #detectOnlyOfficeTheme() {
		// Forced selection: always use dark theme regardless of OnlyOffice classes
		this.#currentTheme = 'dark-plus';
		window.debug?.debug?.('VSCodeTheme', 'Forcing dark theme selection (ignoring OnlyOffice classes)');
	}

	/**
	 * Apply VSCode theme by setting data-vscode-theme attribute on :root
	 * @private
	 */
	#applyVSCodeTheme() {
		document.documentElement.setAttribute('data-vscode-theme', this.#currentTheme);
	}

	/**
	 * Sync Monaco Editor theme with current VSCode theme
	 * @private
	 */
		#syncMonacoTheme() {
			// Check if Monaco Editor is available
			if (!window.editor || !window.monaco) {
				window.debug?.debug?.('VSCodeTheme', 'Monaco Editor not available yet, skipping theme sync');
				return;
			}

		// Map VSCode theme to Monaco theme
		const monacoTheme = this.#monacoThemeMap[this.#currentTheme] || 'vs-dark';

		// Apply Monaco Editor theme
		try {
			window.monaco.editor.setTheme(monacoTheme);
			window.debug?.debug?.('VSCodeTheme', 'Monaco theme synced', { monacoTheme });
		} catch (error) {
			window.debug?.warn?.('VSCodeTheme', 'Failed to sync Monaco Editor theme', error);
		}
	}

	/**
	 * Get current VSCode theme
	 * @returns {string} Current theme name ('dark-plus', 'light-plus', 'hc-black')
	 */
	getCurrentTheme() {
		return this.#currentTheme;
	}

	/**
	 * Manually set VSCode theme (for testing or forced theme)
	 * @param {string} theme - Theme name ('dark-plus', 'light-plus', 'hc-black')
	 */
	setTheme(theme) {
		if (!['dark-plus', 'light-plus', 'hc-black'].includes(theme)) {
			window.debug?.warn?.('VSCodeTheme', 'Invalid theme', { theme });
			return;
		}

		const oldTheme = this.#currentTheme;
		this.#currentTheme = theme;
		this.#applyVSCodeTheme();
		this.#syncMonacoTheme();

		window.debug?.info?.('VSCodeTheme', 'Theme manually set', { oldTheme, theme });

		// Emit custom event
		window.dispatchEvent(new CustomEvent('vscode:theme:changed', {
			detail: {
				oldTheme,
				newTheme: theme
			}
		}));
	}

	/**
	 * Force Monaco Editor theme sync (called after Monaco Editor initializes)
	 * Use this if editor was not ready during initialize()
	 */
	syncMonaco() {
		this.#syncMonacoTheme();
	}

	/**
	 * Cleanup and disconnect observer
	 */
	destroy() {
		this.#initialized = false;
	}
}

// Export for global access (legacy compatibility pattern)
if (typeof window !== 'undefined') {
	window.VSCodeThemeManager = VSCodeThemeManager;
}
