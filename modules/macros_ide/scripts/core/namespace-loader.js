/* eslint-disable */
(function() {
'use strict';

/**
 * @fileoverview Namespace Loader for SDK library isolation
 * @description TASK-069 P1-T3: Provides namespace isolation for SliderDataSDK libraries
 * to prevent global pollution and manage library lifecycle
 * @module NamespaceLoader
 * @version 1.0.0
 */

/**
 * Manages isolated namespace loading for SDK libraries
 * @class NamespaceLoader
 * @description Wraps script loading with namespace isolation to prevent global pollution.
 * Integrates with PluginRegistry and ResourceManager for proper lifecycle management.
 */
class NamespaceLoader {
    /** @private @type {Map<string, LoadedLibrary>} Loaded libraries registry */
    #libraries = new Map();
    /** @private @type {PluginRegistry} Plugin registry instance */
    #pluginRegistry;
    /** @private @type {ResourceManager} Resource cleanup manager */
    #resourceManager;
    /** @private @type {string} Target namespace path (e.g., 'parent.Common.r7code') */
    #namespacePath;
    /** @private @type {Object} Target namespace object */
    #namespaceObject;
    /** @private @type {boolean} Initialization flag */
    #initialized = false;

    /**
     * @typedef {Object} LoadedLibrary
     * @property {string} name - Library display name
     * @property {string} globalName - Expected global object name
     * @property {string} scriptPath - Full path to script file
     * @property {HTMLScriptElement} scriptElement - DOM script element
     * @property {Object} exports - Captured library exports
     * @property {number} loadedAt - Timestamp of successful load
     */

    /**
     * Creates NamespaceLoader instance
     * @param {PluginRegistry} pluginRegistry - Plugin registry for tracking
     * @param {ResourceManager} resourceManager - Resource cleanup manager
     * @param {string} namespacePath - Target namespace path (e.g., 'parent.Common.r7code')
     */
    constructor(pluginRegistry, resourceManager, namespacePath = 'parent.Common.r7code') {
        this.#pluginRegistry = pluginRegistry || window.PluginRegistry;
        this.#resourceManager = resourceManager || new window.ResourceManager('NamespaceLoader');
        this.#namespacePath = namespacePath;
    }

    /**
     * Initialize the namespace loader
     * @async
     * @param {Object} [baseNamespace] - Base namespace object structure (optional)
     * @returns {Promise<void>}
     * @throws {Error} When namespace creation fails
     */
    async initialize(baseNamespace = null) {
        if (this.#initialized) {
            window.LogService?.logWarning('NamespaceLoader','[NamespaceLoader] Already initialized');
            return;
        }

        try {
            // Create or verify target namespace
            this.#namespaceObject = this.#createOrGetNamespace(baseNamespace);
            this.#initialized = true;

            window.LogService?.logInfo('NamespaceLoader',`[NamespaceLoader] Initialized with namespace: ${this.#namespacePath}`);
        } catch (error) {
            throw new Error(`Failed to initialize NamespaceLoader: ${error.message}`);
        }
    }

    /**
     * Create or get target namespace
     * @private
     * @param {Object} [baseStructure] - Base structure for new namespace
     * @returns {Object} Namespace object
     */
    #createOrGetNamespace(baseStructure = null) {
        try {
            // Parse namespace path (e.g., 'parent.Common.r7code')
            const parts = this.#namespacePath.split('.');
            let current = window;

            // Navigate to target, creating intermediate objects as needed
            for (let i = 0; i < parts.length; i++) {
                const part = parts[i];

                if (part === 'parent') {
                    if (typeof parent === 'undefined' || !parent) {
                        throw new Error('parent window not available');
                    }
                    current = parent;
                    continue;
                }

                // Create intermediate object if missing
                if (!current[part]) {
                    // If this is the final part and we have baseStructure, use it
                    if (i === parts.length - 1 && baseStructure) {
                        current[part] = baseStructure;
                    } else {
                        current[part] = {};
                    }
                    window.LogService?.logInfo('NamespaceLoader',`[NamespaceLoader] Created namespace: ${parts.slice(0, i + 1).join('.')}`);
                }

                current = current[part];
            }

            return current;
        } catch (error) {
            throw new Error(`Failed to create namespace '${this.#namespacePath}': ${error.message}`);
        }
    }

    /**
     * Load library with namespace isolation
     * @async
     * @param {string} name - Library display name
     * @param {string} globalName - Expected global object name (e.g., 'XLSX', 'SliderDataSDK')
     * @param {string} scriptPath - Full path to script file
     * @param {Object} [options] - Loading options
     * @param {boolean} [options.reload=false] - Force reload if already loaded
     * @param {number} [options.timeout=10000] - Load timeout in ms
     * @param {Document} [options.targetDocument] - Target document (default: parent[0].document)
     * @returns {Promise<Object>} Loaded library exports
     * @throws {Error} When load fails or times out
     */
    async loadLibrary(name, globalName, scriptPath, options = {}) {
        const {
            reload = false,
            timeout = 10000,
            targetDocument = this.#getTargetDocument()
        } = options;

        if (!this.#initialized) {
            throw new Error('NamespaceLoader not initialized. Call initialize() first.');
        }

        // Check if already loaded
        if (this.#libraries.has(name) && !reload) {
            window.LogService?.logInfo('NamespaceLoader',`[NamespaceLoader] Library '${name}' already loaded, returning cached version`);
            return this.#libraries.get(name).exports;
        }

        window.LogService?.logInfo('NamespaceLoader',`[NamespaceLoader] Loading library: ${name} (${globalName}) from ${scriptPath}`);

        try {
            // Cleanup previous version if reloading
            if (reload && this.#libraries.has(name)) {
                await this.#unloadLibrary(name);
            }

            // Capture global state before loading
            const globalsBefore = this.#captureGlobalState(targetDocument.defaultView || parent[0]);

            // Load script
            await this.#injectScript(scriptPath, targetDocument, timeout);

            // Capture global state after loading
            const globalsAfter = this.#captureGlobalState(targetDocument.defaultView || parent[0]);

            // Detect new globals (library exports)
            const newGlobals = this.#diffGlobalState(globalsBefore, globalsAfter);

            // Find expected export
            const libraryExport = this.#findLibraryExport(globalName, newGlobals, targetDocument.defaultView || parent[0]);

            if (!libraryExport) {
                throw new Error(`Library export '${globalName}' not found after loading`);
            }

            // Attach to namespace
            this.#namespaceObject[name] = libraryExport;

            // Register in libraries map
            const libraryRecord = {
                name,
                globalName,
                scriptPath,
                scriptElement: targetDocument.querySelector(`script[src="${scriptPath}"]`),
                exports: libraryExport,
                loadedAt: Date.now()
            };

            this.#libraries.set(name, libraryRecord);

            // Register in PluginRegistry
            if (this.#pluginRegistry) {
                this.#pluginRegistry.registerComponent({
                    id: `sdk-library-${name}`,
                    type: 'sdk-library',
                    name: name,
                    version: libraryExport.version || '1.0.0',
                    metadata: {
                        globalName,
                        scriptPath,
                        loadedAt: libraryRecord.loadedAt
                    }
                });
            }

            window.LogService?.logInfo('NamespaceLoader',`[NamespaceLoader] ✅ Library '${name}' loaded successfully`);
            return libraryExport;

        } catch (error) {
            window.LogService?.logError('NamespaceLoader',`[NamespaceLoader] ❌ Failed to load library '${name}':`, error);
            throw new Error(`Failed to load library '${name}': ${error.message}`);
        }
    }

    /**
     * Get target document for script injection
     * @private
     * @returns {Document} Target document
     */
    #getTargetDocument() {
        try {
            if (typeof parent !== 'undefined' && parent[0] && parent[0].document) {
                return parent[0].document;
            }
            throw new Error('Parent document not accessible');
        } catch (error) {
            throw new Error(`Cannot access target document: ${error.message}`);
        }
    }

    /**
     * Inject script element into target document
     * @private
     * @async
     * @param {string} scriptPath - Path to script file
     * @param {Document} targetDocument - Target document
     * @param {number} timeout - Load timeout in ms
     * @returns {Promise<void>}
     */
    async #injectScript(scriptPath, targetDocument, timeout) {
        return new Promise((resolve, reject) => {
            // Remove existing script with same path
            const existingScript = targetDocument.querySelector(`script[src="${scriptPath}"]`);
            if (existingScript) {
                existingScript.parentNode.removeChild(existingScript);
                window.LogService?.logInfo('NamespaceLoader',`[NamespaceLoader] Removed existing script: ${scriptPath}`);
            }

            // Create new script element
            const scriptElement = targetDocument.createElement('script');
            scriptElement.type = 'text/javascript';
            scriptElement.src = scriptPath;

            // Setup timeout
            const timeoutId = this.#resourceManager.wrapTimer(() => {
                scriptElement.onload = null;
                scriptElement.onerror = null;
                if (scriptElement.parentNode) {
                    scriptElement.parentNode.removeChild(scriptElement);
                }
                reject(new Error(`Script load timeout (${timeout}ms): ${scriptPath}`));
            }, timeout, false);

            scriptElement.onload = () => {
                clearTimeout(timeoutId);
                window.LogService?.logInfo('NamespaceLoader',`[NamespaceLoader] Script loaded: ${scriptPath}`);
                resolve();
            };

            scriptElement.onerror = () => {
                clearTimeout(timeoutId);
                if (scriptElement.parentNode) {
                    scriptElement.parentNode.removeChild(scriptElement);
                }
                reject(new Error(`Script load error: ${scriptPath}`));
            };

            // Inject into document head
            targetDocument.head.appendChild(scriptElement);
        });
    }

    /**
     * Capture current global state
     * @private
     * @param {Window} targetWindow - Target window object
     * @returns {Set<string>} Set of global property names
     */
    #captureGlobalState(targetWindow) {
        try {
            const globals = new Set();

            // Capture own properties
            for (const key in targetWindow) {
                if (targetWindow.hasOwnProperty(key)) {
                    globals.add(key);
                }
            }

            // Also capture Object.keys (may differ from for...in)
            Object.keys(targetWindow).forEach(key => globals.add(key));

            return globals;
        } catch (error) {
            window.LogService?.logWarning('NamespaceLoader','[NamespaceLoader] Failed to capture global state:', error);
            return new Set();
        }
    }

    /**
     * Diff two global states to find new properties
     * @private
     * @param {Set<string>} before - State before script load
     * @param {Set<string>} after - State after script load
     * @returns {Set<string>} New properties
     */
    #diffGlobalState(before, after) {
        const newGlobals = new Set();
        after.forEach(key => {
            if (!before.has(key)) {
                newGlobals.add(key);
            }
        });
        return newGlobals;
    }

    /**
     * Find library export in target window
     * @private
     * @param {string} expectedName - Expected global name
     * @param {Set<string>} newGlobals - New global properties
     * @param {Window} targetWindow - Target window
     * @returns {Object|null} Library export or null
     */
    #findLibraryExport(expectedName, newGlobals, targetWindow) {
        // First, check if expected name exists
        if (targetWindow[expectedName]) {
            window.LogService?.logInfo('NamespaceLoader',`[NamespaceLoader] Found expected export: ${expectedName}`);
            return targetWindow[expectedName];
        }

        // If expected name not found, check new globals
        if (newGlobals.size > 0) {
            window.LogService?.logWarning('NamespaceLoader',`[NamespaceLoader] Expected '${expectedName}' not found, detected new globals:`, Array.from(newGlobals));

            // If only one new global, use it
            if (newGlobals.size === 1) {
                const [globalName] = newGlobals;
                window.LogService?.logInfo('NamespaceLoader',`[NamespaceLoader] Using single new global: ${globalName}`);
                return targetWindow[globalName];
            }

            // If multiple new globals, try to find best match
            for (const globalName of newGlobals) {
                if (globalName.toLowerCase().includes(expectedName.toLowerCase())) {
                    window.LogService?.logInfo('NamespaceLoader',`[NamespaceLoader] Using matching global: ${globalName}`);
                    return targetWindow[globalName];
                }
            }
        }

        return null;
    }

    /**
     * Unload library and cleanup
     * @private
     * @async
     * @param {string} name - Library name
     * @returns {Promise<void>}
     */
    async #unloadLibrary(name) {
        const library = this.#libraries.get(name);
        if (!library) return;

        try {
            // Remove from namespace
            if (this.#namespaceObject[name]) {
                delete this.#namespaceObject[name];
            }

            // Remove script element
            if (library.scriptElement && library.scriptElement.parentNode) {
                library.scriptElement.parentNode.removeChild(library.scriptElement);
            }

            // Unregister from PluginRegistry
            if (this.#pluginRegistry) {
                this.#pluginRegistry.unregisterComponent(`sdk-library-${name}`);
            }

            // Remove from libraries map
            this.#libraries.delete(name);

            window.LogService?.logInfo('NamespaceLoader',`[NamespaceLoader] Unloaded library: ${name}`);
        } catch (error) {
            window.LogService?.logError('NamespaceLoader',`[NamespaceLoader] Error unloading library '${name}':`, error);
        }
    }

    /**
     * Get loaded library
     * @param {string} name - Library name
     * @returns {Object|null} Library exports or null if not loaded
     */
    getLibrary(name) {
        const library = this.#libraries.get(name);
        return library ? library.exports : null;
    }

    /**
     * Check if library is loaded
     * @param {string} name - Library name
     * @returns {boolean} True if loaded
     */
    isLoaded(name) {
        return this.#libraries.has(name);
    }

    /**
     * Get all loaded libraries
     * @returns {Array<string>} Array of library names
     */
    getLoadedLibraries() {
        return Array.from(this.#libraries.keys());
    }

    /**
     * Get namespace object
     * @returns {Object|null} Namespace object or null if not initialized
     */
    getNamespace() {
        return this.#namespaceObject;
    }

    /**
     * Cleanup all loaded libraries and resources
     * TASK-069 P1-T3: Proper resource cleanup
     */
    dispose() {
        try {
            // Unload all libraries
            const libraryNames = Array.from(this.#libraries.keys());
            for (const name of libraryNames) {
                this.#unloadLibrary(name).catch(err => {
                    window.LogService?.logError('NamespaceLoader',`[NamespaceLoader] Error during dispose of '${name}':`, err);
                });
            }

            // Cleanup ResourceManager resources (timers)
            this.#resourceManager.cleanup();

            this.#initialized = false;
            window.LogService?.logInfo('NamespaceLoader','[NamespaceLoader] Disposed successfully');
        } catch (error) {
            window.LogService?.logError('NamespaceLoader','[NamespaceLoader] Error during dispose:', error);
        }
    }
}

// Export for use in plugin
if (typeof window !== 'undefined') {
    window.NamespaceLoader = NamespaceLoader;
}

// Modern module export
if (typeof module !== 'undefined' && module.exports) {
    module.exports = NamespaceLoader;
}

})();
