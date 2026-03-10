/**
 * @fileoverview Simple Modal Component for OnlyOffice UI SDK
 * @description Basic modal with built-in accessibility
 * @author OnlyOffice UI SDK Team
 * @version 2.0.0
 */

/**
 * Simple Modal Component
 * Basic modal dialog with essential accessibility features
 */
class Modal {
    constructor(options = {}) {
        this.options = {
            title: options.title || 'Modal',
            content: options.content || '',
            closable: options.closable !== false,
            overlay: options.overlay !== false,
            container: options.container || document.body,
            className: options.className || '',
            ...options
        };
        
        this.id = 'modal-' + Date.now() + '-' + Math.random().toString(36).substr(2, 9);
        this.element = null;
        this.overlay = null;
        this.isOpen = false;
        this.previousActiveElement = null;
        
        // Get event system from options
        this.events = options.events;
        this.state = options.state;
        
        this._create();
    }

    /**
     * Open modal
     */
    open() {
        if (this.isOpen) return;
        
        // Store current active element for focus restoration
        this.previousActiveElement = document.activeElement;
        
        // Add to DOM
        this.options.container.appendChild(this.element);
        
        // Add body class to prevent scrolling
        document.body.classList.add('modal-open');
        
        // Focus first focusable element
        setTimeout(() => {
            const focusable = this.element.querySelector('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
            if (focusable) {
                focusable.focus();
            } else {
                this.element.focus();
            }
        }, 100);
        
        this.isOpen = true;
        
        if (this.events) {
            this.events.emit('modal:open', { id: this.id });
        }
        
        if (this.state) {
            this.state.set(`modal.${this.id}.open`, true);
        }
    }

    /**
     * Close modal
     */
    close() {
        if (!this.isOpen) return;
        
        // Remove from DOM
        if (this.element.parentNode) {
            this.element.parentNode.removeChild(this.element);
        }
        
        // Remove body class
        document.body.classList.remove('modal-open');
        
        // Restore focus
        if (this.previousActiveElement) {
            this.previousActiveElement.focus();
        }
        
        this.isOpen = false;
        
        if (this.events) {
            this.events.emit('modal:close', { id: this.id });
        }
        
        if (this.state) {
            this.state.set(`modal.${this.id}.open`, false);
        }
    }

    /**
     * Update modal content
     * @param {string} content - New content
     */
    setContent(content) {
        const contentEl = this.element.querySelector('.modal-content');
        if (contentEl) {
            contentEl.innerHTML = content;
        }
        this.options.content = content;
    }

    /**
     * Update modal title
     * @param {string} title - New title
     */
    setTitle(title) {
        const titleEl = this.element.querySelector('.modal-title');
        if (titleEl) {
            titleEl.textContent = title;
        }
        this.options.title = title;
    }

    /**
     * Destroy modal
     */
    destroy() {
        if (this.isOpen) {
            this.close();
        }
        
        if (this.element && this.element.parentNode) {
            this.element.parentNode.removeChild(this.element);
        }
        
        this.element = null;
        this.overlay = null;
        
        if (this.events) {
            this.events.emit('modal:destroy', { id: this.id });
        }
    }

    /**
     * Create modal elements
     * @private
     */
    _create() {
        // Create modal element
        this.element = document.createElement('div');
        this.element.id = this.id;
        this.element.className = `modal ${this.options.className}`.trim();
        this.element.setAttribute('role', 'dialog');
        this.element.setAttribute('aria-modal', 'true');
        this.element.setAttribute('aria-labelledby', `${this.id}-title`);
        this.element.setAttribute('tabindex', '-1');
        
        // Modal structure
        this.element.innerHTML = `
            ${this.options.overlay ? '<div class="modal-overlay"></div>' : ''}
            <div class="modal-dialog">
                <div class="modal-header">
                    <h2 class="modal-title" id="${this.id}-title">${this.options.title}</h2>
                    ${this.options.closable ? '<button type="button" class="modal-close" aria-label="Close">&times;</button>' : ''}
                </div>
                <div class="modal-content">${this.options.content}</div>
            </div>
        `;
        
        // Add basic styles
        this._addStyles();
        
        // Add event listeners
        this._addEventListeners();
    }

    /**
     * Add basic modal styles
     * @private
     */
    _addStyles() {
        const styleId = 'onlyoffice-modal-styles';
        
        if (document.getElementById(styleId)) return;
        
        const style = document.createElement('style');
        style.id = styleId;
        style.textContent = `
            .modal {
                position: fixed;
                top: 0;
                left: 0;
                width: 100%;
                height: 100%;
                z-index: 1000;
                display: flex;
                align-items: center;
                justify-content: center;
            }
            
            .modal-overlay {
                position: absolute;
                top: 0;
                left: 0;
                width: 100%;
                height: 100%;
                background: rgba(0, 0, 0, 0.5);
            }
            
            .modal-dialog {
                position: relative;
                background: white;
                border-radius: 6px;
                box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
                max-width: 500px;
                width: 90%;
                max-height: 80vh;
                overflow: auto;
            }
            
            .modal-header {
                display: flex;
                align-items: center;
                justify-content: space-between;
                padding: 16px 20px;
                border-bottom: 1px solid #e1e4e8;
            }
            
            .modal-title {
                margin: 0;
                font-size: 18px;
                font-weight: 600;
                color: #24292e;
            }
            
            .modal-close {
                background: none;
                border: none;
                font-size: 24px;
                cursor: pointer;
                padding: 4px;
                line-height: 1;
                color: #6a737d;
            }
            
            .modal-close:hover {
                color: #24292e;
            }
            
            .modal-close:focus {
                outline: 2px solid #0366d6;
                outline-offset: 2px;
            }
            
            .modal-content {
                padding: 20px;
            }
            
            body.modal-open {
                overflow: hidden;
            }
        `;
        
        document.head.appendChild(style);
    }

    /**
     * Add event listeners
     * @private
     */
    _addEventListeners() {
        // Close button
        const closeBtn = this.element.querySelector('.modal-close');
        if (closeBtn) {
            closeBtn.addEventListener('click', () => this.close());
        }
        
        // Overlay click
        const overlay = this.element.querySelector('.modal-overlay');
        if (overlay) {
            overlay.addEventListener('click', () => {
                if (this.options.closable) {
                    this.close();
                }
            });
        }
        
        // Keyboard navigation
        this.element.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && this.options.closable) {
                this.close();
            }
            
            // Trap focus within modal
            if (e.key === 'Tab') {
                this._trapFocus(e);
            }
        });
    }

    /**
     * Trap focus within modal
     * @param {KeyboardEvent} e - Keyboard event
     * @private
     */
    _trapFocus(e) {
        const focusableElements = this.element.querySelectorAll(
            'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
        );
        
        const firstElement = focusableElements[0];
        const lastElement = focusableElements[focusableElements.length - 1];
        
        if (e.shiftKey) {
            if (document.activeElement === firstElement) {
                lastElement.focus();
                e.preventDefault();
            }
        } else {
            if (document.activeElement === lastElement) {
                firstElement.focus();
                e.preventDefault();
            }
        }
    }
}

export { Modal };
export default Modal;