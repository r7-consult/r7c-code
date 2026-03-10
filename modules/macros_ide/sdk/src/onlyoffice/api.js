/**
 * @fileoverview OnlyOffice API Integration for OnlyOffice UI SDK
 * @description Essential OnlyOffice document API integration
 * @author OnlyOffice UI SDK Team
 * @version 2.0.0
 */

/**
 * OnlyOffice API Integration
 * Core functionality for OnlyOffice document integration
 */

const OnlyOfficeEvents = (() => {
    if (typeof module !== 'undefined' && module.require) {
        try {
            const mod = module.require('../core/events.js');
            return mod.Events || mod.default || mod;
        } catch (_) {}
    }
    if (typeof require === 'function') {
        try {
            const mod = require('../core/events.js');
            return mod.Events || mod.default || mod;
        } catch (_) {}
    }
    return null;
})();

class OnlyOfficeAPI {
    constructor(options = {}) {
        this.options = {
            documentUrl: options.documentUrl || '',
            // Default to 'cell' (spreadsheet) to satisfy OnlyOffice API valid values
            documentType: options.documentType || 'cell',
            documentTitle: options.documentTitle || 'Document',
            editorConfig: options.editorConfig || {},
            events: options.events || {},
            ...options
        };
        
        this.isReady = false;
        this.editor = null;
        this.document = null;
        this.events = OnlyOfficeEvents ? new OnlyOfficeEvents() : null;
        
        this._init();
    }

    /**
     * Initialize OnlyOffice API
     * @private
     */
    _init() {
        // Check if OnlyOffice API is available
        if (typeof window.DocsAPI !== 'undefined') {
            this.isReady = true;
            this._emit('ready');
        } else {
            // Wait for OnlyOffice API to load
            this._waitForAPI();
        }
    }

    /**
     * Wait for OnlyOffice API to become available
     * @private
     */
    _waitForAPI() {
        const checkAPI = () => {
            if (typeof window.DocsAPI !== 'undefined') {
                this.isReady = true;
                this._emit('ready');
            } else {
                setTimeout(checkAPI, 100);
            }
        };
        
        checkAPI();
    }

    /**
     * Create document editor
     * @param {string|HTMLElement} containerId - Container element or ID
     * @param {Object} config - Editor configuration
     * @returns {Promise} Promise that resolves when editor is ready
     */
    createEditor(containerId, config = {}) {
        return new Promise((resolve, reject) => {
            if (!this.isReady) {
                reject(new Error('OnlyOffice API not ready'));
                return;
            }
            
            const container = typeof containerId === 'string' 
                ? document.getElementById(containerId) 
                : containerId;
                
            if (!container) {
                reject(new Error('Container not found'));
                return;
            }
            
            const editorConfig = {
                width: '100%',
                height: '400px',
                type: 'desktop',
                documentType: this.options.documentType,
                document: {
                    fileType: this._getFileType(this.options.documentType),
                    key: this._generateKey(),
                    title: this.options.documentTitle,
                    url: this.options.documentUrl
                },
                editorConfig: {
                    mode: 'edit',
                    lang: 'en',
                    ...this.options.editorConfig
                },
                events: {
                    onAppReady: () => {
                        this._emit('editor:ready');
                        resolve(this.editor);
                    },
                    onDocumentStateChange: (event) => {
                        this._emit('document:changed', event);
                    },
                    onError: (event) => {
                        this._emit('editor:error', event);
                        reject(new Error(`Editor error: ${event.data}`));
                    }
                },
                ...config
            };
            
            try {
                this.editor = new window.DocsAPI.DocEditor(container, editorConfig);
            } catch (error) {
                reject(error);
            }
        });
    }

    /**
     * Get document content
     * @returns {Promise<string>} Document content
     */
    getContent() {
        return new Promise((resolve, reject) => {
            if (!this.editor) {
                reject(new Error('Editor not initialized'));
                return;
            }
            
            try {
                this.editor.downloadAs('docx', (data) => {
                    resolve(data);
                });
            } catch (error) {
                reject(error);
            }
        });
    }

    /**
     * Insert text at cursor position
     * @param {string} text - Text to insert
     * @returns {Promise} Promise that resolves when text is inserted
     */
    insertText(text) {
        return new Promise((resolve, reject) => {
            if (!this.editor) {
                reject(new Error('Editor not initialized'));
                return;
            }
            
            try {
                this.editor.executeMethod('PutText', [text]);
                resolve();
            } catch (error) {
                reject(error);
            }
        });
    }

    /**
     * Insert image
     * @param {string} imageUrl - Image URL
     * @param {Object} options - Image options
     * @returns {Promise} Promise that resolves when image is inserted
     */
    insertImage(imageUrl, options = {}) {
        return new Promise((resolve, reject) => {
            if (!this.editor) {
                reject(new Error('Editor not initialized'));
                return;
            }
            
            const imageConfig = {
                url: imageUrl,
                width: options.width || 100,
                height: options.height || 100,
                ...options
            };
            
            try {
                this.editor.executeMethod('AddImage', [imageConfig]);
                resolve();
            } catch (error) {
                reject(error);
            }
        });
    }

    /**
     * Save document
     * @returns {Promise} Promise that resolves when document is saved
     */
    save() {
        return new Promise((resolve, reject) => {
            if (!this.editor) {
                reject(new Error('Editor not initialized'));
                return;
            }
            
            try {
                this.editor.executeMethod('Save');
                resolve();
            } catch (error) {
                reject(error);
            }
        });
    }

    /**
     * Close editor
     */
    close() {
        if (this.editor) {
            try {
                this.editor.destroyEditor();
            } catch (error) {
                console.error('Error closing editor:', error);
            }
            this.editor = null;
        }
    }

    /**
     * Add event listener
     * @param {string} event - Event name
     * @param {Function} handler - Event handler
     * @returns {Function} Unsubscribe function
     */
    on(event, handler) {
        if (this.events) {
            return this.events.on(event, handler);
        }
        if (!this._fallbackListeners) {
            this._fallbackListeners = new Map();
        }
        if (!this._fallbackListeners.has(event)) {
            this._fallbackListeners.set(event, []);
        }
        this._fallbackListeners.get(event).push(handler);
        return () => this.off(event, handler);
    }

    /**
     * Remove event listener
     * @param {string} event - Event name
     * @param {Function} handler - Event handler
     */
    off(event, handler) {
        if (this.events) {
            this.events.off(event, handler);
            return;
        }
        const fallback = this._fallbackListeners?.get(event);
        if (!fallback) return;
        const index = fallback.indexOf(handler);
        if (index > -1) {
            fallback.splice(index, 1);
        }
        if (fallback.length === 0) {
            this._fallbackListeners.delete(event);
        }
    }

    /**
     * Get editor instance
     * @returns {Object|null} Editor instance
     */
    getEditor() {
        return this.editor;
    }

    /**
     * Check if editor is ready
     * @returns {boolean} True if editor is ready
     */
    isEditorReady() {
        return this.editor !== null;
    }

    /**
     * Get document information
     * @returns {Object} Document information
     */
    getDocumentInfo() {
        return {
            type: this.options.documentType,
            title: this.options.documentTitle,
            url: this.options.documentUrl,
            isReady: this.isReady,
            hasEditor: this.editor !== null
        };
    }

    /**
     * Destroy API instance
     */
    destroy() {
        this.close();
        if (this.events?.destroy) {
            this.events.destroy();
        }
        if (this._fallbackListeners) {
            this._fallbackListeners.clear();
        }
        this.isReady = false;
        this.document = null;
    }

    /**
     * Emit event to listeners
     * @param {string} event - Event name
     * @param {any} data - Event data
     * @private
     */
    _emit(event, data) {
        if (this.events) {
            this.events.emit(event, data);
            return;
        }
        const handlers = this._fallbackListeners?.get(event);
        if (!handlers) return;
        handlers.forEach((handler) => {
            try {
                handler(data);
            } catch (error) {
                console.error(`[OnlyOfficeAPI] Error in handler for ${event}:`, error);
            }
        });
    }

    /**
     * Get file type for document type
     * @param {string} documentType - Document type
     * @returns {string} File type
     * @private
     */
    _getFileType(documentType) {
        const typeMap = {
            text: 'docx',
            spreadsheet: 'xlsx',
            presentation: 'pptx'
        };
        
        return typeMap[documentType] || 'docx';
    }

    /**
     * Generate unique key for document
     * @returns {string} Document key
     * @private
     */
    _generateKey() {
        return 'doc_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
    }
}

export { OnlyOfficeAPI };
export default OnlyOfficeAPI;
