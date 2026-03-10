/**
 * @fileoverview SplitPanel Component for OnlyOffice UI SDK
 * @description Resizable split panel component with horizontal and vertical layouts
 * @see {@link https://api.onlyoffice.com/plugin/basic} OnlyOffice Plugin API
 * @see {@link /CODE_STANDARD.MD} Plugin Architecture Guide
 * @author OnlyOffice UI SDK Team
 * @version 1.0.0
 */

import { ComponentBase } from '../../core/component.js';

/**
 * SplitPanel Component Class
 * Provides resizable split panel functionality with drag-and-drop resize handles
 */
class SplitPanel extends ComponentBase {
    #primaryPanel = null;
    #secondaryPanel = null;
    #resizeHandle = null;
    #isResizing = false;
    #startPosition = { x: 0, y: 0 };
    #startSizes = { primary: 0, secondary: 0 };
    #minSizes = { primary: 0, secondary: 0 };
    #maxSizes = { primary: 0, secondary: 0 };
    #currentSplit = 50;
    #orientation = 'horizontal';
    #resizeObserver = null;
    #mouseHandlers = {
        down: null,
        move: null,
        up: null
    };

    /**
     * Gets default configuration for SplitPanel
     * @returns {Object} Default configuration
     */
    getDefaultConfig() {
        return {
            orientation: 'horizontal', // 'horizontal' or 'vertical'
            split: 50, // Initial split percentage (0-100)
            minSizes: {
                primary: 100,
                secondary: 100
            },
            maxSizes: {
                primary: null,
                secondary: null
            },
            resizable: true,
            allowCollapse: true,
            collapseThreshold: 10,
            handleSize: 8,
            handleColor: null,
            resizerStyle: 'default', // 'default', 'minimal', 'thick'
            snapToPixel: true,
            disabled: false,
            persistent: true,
            storageKey: null,
            animation: {
                enabled: true,
                duration: 200,
                easing: 'ease-out'
            },
            panels: {
                primary: {
                    content: null,
                    className: null,
                    style: {},
                    collapsible: true,
                    scrollable: true
                },
                secondary: {
                    content: null,
                    className: null,
                    style: {},
                    collapsible: true,
                    scrollable: true
                }
            },
            events: {
                onResize: null,
                onCollapse: null,
                onExpand: null,
                onResizeStart: null,
                onResizeEnd: null
            },
            accessibility: {
                handleLabel: 'Resize panels',
                primaryLabel: 'Primary panel',
                secondaryLabel: 'Secondary panel'
            },
            theme: {
                useSDKTheme: true,
                customClass: null
            }
        };
    }

    /**
     * Component-specific initialization
     * @returns {Promise<void>}
     */
    async onInitialize() {
        await this.#setupStateManagement();
        await this.#createPanelStructure();
        await this.#setupEventHandlers();
        await this.#setupResizeObserver();
        this.#log('info', 'SplitPanel initialized');
    }

    /**
     * Component-specific rendering
     * @returns {Promise<void>}
     */
    async onRender() {
        if (!this.getContainer()) {
            throw new Error('SplitPanel container not set');
        }

        await this.#applyConfiguration();
        await this.#loadPersistedState();
        await this.#updateLayout();
        await this.#applyTheme();
        
        this.#log('info', 'SplitPanel rendered');
    }

    /**
     * Component-specific destruction
     * @returns {Promise<void>}
     */
    async onDestroy() {
        await this.#savePersistedState();
        this.#removeEventHandlers();
        this.#destroyResizeObserver();
        this.#removePanelStructure();
        this.#log('info', 'SplitPanel destroyed');
    }

    /**
     * Sets the split percentage
     * @param {number} percentage - Split percentage (0-100)
     * @param {boolean} [animate=true] - Whether to animate the change
     * @returns {Promise<void>}
     */
    async setSplit(percentage, animate = true) {
        if (percentage < 0 || percentage > 100) {
            throw new Error('Split percentage must be between 0 and 100');
        }

        const oldSplit = this.#currentSplit;
        this.#currentSplit = percentage;
        
        await this.#updateLayout(animate);
        await this.getStateManager()?.setState('splitPanel.split', percentage);
        
        this.emit('split-panel:split-changed', { 
            oldSplit, 
            newSplit: percentage,
            animate 
        });
    }

    /**
     * Gets the current split percentage
     * @returns {number} Current split percentage
     */
    getSplit() {
        return this.#currentSplit;
    }

    /**
     * Sets panel content
     * @param {string} panel - Panel name ('primary' or 'secondary')
     * @param {string|HTMLElement} content - Content to set
     * @returns {Promise<void>}
     */
    async setPanelContent(panel, content) {
        const panelElement = panel === 'primary' ? this.#primaryPanel : this.#secondaryPanel;
        if (!panelElement) return;

        const contentArea = panelElement.querySelector('.split-panel-content');
        if (!contentArea) return;

        if (typeof content === 'string') {
            contentArea.innerHTML = content;
        } else if (content instanceof HTMLElement) {
            contentArea.innerHTML = '';
            contentArea.appendChild(content);
        }

        this.emit('split-panel:content-changed', { panel, content });
    }

    /**
     * Gets panel content
     * @param {string} panel - Panel name ('primary' or 'secondary')
     * @returns {HTMLElement|null} Panel content element
     */
    getPanelContent(panel) {
        const panelElement = panel === 'primary' ? this.#primaryPanel : this.#secondaryPanel;
        return panelElement?.querySelector('.split-panel-content') || null;
    }

    /**
     * Collapses a panel
     * @param {string} panel - Panel name ('primary' or 'secondary')
     * @param {boolean} [animate=true] - Whether to animate the collapse
     * @returns {Promise<void>}
     */
    async collapsePanel(panel, animate = true) {
        const config = this.getConfig();
        if (!config.allowCollapse) return;

        const targetSplit = panel === 'primary' ? 0 : 100;
        await this.setSplit(targetSplit, animate);
        
        this.emit('split-panel:panel-collapsed', { panel, animate });
    }

    /**
     * Expands a panel to its previous size
     * @param {string} panel - Panel name ('primary' or 'secondary')
     * @param {boolean} [animate=true] - Whether to animate the expansion
     * @returns {Promise<void>}
     */
    async expandPanel(panel, animate = true) {
        const config = this.getConfig();
        if (!config.allowCollapse) return;

        // Get previous split from state or use default
        const previousSplit = await this.getStateManager()?.getState('splitPanel.previousSplit') || 50;
        await this.setSplit(previousSplit, animate);
        
        this.emit('split-panel:panel-expanded', { panel, animate });
    }

    /**
     * Toggles panel collapse state
     * @param {string} panel - Panel name ('primary' or 'secondary')
     * @param {boolean} [animate=true] - Whether to animate the toggle
     * @returns {Promise<void>}
     */
    async togglePanel(panel, animate = true) {
        const isCollapsed = this.#isPanelCollapsed(panel);
        
        if (isCollapsed) {
            await this.expandPanel(panel, animate);
        } else {
            await this.collapsePanel(panel, animate);
        }
    }

    /**
     * Checks if a panel is collapsed
     * @param {string} panel - Panel name ('primary' or 'secondary')
     * @returns {boolean} True if panel is collapsed
     */
    isPanelCollapsed(panel) {
        return this.#isPanelCollapsed(panel);
    }

    /**
     * Sets the orientation of the split panel
     * @param {string} orientation - 'horizontal' or 'vertical'
     * @returns {Promise<void>}
     */
    async setOrientation(orientation) {
        if (orientation !== 'horizontal' && orientation !== 'vertical') {
            throw new Error('Orientation must be "horizontal" or "vertical"');
        }

        this.#orientation = orientation;
        await this.#updateLayout();
        await this.getStateManager()?.setState('splitPanel.orientation', orientation);
        
        this.emit('split-panel:orientation-changed', { orientation });
    }

    /**
     * Gets the current orientation
     * @returns {string} Current orientation
     */
    getOrientation() {
        return this.#orientation;
    }

    /**
     * Enables or disables resizing
     * @param {boolean} enabled - Whether resizing is enabled
     */
    setResizable(enabled) {
        if (this.#resizeHandle) {
            this.#resizeHandle.style.display = enabled ? 'block' : 'none';
            this.#resizeHandle.style.pointerEvents = enabled ? 'auto' : 'none';
        }
        
        this.emit('split-panel:resizable-changed', { enabled });
    }

    /**
     * Resets the split to default position
     * @param {boolean} [animate=true] - Whether to animate the reset
     * @returns {Promise<void>}
     */
    async reset(animate = true) {
        const config = this.getConfig();
        await this.setSplit(config.split, animate);
        
        this.emit('split-panel:reset', { animate });
    }

    /**
     * Sets up state management
     * @private
     */
    async #setupStateManagement() {
        const stateManager = this.getStateManager();
        if (!stateManager) return;

        // Subscribe to state changes
        stateManager.subscribe('splitPanel.split', (split) => {
            if (split !== this.#currentSplit) {
                this.setSplit(split, false);
            }
        });

        stateManager.subscribe('splitPanel.orientation', (orientation) => {
            if (orientation !== this.#orientation) {
                this.setOrientation(orientation);
            }
        });

        // Initialize state
        await stateManager.setState('splitPanel.initialized', true);
    }

    /**
     * Creates panel structure
     * @private
     */
    async #createPanelStructure() {
        const container = this.getContainer();
        if (!container) return;

        const config = this.getConfig();

        // Create main split panel container
        const splitContainer = document.createElement('div');
        splitContainer.className = 'split-panel-container';
        splitContainer.setAttribute('data-orientation', config.orientation);

        // Create primary panel
        this.#primaryPanel = document.createElement('div');
        this.#primaryPanel.className = 'split-panel-primary';
        this.#primaryPanel.setAttribute('role', 'region');
        this.#primaryPanel.setAttribute('aria-label', config.accessibility.primaryLabel);
        this.#primaryPanel.innerHTML = `
            <div class="split-panel-content"></div>
        `;

        // Create resize handle
        this.#resizeHandle = document.createElement('div');
        this.#resizeHandle.className = 'split-panel-handle';
        this.#resizeHandle.setAttribute('role', 'separator');
        this.#resizeHandle.setAttribute('aria-label', config.accessibility.handleLabel);
        this.#resizeHandle.setAttribute('tabindex', '0');
        this.#resizeHandle.innerHTML = `
            <div class="split-panel-handle-inner"></div>
        `;

        // Create secondary panel
        this.#secondaryPanel = document.createElement('div');
        this.#secondaryPanel.className = 'split-panel-secondary';
        this.#secondaryPanel.setAttribute('role', 'region');
        this.#secondaryPanel.setAttribute('aria-label', config.accessibility.secondaryLabel);
        this.#secondaryPanel.innerHTML = `
            <div class="split-panel-content"></div>
        `;

        // Add to container
        splitContainer.appendChild(this.#primaryPanel);
        splitContainer.appendChild(this.#resizeHandle);
        splitContainer.appendChild(this.#secondaryPanel);
        container.appendChild(splitContainer);

        // Store references
        this.#orientation = config.orientation;
        this.#currentSplit = config.split;
    }

    /**
     * Removes panel structure
     * @private
     */
    #removePanelStructure() {
        const container = this.getContainer();
        if (container) {
            container.innerHTML = '';
        }
        
        this.#primaryPanel = null;
        this.#secondaryPanel = null;
        this.#resizeHandle = null;
    }

    /**
     * Sets up event handlers
     * @private
     */
    async #setupEventHandlers() {
        if (!this.#resizeHandle) return;

        // Mouse down handler
        this.#mouseHandlers.down = (event) => {
            if (event.button !== 0) return; // Only left click
            
            event.preventDefault();
            event.stopPropagation();
            
            this.#startResize(event);
        };

        // Mouse move handler
        this.#mouseHandlers.move = (event) => {
            if (!this.#isResizing) return;
            
            event.preventDefault();
            this.#handleResize(event);
        };

        // Mouse up handler
        this.#mouseHandlers.up = (event) => {
            if (!this.#isResizing) return;
            
            event.preventDefault();
            this.#endResize(event);
        };

        // Keyboard handler
        const keyboardHandler = (event) => {
            if (event.target !== this.#resizeHandle) return;
            
            const config = this.getConfig();
            const step = 5;
            let newSplit = this.#currentSplit;
            
            switch (event.key) {
                case 'ArrowLeft':
                case 'ArrowUp':
                    newSplit = Math.max(0, this.#currentSplit - step);
                    break;
                case 'ArrowRight':
                case 'ArrowDown':
                    newSplit = Math.min(100, this.#currentSplit + step);
                    break;
                case 'Home':
                    newSplit = 0;
                    break;
                case 'End':
                    newSplit = 100;
                    break;
                case 'Enter':
                case ' ':
                    newSplit = config.split;
                    break;
                default:
                    return;
            }
            
            event.preventDefault();
            this.setSplit(newSplit);
        };

        // Add event listeners
        this.#resizeHandle.addEventListener('mousedown', this.#mouseHandlers.down);
        this.#resizeHandle.addEventListener('keydown', keyboardHandler);
        
        // Global mouse handlers
        document.addEventListener('mousemove', this.#mouseHandlers.move);
        document.addEventListener('mouseup', this.#mouseHandlers.up);
        
        // Handle double-click to reset
        this.#resizeHandle.addEventListener('dblclick', () => {
            this.reset();
        });
    }

    /**
     * Removes event handlers
     * @private
     */
    #removeEventHandlers() {
        if (this.#resizeHandle) {
            this.#resizeHandle.removeEventListener('mousedown', this.#mouseHandlers.down);
        }
        
        document.removeEventListener('mousemove', this.#mouseHandlers.move);
        document.removeEventListener('mouseup', this.#mouseHandlers.up);
        
        this.#mouseHandlers = { down: null, move: null, up: null };
    }

    /**
     * Sets up resize observer
     * @private
     */
    async #setupResizeObserver() {
        if (typeof ResizeObserver === 'undefined') return;

        this.#resizeObserver = new ResizeObserver((entries) => {
            for (const entry of entries) {
                if (entry.target === this.getContainer()) {
                    this.#updateLayout(false);
                    break;
                }
            }
        });

        const container = this.getContainer();
        if (container) {
            this.#resizeObserver.observe(container);
        }
    }

    /**
     * Destroys resize observer
     * @private
     */
    #destroyResizeObserver() {
        if (this.#resizeObserver) {
            this.#resizeObserver.disconnect();
            this.#resizeObserver = null;
        }
    }

    /**
     * Starts resize operation
     * @param {MouseEvent} event - Mouse event
     * @private
     */
    #startResize(event) {
        const config = this.getConfig();
        if (!config.resizable || config.disabled) return;

        this.#isResizing = true;
        this.#startPosition = { x: event.clientX, y: event.clientY };
        
        // Calculate current sizes
        const containerRect = this.getContainer().getBoundingClientRect();
        const isHorizontal = this.#orientation === 'horizontal';
        const totalSize = isHorizontal ? containerRect.width : containerRect.height;
        
        this.#startSizes = {
            primary: (this.#currentSplit / 100) * totalSize,
            secondary: ((100 - this.#currentSplit) / 100) * totalSize
        };

        // Add resize class
        this.getContainer().classList.add('split-panel-resizing');
        
        // Emit start event
        this.emit('split-panel:resize-start', {
            split: this.#currentSplit,
            position: this.#startPosition
        });
    }

    /**
     * Handles resize operation
     * @param {MouseEvent} event - Mouse event
     * @private
     */
    #handleResize(event) {
        if (!this.#isResizing) return;

        const config = this.getConfig();
        const containerRect = this.getContainer().getBoundingClientRect();
        const isHorizontal = this.#orientation === 'horizontal';
        
        const currentPosition = isHorizontal ? event.clientX : event.clientY;
        const startPosition = isHorizontal ? this.#startPosition.x : this.#startPosition.y;
        const containerSize = isHorizontal ? containerRect.width : containerRect.height;
        
        const delta = currentPosition - startPosition;
        const newPrimarySize = this.#startSizes.primary + delta;
        let newSplit = (newPrimarySize / containerSize) * 100;

        // Apply constraints
        newSplit = Math.max(0, Math.min(100, newSplit));
        
        // Apply min/max sizes
        const minPrimary = (config.minSizes.primary / containerSize) * 100;
        const minSecondary = (config.minSizes.secondary / containerSize) * 100;
        
        newSplit = Math.max(minPrimary, Math.min(100 - minSecondary, newSplit));

        // Snap to pixel if enabled
        if (config.snapToPixel) {
            const pixelSplit = Math.round((newSplit / 100) * containerSize);
            newSplit = (pixelSplit / containerSize) * 100;
        }

        // Update split
        this.#currentSplit = newSplit;
        this.#updateLayout(false);

        // Emit resize event
        this.emit('split-panel:resize', {
            split: newSplit,
            position: { x: event.clientX, y: event.clientY }
        });
    }

    /**
     * Ends resize operation
     * @param {MouseEvent} event - Mouse event
     * @private
     */
    #endResize(event) {
        if (!this.#isResizing) return;

        this.#isResizing = false;
        
        // Remove resize class
        this.getContainer().classList.remove('split-panel-resizing');
        
        // Save state
        this.getStateManager()?.setState('splitPanel.split', this.#currentSplit);
        this.#savePersistedState();

        // Emit end event
        this.emit('split-panel:resize-end', {
            split: this.#currentSplit,
            position: { x: event.clientX, y: event.clientY }
        });
    }

    /**
     * Updates layout
     * @param {boolean} [animate=false] - Whether to animate the update
     * @private
     */
    async #updateLayout(animate = false) {
        if (!this.#primaryPanel || !this.#secondaryPanel) return;

        const config = this.getConfig();
        const isHorizontal = this.#orientation === 'horizontal';
        
        // Apply animation if requested
        if (animate && config.animation.enabled) {
            const duration = config.animation.duration;
            const easing = config.animation.easing;
            
            this.#primaryPanel.style.transition = `${isHorizontal ? 'width' : 'height'} ${duration}ms ${easing}`;
            this.#secondaryPanel.style.transition = `${isHorizontal ? 'width' : 'height'} ${duration}ms ${easing}`;
            
            // Remove transition after animation
            setTimeout(() => {
                this.#primaryPanel.style.transition = '';
                this.#secondaryPanel.style.transition = '';
            }, duration);
        }

        // Calculate sizes
        const primarySize = `${this.#currentSplit}%`;
        const secondarySize = `${100 - this.#currentSplit}%`;
        
        // Apply sizes
        if (isHorizontal) {
            this.#primaryPanel.style.width = primarySize;
            this.#primaryPanel.style.height = '100%';
            this.#secondaryPanel.style.width = secondarySize;
            this.#secondaryPanel.style.height = '100%';
        } else {
            this.#primaryPanel.style.width = '100%';
            this.#primaryPanel.style.height = primarySize;
            this.#secondaryPanel.style.width = '100%';
            this.#secondaryPanel.style.height = secondarySize;
        }

        // Update container orientation
        const container = this.getContainer();
        if (container) {
            container.setAttribute('data-orientation', this.#orientation);
        }
    }

    /**
     * Applies configuration
     * @private
     */
    async #applyConfiguration() {
        const config = this.getConfig();

        // Apply handle size
        if (this.#resizeHandle) {
            const handleSize = `${config.handleSize}px`;
            if (this.#orientation === 'horizontal') {
                this.#resizeHandle.style.width = handleSize;
                this.#resizeHandle.style.height = '100%';
            } else {
                this.#resizeHandle.style.width = '100%';
                this.#resizeHandle.style.height = handleSize;
            }
        }

        // Apply panel content
        if (config.panels.primary.content) {
            await this.setPanelContent('primary', config.panels.primary.content);
        }
        if (config.panels.secondary.content) {
            await this.setPanelContent('secondary', config.panels.secondary.content);
        }

        // Apply panel classes
        if (config.panels.primary.className) {
            this.#primaryPanel.classList.add(config.panels.primary.className);
        }
        if (config.panels.secondary.className) {
            this.#secondaryPanel.classList.add(config.panels.secondary.className);
        }

        // Apply scrollable setting
        if (config.panels.primary.scrollable) {
            this.#primaryPanel.classList.add('scrollable');
        }
        if (config.panels.secondary.scrollable) {
            this.#secondaryPanel.classList.add('scrollable');
        }

        // Set resizable
        this.setResizable(config.resizable);
    }

    /**
     * Loads persisted state
     * @private
     */
    async #loadPersistedState() {
        const config = this.getConfig();
        if (!config.persistent || !config.storageKey) return;

        try {
            const savedState = localStorage.getItem(config.storageKey);
            if (savedState) {
                const state = JSON.parse(savedState);
                if (state.split !== undefined) {
                    this.#currentSplit = state.split;
                }
                if (state.orientation !== undefined) {
                    this.#orientation = state.orientation;
                }
            }
        } catch (error) {
            this.#log('warn', 'Failed to load persisted state:', error);
        }
    }

    /**
     * Saves persisted state
     * @private
     */
    async #savePersistedState() {
        const config = this.getConfig();
        if (!config.persistent || !config.storageKey) return;

        try {
            const state = {
                split: this.#currentSplit,
                orientation: this.#orientation
            };
            localStorage.setItem(config.storageKey, JSON.stringify(state));
        } catch (error) {
            this.#log('warn', 'Failed to save persisted state:', error);
        }
    }

    /**
     * Checks if panel is collapsed
     * @param {string} panel - Panel name
     * @returns {boolean} True if collapsed
     * @private
     */
    #isPanelCollapsed(panel) {
        const config = this.getConfig();
        const threshold = config.collapseThreshold;
        
        if (panel === 'primary') {
            return this.#currentSplit <= threshold;
        } else {
            return this.#currentSplit >= (100 - threshold);
        }
    }

    /**
     * Applies theme
     * @private
     */
    async #applyTheme() {
        const config = this.getConfig();
        const container = this.getContainer();
        
        if (config.theme.useSDKTheme && container) {
            container.classList.add('sdk-split-panel');
        }
        
        if (config.theme.customClass && container) {
            container.classList.add(config.theme.customClass);
        }
    }

    /**
     * Logs messages with component prefix
     * @param {string} level - Log level
     * @param {string} message - Message to log
     * @param {...any} args - Additional arguments
     * @private
     */
    #log(level, message, ...args) {
        if (this.getSDK()?.getConfig()?.debug) {
            const prefix = `[SplitPanel:${this.getId()}]`;
            console[level](prefix, message, ...args);
        }
    }
}

// Export SplitPanel class
if (typeof window !== 'undefined') {
    window.SplitPanel = SplitPanel;
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { SplitPanel };
}

export { SplitPanel };