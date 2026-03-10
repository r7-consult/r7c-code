/**
 * ADR References:
 * - ADR-006-module-context-factory
 * - ADR-026-plugin-architecture
 *
 * @fileoverview Shared typedefs describing context objects passed into pluggable modules.
 * These definitions exist purely for editor IntelliSense and documentation purposes.
 * They do not introduce new runtime behaviour.
 *
 * @typedef {Object} ModuleLogger
 * @property {(scope: string, message: string, meta?: any) => void} info
 * @property {(scope: string, message: string, meta?: any) => void} warn
 * @property {(scope: string, message: string, error?: Error) => void} error
 *
 * @typedef {Object} ModuleEvents
 * @property {(event: string, payload?: any) => void} emit
 * @property {(event: string, listener: Function) => () => void} on
 * @property {(event: string, listener: Function) => void} off
 *
 * @typedef {Object} ModuleServices
 * @property {ModuleLogger} logger
 * @property {ModuleEvents} events
 *
 * @typedef {Object} ModuleContext
 * @property {PluginState} pluginState         - Centralized immutable state manager
 * @property {OnlyOfficeAPIManager} api        - OnlyOffice API wrapper
 * @property {MonacoEditorManager} monaco      - Monaco editor integration manager
 * @property {MacroManager} [macroManager]     - Macro operations manager
 * @property {ConsoleManager} [consoleManager] - Console manager instance
 * @property {ModuleServices} [services]       - Optional helper services (logger, events)
 * @property {Record<string, any>} [i18n]      - Optional localization utilities
 * @property {Record<string, any>} [theme]     - Optional theme tokens or helpers
 * @property {PluginState['importedMacros']} [importedMacros] - Imported macros snapshot
 */

// Module context factory is attached to window for runtime use.
(function () {
    if (typeof window === 'undefined') {
        return;
    }

    /**
     * Resolve PluginState instance.
     * @param {PluginState} provided
     * @returns {PluginState|null}
     */
    function resolvePluginState(provided) {
        return provided || window.pluginState || null;
    }

    /**
     * Resolve OnlyOffice API manager.
     * @param {OnlyOfficeAPIManager} provided
     * @returns {OnlyOfficeAPIManager|null}
     */
    function resolveApi(provided) {
        return provided || window.apiManager || window.onlyOfficeAPIManager || null;
    }

    /**
     * Resolve Monaco editor manager.
     * @param {MonacoEditorManager} provided
     * @returns {MonacoEditorManager|null}
     */
    function resolveMonaco(provided) {
        return provided || window.monacoEditorManager || null;
    }

    function resolveMacroManager(provided) {
        return provided || window.macroManager || null;
    }

    function resolveConsoleManager(provided) {
        return provided || window.consoleManager || null;
    }

    /**
     * Resolve services bag (logger/events).
     * @param {ModuleServices} provided
     * @returns {ModuleServices|undefined}
     */
    function resolveServices(provided) {
        if (provided) return provided;
        if (window.ModuleServices && typeof window.ModuleServices === 'object') {
            return window.ModuleServices;
        }
        return undefined;
    }

    /**
     * Resolve theme tokens.
     * @param {any} provided
     * @returns {any}
     */
    function resolveTheme(provided) {
        if (provided) return provided;
        try {
            const themeManager = window.vscodeThemeManager;
            if (themeManager && typeof themeManager.getThemeTokens === 'function') {
                return themeManager.getThemeTokens();
            }
        } catch (_) {
            // ignore failures
        }
        return undefined;
    }

    /**
     * Build a ModuleContext object using known globals with optional overrides.
     * @param {Partial<ModuleContext>} overrides
     * @returns {ModuleContext}
     */
    function createContext(overrides) {
        const base = overrides || {};
        const context = {
            pluginState: resolvePluginState(base.pluginState),
            api: resolveApi(base.api),
            monaco: resolveMonaco(base.monaco),
            macroManager: resolveMacroManager(base.macroManager),
            consoleManager: resolveConsoleManager(base.consoleManager)
        };

        if (base.importedMacros) {
            context.importedMacros = base.importedMacros;
        } else if (context.pluginState) {
            try {
                context.importedMacros = context.pluginState.getState()?.importedMacros;
            } catch (_) {}
        }

        const services = resolveServices(base.services);
        if (services) {
            context.services = services;
        }
        if (base.i18n || window.i18n) {
            context.i18n = base.i18n || window.i18n;
        }
        const theme = resolveTheme(base.theme);
        if (theme) {
            context.theme = theme;
        }
        return context;
    }

    window.ModuleContextFactory = window.ModuleContextFactory || {};
    window.ModuleContextFactory.create = createContext;
    window.ModuleContextFactory.extend = function(overrides) {
        return Object.freeze(createContext(overrides));
    };
})();
