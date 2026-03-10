/**
 * ADR References:
 * - ADR-014-window-controls-css-refactoring-architecture
 *
 * TASK-078: Window Controls Manager
 * Manages maximize window control with smart toggle behavior
 *
 * Plugin is non-modal (isModal: false, isInsideMode: false)
 * Following XLDB example pattern - no minimize functionality
 *
 * - Maximize: Toggles between normal and screen-filling
 */

class WindowControlsManager {
	#pluginState;
	#apiManager;
	#maximizeBtn;

	// Default window dimensions
	#DEFAULT_WIDTH = 800;
	#DEFAULT_HEIGHT = 600;

	// Minimum dimensions (enforced for all sizes)
	#MIN_WIDTH = 800;
	#MIN_HEIGHT = 600;

	// Safety margins (leave space for OS UI, browser chrome, OnlyOffice UI)
	#MARGIN_WIDTH = 100;
	#MARGIN_HEIGHT = 150;

	/**
	 * @param {PluginState} pluginState - Plugin state manager
	 * @param {OnlyOfficeAPIManager} apiManager - API manager for window resize
	 */
	constructor(pluginState, apiManager) {
		this.#pluginState = pluginState;
		this.#apiManager = apiManager;
	}

	/**
	 * Initialize window controls manager
	 * @async
	 */
	async initialize() {
		// Get button reference
		this.#maximizeBtn = document.getElementById('toolbar-maximize-btn');

		if (!this.#maximizeBtn) {
			console.warn('[WindowControls] Maximize button not found in DOM');
			return;
		}

		// Initialize window state if not exists
		const state = this.#pluginState.getState();
		if (!state.windowState) {
			this.#pluginState.updateState({
				windowState: {
					current: 'normal',
					dimensions: {
						width: this.#DEFAULT_WIDTH,
						height: this.#DEFAULT_HEIGHT
					}
				}
			});
		}

		// Update button states based on current window state
		this.#updateButtonStates();

		console.log('[WindowControls] Initialized');
	}

	/**
	 * Calculate maximum available window dimensions based on current screen
	 * @private
	 * @returns {Object} {width: number, height: number}
	 */
	#calculateMaximizedDimensions() {
		// Get available screen space (excludes taskbar/dock)
		const availWidth = window.screen.availWidth || window.innerWidth;
		const availHeight = window.screen.availHeight || window.innerHeight;

		// Apply safety margins to avoid covering OS UI, browser chrome, OnlyOffice UI
		let maxWidth = availWidth - this.#MARGIN_WIDTH;
		let maxHeight = availHeight - this.#MARGIN_HEIGHT;

		// Enforce minimum dimensions
		maxWidth = Math.max(this.#MIN_WIDTH, maxWidth);
		maxHeight = Math.max(this.#MIN_HEIGHT, maxHeight);

		// Round to avoid fractional pixels
		maxWidth = Math.floor(maxWidth);
		maxHeight = Math.floor(maxHeight);

		console.log(`[WindowControls] Calculated maximized dimensions: ${maxWidth}x${maxHeight} (screen: ${availWidth}x${availHeight})`);

		return {
			width: maxWidth,
			height: maxHeight
		};
	}

	/**
	 * Maximize window (toggle between normal and maximized)
	 * @async
	 */
	async maximize() {
		try {
			const state = this.#pluginState.getState();
			const windowState = state.windowState;

			if (windowState.current === 'maximized') {
				// Restore to normal
				await this.#restoreNormal();
			} else {
				// Save current dimensions before maximizing
				if (windowState.current === 'normal') {
					this.#pluginState.updateState({
						windowState: {
							...windowState,
							savedDimensions: { ...windowState.dimensions }
						}
					});
				}

				// Maximize
				// Calculate maximum available dimensions dynamically
				const maxDimensions = this.#calculateMaximizedDimensions();

				// TASK-048 AUTO-SAVE: Mark as programmatic resize to prevent auto-save
				if (window.macrosPluginController) {
					window.macrosPluginController.markProgrammaticResize('window-controls:maximize');
				}

				await this.#apiManager.resizeWindow(
					maxDimensions.width,
					maxDimensions.height,
					maxDimensions.width,
					maxDimensions.height,
					0,
					0
				);

				this.#pluginState.updateState({
					windowState: {
						...windowState,
						current: 'maximized',
						dimensions: {
							width: maxDimensions.width,
							height: maxDimensions.height
						}
					}
				});

				this.#updateButtonStates();
				console.log('[WindowControls] Maximized');
			}
		} catch (error) {
			console.error('[WindowControls] Maximize error:', error);
			if (window.MacroErrors) {
				const { ErrorHandler } = window.MacroErrors;
				ErrorHandler.handleError(error);
			}
		}
	}


	/**
	 * Restore window to normal size
	 * @private
	 * @async
	 */
	async #restoreNormal() {
		const state = this.#pluginState.getState();
		const windowState = state.windowState;

		// Use saved dimensions or defaults
		const dimensions = windowState.savedDimensions || {
			width: this.#DEFAULT_WIDTH,
			height: this.#DEFAULT_HEIGHT
		};

		// TASK-048 AUTO-SAVE: Mark as programmatic resize to prevent auto-save
		if (window.macrosPluginController) {
			window.macrosPluginController.markProgrammaticResize('window-controls:restore-normal');
		}

		await this.#apiManager.resizeWindow(
			dimensions.width,
			dimensions.height,
			dimensions.width,
			dimensions.height,
			0,
			0
		);

		this.#pluginState.updateState({
			windowState: {
				...windowState,
				current: 'normal',
				dimensions: { ...dimensions }
			}
		});

		this.#updateButtonStates();
		console.log('[WindowControls] Restored to normal');
	}

	/**
	 * Return to stored size from localStorage
	 * TASK-079: Return button functionality
	 * @async
	 */
	async returnToStored() {
		try {
			// Get stored size from localStorage via SettingsManager
			const settings = window.settingsManager ? window.settingsManager.getSettings() : null;
			let storedSize = settings ? {
				width: settings.windowWidth,
				height: settings.windowHeight
			} : null;

			if (!storedSize || !storedSize.width || !storedSize.height) {
				console.warn('[WindowControls] No stored size found, using defaults');
				storedSize = { width: this.#DEFAULT_WIDTH, height: this.#DEFAULT_HEIGHT };
			}

			// Validate and clamp stored dimensions
			const width = Math.max(this.#MIN_WIDTH, storedSize.width);
			const height = Math.max(this.#MIN_HEIGHT, storedSize.height);

			// Mark as programmatic resize to prevent auto-save
			if (window.macrosPluginController) {
				window.macrosPluginController.markProgrammaticResize('window-controls:return-to-stored');
			}

			// Resize to stored dimensions
			await this.#apiManager.resizeWindow(
				width,
				height,
				width,
				height,
				0,
				0
			);

			// Update state
			const state = this.#pluginState.getState();
			this.#pluginState.updateState({
				windowState: {
					...state.windowState,
					current: 'normal',
					dimensions: { width, height }
				}
			});

			this.#updateButtonStates();
			console.log(`[WindowControls] Returned to stored size: ${width}x${height}`);
		} catch (error) {
			console.error('[WindowControls] Return to stored size failed:', error);
			if (window.MacroErrors) {
				const { ErrorHandler } = window.MacroErrors;
				ErrorHandler.handleError(error);
			}
		}
	}

	/**
	 * Update button visual states based on current window state
	 * @private
	 */
	#updateButtonStates() {
		const state = this.#pluginState.getState();
		const windowState = state.windowState;

		if (!this.#maximizeBtn) return;

		// Get icon element
		const iconElement = document.getElementById('toolbar-maximize-icon');

		// Update maximize button (combined maximize/restore toggle)
		if (windowState.current === 'maximized') {
			this.#maximizeBtn.classList.add('active');
			this.#maximizeBtn.title = 'Return to saved size';
			if (iconElement) {
				iconElement.textContent = '↶'; // Return icon
			}
		} else {
			this.#maximizeBtn.classList.remove('active');
			this.#maximizeBtn.title = 'Maximize window (fill screen)';
			if (iconElement) {
				iconElement.textContent = '⛶'; // Maximize icon
			}
		}
	}

	/**
	 * Get current window state
	 * @returns {Object} Window state {current: string, dimensions: Object}
	 */
	getWindowState() {
		const state = this.#pluginState.getState();
		return state.windowState || {
			current: 'normal',
			dimensions: {
				width: this.#DEFAULT_WIDTH,
				height: this.#DEFAULT_HEIGHT
			}
		};
	}

	/**
	 * Releases internal references to aid garbage collection.
	 * @public
	 */
	destroy() {
		this.#maximizeBtn = null;
		this.#pluginState = null;
		this.#apiManager = null;
	}
}

// Export for global access
if (typeof window !== 'undefined') {
	window.WindowControlsManager = WindowControlsManager;
}
