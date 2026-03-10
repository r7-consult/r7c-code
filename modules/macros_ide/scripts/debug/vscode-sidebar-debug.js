/**
 * VSCode Sidebar Debug Utility
 * TASK-116: Diagnose why .vscode-sidebar element doesn't exist in DOM
 *
 * Usage: Call debugVSCodeSidebar() in browser console or add to initialization
 */

(function() {
    'use strict';

    /**
     * Comprehensive VSCode Sidebar debugging
     */
    function debugVSCodeSidebar() {
        const results = {
            timestamp: new Date().toISOString(),
            classes: {},
            instances: {},
            dom: {},
            featureFlags: {},
            initialization: {}
        };

        console.group('🔍 VSCode Sidebar Debug Report');

        // ===================================================================
        // 1. Check if VSCodeSideBar class exists
        // ===================================================================
        console.group('📦 Class Availability');
        results.classes.VSCodeSideBar = {
            exists: typeof window.VSCodeSideBar !== 'undefined',
            type: typeof window.VSCodeSideBar,
            isConstructor: typeof window.VSCodeSideBar === 'function'
        };
        console.log('VSCodeSideBar class:', results.classes.VSCodeSideBar.exists ? '✅ FOUND' : '❌ NOT FOUND');
        if (results.classes.VSCodeSideBar.exists) {
            console.log('  Type:', results.classes.VSCodeSideBar.type);
        }
        console.groupEnd();

        // ===================================================================
        // 2. Check if vscodeSideBar instance exists
        // ===================================================================
        console.group('🎯 Instance Availability');
        results.instances.vscodeSideBar = {
            exists: typeof window.vscodeSideBar !== 'undefined',
            type: typeof window.vscodeSideBar,
            value: window.vscodeSideBar
        };
        console.log('vscodeSideBar instance:', results.instances.vscodeSideBar.exists ? '✅ EXISTS' : '❌ NOT CREATED');
        if (results.instances.vscodeSideBar.exists) {
            console.log('  Instance:', window.vscodeSideBar);

            // Check instance methods
            const methods = ['initialize', 'getWidth', 'getResizeMode'];
            methods.forEach(method => {
                const hasMethod = typeof window.vscodeSideBar[method] === 'function';
                console.log(`  - ${method}():`, hasMethod ? '✅' : '❌');
            });
        }
        console.groupEnd();

        // ===================================================================
        // 3. Check DOM elements
        // ===================================================================
        console.group('🌳 DOM Elements');

        // Check #vscode-sidebar
        const vsSidebarById = document.getElementById('vscode-sidebar');
        results.dom.vsSidebarById = {
            exists: !!vsSidebarById,
            element: vsSidebarById,
            display: vsSidebarById ? getComputedStyle(vsSidebarById).display : null,
            position: vsSidebarById ? getComputedStyle(vsSidebarById).position : null,
            width: vsSidebarById ? getComputedStyle(vsSidebarById).width : null
        };
        console.log('#vscode-sidebar:', results.dom.vsSidebarById.exists ? '✅ FOUND' : '❌ NOT FOUND');
        if (results.dom.vsSidebarById.exists) {
            console.log('  Display:', results.dom.vsSidebarById.display);
            console.log('  Position:', results.dom.vsSidebarById.position);
            console.log('  Width:', results.dom.vsSidebarById.width);
            console.log('  Element:', vsSidebarById);
        }

        // Check .vscode-sidebar (class selector)
        const vsSidebarByClass = document.querySelector('.vscode-sidebar');
        results.dom.vsSidebarByClass = {
            exists: !!vsSidebarByClass,
            sameAsById: vsSidebarByClass === vsSidebarById
        };
        console.log('.vscode-sidebar:', results.dom.vsSidebarByClass.exists ? '✅ FOUND' : '❌ NOT FOUND');
        if (results.dom.vsSidebarByClass.exists && !results.dom.vsSidebarByClass.sameAsById) {
            console.warn('  ⚠️ Different element than #vscode-sidebar!');
        }

        // Check #menu_content
        const menuContent = document.getElementById('menu_content');
        results.dom.menuContent = {
            exists: !!menuContent,
            parent: menuContent ? menuContent.parentElement : null,
            display: menuContent ? getComputedStyle(menuContent).display : null
        };
        console.log('#menu_content:', results.dom.menuContent.exists ? '✅ FOUND' : '❌ NOT FOUND');
        if (results.dom.menuContent.exists) {
            console.log('  Parent:', results.dom.menuContent.parent?.tagName, results.dom.menuContent.parent?.className);
            console.log('  Display:', results.dom.menuContent.display);
        }

        // Check .common_menu
        const commonMenu = document.querySelector('.common_menu');
        results.dom.commonMenu = {
            exists: !!commonMenu,
            element: commonMenu,
            display: commonMenu ? getComputedStyle(commonMenu).display : null
        };
        console.log('.common_menu:', results.dom.commonMenu.exists ? '✅ FOUND' : '❌ NOT FOUND');
        if (results.dom.commonMenu.exists) {
            console.log('  Display:', results.dom.commonMenu.display);
            console.log('  Element:', commonMenu);
        }

        // Check .vscode-sidebar-content
        const sidebarContent = document.querySelector('.vscode-sidebar-content');
        results.dom.sidebarContent = {
            exists: !!sidebarContent,
            element: sidebarContent
        };
        console.log('.vscode-sidebar-content:', results.dom.sidebarContent.exists ? '✅ FOUND' : '❌ NOT FOUND');

        console.groupEnd();

        // ===================================================================
        // 4. Check Feature Flags
        // ===================================================================
        console.group('🚩 Feature Flags');

        results.featureFlags.service = {
            exists: typeof window.featureFlagService !== 'undefined',
            instance: window.featureFlagService
        };
        console.log('FeatureFlagService:', results.featureFlags.service.exists ? '✅ AVAILABLE' : '❌ NOT FOUND');

        if (results.featureFlags.service.exists) {
            // Check EXPLORER_TREE_HOST flag
            const explorerTreeHost = window.featureFlagService?.isEnabled?.('EXPLORER_TREE_HOST');
            results.featureFlags.EXPLORER_TREE_HOST = {
                enabled: explorerTreeHost,
                checked: typeof explorerTreeHost !== 'undefined'
            };
            console.log('EXPLORER_TREE_HOST:',
                explorerTreeHost === true ? '✅ ENABLED' :
                explorerTreeHost === false ? '❌ DISABLED' :
                '⚠️ UNKNOWN'
            );

            // Check other sidebar-related flags
            const otherFlags = [
                'EXPLORER_MACROS_TREE',
                'EXPLORER_EXAMPLES_TREE',
                'EXPLORER_EXTERNALS_TREE',
                'EXPLORER_LOGS_VIEW'
            ];

            otherFlags.forEach(flag => {
                const enabled = window.featureFlagService?.isEnabled?.(flag);
                results.featureFlags[flag] = enabled;
                console.log(`${flag}:`,
                    enabled === true ? '✅ ENABLED' :
                    enabled === false ? '❌ DISABLED' :
                    '⚠️ NOT REGISTERED'
                );
            });
        }
        console.groupEnd();

        // ===================================================================
        // 5. Check Initialization State
        // ===================================================================
        console.group('🚀 Initialization State');

        // Check main controller
        results.initialization.MacrosPluginController = {
            exists: typeof window.MacrosPluginController !== 'undefined',
            instance: window.MacrosPluginController
        };
        console.log('MacrosPluginController:', results.initialization.MacrosPluginController.exists ? '✅ FOUND' : '❌ NOT FOUND');

        // Check PluginState
        results.initialization.pluginState = {
            exists: typeof window.pluginState !== 'undefined',
            instance: window.pluginState
        };
        console.log('PluginState:', results.initialization.pluginState.exists ? '✅ FOUND' : '❌ NOT FOUND');

        // Check TreeHostManager
        results.initialization.treeHostManager = {
            exists: typeof window.treeHostManager !== 'undefined',
            instance: window.treeHostManager
        };
        console.log('TreeHostManager:', results.initialization.treeHostManager.exists ? '✅ FOUND' : '❌ NOT FOUND');

        console.groupEnd();

        // ===================================================================
        // 6. Diagnostic Summary
        // ===================================================================
        console.group('📊 Diagnostic Summary');

        const issues = [];

        if (!results.classes.VSCodeSideBar.exists) {
            issues.push('❌ VSCodeSideBar class not loaded - Check if vscode-sidebar.js is included');
        }

        if (!results.instances.vscodeSideBar.exists) {
            issues.push('❌ vscodeSideBar instance not created - Check main.js initialization');
        }

        if (!results.dom.vsSidebarById.exists && !results.dom.vsSidebarByClass.exists) {
            issues.push('❌ No .vscode-sidebar element in DOM - VSCodeSideBar.initialize() not called or failed');
        }

        if (results.featureFlags.service.exists && results.featureFlags.EXPLORER_TREE_HOST.enabled === false) {
            issues.push('ℹ️ EXPLORER_TREE_HOST feature flag is DISABLED - Sidebar hidden by design');
        }

        if (!results.featureFlags.service.exists) {
            issues.push('⚠️ FeatureFlagService not available - Feature flag checks will fail');
        }

        if (results.dom.vsSidebarById.exists && results.dom.vsSidebarById.display === 'none') {
            issues.push('ℹ️ Sidebar element exists but display: none - Check feature flag or CSS');
        }

        if (issues.length === 0) {
            console.log('✅ No issues detected - Sidebar should be working correctly');
        } else {
            console.log('Issues Detected:');
            issues.forEach(issue => console.log(`  ${issue}`));
        }

        console.groupEnd();

        // ===================================================================
        // 7. Recommendations
        // ===================================================================
        console.group('💡 Recommendations');

        if (!results.classes.VSCodeSideBar.exists) {
            console.log('1. Verify vscode-sidebar.js is loaded:');
            console.log('   - Check <script src="...vscode-sidebar.js"> in HTML');
            console.log('   - Check browser Network tab for 404 errors');
        }

        if (!results.instances.vscodeSideBar.exists && results.classes.VSCodeSideBar.exists) {
            console.log('2. VSCodeSideBar class exists but not instantiated:');
            console.log('   - Check main.js initialization code');
            console.log('   - Look for: this.#vscodeSideBar = new VSCodeSideBar(pluginState)');
            console.log('   - Check if initialize() was called');
        }

        if (!results.dom.vsSidebarById.exists && results.instances.vscodeSideBar.exists) {
            console.log('3. Instance exists but no DOM element:');
            console.log('   - Check if initialize() completed successfully');
            console.log('   - Look for errors in console during initialization');
            console.log('   - Check tmp/q2.log for initialization errors');
        }

        if (results.featureFlags.EXPLORER_TREE_HOST.enabled === false) {
            console.log('4. Feature flag is DISABLED:');
            console.log('   - Enable flag: window.featureFlagService.setFlag("EXPLORER_TREE_HOST", true)');
            console.log('   - Or set ENABLE_EXPLORER_TREE_HOST = true in main.js');
            console.log('   - Reload page after changing');
        }

        if (results.dom.vsSidebarById.exists && results.dom.vsSidebarById.display === 'none') {
            console.log('5. Sidebar hidden by CSS:');
            console.log('   - Check if feature flag is enabled');
            console.log('   - Check data-explorer-enabled attribute');
            console.log('   - Try: document.querySelector(".vscode-sidebar").setAttribute("data-explorer-enabled", "true")');
        }

        console.groupEnd();

        console.groupEnd(); // End main group

        // Return results for programmatic access
        return results;
    }

    // Export to window for console access
    if (typeof window !== 'undefined') {
        window.debugVSCodeSidebar = debugVSCodeSidebar;
        window.debug?.info?.('VSCodeSidebarDebug', 'Debug utility loaded. Run debugVSCodeSidebar() to diagnose issues.');
    }

    // Auto-run on page load - ALWAYS enabled for debugging
    if (typeof window !== 'undefined') {
        if (!window.__VSCodeSidebarDebugBound) {
            window.__VSCodeSidebarDebugBound = true;
            window.addEventListener('DOMContentLoaded', () => {
                setTimeout(() => {
                    console.log('🔍 Auto-running VSCode Sidebar Debug (auto-diagnostic enabled)');
                    debugVSCodeSidebar();
                }, 2000); // Wait 2 seconds for initialization
            }, { once: true });
        }
    }
})();
