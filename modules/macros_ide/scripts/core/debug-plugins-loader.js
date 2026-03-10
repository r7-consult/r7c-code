/**
 * ADR References:
 * - ADR-056-debug-plugins-architecture
 *
 * TASK-129: Debug Plugins Loader
 *
 * @fileoverview Script loader for debug plugin system
 * @description Loads all debug plugin files in correct dependency order.
 * Should be included in index.html before main.js initialization.
 *
 * Load Order:
 * 1. Core dependencies (AnalysisCoordinator, FeatureFlags, etc.)
 * 2. Base classes (PluginBase, PanelBase)
 * 3. Settings UI (DebugSettingsPanel)
 * 4. Plugin implementations (4 plugins)
 * 5. Panel implementations (4 panels)
 * 6. Integration layer (DebugPluginsIntegration)
 *
 * @module DebugPluginsLoader
 * @version 1.0.0
 * @author R7 Team
 *
 * @task_id TASK-129
 * @history
 *  - 2025-11-05: Created - TASK-129 Loader script
 */

(function() {
    'use strict';

    const DEBUG_PLUGINS_BASE_PATH = './modules/macros_ide/';

    /**
     * List of debug plugin scripts to load in order
     */
    const DEBUG_PLUGIN_SCRIPTS = [
        // Phase 0: Core dependencies (if not already loaded elsewhere)
        'scripts/core/feature-flag-service.js',
        'scripts/core/monaco-tab-manager.js',
        'scripts/core/adaptive-debounce.js',
        'scripts/core/ast-accessor.js',
        'scripts/core/analysis-dtos.js',
        'scripts/core/panel-wiring.js',
        // Coordinator must load after its deps because it snapshots globals at eval time.
        'scripts/core/analysis-coordinator.js',
        // New: parser service + debug store (controller/store refactor)
        'scripts/core/parser-service.js',
        'scripts/core/debug-store.js',

        // Phase 0: Base classes
        'scripts/core/plugin-base.js',
        'scripts/ui/panel-base.js',

        // Phase 0: Settings UI
        'scripts/ui/debug-settings-panel.js',

        // Phase 1: Code Coverage Plugin
        'plugins/code-coverage-highlighting/plugin.js',
        'plugins/code-coverage-highlighting/panel.js',

        // Phase 2: API Usage Inspector
        'plugins/api-usage-inspector/plugin.js',
        'plugins/api-usage-inspector/panel.js',

        // Phase 3: Performance Estimation
        'plugins/performance-estimation/plugin.js',
        'plugins/performance-estimation/panel.js',

        // Phase 4: Best Practices Linter
        'plugins/best-practices-linter/plugin.js',
        'plugins/best-practices-linter/panel.js',

        // Phase C: Code Graph Visualization
        'plugins/code-graph-visualization/code-graph-analyzer.js',
        'plugins/code-graph-visualization/plugin.js',
        'plugins/code-graph-visualization/panel.js',

        // Integration layer
        'scripts/core/debug-plugins-integration.js'
    ];

    /**
     * CSS files to load
     */
    const DEBUG_PLUGIN_STYLES = [
        'resources/css/debug-settings.css'
    ];

    /**
     * Check if script is already loaded
     * @param {string} src - Script source path
     * @returns {boolean} True if already loaded
     */
    function isScriptLoaded(src) {
        const scripts = document.querySelectorAll('script[src]');
        return Array.from(scripts).some(script => {
            const scriptSrc = script.getAttribute('src');
            return scriptSrc && (scriptSrc === src || scriptSrc.endsWith(src));
        });
    }

    /**
     * Load a single script
     * @param {string} src - Script source path
     * @returns {Promise<void>}
     */
    function loadScript(src) {
        return new Promise((resolve, reject) => {
            // Skip if already loaded
            if (isScriptLoaded(src)) {
                console.log(`[DebugPluginsLoader] Script already loaded: ${src}`);
                resolve();
                return;
            }

            const script = document.createElement('script');
            script.src = DEBUG_PLUGINS_BASE_PATH + src;
            script.async = false; // Maintain load order
            script.onload = () => {
                console.log(`[DebugPluginsLoader] Loaded: ${src}`);
                resolve();
            };
            script.onerror = () => {
                console.error(`[DebugPluginsLoader] Failed to load: ${src}`);
                reject(new Error(`Failed to load script: ${src}`));
            };
            document.head.appendChild(script);
        });
    }

    /**
     * Load a single CSS file
     * @param {string} href - CSS file path
     * @returns {Promise<void>}
     */
    function loadCSS(href) {
        return new Promise((resolve, reject) => {
            // Check if already loaded
            const links = document.querySelectorAll('link[rel="stylesheet"]');
            const alreadyLoaded = Array.from(links).some(link => {
                const linkHref = link.getAttribute('href');
                return linkHref && (linkHref === href || linkHref.endsWith(href));
            });

            if (alreadyLoaded) {
                console.log(`[DebugPluginsLoader] CSS already loaded: ${href}`);
                resolve();
                return;
            }

            const link = document.createElement('link');
            link.rel = 'stylesheet';
            link.href = DEBUG_PLUGINS_BASE_PATH + href;
            link.onload = () => {
                console.log(`[DebugPluginsLoader] Loaded CSS: ${href}`);
                resolve();
            };
            link.onerror = () => {
                console.error(`[DebugPluginsLoader] Failed to load CSS: ${href}`);
                reject(new Error(`Failed to load CSS: ${href}`));
            };
            document.head.appendChild(link);
        });
    }

    /**
     * Load all debug plugin files
     * @returns {Promise<void>}
     */
    function dispatchDebugPluginsLoaded () {
        const detail = { timestamp: Date.now() }
        try {
            if (typeof window.CustomEvent === 'function') {
                window.dispatchEvent(new CustomEvent('debug-plugins-loaded', { detail }))
                return
            }
        } catch (_) {}

        // Fallback for older/locked-down environments where CustomEvent is unavailable
        try {
            const ev = new Event('debug-plugins-loaded')
            // Non-standard but harmless; allows some consumers to read `event.detail`
            ev.detail = detail
            window.dispatchEvent(ev)
        } catch (_) {
            try { window.dispatchEvent(new Event('debug-plugins-loaded')) } catch (_) {}
        }
    }

    async function loadDebugPlugins() {
        if (window.__DEBUG_PLUGINS_LOADED__ === true) return
        if (window.__DEBUG_PLUGINS_LOAD_PROMISE__) return window.__DEBUG_PLUGINS_LOAD_PROMISE__

        window.__DEBUG_PLUGINS_LOAD_ERROR__ = null

        const promise = (async () => {
            console.log('[DebugPluginsLoader] Starting debug plugins load...')

            try {
                // Load CSS files first (parallel)
                console.log('[DebugPluginsLoader] Loading CSS files...')
                await Promise.all(DEBUG_PLUGIN_STYLES.map(href => loadCSS(href)))

                // Load scripts in order (sequential for dependency management)
                console.log('[DebugPluginsLoader] Loading JavaScript files...')
                for (const src of DEBUG_PLUGIN_SCRIPTS) {
                    await loadScript(src)
                }

                console.log('[DebugPluginsLoader] All debug plugin files loaded successfully')

                // Set flag to indicate debug plugins are ready
                window.__DEBUG_PLUGINS_LOADED__ = true

                // Dispatch event for consumers
                dispatchDebugPluginsLoaded()

            } catch (error) {
                console.error('[DebugPluginsLoader] Failed to load debug plugins:', error)
                window.__DEBUG_PLUGINS_LOAD_ERROR__ = error
                throw error
            }
        })()

        window.__DEBUG_PLUGINS_LOAD_PROMISE__ = promise
        promise.finally(() => {
            try { window.__DEBUG_PLUGINS_LOAD_PROMISE__ = null } catch (_) {}
        })

        return promise
    }

    /**
     * Check if debug plugins should be loaded
     * @returns {boolean} True if should load
     */
    function shouldLoadDebugPlugins() {
        // Check URL parameter
        const urlParams = new URLSearchParams(window.location.search);
        if (urlParams.get('debug-plugins') === 'false') {
            return false;
        }

        // Load by default in development
        return true;
    }

    // Auto-load on DOMContentLoaded (guarded)
    if (!window.__DebugPluginsLoaderBootstrapped) {
        window.__DebugPluginsLoaderBootstrapped = true;
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', () => {
                if (shouldLoadDebugPlugins()) {
                    loadDebugPlugins().catch(error => {
                        console.error('[DebugPluginsLoader] Initialization failed:', error);
                    });
                } else {
                    console.log('[DebugPluginsLoader] Debug plugins loading disabled');
                }
            }, { once: true });
        } else {
            // DOM already loaded
            if (shouldLoadDebugPlugins()) {
                loadDebugPlugins().catch(error => {
                    console.error('[DebugPluginsLoader] Initialization failed:', error);
                });
            }
        }
    }

    // Export loader for manual control
    window.DebugPluginsLoader = {
        load: loadDebugPlugins,
        isLoaded: () => window.__DEBUG_PLUGINS_LOADED__ === true,
        getLoadError: () => window.__DEBUG_PLUGINS_LOAD_ERROR__ || null
    };

})();
