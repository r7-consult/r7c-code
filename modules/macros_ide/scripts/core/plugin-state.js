/**
 * ADR References:
 * - ADR-002-immutable-plugin-state
 * - ADR-026-plugin-architecture
 * - ADR-038-macro-tab-snapshot-guard
 *
 * @fileoverview Centralized State Management for OnlyOffice Macros Plugin
 * @description Provides immutable state management with change tracking and
 * separation between user macros and example macros. Uses Object.freeze for
 * immutability and deep merging for state updates. Maintains backward compatibility
 * with legacy global variables while providing modern state management patterns.
 *
 * Architecture:
 * - Immutable State: All state updates create new frozen objects
 * - Change Detection: Compares current state with initial snapshot (onStart)
 * - Separation of Concerns: User macros and examples are stored separately
 * - Legacy Compatibility: Maintains window.CurrentElementMode and related globals
 *
 * State Structure:
 * - currentMode: UI mode (1 = macros)
 * - userMacros: User-created macros with change tracking
 * - examples: Read-only example macros from resources
 * - ui: UI state (dialogs, zoom, drag-drop)
 * - editor: Editor state (disabled flag, unsaved changes)
 * - config: Plugin configuration (init counter, exit checker)
 *
 * @module core/plugin-state
 * @version 2.3.0
 * @see {@link https://api.onlyoffice.com/plugin/basic} OnlyOffice Plugin API
 * @see {@link /CODE_STANDARD.MD} Plugin Architecture Guide
 * @see {@link /scripts/managers/macro-manager.js} Macro Manager (State Consumer)
 * @author R7 Team
 */

/**
 * @typedef {Object} PluginStateUserMacro
 * @property {string} name Macro display name
 * @property {string} value Macro source code
 * @property {string} [guid] Stable identifier (generated when missing)
 * @property {boolean} [autostart=false] Whether macro runs automatically
 * @property {boolean} [readonly=false] Flag for read-only macros (examples/imports)
 * @property {boolean} [isExample=false] Example marker used by Examples module
 */

function resolveSharedEventBus() {
    const root = typeof window !== 'undefined'
        ? window
        : (typeof globalThis !== 'undefined'
            ? globalThis
            : (typeof self !== 'undefined' ? self : null));
    if (!root) return null;
    if (root.__MacrosEventBus) return root.__MacrosEventBus;

    let bus = null;
    if (typeof module !== 'undefined' && module.exports) {
        try {
            const EventBusModule = require('./event-bus.js');
            bus = EventBusModule.eventBus || new EventBusModule.EventBus();
        } catch (_) {
            // ignore when running in browser without CommonJS
        }
    }

    if (!bus && root.eventBus) {
        bus = root.eventBus;
    }

    root.__MacrosEventBus = bus;
    return bus;
}

const UI_UPDATE_DEBOUNCE_MS = 50;

/**
 * @typedef {Object} PluginStateUserMacros
 * @property {PluginStateUserMacro[]} array Ordered list of user macros
 * @property {number} current Selected macro index or -1 when none
 * @property {PluginStateUserMacro[]} onStart Snapshot captured during init
 */

/**
 * @typedef {Object} PluginStateExamples
 * @property {PluginStateUserMacro[]} array Flat list of example macros
 * @property {Object<string,PluginStateUserMacro[]>} categories Example macros grouped by category id
 * @property {boolean} loaded Whether the examples payload finished loading
 * @property {number} totalCount Cached example count for badges
 * @property {number} current Selected example index or -1 when none
 */

/**
 * @typedef {'external-vba'|'document-vba'|'external-js'|'document-js'} ImportedMacroType
 */

/**
 * @typedef {Object} ImportedMacro
 * @property {ImportedMacroType} type Source bucket for macro
 * @property {string} name Macro or module name
 * @property {boolean} hasSourceCode Whether macro includes inline code
 * @property {number} [vbaSize] Raw VBA size in bytes (VBA entries only)
 * @property {string} [value] Optional macro code
 */

/**
 * @typedef {Object} DocumentVBAState
 * @property {'IDLE'|'SCANNING'|'SUCCESS'|'NOT_FOUND'|'ERROR'} status Current scan status
 * @property {number|null} lastScan Timestamp of last scan
 * @property {number} cacheExpiry Milliseconds until cached result expires
 * @property {string|null} errorMessage Latest failure message when status === 'ERROR'
 */

/**
 * @typedef {Object} PluginStateImportedMacros
 * @property {ImportedMacro[]} macros Unified imported macro list
 * @property {number} current Selected imported macro index (-1 when none)
 * @property {DocumentVBAState} documentVBAState Tracker for VBA discovery jobs
 */

/**
 * @typedef {Object} PluginStateUI
 * @property {boolean} isRenameDialogOpen Whether rename dialog is visible
 * @property {number} zoom Current UI zoom multiplier
 * @property {boolean} isDragInProgress Drag-drop flag for tree operations
 */

/**
 * @typedef {Object} PluginStateEditor
 * @property {boolean} isDisabled True when editor interactions are temporarily blocked
 * @property {boolean} hasUnsavedChanges Tracks unsaved edits for save prompts
 */

/**
 * @typedef {Object} PluginStateClipboard
 * @property {PluginStateUserMacro|null} macro Most recent copied macro payload
 * @property {number|null} timestamp Epoch milliseconds when copy occurred
 */

/**
 * @typedef {Object} PluginStateConsole
 * @property {number} height Console panel height in pixels
 * @property {boolean} isVisible Whether console is visible
 * @property {number} maxLogs Maximum captured log entries
 */

/**
 * @typedef {Object} PluginStateDebugMode
 * @property {boolean} consoleCapture Whether console capture service is enabled
 */

/**
 * @typedef {Object} PluginStateConfig
 * @property {number} initCounter Initialization counter used for diagnostics
 */

/**
 * @typedef {Object} PluginStateMacroExecution
 * @property {{scope:string,kind:string,macroId:string|null,macroName:string|null,messageKey:string|null,fallbackMessage:string|null,timestamp:string,correlationId:string|null}|null} lastError
 */

/**
 * @typedef {Object} PluginStateSnapshot
 * @property {number} currentMode Current UI mode (1 = macros)
 * @property {PluginStateUserMacros} userMacros User macro collection
 * @property {PluginStateExamples} examples Example macro collection
 * @property {PluginStateImportedMacros} importedMacros Imported macro metadata
 * @property {PluginStateUI} ui General UI state
 * @property {PluginStateEditor} editor Editor state
 * @property {PluginStateClipboard} clipboard Copy/paste scratchpad
 * @property {PluginStateConsole} console Console capture configuration
 * @property {PluginStateDebugMode} debugMode Debug feature flags
 * @property {PluginStateConfig} config Plugin configuration fields
 * @property {PluginStateMacroExecution} macroExecution Macro execution diagnostics
 */

/**
 * @class PluginState
 * @description Centralized state management for the Macros Plugin with immutable
 * update patterns, change tracking, and separation between user macros and examples.
 *
 * Key Features:
 * - Immutable state updates using Object.freeze
 * - Deep state merging for nested object updates
 * - Change detection comparing current state vs initial snapshot
 * - Separate management of user macros and examples
 * - Legacy compatibility with global window variables
 * - Safe concurrent access (immutability prevents race conditions)
 *
 * State Immutability:
 * All state objects are frozen using Object.freeze, preventing accidental mutations.
 * Updates create new frozen objects via deep merge, ensuring predictable state changes.
 *
 * Change Tracking:
 * User macros are captured in onStart array at initialization. haveMacrosChanged()
 * performs deep comparison to detect modifications requiring save.
 *
 * @example
 * const state = new PluginState();
 *
 * // Add macro
 * state.addMacro({ name: 'Macro 1', value: 'console.log("test");' });
 *
 * // Update macro
 * state.updateMacro(0, { value: 'console.log("updated");' });
 *
 * // Check for changes
 * if (state.haveMacrosChanged()) {
 *   // Save macros
 * }
 *
 * // Get current state
 * const currentState = state.getState();
 */
class PluginState {
    /**
     * Immutable plugin state object
     * @private
     * @type {Object}
     * @property {number} currentMode - Current UI mode (1 = macros)
     * @property {Object} userMacros - User macro data with change tracking
     * @property {Array} userMacros.array - User-created macros
     * @property {number} userMacros.current - Currently selected macro index
     * @property {Array} userMacros.onStart - Initial state snapshot for change detection
     * @property {Object} examples - Example macro data (read-only)
     * @property {Array} examples.array - Example macros from resources
     * @property {Object} examples.categories - Examples organized by category
     * @property {boolean} examples.loaded - Flag indicating if examples are loaded
     * @property {number} examples.totalCount - Total number of examples
     * @property {Object} ui - UI state
     * @property {boolean} ui.isRenameDialogOpen - Rename dialog visibility
     * @property {number} ui.zoom - UI zoom level
     * @property {boolean} ui.isDragInProgress - Drag operation in progress
     * @property {Object} editor - Editor state
     * @property {boolean} editor.isDisabled - Editor disabled flag
     * @property {boolean} editor.hasUnsavedChanges - Unsaved changes flag
     * @property {Object} console - Console panel state (TASK-014)
     * @property {number} console.height - Console panel height in pixels
     * @property {boolean} console.isVisible - Console visibility flag
     * @property {number} console.maxLogs - Maximum log entries (performance limit)
     * @property {Object} config - Plugin configuration
     * @property {number} config.initCounter - Initialization counter
     */
    #state = Object.freeze({
        // Legacy: Preserve original mode types
        currentMode: 1, // 1 = Macros (CustomFunction support removed)

        // User Macro data (separate from examples)
        userMacros: Object.freeze({
            array: [],
            current: -1,
            onStart: [] // Store initial state for comparison
        }),

        // Examples data (completely separate)
        examples: Object.freeze({
            array: [],
            categories: {},
            loaded: false,
            totalCount: 0,
            current: -1
        }),

        // TASK-041: Unified imported macros model with GetVBAMacros API integration
        // Replaces separate importedVBA/importedJS with single unified array
        importedMacros: Object.freeze({
            macros: [],  // Unified array: all imported macros with type discriminators
            current: -1, // Currently selected macro index
            documentVBAState: Object.freeze({
                status: 'IDLE',      // IDLE | SCANNING | SUCCESS | NOT_FOUND | ERROR
                lastScan: null,      // Timestamp of last scan
                cacheExpiry: 300000, // 5 minutes in milliseconds
                errorMessage: null   // Error message if status === ERROR
            })
        }),

        // Custom functions support removed

        // UI state
        ui: Object.freeze({
            isRenameDialogOpen: false,
            // Custom functions support removed
            zoom: 1,
            isDragInProgress: false
        }),

        // Editor state
        editor: Object.freeze({
            isDisabled: false,
            hasUnsavedChanges: false
        }),

        // Clipboard state (TASK-081: Copy/Paste functionality)
        clipboard: Object.freeze({
            macro: null, // Stores copied macro object {name, value, guid}
            timestamp: null // When macro was copied (for potential expiry)
        }),

        // Console state (TASK-014)
        console: Object.freeze({
            height: 200,          // Panel height in pixels (used only in bottom mode, currently disabled)
            isVisible: false,     // Default hidden; console is shown only via Activity Bar view
            maxLogs: 1000         // Performance limit
        }),

        // Debug mode (TASK-015, TASK-031: Always enabled)
        debugMode: Object.freeze({
            consoleCapture: true  // TASK-031: Always ON - capture macro logs every time
        }),

        // Plugin configuration
        config: Object.freeze({
            initCounter: 0
        }),

        // Macro execution diagnostics (ADR-088)
        macroExecution: Object.freeze({
            lastError: null
        }),

        // TASK-103-PHASE1: Code Graph Analysis results for real-time API call highlighting
        codeGraphAnalysis: Object.freeze({
            apiCalls: [],        // Array of API call identifiers found in code
            variableMap: {},     // Map of variable names to API types
            callAssignments: {}, // Map of API call identifiers to variable names
            timestamp: null      // Timestamp of last analysis
        })
    });
    #eventBus = resolveSharedEventBus();
    #uiUpdateDebounceTimer = null;
    #pendingUiNotification = null;
    #macroGuidIndex = new Map();
    #combinedMacrosCache = null; // Cached combined user+example macros for getMacros()

    /**
     * Creates a new PluginState instance
     * @description Initializes frozen state object and sets up legacy global
     * variables for backward compatibility with older code patterns.
     */
    constructor() {
        this.#initializeLegacyGlobals();
    }

    /**
     * Updates plugin state immutably with deep merging
     * @param {Object} updates - Partial state updates to apply
     * @returns {PluginStateSnapshot} New frozen state object
     * @description Performs deep merge of updates into current state, freezes
     * the result, and updates legacy global variables. All nested objects are
     * merged recursively while arrays are replaced entirely.
     *
     * PERFORMANCE: Deep merge is optimized for plugin state structure. For
     * large state trees, consider targeted update methods instead.
     *
     * @example
     * state.updateState({
     *   userMacros: {
     *     current: 1
     *   }
     * });
     * // Merges into existing userMacros, preserving other properties
     */
    updateState(updates) {
        const prevState = this.#state;
        this.#state = Object.freeze(this.#mergeDeep(this.#state, updates));
        this.#updateLegacyGlobals();
        this.#broadcastStateChange(prevState, this.#state, updates);
        return this.#state;
    }

    /**
     * Gets current immutable state object
     * @returns {PluginStateSnapshot} Current frozen state (read-only)
     * @description Returns the complete frozen state object. State cannot be
     * modified directly - use update methods instead.
     *
     * @example
     * const state = pluginState.getState();
     * console.log(state.userMacros.current); // Read access OK
     * // state.currentMode = 2; // Will fail - state is frozen
     */
    getState() {
        return this.#state;
    }

    /**
     * Gets current user macros array
     * @returns {PluginStateUserMacro[]} Array of user-created macro objects
     * @description Returns the user macros array from state. Each macro has:
     * - name: Macro display name
     * - value: Macro code
     * - guid: Unique identifier
     * - isExample: false (distinguishes from examples)
     *
     * @example
     * const userMacros = pluginState.getUserMacros();
     * console.log(userMacros.length); // Number of user macros
     */
    getUserMacros() {
        return this.#state.userMacros.array;
    }

    /**
     * Resolves a macro index by GUID
     * @param {string} guid - Macro GUID to resolve
     * @returns {number} Macro index or -1 when not found
     */
    getMacroIndexByGuid(guid) {
        if (!guid || typeof guid !== 'string') return -1;
        const trimmed = guid.trim();
        if (!trimmed) return -1;
        if (this.#macroGuidIndex.has(trimmed)) {
            const cachedIndex = this.#macroGuidIndex.get(trimmed);
            if (typeof cachedIndex === 'number' && cachedIndex >= 0) return cachedIndex;
        }
        const array = this.#state.userMacros.array;
        const foundIndex = Array.isArray(array)
            ? array.findIndex(macro => macro && typeof macro.guid === 'string' && macro.guid === trimmed)
            : -1;
        if (foundIndex >= 0) {
            this.#macroGuidIndex.set(trimmed, foundIndex);
        }
        return foundIndex;
    }

    /**
     * Gets user macro by GUID
     * @param {string} guid - Macro GUID
     * @returns {PluginStateUserMacro|null} Macro object or null if not found
     */
    getMacroByGuid(guid) {
        const index = this.getMacroIndexByGuid(guid);
        if (index < 0) return null;
        const array = this.#state.userMacros.array;
        return array[index] || null;
    }

    /**
     * Sets current macro selection using GUID
     * @param {string} guid - Macro GUID
     * @returns {number} Resolved macro index or -1 when not found
     */
    setCurrentMacroByGuid(guid) {
        const index = this.getMacroIndexByGuid(guid);
        if (index >= 0) {
            this.setCurrentMacro(index);
        }
        return index;
    }

    /**
     * Gets current examples array
     * @returns {PluginStateUserMacro[]} Array of example macro objects
     * @description Returns the examples array from state. Examples are read-only
     * and loaded from resources/examples/ directory. Each example has:
     * - name: Example display name
     * - value: Example code
     * - category: API category (Api, ApiRange, etc.)
     * - isExample: true (distinguishes from user macros)
     *
     * @example
     * const examples = pluginState.getExamples();
     * const apiExamples = examples.filter(e => e.category === 'Api');
     */
    getExamples() {
        return this.#state.examples.array;
    }

    /**
     * Gets combined macros and examples for backward compatibility
     * @deprecated Use getUserMacros() and getExamples() separately instead
     * @returns {PluginStateUserMacro[]} Combined array of user macros and examples
     * @description Legacy method that combines user macros and examples into
     * single array. Prefer separate methods for clearer separation of concerns.
     *
     * @example
     * // Deprecated approach
     * const all = pluginState.getMacros();
     *
     * // Preferred approach
     * const userMacros = pluginState.getUserMacros();
     * const examples = pluginState.getExamples();
     */
    getMacros() {
        const userArray = this.#state.userMacros.array || [];
        const exampleArray = this.#state.examples.array || [];

        // PERFORMANCE (C3): Many callers iterate over combined macros frequently
        // without changes between calls. Cache the merged array as long as the
        // underlying user/examples array references remain the same.
        const cache = this.#combinedMacrosCache;
        if (cache &&
            cache.userArray === userArray &&
            cache.exampleArray === exampleArray &&
            Array.isArray(cache.all)) {
            return cache.all;
        }

        const all = [...userArray, ...exampleArray];
        this.#combinedMacrosCache = {
            userArray,
            exampleArray,
            all
        };
        return all;
    }

    /**
     * Gets currently selected user macro
     * @returns {Object|null} Current macro object or null if none selected
     * @description Returns the macro at the current index, or null if no macro
     * is selected (current index is -1).
     *
     * @example
     * const current = pluginState.getCurrentItem();
     * if (current) {
     *   console.log('Current macro:', current.name);
     * } else {
     *   console.log('No macro selected');
     * }
     */
    getCurrentItem() {
        const data = this.#state.userMacros;
        return data.current >= 0 ? data.array[data.current] : null;
    }

    /**
     * Sets user macros array with immutable update
     * @param {PluginStateUserMacro[]} userMacros - New user macros array
     * @returns {void}
     * @description Replaces the entire user macros array while preserving other
     * user macro state (current index, onStart snapshot). Creates defensive copy
     * to prevent external mutations.
     *
     * @example
     * const macros = [
     *   { name: 'Macro 1', value: 'console.log("test");', guid: '...' }
     * ];
     * pluginState.setUserMacros(macros);
     */
    setUserMacros(userMacros) {
        const { normalized, indexMap } = this.#normalizeUserMacroArray(userMacros);
        this.#macroGuidIndex = indexMap;
        this.#invalidateCombinedMacrosCache();
        this.updateState({
            userMacros: {
                ...this.#state.userMacros,
                array: normalized
            }
        });
    }

    /**
     * Sets examples array and marks as loaded
     * @param {PluginStateUserMacro[]} examples - New examples array
     * @returns {void}
     * @description Replaces the entire examples array and updates loaded flag
     * and total count. Examples are read-only and loaded from resources directory.
     *
     * @example
     * const examples = await loadExamplesFromResources();
     * pluginState.setExamples(examples);
     */
    setExamples(examples) {
        this.#invalidateCombinedMacrosCache();
        this.updateState({
            examples: {
                ...this.#state.examples,
                array: [...examples], // Defensive copy
                loaded: true,
                totalCount: examples.length
            }
        });
    }

    /**
     * Updates the lightweight example category index (category -> array of filenames).
     * Used by ADR-028 examples architecture to avoid manifest drift in runtime.
     * @param {Record<string,string[]>} categoryIndex
     */
    setExampleCategoryIndex(categoryIndex) {
        const safeIndex = {};
        if (categoryIndex && typeof categoryIndex === 'object') {
            Object.keys(categoryIndex).forEach((key) => {
                const list = Array.isArray(categoryIndex[key]) ? categoryIndex[key] : [];
                safeIndex[key] = Object.freeze([...list]);
            });
        }

        this.updateState({
            examples: {
                ...this.#state.examples,
                categories: Object.freeze(safeIndex)
            }
        });
    }

    /**
     * Sets macros array by separating user macros and examples
     * @deprecated Use setUserMacros() and setExamples() separately instead
     * @param {PluginStateUserMacro[]} macros - Combined macros array
     * @returns {void}
     * @description Legacy method that splits combined array into user macros
     * and examples based on isExample flag. Prefer separate setters for clarity.
     *
     * @example
     * // Deprecated approach
     * pluginState.setMacros(combinedArray);
     *
     * // Preferred approach
     * pluginState.setUserMacros(userMacros);
     * pluginState.setExamples(examples);
     */
    setMacros(macros) {
        // Separate user macros from examples using isExample flag
        const userMacros = macros.filter(m => !m.isExample);
        const examples = macros.filter(m => m.isExample);
        const { normalized, indexMap } = this.#normalizeUserMacroArray(userMacros);
        this.#macroGuidIndex = indexMap;
        this.#invalidateCombinedMacrosCache();

        this.updateState({
            userMacros: {
                ...this.#state.userMacros,
                array: normalized
            },
            examples: {
                ...this.#state.examples,
                array: [...examples],
                loaded: examples.length > 0,
                totalCount: examples.length
            }
        });
    }

    /**
     * Persists the active Monaco editor buffer to state when unsaved edits exist.
     * @private
     * @param {number} previousIndex - Macro index associated with the current editor buffer
     * @returns {void}
     */
    #persistActiveEditorSnapshot(previousIndex) {
        if (previousIndex == null || previousIndex < 0) return;

        const logContext = {
            macroIndex: previousIndex
        };

        const editorState = this.#state.editor;
        if (!editorState?.hasUnsavedChanges) return;

        const macros = this.#state.userMacros.array || [];
        const macro = macros[previousIndex];
        if (!macro) return;

        if (typeof window === 'undefined') return;
        const editor = window.editor;
        if (!editor || typeof editor.getValue !== 'function') return;

        let bufferValue;
        try {
            bufferValue = editor.getValue();
        } catch (error) {
            window.LogService?.logError?.(
                'PluginState',
                'Failed to capture editor buffer during macro switch',
                error,
                { previousIndex }
            );
            return;
        }

        if (typeof bufferValue === 'string' && bufferValue !== macro.value) {
            const digest = this.#computeDigest(bufferValue);
            window.debug?.info?.('PluginState', 'persistSnapshot', { ...logContext, digest, length: bufferValue.length });
            window.LogService?.logInfo?.('PluginState', 'Persisting macro snapshot before switch', { ...logContext, digest, length: bufferValue.length });
            this.updateMacro(previousIndex, { value: bufferValue });
        }

        this.updateState({
            editor: {
                ...editorState,
                hasUnsavedChanges: false
            }
        });
    }

    /**
     * Schedules debounced UI notifications to legacy window consumers.
     * @private
     * @param {Object} [meta={}] - Metadata describing the trigger
     * @returns {void}
     */
    #scheduleUiNotification(meta = {}) {
        if (!this.#pendingUiNotification) {
            this.#pendingUiNotification = {
                reasons: []
            };
        }

        const reasons = Array.isArray(this.#pendingUiNotification.reasons)
            ? [...this.#pendingUiNotification.reasons]
            : [];

        if (meta.reason && !reasons.includes(meta.reason)) {
            reasons.push(meta.reason);
        }

        this.#pendingUiNotification = {
            ...this.#pendingUiNotification,
            ...meta,
            reasons
        };

        if (this.#uiUpdateDebounceTimer && typeof clearTimeout === 'function') {
            clearTimeout(this.#uiUpdateDebounceTimer);
        }

        if (typeof setTimeout !== 'function') {
            const payload = this.#pendingUiNotification;
            this.#pendingUiNotification = null;
            this.#notifyUIComponents(payload);
            return;
        }

        this.#uiUpdateDebounceTimer = setTimeout(() => {
            const payload = this.#pendingUiNotification || {};
            this.#pendingUiNotification = null;
            this.#uiUpdateDebounceTimer = null;
            this.#notifyUIComponents(payload);
        }, UI_UPDATE_DEBOUNCE_MS);
    }

    /**
     * Notifies legacy UI components (toolbar, status line, breadcrumb) safely.
     * @private
     * @param {Object} [meta={}] - Metadata describing the notification
     * @returns {void}
     */
    #notifyUIComponents(meta = {}) {
        if (typeof window === 'undefined') return;

        const invocations = [
            ['updateToolbarButtons', window.updateToolbarButtons, window],
            ['statusLineManager.update', window.statusLineManager?.update, window.statusLineManager],
            ['breadcrumb.update', window.breadcrumb?.update, window.breadcrumb],
            ['tabBar.render', window.tabBar?.render, window.tabBar]
        ];

        invocations.forEach(([label, handler, context]) => {
            if (typeof handler !== 'function') return;
            try {
                handler.call(context || window);
            } catch (error) {
                window.LogService?.logError?.(
                    'PluginState',
                    `UI notification failed for ${label}`,
                    error,
                    { meta }
                );
            }
        });
    }

    /**
     * Sets currently selected macro index
     * @param {number} index - Macro index to select (-1 for none)
     * @returns {void}
     * @description Updates the current macro selection and ensures mode is set
     * to macros (mode 1). Use index -1 to deselect all macros.
     *
     * @example
     * pluginState.setCurrentMacro(0);  // Select first macro
     * pluginState.setCurrentMacro(-1); // Deselect all
     */
    setCurrentMacro(index) {
        const previousIndex = this.#state.userMacros.current;
        const hasSelectionChanged = previousIndex !== index;

        window.debug?.info?.('PluginState', 'setCurrentMacro', { previousIndex, nextIndex: index, hasSelectionChanged });
        window.LogService?.logInfo?.('PluginState', 'Macro selection change', { previousIndex, nextIndex: index, hasSelectionChanged });

        const suppressSnapshot = typeof window !== 'undefined' && window.__suppressMacroSnapshot === true;
        if (hasSelectionChanged && previousIndex >= 0) {
            if (!suppressSnapshot) {
                this.#persistActiveEditorSnapshot(previousIndex);
            } else {
                window.debug?.info?.('PluginState', 'persistSnapshotSkipped', { previousIndex, reason: 'suppressMacroSnapshot' });
                window.LogService?.logDebug?.('PluginState', 'Skipping snapshot for macro switch', { previousIndex, reason: 'suppressMacroSnapshot' });
            }
        }

        this.updateState({
            currentMode: 1,
            userMacros: {
                ...this.#state.userMacros,
                current: index
            }
        });

        if (hasSelectionChanged) {
            this.#scheduleUiNotification({
                reason: 'macro-selection',
                index,
                previousIndex
            });
        }
    }

    /**
     * Adds a new user macro and selects it
     * @param {Object} macro - Macro object to add
     * @param {string} macro.name - Macro display name
     * @param {string} macro.value - Macro code
     * @param {string} [macro.guid] - Unique identifier (auto-generated if omitted)
     * @returns {number} Index of the newly added macro
     * @description Appends macro to user macros array, selects it automatically,
     * and sets mode to macros. Returns the new macro's index for reference.
     *
     * @example
     * const index = pluginState.addMacro({
     *   name: 'New Macro',
     *   value: 'console.log("Hello");',
     *   guid: window.create_guid()
     * });
     * console.log('Added macro at index:', index);
     */
    addMacro(macro) {
        const usedGuids = this.#collectUsedMacroGuids();
        const normalizedMacro = this.#ensureMacroGuidRecord(macro, usedGuids);
        const newUserMacros = [...this.#state.userMacros.array, normalizedMacro];
        this.#syncMacroGuidIndex(newUserMacros);
        const isServiceMacro = typeof normalizedMacro?.name === 'string' &&
            normalizedMacro.name.toLowerCase().startsWith('wrk_srv_');
        const nextCurrent = isServiceMacro
            ? this.#state.userMacros.current
            : newUserMacros.length - 1;
        this.#invalidateCombinedMacrosCache();
        this.updateState({
            userMacros: {
                ...this.#state.userMacros,
                array: newUserMacros,
                current: nextCurrent
            },
            currentMode: 1
        });
        return newUserMacros.length - 1;
    }

    /**
     * Updates specific fields of a user macro
     * @param {number} index - Macro index in user macros array
     * @param {Object} updates - Fields to update
     * @param {string} [updates.name] - New macro name
     * @param {string} [updates.value] - New macro code
     * @returns {void}
     * @description Performs partial update of macro at index, merging updates
     * into existing macro object. Other fields remain unchanged.
     *
     * @example
     * // Update only the name
     * pluginState.updateMacro(0, { name: 'Updated Name' });
     *
     * // Update only the code
     * pluginState.updateMacro(0, { value: 'console.log("updated");' });
     *
     * // Update multiple fields
     * pluginState.updateMacro(0, {
     *   name: 'New Name',
     *   value: 'new code'
     * });
     */
    updateMacro(index, updates) {
        const newUserMacros = [...this.#state.userMacros.array];
        const baseMacro = newUserMacros[index];
        if (!baseMacro) return;
        const mergedMacro = { ...baseMacro, ...updates };
        const usedGuids = this.#collectUsedMacroGuids(this.#state.userMacros.array, index);
        const normalizedMacro = this.#ensureMacroGuidRecord(mergedMacro, usedGuids);
        newUserMacros[index] = normalizedMacro;

        const changedFields = updates && typeof updates === 'object'
            ? Object.keys(updates)
            : [];

        if (typeof updates?.value === 'string') {
            const digest = this.#computeDigest(updates.value);
            window.debug?.info?.('PluginState', 'updateMacro', { index, digest, length: updates.value.length });
            window.LogService?.logInfo?.('PluginState', 'Macro value updated', { index, digest, length: updates.value.length });
        }

        // Mark macro as dirty when important fields change. This flag is used
        // by the tab bar to render the "●" indicator and cleared on successful
        // save via MacroManager.saveAll().
        if (changedFields.some((field) => field === 'value' || field === 'name' || field === 'autostart')) {
            normalizedMacro.isDirty = true;
        } else if (typeof normalizedMacro.isDirty !== 'boolean') {
            normalizedMacro.isDirty = false;
        }

        this.#syncMacroGuidIndex(newUserMacros);
        this.#invalidateCombinedMacrosCache();
        this.updateState({
            userMacros: {
                ...this.#state.userMacros,
                array: newUserMacros
            }
        });

        const shouldRefreshTree = changedFields.some((field) => field === 'name' || field === 'autostart');
        this.#scheduleUiNotification({
            reason: 'macro-update',
            index,
            fields: changedFields
        });

        if (shouldRefreshTree && typeof window !== 'undefined') {
            try {
                window.macroTreeManager?.updateMacrosMenu?.({ skipModuleViews: true });
            } catch (error) {
                window.LogService?.logWarn?.('PluginState', 'Macro tree refresh failed after update', error, { index, fields: changedFields });
            }
        }
    }

    #computeDigest(value) {
        if (typeof value !== 'string' || !value.length) return 'empty';
        let hash = 0;
        for (let i = 0; i < value.length; i++) {
            hash = ((hash << 5) - hash) + value.charCodeAt(i);
            hash |= 0;
        }
        return `h${(hash >>> 0).toString(16)}`;
    }

    #normalizeUserMacroArray(userMacros) {
        const normalized = [];
        const indexMap = new Map();
        const usedGuids = new Set();
        if (Array.isArray(userMacros)) {
            userMacros.forEach((macro, index) => {
                const normalizedMacro = this.#ensureMacroGuidRecord(macro, usedGuids);
                // Ensure isDirty is always a boolean flag; initial load treats
                // all macros as clean until user edits occur.
                if (typeof normalizedMacro.isDirty !== 'boolean') {
                    normalizedMacro.isDirty = false;
                }
                normalized.push(normalizedMacro);
                if (normalizedMacro?.guid) {
                    indexMap.set(normalizedMacro.guid, index);
                }
            });
        }
        return { normalized, indexMap };
    }

    #ensureMacroGuidRecord(macro, usedGuids = null) {
        const registry = usedGuids instanceof Set ? usedGuids : this.#collectUsedMacroGuids();
        const safeMacro = { ...(macro || {}) };
        const currentGuid = typeof safeMacro.guid === 'string' ? safeMacro.guid.trim() : '';
        let candidate = currentGuid;
        if (candidate) {
            safeMacro.guid = candidate;
        }
        while (!safeMacro.guid || registry.has(safeMacro.guid)) {
            safeMacro.guid = this.#generateMacroGuid();
        }
        registry.add(safeMacro.guid);
        return safeMacro;
    }

    #collectUsedMacroGuids(sourceArray = this.#state.userMacros.array, ignoreIndex = -1) {
        const used = new Set();
        const array = Array.isArray(sourceArray) ? sourceArray : [];
        array.forEach((macro, index) => {
            if (index === ignoreIndex) return;
            if (!macro || typeof macro.guid !== 'string') return;
            const trimmed = macro.guid.trim();
            if (trimmed) used.add(trimmed);
        });
        return used;
    }

    #syncMacroGuidIndex(macros) {
        const map = new Map();
        const array = Array.isArray(macros) ? macros : [];
        array.forEach((macro, index) => {
            if (!macro || typeof macro.guid !== 'string') return;
            const trimmed = macro.guid.trim();
            if (!trimmed) return;
            if (!map.has(trimmed)) {
                map.set(trimmed, index);
            }
        });
        this.#macroGuidIndex = map;
    }

    #generateMacroGuid() {
        try {
            if (typeof window !== 'undefined' && typeof window.create_guid === 'function') {
                return window.create_guid();
            }
        } catch (_) {}
        try {
            if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
                return crypto.randomUUID();
            }
        } catch (_) {}
        const randomPart = Math.random().toString(36).slice(2, 10);
        const timePart = Date.now().toString(36);
        return `macro-${timePart}-${randomPart}`;
    }

    /**
     * Removes user macro at index and adjusts current selection
     * @param {number} index - Index of macro to remove
     * @returns {void}
     * @description Removes macro from array and intelligently adjusts current
     * selection:
     * - If removed macro was selected: deselect (current = -1)
     * - If removed macro was before current: decrement current index
     * - Otherwise: keep current index unchanged
     *
     * @example
     * // Remove macro at index 1
     * pluginState.removeMacro(1);
     *
     * // Current selection is automatically adjusted:
     * // - Was 1 → becomes -1 (deselected)
     * // - Was 2+ → decremented by 1
     * // - Was 0 → unchanged
     */
    removeMacro(index) {
        const newUserMacros = this.#state.userMacros.array.filter((_, i) => i !== index);

        // Intelligently adjust current selection after removal
        const newCurrent = this.#state.userMacros.current === index ? -1 :          // Removed selected macro → deselect
                          this.#state.userMacros.current > index ? this.#state.userMacros.current - 1 :  // After removed → decrement
                          this.#state.userMacros.current;                           // Before removed → unchanged

        this.#syncMacroGuidIndex(newUserMacros);
        this.#invalidateCombinedMacrosCache();
        this.updateState({
            userMacros: {
                ...this.#state.userMacros,
                array: newUserMacros,
                current: newCurrent
            }
        });
    }

    /**
     * Checks if user macros have been modified since initialization
     * @returns {boolean} True if macros changed, false if unchanged
     * @description Performs deep comparison between current user macros and
     * initial snapshot (onStart). Compares both macro array contents and current
     * selection. Used to determine if save is needed before closing plugin.
     *
     * Comparison includes:
     * - Macro array length
     * - Each macro's name, guid, value, autostart fields
     * - Current selection index
     *
     * PERFORMANCE: Comparison is optimized to short-circuit on first difference.
     *
     * @example
     * if (pluginState.haveMacrosChanged()) {
     *   await saveMacros();
     * }
     * await closePlugin();
     */
    haveMacrosChanged() {
        return this.#compareArrays(this.#state.userMacros.onStart, this.#state.userMacros.array) ||
               this.#state.userMacros.current !== this.#state.userMacros.onStart.current;
    }

    #invalidateCombinedMacrosCache() {
        this.#combinedMacrosCache = null;
    }

    // ============================================================================
    // TASK-041: UNIFIED IMPORTED MACROS METHODS (VBA + JS with GetVBAMacros API)
    // ============================================================================

    /**
     * Gets unified imported macros array (TASK-041)
     * @returns {ImportedMacro[]} Array of all imported macro objects
     * @description Returns unified array with all imported macros (external VBA, document VBA, document JS)
     * Each macro has discriminators: sourceType, source, macroType, capability flags
     * @example
     * const macros = pluginState.getImportedMacros();
     * console.log(`${macros.length} total imported macros`);
     */
    getImportedMacros() {
        return this.#state.importedMacros.macros;
    }

    /**
     * Adds imported macro to unified array (TASK-041)
     * @param {Object} macroObj - Macro object with full schema
     * @returns {void}
     * @description Adds macro with discriminators and capability flags
     * Required fields: name, value, sourceType, source, macroType, isExecutable, isEditable, isReadOnly, hasSourceCode
     * @example
     * pluginState.addImportedMacro({
     *   name: 'MyMacro',
     *   value: 'code...',
     *   guid: '...',
     *   sourceType: 'document-vba',
     *   source: 'document',
     *   macroType: 'vba',
     *   isExecutable: false,
     *   isEditable: false,
     *   isReadOnly: true,
     *   hasSourceCode: true,
     *   fileName: 'Current Document',
     *   importDate: '2025-10-11T...'
     * });
     */
    addImportedMacro(macroObj) {
        const normalised = {
            hasPreviewOnly: false,
            ...macroObj
        };
        const newMacros = [...this.#state.importedMacros.macros, normalised];
        this.updateState({
            importedMacros: {
                ...this.#state.importedMacros,
                macros: newMacros
            }
        });
    }

    /**
     * Removes imported macro by index (TASK-041)
     * @param {number} index - Index of macro to remove
     * @returns {void}
     * @example
     * pluginState.removeImportedMacro(0); // Remove first macro
     */
    removeImportedMacro(index) {
        const newMacros = this.#state.importedMacros.macros.filter((_, i) => i !== index);
        const newCurrent = this.#state.importedMacros.current === index ? -1 :
                          this.#state.importedMacros.current > index ? this.#state.importedMacros.current - 1 :
                          this.#state.importedMacros.current;
        this.updateState({
            importedMacros: {
                ...this.#state.importedMacros,
                macros: newMacros,
                current: newCurrent
            }
        });
    }

    /**
     * Sets current imported macro index (TASK-041)
     * @param {number} index - Macro index to set as current
     * @returns {void}
     * @example
     * pluginState.setCurrentImportedMacro(2);
     */
    setCurrentImportedMacro(index) {
        this.updateState({
            importedMacros: {
                ...this.#state.importedMacros,
                current: index
            }
        });
    }

    /**
     * Gets imported macros filtered by sourceType (TASK-041)
     * @param {string} sourceType - Source type: 'external-vba' | 'document-vba' | 'document-js'
     * @returns {ImportedMacro[]} Filtered array of macros
     * @example
     * const documentVBA = pluginState.getImportedMacrosByType('document-vba');
     * const externalVBA = pluginState.getImportedMacrosByType('external-vba');
     * const documentJS = pluginState.getImportedMacrosByType('document-js');
     */
    getImportedMacrosByType(sourceType) {
        return this.#state.importedMacros.macros.filter(m => m.sourceType === sourceType);
    }

    /**
     * Returns legacy external VBA file list for persistence (metadata-only)
     * @returns {ImportedMacro[]} Array of file metadata objects
     */
    getImportedVBAFiles() {
        const files = this.#state.importedMacros.macros.filter(m => m.sourceType === 'external-vba' && !m.hasSourceCode);
        return files.map(f => ({
            fileName: f.fileName || f.name,
            importDate: f.importDate,
            vbaSize: f.vbaSize || 0,
            vbaInfo: f.vbaInfo || {}
        }));
    }

    /**
     * Legacy helper: returns imported JS files grouped by fileName.
     * Shape: [{ fileName, importDate, macros: [{ name, value, guid, autostart }] }]
     * Used by pre-ADR-030 code paths and migration helpers.
     * @returns {Array<Object>}
     */
    getImportedJSFiles() {
        const external = this.#state.importedMacros.macros.filter(m => m.sourceType === 'external-js');
        if (!external.length) return [];
        const byFile = new Map();
        for (const m of external) {
            if (!m) continue;
            const fileName = m.fileName || m.name || 'External.js';
            let entry = byFile.get(fileName);
            if (!entry) {
                entry = {
                    fileName,
                    importDate: m.importDate || null,
                    macros: []
                };
                byFile.set(fileName, entry);
            }
            if (m.hasSourceCode) {
                entry.macros.push({
                    name: m.name || fileName,
                    value: m.value || '',
                    guid: m.guid || null,
                    autostart: !!m.autostart
                });
            }
        }
        return Array.from(byFile.values());
    }

    /**
     * Removes an external VBA file and its associated modules
     * @param {number} fileIndex - Index in the filtered external-vba array (files + modules)
     */
    removeImportedVBAFile(fileIndex) {
        const items = this.getImportedMacrosByType('external-vba');
        if (fileIndex < 0 || fileIndex >= items.length) return;
        const target = items[fileIndex];
        // Remove all entries (file metadata and modules) matching fileName
        const fileName = target.fileName || target.name;
        const newMacros = this.#state.importedMacros.macros.filter(m => {
            if (m.sourceType !== 'external-vba') return true;
            const fn = m.fileName || m.name;
            return fn !== fileName;
        });
        this.updateState({
            importedMacros: {
                ...this.#state.importedMacros,
                macros: newMacros,
                current: -1
            }
        });
    }

    /**
     * Legacy helper: adds an imported JS file (and its macros) into the unified
     * importedMacros model from the older localStorage shape used by TASK-039.
     * @param {{fileName:string,importDate?:string,macros?:Array}} fileObj
     */
    addImportedJSFile(fileObj) {
        if (!fileObj || !fileObj.fileName) return;
        const fileName = fileObj.fileName;
        const importDate = fileObj.importDate || new Date().toISOString();
        const makeGuid = () => {
            return 'js-' + Math.random().toString(16).slice(2) + '-' + Date.now().toString(16);
        };

        // Header entry (metadata only)
        const header = {
            name: fileName,
            value: '',
            guid: makeGuid(),
            sourceType: 'external-js',
            source: 'file',
            macroType: 'javascript',
            isExecutable: false,
            isEditable: false,
            isReadOnly: true,
            hasSourceCode: false,
            fileName,
            importDate,
            jsInfo: { macroCount: Array.isArray(fileObj.macros) ? fileObj.macros.length : 0, format: 'legacy' }
        };
        this.addImportedMacro(header);

        const macros = Array.isArray(fileObj.macros) ? fileObj.macros : [];
        macros.forEach(m => {
            this.addImportedMacro({
                name: m.name || fileName,
                value: m.value || '',
                guid: m.guid || makeGuid(),
                sourceType: 'external-js',
                source: 'file',
                macroType: 'javascript',
                isExecutable: true,
                isEditable: false,
                isReadOnly: true,
                hasSourceCode: true,
                fileName,
                importDate,
                autostart: !!m.autostart
            });
        });
    }

    /**
     * Legacy helper: removes an imported JS file and its macros by file index
     * (based on getImportedJSFiles grouping).
     * @param {number} fileIndex
     */
    removeImportedJSFile(fileIndex) {
        const files = this.getImportedJSFiles();
        if (!files.length || fileIndex < 0 || fileIndex >= files.length) return;
        const target = files[fileIndex];
        const fileName = target.fileName;
        const newMacros = this.#state.importedMacros.macros.filter(m => {
            if (m.sourceType !== 'external-js') return true;
            const fn = m.fileName || m.name;
            return fn !== fileName;
        });
        this.updateState({
            importedMacros: {
                ...this.#state.importedMacros,
                macros: newMacros,
                current: -1
            }
        });
    }

    /**
     * Clears imported macros by sourceType (TASK-041)
     * @param {string} sourceType - Source type to clear: 'external-vba' | 'document-vba' | 'document-js'
     * @returns {void}
     * @example
     * pluginState.clearImportedMacrosByType('document-vba'); // Clear only document VBA
     */
    clearImportedMacrosByType(sourceType) {
        const newMacros = this.#state.importedMacros.macros.filter(m => m.sourceType !== sourceType);
        this.updateState({
            importedMacros: {
                ...this.#state.importedMacros,
                macros: newMacros,
                current: -1
            }
        });
    }

    /**
     * Hydrates imported macros from a persisted snapshot.
     * Snapshot shape is intentionally loose; callers should ensure it matches
     * the ADR-030 schema. All hydrated entries are treated as preview-only:
     * they may contain truncated code and must not be executed or copied
     * without a fresh import from the original source.
     * @param {{macros?:Array, current?:number, documentVBAState?:Object}} snapshot
     */
    setImportedMacrosFromSnapshot(snapshot) {
        const safe = snapshot || {}
        const macros = Array.isArray(safe.macros) ? safe.macros : []
        const nextMacros = macros.map(m => {
            const preview = typeof m.preview === 'string' ? m.preview : ''
            const base = { ...m }
            delete base.preview
            return {
                ...base,
                value: preview,
                hasPreviewOnly: true
            }
        })
        const nextState = {
            macros: nextMacros,
            current: typeof safe.current === 'number' ? safe.current : -1,
            documentVBAState: Object.freeze(safe.documentVBAState || this.#state.importedMacros.documentVBAState)
        }
        this.updateState({
            importedMacros: {
                ...this.#state.importedMacros,
                ...nextState
            }
        })
    }

    /**
     * Gets document VBA state machine status (TASK-041)
     * @returns {DocumentVBAState} State object: {status, lastScan, cacheExpiry, errorMessage}
     * @example
     * const state = pluginState.getDocumentVBAState();
     * if (state.status === 'SUCCESS') { ... }
     */
    getDocumentVBAState() {
        return this.#state.importedMacros.documentVBAState;
    }

    /**
     * Sets document VBA state machine status (TASK-041)
     * @param {string} status - Status: 'IDLE' | 'SCANNING' | 'SUCCESS' | 'NOT_FOUND' | 'ERROR'
     * @param {string|null} errorMessage - Error message (required if status === 'ERROR')
     * @returns {void}
     * @example
     * pluginState.setDocumentVBAState('SCANNING');
     * pluginState.setDocumentVBAState('ERROR', 'API timeout');
     * pluginState.setDocumentVBAState('SUCCESS');
     */
    setDocumentVBAState(status, errorMessage = null) {
        const newState = {
            ...this.#state.importedMacros.documentVBAState,
            status: status,
            lastScan: (status === 'SUCCESS' || status === 'NOT_FOUND') ? Date.now() : this.#state.importedMacros.documentVBAState.lastScan,
            errorMessage: errorMessage
        };
        this.updateState({
            importedMacros: {
                ...this.#state.importedMacros,
                documentVBAState: Object.freeze(newState)
            }
        });
    }

    /**
     * Checks if document VBA cache is still valid (TASK-041)
     * @returns {boolean} True if cache is valid (within 5-minute window)
     * @example
     * if (!pluginState.isDocumentVBACacheValid()) {
     *   // Re-scan needed
     * }
     */
    isDocumentVBACacheValid() {
        const state = this.#state.importedMacros.documentVBAState;
        if (state.status !== 'SUCCESS' && state.status !== 'NOT_FOUND') {
            return false;
        }
        if (state.lastScan === null) {
            return false;
        }
        const now = Date.now();
        return (now - state.lastScan) < state.cacheExpiry;
    }


    // ============================================================================
    // TASK-103-PHASE1: CODE GRAPH ANALYSIS METHODS
    // ============================================================================

    /**
     * Gets code graph analysis results (TASK-103-PHASE1)
     * @returns {Object} Analysis results object
     * @returns {Array<string>} returns.apiCalls - Array of API call identifiers
     * @returns {Object} returns.variableMap - Map of variable names to API types
     * @returns {number|null} returns.timestamp - Timestamp of last analysis
     * @description Returns the latest code graph analysis results from real-time parsing
     * @example
     * const analysis = pluginState.getCodeGraphAnalysis();
     * console.log(`Found ${analysis.apiCalls.length} API calls`);
     */
    getCodeGraphAnalysis() {
        return this.#state.codeGraphAnalysis;
    }

    /**
     * Sets code graph analysis results (TASK-103-PHASE1)
     * @param {Object} results - Analysis results
     * @param {Array<string>} results.apiCalls - Array of API call identifiers
     * @param {Object} results.variableMap - Map of variable names to API types
     * @param {number} results.timestamp - Analysis timestamp
     * @returns {void}
     * @description Updates the code graph analysis results in plugin state
     * @example
     * pluginState.setCodeGraphAnalysis({
     *   apiCalls: ['Api.GetActiveSheet', 'sheet.GetRange'],
     *   variableMap: { sheet: 'ApiWorksheet' },
     *   timestamp: Date.now()
     * });
     */
    setCodeGraphAnalysis(results) {
        this.updateState({
            codeGraphAnalysis: Object.freeze({
                apiCalls: results.apiCalls || [],
                variableMap: results.variableMap || {},
                callAssignments: results.callAssignments || {},
                timestamp: results.timestamp || Date.now()
            })
        });
    }

    /**
     * Recursively merges two objects deeply
     * @private
     * @param {Object} target - Target object to merge into
     * @param {Object} source - Source object with updates
     * @returns {Object} New merged object
     * @description Performs recursive deep merge for nested objects.
     * - Objects are merged recursively
     * - Arrays are replaced entirely (not merged)
     * - Primitive values are replaced
     *
     * PERFORMANCE: Optimized for plugin state structure. Creates new objects
     * at each level to maintain immutability.
     *
     * @example
     * const target = { a: { b: 1, c: 2 }, d: 3 };
     * const source = { a: { b: 10 }, e: 4 };
     * const result = this.#mergeDeep(target, source);
     * // result: { a: { b: 10, c: 2 }, d: 3, e: 4 }
     */
    #mergeDeep(target, source) {
        const result = { ...target };

        Object.keys(source).forEach(key => {
            // Recursively merge nested objects (but not arrays)
            if (source[key] && typeof source[key] === 'object' && !Array.isArray(source[key])) {
                result[key] = this.#mergeDeep(target[key] || {}, source[key]);
            } else {
                // Replace primitives and arrays directly
                result[key] = source[key];
            }
        });

        return result;
    }

    /**
     * Compares two macro arrays for deep equality
     * @private
     * @param {PluginStateUserMacro[]} arr1 - First macro array
     * @param {PluginStateUserMacro[]} arr2 - Second macro array
     * @returns {boolean} True if arrays differ, false if identical
     * @description Performs deep comparison of macro arrays by comparing
     * critical fields: name, guid, value, autostart. Used for change detection.
     *
     * PERFORMANCE: Short-circuits on first difference found. Compares length
     * first for O(1) fast path when arrays have different sizes.
     *
     * @example
     * const arr1 = [{ name: 'Macro 1', value: 'code1' }];
     * const arr2 = [{ name: 'Macro 1', value: 'code2' }];
     * const changed = this.#compareArrays(arr1, arr2); // true (value differs)
     */
    #compareArrays(arr1, arr2) {
        // Fast path: different lengths mean arrays differ
        if (arr1.length !== arr2.length) return true;

        // Compare critical fields for each macro
        const compareFields = ['name', 'guid', 'value', 'autostart'];
        return arr1.some((item1, index) => {
            const item2 = arr2[index];
            // Short-circuit on first field difference
            return compareFields.some(field => item1[field] !== item2[field]);
        });
    }

    /**
     * Initializes legacy global variables for backward compatibility
     * @private
     * @returns {void}
     * @description Sets up window.CurrentElementModeType and window.CurrentElementMode
     * for backward compatibility with older code that directly accesses these globals.
     * Called once during constructor.
     *
     * Legacy Globals Created:
     * - window.CurrentElementModeType: Enum for modes (Macros = 1)
     * - window.CurrentElementMode: Current mode value
     * - window.macrosOnStart: Initial macro state snapshot
     */
    #initializeLegacyGlobals() {
        if (typeof window !== 'undefined') {
            // Legacy enum for mode types (custom functions removed)
            window.CurrentElementModeType = {
                CustomFunction: 0, // Deprecated but preserved for compatibility
                Macros: 1
            };
            window.CurrentElementMode = this.#state.currentMode;
            window.macrosOnStart = {};
        }
    }

    /**
     * Updates legacy global variables when state changes
     * @private
     * @returns {void}
     * @description Synchronizes legacy window.CurrentElementMode with current
     * state after each state update. Called automatically by updateState().
     */
    #updateLegacyGlobals() {
        if (typeof window !== 'undefined') {
            window.CurrentElementMode = this.#state.currentMode;
        }
    }

    /**
     * Notifies subscribers via the shared event bus when state mutations occur.
     * @param {PluginStateSnapshot} prevState
     * @param {PluginStateSnapshot} nextState
     * @param {Object} updates
     * @private
     */
    #broadcastStateChange(prevState, nextState, updates) {
        if (!this.#eventBus) return;

        const changedKeys = Object.keys(updates || {});

        this.#eventBus.publish('state:changed', {
            changedKeys,
            updates,
            prevState,
            nextState
        });

        if (prevState.userMacros !== nextState.userMacros) {
            this.#eventBus.publish('state:userMacros', {
                previous: prevState.userMacros,
                next: nextState.userMacros
            }, { debounceMs: 10 });
        }

        if (prevState.userMacros.current !== nextState.userMacros.current) {
            const index = nextState.userMacros.current;
            const macro = index >= 0 ? nextState.userMacros.array[index] : null;
            this.#eventBus.publish('ui:macro:selected', {
                index,
                macro,
                previousIndex: prevState.userMacros.current
            });
        }
    }

    /**
     * Releases timers and clears transient references so the instance can be
     * garbage-collected once the plugin shuts down.
     * @public
     */
    dispose() {
        if (this.#uiUpdateDebounceTimer && typeof clearTimeout === 'function') {
            clearTimeout(this.#uiUpdateDebounceTimer);
        }
        this.#uiUpdateDebounceTimer = null;
        this.#pendingUiNotification = null;
        this.#eventBus = null;
        if (typeof window !== 'undefined') {
            try { delete window.CurrentElementModeType; } catch (_) {}
            try { delete window.CurrentElementMode; } catch (_) {}
        }
    }
}

// Legacy compatibility: Export for global access
if (typeof window !== 'undefined') {
    window.PluginState = PluginState;
}

// Modern module export
if (typeof module !== 'undefined' && module.exports) {
    module.exports = PluginState;
}
