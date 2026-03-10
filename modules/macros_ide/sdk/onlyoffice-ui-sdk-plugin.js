/**
 * OnlyOffice UI SDK Plugin
 * 
 * This plugin registers the OnlyOffice UI SDK in the global scope
 * for use in OnlyOffice JavaScript macros.
 * 
 * @fileoverview OnlyOffice UI SDK Plugin Registration
 * @author OnlyOffice UI SDK Team
 * @version 2.0.0
 */

(function(window, undefined) {
    const SDK_NAME = "OnlyOfficeUISDK";
    const SDK_VERSION = "2.0.0";
    
    // Plugin initialization
    window.Asc.plugin.init = function() {
        $(function() {
            console.log('[OnlyOffice UI SDK] Plugin initializing...');
        });
    };

    // Register SDK when document is ready
    window.Asc.plugin.event_onDocumentContentReady = async function() {
        console.log('[OnlyOffice UI SDK] Registering SDK globally...');
        
        // Initialize global SDK registry if not exists
        if (!parent.Common.OnlyOfficeUISDK) {
            parent.Common.OnlyOfficeUISDK = {
                version: SDK_VERSION,
                about: function() {
                    return "OnlyOffice UI SDK - Simple UI components for OnlyOffice macros";
                },
                license: "MIT License - OnlyOffice UI SDK Team",
                
                // SDK Components - will be populated by bundle
                Events: null,
                State: null,
                Modal: null,
                Table: null,
                OnlyOfficeAPI: null,
                Security: null,
                
                // Main SDK constructor
                SDK: null,
                
                // Helper methods
                createSDK: function(options) {
                    if (this.SDK) {
                        return new this.SDK(options);
                    }
                    throw new Error('OnlyOffice UI SDK not loaded. Include onlyoffice-ui-sdk-bundle.js');
                },
                
                // Quick access methods for macros
                createModal: function(options) {
                    const sdk = this.createSDK();
                    return sdk.createModal(options);
                },
                
                createTable: function(options) {
                    const sdk = this.createSDK();
                    return sdk.createTable(options);
                },
                
                // Security utilities
                sanitizeInput: function(input) {
                    if (this.Security && this.Security.sanitizeInput) {
                        return this.Security.sanitizeInput(input);
                    }
                    return input; // Fallback
                },
                
                escapeHtml: function(text) {
                    if (this.Security && this.Security.escapeHtml) {
                        return this.Security.escapeHtml(text);
                    }
                    return text; // Fallback
                }
            };
        }
        
        // Register in macro-accessible location
        if (!parent.OnlyOfficeUISDK) {
            parent.OnlyOfficeUISDK = parent.Common.OnlyOfficeUISDK;
        }
        
        console.log('[OnlyOffice UI SDK] Plugin registered successfully');
        console.log('[OnlyOffice UI SDK] Include onlyoffice-ui-sdk-bundle.js to load components');
    };

    // Plugin button handler
    window.Asc.plugin.button = function(id, windowId) {
        if (windowId) {
            window.Asc.plugin.executeMethod('CloseWindow', [windowId]);
        } else {
            this.executeCommand("close", "");
        }
    };

})(window, undefined);