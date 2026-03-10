/**
 * @fileoverview Base Component Class for OnlyOffice UI SDK
 * @description Abstract base class for all SDK components
 * @see {@link https://api.onlyoffice.com/plugin/basic} OnlyOffice Plugin API
 * @see {@link /CODE_STANDARD.MD} Plugin Architecture Guide
 * @author OnlyOffice UI SDK Team
 * @version 1.0.0
 */

const { getMergeConfig } = require('../utils/merge-config-loader.js');
const mergeConfig = getMergeConfig('../utils/merge-config.js');

/**
 * Base Component Class
 * Abstract base class that all SDK components must extend
 */
class ComponentBase {
    #initialized = false;
    #destroyed = false;
    #id = null;
    #container = null;
    #eventListeners = new Map();
    #config = {};
    #sdk = null;
    #eventSystem = null;
    #stateManager = null;

    /**
     * Creates a new component instance
     * @param {Object} options - Component options
     * @param {Object} options.sdk - SDK instance
     * @param {Object} options.eventSystem - Event system instance
     * @param {Object} options.stateManager - State manager instance
     * @param {string} [options.id] - Component ID
     * @param {HTMLElement|string} [options.container] - Container element or selector
     * @param {Object} [options.config={}] - Component configuration
     */
    constructor(options = {}) {
        const {
            sdk,
            eventSystem,
            stateManager,
            id = this.#generateId(),
            container = null,
            config = {}
        } = options;

        this.#sdk = sdk;
        this.#eventSystem = eventSystem;
        this.#stateManager = stateManager;
        this.#id = id;
        this.#config = mergeConfig(this.getDefaultConfig(), config);
        
        // Set container if provided
        if (container) {
            this.setContainer(container);
        }

        this.#log('info', `Component created: ${this.constructor.name} [${this.#id}]`);
    }

    /**
     * Initializes the component
     * @returns {Promise<void>}
     * @throws {Error} When initialization fails
     */
    async initialize() {
        if (this.#initialized) {
            this.#log('warn', 'Component already initialized');
            return;
        }

        if (this.#destroyed) {
            throw new Error('Cannot initialize destroyed component');
        }

        try {
            this.#log('info', 'Initializing component...');

            // Call pre-initialization hook
            await this.beforeInitialize();

            // Initialize component-specific logic
            await this.onInitialize();

            // Setup event listeners
            this.#setupEventListeners();

            // Setup OnlyOffice integration
            await this.#setupOnlyOfficeIntegration();

            // Call post-initialization hook
            await this.afterInitialize();

            this.#initialized = true;
            this.#log('info', 'Component initialized successfully');

            // Emit initialized event
            this.#eventSystem?.emit('component:initialized', {
                componentId: this.#id,
                componentType: this.constructor.name,
                timestamp: new Date().toISOString()
            });

        } catch (error) {
            this.#log('error', 'Component initialization failed:', error);
            throw error;
        }
    }

    /**
     * Renders the component
     * @returns {Promise<void>}
     */
    async render() {
        if (!this.#initialized) {
            throw new Error('Component must be initialized before rendering');
        }

        if (this.#destroyed) {
            throw new Error('Cannot render destroyed component');
        }

        try {
            this.#log('info', 'Rendering component...');

            // Call pre-render hook
            await this.beforeRender();

            // Render component-specific content
            await this.onRender();

            // Apply theme
            await this.#applyTheme();

            // Call post-render hook
            await this.afterRender();

            this.#log('info', 'Component rendered successfully');

            // Emit rendered event
            this.#eventSystem?.emit('component:rendered', {
                componentId: this.#id,
                componentType: this.constructor.name,
                timestamp: new Date().toISOString()
            });

        } catch (error) {
            this.#log('error', 'Component rendering failed:', error);
            throw error;
        }
    }

    /**
     * Destroys the component and cleans up resources
     * @returns {Promise<void>}
     */
    async destroy() {
        if (this.#destroyed) {
            return;
        }

        try {
            this.#log('info', 'Destroying component...');

            // Call pre-destroy hook
            await this.beforeDestroy();

            // Cleanup event listeners
            this.#cleanupEventListeners();

            // Destroy component-specific resources
            await this.onDestroy();

            // Remove from DOM
            if (this.#container && this.#container.parentNode) {
                this.#container.parentNode.removeChild(this.#container);
            }

            // Call post-destroy hook
            await this.afterDestroy();

            // Reset state
            this.#destroyed = true;
            this.#initialized = false;
            this.#container = null;

            this.#log('info', 'Component destroyed successfully');

            // Emit destroyed event
            this.#eventSystem?.emit('component:destroyed', {
                componentId: this.#id,
                componentType: this.constructor.name,
                timestamp: new Date().toISOString()
            });

        } catch (error) {
            this.#log('error', 'Component destruction failed:', error);
            throw error;
        }
    }

    /**
     * Sets the container element
     * @param {HTMLElement|string} container - Container element or selector
     */
    setContainer(container) {
        if (typeof container === 'string') {
            this.#container = document.querySelector(container);
            if (!this.#container) {
                throw new Error(`Container not found: ${container}`);
            }
        } else if (container instanceof HTMLElement) {
            this.#container = container;
        } else {
            throw new Error('Container must be an HTMLElement or valid selector');
        }

        this.#log('info', 'Container set');
    }

    /**
     * Gets the container element
     * @returns {HTMLElement|null} Container element
     */
    getContainer() {
        return this.#container;
    }

    /**
     * Gets the component ID
     * @returns {string} Component ID
     */
    getId() {
        return this.#id;
    }

    /**
     * Gets the component configuration
     * @returns {Object} Component configuration
     */
    getConfig() {
        return { ...this.#config };
    }

    /**
     * Updates component configuration
     * @param {Object} updates - Configuration updates
     */
    updateConfig(updates) {
        this.#config = mergeConfig(this.#config, updates);
        this.#eventSystem?.emit('component:config:updated', {
            componentId: this.#id,
            config: this.#config,
            timestamp: new Date().toISOString()
        });
    }

    /**
     * Gets the SDK instance
     * @returns {Object} SDK instance
     */
    getSDK() {
        return this.#sdk;
    }

    /**
     * Gets the event system instance
     * @returns {Object} Event system instance
     */
    getEventSystem() {
        return this.#eventSystem;
    }

    /**
     * Gets the state manager instance
     * @returns {Object} State manager instance
     */
    getStateManager() {
        return this.#stateManager;
    }

    /**
     * Checks if component is initialized
     * @returns {boolean} True if initialized
     */
    isInitialized() {
        return this.#initialized;
    }

    /**
     * Checks if component is destroyed
     * @returns {boolean} True if destroyed
     */
    isDestroyed() {
        return this.#destroyed;
    }

    /**
     * Adds an event listener
     * @param {string} event - Event name
     * @param {Function} handler - Event handler
     * @param {Object} [options={}] - Event options
     */
    addEventListener(event, handler, options = {}) {
        if (!this.#eventListeners.has(event)) {
            this.#eventListeners.set(event, []);
        }
        this.#eventListeners.get(event).push({ handler, options });
        this.#eventSystem?.on(event, handler, options);
    }

    /**
     * Removes an event listener
     * @param {string} event - Event name
     * @param {Function} handler - Event handler
     */
    removeEventListener(event, handler) {
        const listeners = this.#eventListeners.get(event);
        if (listeners) {
            const index = listeners.findIndex(l => l.handler === handler);
            if (index !== -1) {
                listeners.splice(index, 1);
                this.#eventSystem?.off(event, handler);
            }
        }
    }

    /**
     * Emits an event
     * @param {string} event - Event name
     * @param {any} data - Event data
     */
    emit(event, data) {
        this.#eventSystem?.emit(event, data);
    }

    // Abstract methods that must be implemented by subclasses

    /**
     * Gets default configuration for the component
     * @returns {Object} Default configuration
     * @abstract
     */
    getDefaultConfig() {
        return {};
    }

    /**
     * Component-specific initialization logic
     * @returns {Promise<void>}
     * @abstract
     */
    async onInitialize() {
        // Override in subclasses
    }

    /**
     * Component-specific rendering logic
     * @returns {Promise<void>}
     * @abstract
     */
    async onRender() {
        // Override in subclasses
    }

    /**
     * Component-specific destruction logic
     * @returns {Promise<void>}
     * @abstract
     */
    async onDestroy() {
        // Override in subclasses
    }

    // Lifecycle hooks

    /**
     * Called before component initialization
     * @returns {Promise<void>}
     */
    async beforeInitialize() {
        // Override in subclasses
    }

    /**
     * Called after component initialization
     * @returns {Promise<void>}
     */
    async afterInitialize() {
        // Override in subclasses
    }

    /**
     * Called before component rendering
     * @returns {Promise<void>}
     */
    async beforeRender() {
        // Override in subclasses
    }

    /**
     * Called after component rendering
     * @returns {Promise<void>}
     */
    async afterRender() {
        // Override in subclasses
    }

    /**
     * Called before component destruction
     * @returns {Promise<void>}
     */
    async beforeDestroy() {
        // Override in subclasses
    }

    /**
     * Called after component destruction
     * @returns {Promise<void>}
     */
    async afterDestroy() {
        // Override in subclasses
    }

    /**
     * Generates a unique component ID
     * @returns {string} Unique ID
     * @private
     */
    #generateId() {
        return `component-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    }

    /**
     * Sets up event listeners
     * @private
     */
    #setupEventListeners() {
        // Listen for theme changes
        this.addEventListener('theme:changed', this.#handleThemeChange.bind(this));
        
        // Listen for OnlyOffice events
        this.addEventListener('onlyoffice:plugin:initialized', this.#handleOnlyOfficeInit.bind(this));
    }

    /**
     * Cleans up event listeners
     * @private
     */
    #cleanupEventListeners() {
        for (const [event, listeners] of this.#eventListeners) {
            for (const { handler } of listeners) {
                this.#eventSystem?.off(event, handler);
            }
        }
        this.#eventListeners.clear();
    }

    /**
     * Sets up OnlyOffice integration
     * @private
     */
    async #setupOnlyOfficeIntegration() {
        // Override in subclasses if needed
    }

    /**
     * Applies theme to component
     * @private
     */
    async #applyTheme() {
        if (this.#container) {
            const theme = this.#sdk?.getConfig()?.theme || 'auto';
            this.#container.setAttribute('data-theme', theme);
        }
    }

    /**
     * Handles theme change events
     * @param {Object} themeData - Theme data
     * @private
     */
    #handleThemeChange(themeData) {
        this.#applyTheme();
    }

    /**
     * Handles OnlyOffice initialization
     * @private
     */
    #handleOnlyOfficeInit() {
        // Override in subclasses if needed
    }

    /**
     * Merges configuration objects
     * @param {Object} target - Target configuration
     * @param {Object} source - Source configuration
     * @returns {Object} Merged configuration
     * @private
     */
    /**
     * Logs messages with component prefix
     * @param {string} level - Log level
     * @param {string} message - Message to log
     * @param {...any} args - Additional arguments
     * @private
     */
    #log(level, message, ...args) {
        if (this.#sdk?.getConfig()?.debug) {
            const prefix = `[${this.constructor.name}:${this.#id}]`;
            console[level](prefix, message, ...args);
        }
    }
}

// Export base component class
if (typeof window !== 'undefined') {
    window.ComponentBase = ComponentBase;
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { ComponentBase };
}

export { ComponentBase };
