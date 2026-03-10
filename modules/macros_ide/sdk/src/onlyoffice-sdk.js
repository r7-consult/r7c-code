/**
 * @fileoverview OnlyOffice UI SDK - Main Entry Point
 * @description Simple, focused SDK for OnlyOffice plugin integration
 * @author OnlyOffice UI SDK Team
 * @version 2.0.0
 */

import { Events } from './core/events.js';
import { State } from './core/state.js';
import { Modal } from './components/modal.js';
import { Table } from './components/table.js';
import { OnlyOfficeAPI } from './onlyoffice/api.js';
import { sanitizeInput } from './utils/security.js';

/**
 * OnlyOffice UI SDK
 * Simple, accessible UI components for OnlyOffice plugins
 */
class OnlyOfficeSDK {
    constructor(options = {}) {
        // Simple initialization
        this.container = this._getContainer(options.container || document.body);
        this.events = new Events();
        this.state = new State();
        this.onlyoffice = new OnlyOfficeAPI(options.onlyoffice || {});
        
        // Component registry
        this.components = new Map();
        
        // Initialize
        this._init();
    }

    /**
     * Creates a modal dialog
     * @param {Object} options - Modal options
     * @returns {Modal} Modal instance
     */
    createModal(options = {}) {
        const modal = new Modal({
            container: this.container,
            events: this.events,
            state: this.state,
            ...options
        });
        
        this.components.set(modal.id, modal);
        return modal;
    }

    /**
     * Creates a data table
     * @param {Object} options - Table options
     * @returns {Table} Table instance
     */
    createTable(options = {}) {
        const table = new Table({
            container: this.container,
            events: this.events,
            state: this.state,
            ...options
        });
        
        this.components.set(table.id, table);
        return table;
    }

    /**
     * Safely sets HTML content
     * @param {HTMLElement} element - Target element
     * @param {string} html - HTML content
     */
    setHTML(element, html) {
        element.innerHTML = sanitizeInput(html);
    }

    /**
     * Event delegation - listen to events
     * @param {string} event - Event name
     * @param {Function} handler - Event handler
     */
    on(event, handler) {
        this.events.on(event, handler);
    }

    /**
     * Emit events
     * @param {string} event - Event name
     * @param {*} data - Event data
     */
    emit(event, data) {
        this.events.emit(event, data);
    }

    /**
     * Destroys the SDK and cleans up resources
     */
    destroy() {
        // Clean up components
        this.components.forEach(component => {
            if (component.destroy) {
                component.destroy();
            }
        });
        this.components.clear();
        
        // Clean up core systems
        this.events.destroy();
        this.state.destroy();
        this.onlyoffice.destroy();
    }

    /**
     * Gets container element
     * @param {string|HTMLElement} container - Container selector or element
     * @returns {HTMLElement} Container element
     * @private
     */
    _getContainer(container) {
        if (typeof container === 'string') {
            const element = document.querySelector(container);
            if (!element) {
                throw new Error(`Container not found: ${container}`);
            }
            return element;
        }
        
        if (container && container.nodeType === Node.ELEMENT_NODE) {
            return container;
        }
        
        throw new Error('Invalid container');
    }

    /**
     * Initializes the SDK
     * @private
     */
    _init() {
        // Add SDK CSS class to container
        this.container.classList.add('onlyoffice-sdk');
        
        // Set up basic accessibility
        if (!this.container.getAttribute('role')) {
            this.container.setAttribute('role', 'application');
        }
        
        // Listen for OnlyOffice events
        this.onlyoffice.on('ready', () => {
            this.emit('sdk:ready');
        });
        
        this.onlyoffice.on('error', (error) => {
            this.emit('sdk:error', error);
        });
    }
}

// Export SDK
export { OnlyOfficeSDK };
export default OnlyOfficeSDK;