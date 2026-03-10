/**
 * Work Macros View Diagnostic System
 *
 * This diagnostic captures all state during startup and view switches
 * to identify why Work Macros view shows empty space.
 *
 * Runs automatically at startup and logs to console + window.workMacrosDiagnostic
 * when ENABLE_WORK_MACROS_DIAGNOSTIC is true; otherwise it remains inert.
 */

(function() {
    'use strict';

    if (typeof window !== 'undefined') {
        const enabled = !!(window.ENABLE_WORK_MACROS_DIAGNOSTIC || (window.debug && window.debug.isDebugMode));
        if (!enabled) {
            return;
        }
    }

    const MAX_DIAGNOSTIC_ENTRIES = 1000;

    const diagnosticLog = [];
    const log = (category, message, data) => {
        const entry = {
            timestamp: new Date().toISOString(),
            category,
            message,
            data: data || null
        };
        diagnosticLog.push(entry);
        if (diagnosticLog.length > MAX_DIAGNOSTIC_ENTRIES) {
            diagnosticLog.splice(0, diagnosticLog.length - MAX_DIAGNOSTIC_ENTRIES);
        }
        try {
            if (window.LogService && typeof window.LogService.logDebug === 'function') {
                window.LogService.logDebug('WorkMacrosDiagnostic', `${category}:${message}`, data || null);
            } else {
                console.log(`[WORK-DIAGNOSTIC:${category}]`, message, data || '');
            }
        } catch (_) {}
    };

    // Make diagnostic log accessible globally
    window.workMacrosDiagnostic = {
        log: diagnosticLog,
        print: () => {
            console.table(diagnosticLog);
            return diagnosticLog;
        },
        clear: () => {
            diagnosticLog.length = 0;
        }
    };

    log('INIT', 'Work Macros diagnostic system initialized');

    // ===================================================================
    // PHASE 1: Monitor MacroTreeManager Registration
    // ===================================================================

    function monitorTreeRegistration() {
        const originalResolveTreeRegistry = window.MacroTreeManager?.prototype?.constructor;

        if (!originalResolveTreeRegistry) {
            log('ERROR', 'MacroTreeManager not available for monitoring');
            return;
        }

        // Try to intercept registration
        const checkInterval = setInterval(() => {
            if (window.macroTreeManager && window.treeRegistry) {
                clearInterval(checkInterval);

                // Check what was registered
                try {
                    const registry = window.treeRegistry;
                    log('REGISTRATION', 'TreeRegistry found', {
                        hasRegister: typeof registry.register === 'function',
                        hasGetSlot: typeof registry.getSlot === 'function'
                    });

                    // Try to read the registration
                    if (registry._slots || registry._registry) {
                        const slots = registry._slots || registry._registry;
                        log('REGISTRATION', 'Registry internal state', { slots });
                    }
                } catch (err) {
                    log('ERROR', 'Failed to read tree registry', { error: err.message });
                }
            }
        }, 100);

        // Timeout after 5 seconds
        setTimeout(() => clearInterval(checkInterval), 5000);
    }

    // ===================================================================
    // PHASE 2: Monitor TreeHostManager Slot Visibility
    // ===================================================================

    function monitorTreeHostManager() {
        const checkInterval = setInterval(() => {
            if (window.treeHostManager) {
                clearInterval(checkInterval);

                log('TREE-HOST', 'TreeHostManager found');

                // Intercept slot visibility changes
                const original = window.treeHostManager.setActiveView || window.treeHostManager.showView;
                if (original) {
                    window.treeHostManager.setActiveView = function(viewId) {
                        log('VIEW-CHANGE', 'setActiveView called', { viewId });

                        const result = original.apply(this, arguments);

                        // Check slot visibility after change
                        setTimeout(() => {
                            const treeHostEl = document.querySelector('[data-tree-slot="macros"]') ||
                                             document.querySelector('.tree-host-slot');

                            if (treeHostEl) {
                                const computed = window.getComputedStyle(treeHostEl);
                                log('SLOT-STATE', 'Macros slot state after view change', {
                                    viewId,
                                    display: computed.display,
                                    visibility: computed.visibility,
                                    height: treeHostEl.offsetHeight,
                                    width: treeHostEl.offsetWidth
                                });
                            } else {
                                log('ERROR', 'Tree host element not found after view change', { viewId });
                            }
                        }, 50);

                        return result;
                    };
                }

                // Log initial state
                const treeHostEl = document.querySelector('[data-tree-slot="macros"]') ||
                                 document.querySelector('.tree-host-slot');
                if (treeHostEl) {
                    log('TREE-HOST', 'Initial tree host element found', {
                        display: window.getComputedStyle(treeHostEl).display,
                        height: treeHostEl.offsetHeight
                    });
                }
            }
        }, 100);

        setTimeout(() => clearInterval(checkInterval), 5000);
    }

    // ===================================================================
    // PHASE 2.5: Monitor Layout Controller
    // ===================================================================

    function monitorLayoutController() {
        const checkInterval = setInterval(() => {
            // Try to find layout controller
            const controller = window.ExplorerLayoutController?.getInstance?.() ||
                             window.layoutController ||
                             window.explorerLayoutController;

            if (controller && typeof controller.activateView === 'function') {
                clearInterval(checkInterval);

                log('LAYOUT-CTRL', 'Layout controller found');

                const originalActivateView = controller.activateView.bind(controller);
                controller.activateView = function(viewId, detail) {
                    log('LAYOUT-CTRL-ACTIVATE', 'Layout controller activateView called', {
                        viewId,
                        detail
                    });

                    const result = originalActivateView(viewId, detail);

                    // Check what happened to the macros slot
                    setTimeout(() => {
                        const macrosSlot = controller.getSlot?.('macros');
                        if (macrosSlot) {
                            log('LAYOUT-CTRL-SLOT', 'Macros slot after activateView', {
                                slotId: macrosSlot.id,
                                slotViewId: macrosSlot.viewId,
                                visible: macrosSlot.visible,
                                controllerActiveView: controller.getActiveView?.() || 'unknown'
                            });
                        }

                        // Also check DOM
                        const treeHostEl = document.querySelector('[data-tree-slot="macros"]');
                        if (treeHostEl) {
                            log('LAYOUT-CTRL-DOM', 'Macros slot DOM state', {
                                display: window.getComputedStyle(treeHostEl).display,
                                slotActive: treeHostEl.dataset.slotActive,
                                slotVisible: treeHostEl.dataset.slotVisible
                            });
                        }
                    }, 100);

                    return result;
                };

                log('LAYOUT-CTRL', 'Layout controller activateView intercepted');
            }
        }, 100);

        setTimeout(() => clearInterval(checkInterval), 5000);
    }

    // ===================================================================
    // PHASE 3: Monitor State Changes
    // ===================================================================

    function monitorStateChanges() {
        const checkInterval = setInterval(() => {
            if (window.pluginState) {
                clearInterval(checkInterval);

                log('STATE', 'PluginState found');

                // Monitor activity bar state changes
                setInterval(() => {
                    try {
                        const state = window.pluginState.getState();
                        if (state?.activityBar?.activeView) {
                            const currentView = state.activityBar.activeView;

                            // Only log when view changes
                            if (window._lastLoggedView !== currentView) {
                                window._lastLoggedView = currentView;

                                log('STATE-CHANGE', 'Active view changed', {
                                    view: currentView,
                                    isWorkMacrosView: currentView === 'work-macros'
                                });

                                // Check WRK macros
                                const macros = window.pluginState.getUserMacros();
                                const wrkMacros = macros?.filter(m =>
                                    String(m?.name || '').toLowerCase().startsWith('wrk')
                                );

                                log('STATE-CHANGE', 'WRK macros in state', {
                                    total: macros?.length,
                                    wrkCount: wrkMacros?.length,
                                    wrkNames: wrkMacros?.map(m => m.name)
                                });

                                // Check DOM
                                const wrkHeader = document.querySelector('.macros-v2-header[data-folder-prefix="WRK"]');
                                log('DOM-CHECK', 'WRK folder in DOM', {
                                    exists: !!wrkHeader,
                                    visible: wrkHeader ? window.getComputedStyle(wrkHeader).display !== 'none' : false
                                });
                            }
                        }
                    } catch (err) {
                        log('ERROR', 'State monitoring error', { error: err.message });
                    }
                }, 500);
            }
        }, 100);

        setTimeout(() => clearInterval(checkInterval), 5000);
    }

    // ===================================================================
    // PHASE 4: Monitor updateMacrosMenu Calls
    // ===================================================================

    function monitorUpdateMacrosMenu() {
        const checkInterval = setInterval(() => {
            if (window.macroTreeManager && window.macroTreeManager.updateMacrosMenu) {
                clearInterval(checkInterval);

                const original = window.macroTreeManager.updateMacrosMenu;
                window.macroTreeManager.updateMacrosMenu = async function(options) {
                    log('UPDATE-MENU', 'updateMacrosMenu called', {
                        options,
                        hasViewOverride: !!(options && options.viewOverride),
                        viewOverrideValue: options?.viewOverride
                    });

                    const result = await original.call(this, options);

                    // Check result
                    setTimeout(() => {
                        const macrosContainer = document.getElementById('macros-children');
                        log('UPDATE-RESULT', 'After updateMacrosMenu', {
                            containerExists: !!macrosContainer,
                            childCount: macrosContainer?.childElementCount,
                            innerHTML: macrosContainer?.innerHTML.substring(0, 200)
                        });
                    }, 50);

                    return result;
                };

                log('MONITORING', 'updateMacrosMenu intercepted');
            }
        }, 100);

        setTimeout(() => clearInterval(checkInterval), 5000);
    }

    // ===================================================================
    // STARTUP
    // ===================================================================

    log('STARTUP', 'Starting all monitoring phases');
    monitorTreeRegistration();
    monitorTreeHostManager();
    monitorLayoutController();
    monitorStateChanges();
    monitorUpdateMacrosMenu();

    // Log diagnostic access instructions
    setTimeout(() => {
        try {
            if (window.LogService && typeof window.LogService.logInfo === 'function') {
                window.LogService.logInfo('WorkMacrosDiagnostic', 'Diagnostic system ready', {
                    access: 'window.workMacrosDiagnostic.log/print/clear'
                });
            } else {
                console.log('%c========================================', 'color: #00ff00; font-weight: bold');
                console.log('%cWork Macros Diagnostic System Ready', 'color: #00ff00; font-weight: bold');
                console.log('%c========================================', 'color: #00ff00; font-weight: bold');
                console.log('Access diagnostic log: window.workMacrosDiagnostic.log');
                console.log('Print table: window.workMacrosDiagnostic.print()');
                console.log('Clear log: window.workMacrosDiagnostic.clear()');
                console.log('%c========================================', 'color: #00ff00; font-weight: bold');
            }
        } catch (_) {}
    }, 1000);

})();
