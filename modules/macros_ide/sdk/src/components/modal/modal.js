/**
 * @fileoverview Modal Component for OnlyOffice UI SDK
 * @description Customizable modal dialog component with overlay and keyboard support
 * @see {@link https://api.onlyoffice.com/plugin/basic} OnlyOffice Plugin API
 * @see {@link /CODE_STANDARD.MD} Plugin Architecture Guide
 * @author OnlyOffice UI SDK Team
 * @version 1.0.0
 */

import { ComponentBase } from '../../core/component.js';

/**
 * Modal Component Class
 * Provides modal dialog functionality with overlay, keyboard navigation, and customizable content
 */
class Modal extends ComponentBase {
    #overlay = null;
    #dialog = null;
    #content = null;
    #isVisible = false;
    #focusedElementBeforeModal = null;
    #keyboardHandler = null;
    #clickHandler = null;
    #resizeHandler = null;
    #firstFocusableElement = null;
    #lastFocusableElement = null;
    #pendingPromise = null;
    #promiseResolve = null;
    #promiseReject = null;

    /**
     * Gets default configuration for Modal
     * @returns {Object} Default configuration
     */
    getDefaultConfig() {
        return {
            closeOnEscape: true,
            closeOnOverlayClick: true,
            closeOnOutsideClick: false,
            showCloseButton: true,
            focusFirstElement: true,
            restoreFocus: true,
            trapFocus: true,
            preventScroll: true,
            animation: {
                enabled: true,
                duration: 300,
                easing: 'ease-out'
            },
            size: {
                width: 'auto',
                height: 'auto',
                maxWidth: '90vw',
                maxHeight: '90vh',
                minWidth: '300px',
                minHeight: '200px'
            },
            position: {
                centered: true,
                verticalOffset: 0,
                horizontalOffset: 0
            },
            overlay: {
                color: 'rgba(0, 0, 0, 0.5)',
                blur: false,
                clickToClose: true
            },
            zIndex: {
                overlay: 1000,
                dialog: 1001
            },
            accessibility: {
                role: 'dialog',
                ariaModal: true,
                ariaLabelledBy: null,
                ariaDescribedBy: null
            },
            buttons: {
                ok: {
                    text: 'OK',
                    primary: true,
                    action: 'confirm'
                },
                cancel: {
                    text: 'Cancel',
                    action: 'cancel'
                }
            },
            validation: {
                enabled: false,
                validateOnInput: true,
                showErrors: true,
                errorContainer: null
            },
            theme: {
                useSDKTheme: true,
                customClass: null
            }
        };
    }

    /**
     * Component-specific initialization
     * @returns {Promise<void>}
     */
    async onInitialize() {
        await this.#createModalStructure();
        await this.#setupEventHandlers();
        await this.#setupAccessibility();
        this.#log('info', 'Modal initialized');
    }

    /**
     * Component-specific rendering
     * @returns {Promise<void>}
     */
    async onRender() {
        await this.#applyConfiguration();
        await this.#applyTheme();
        this.#log('info', 'Modal rendered');
    }

    /**
     * Component-specific destruction
     * @returns {Promise<void>}
     */
    async onDestroy() {
        await this.hide();
        this.#removeEventHandlers();
        this.#removeModalStructure();
        this.#log('info', 'Modal destroyed');
    }

    /**
     * Shows the modal dialog
     * @param {Object} options - Show options
     * @param {string} [options.title] - Modal title
     * @param {string|HTMLElement} [options.content] - Modal content
     * @param {Array} [options.buttons] - Custom buttons
     * @param {Object} [options.data] - Additional data
     * @returns {Promise<any>} Promise that resolves with user action
     */
    async show(options = {}) {
        if (this.#isVisible) {
            await this.hide();
        }

        // Setup modal content
        await this.#setupContent(options);

        // Setup promise for user interaction
        this.#pendingPromise = new Promise((resolve, reject) => {
            this.#promiseResolve = resolve;
            this.#promiseReject = reject;
        });

        // Show modal
        await this.#showModal();

        // Emit show event
        this.emit('modal:show', { options });

        return this.#pendingPromise;
    }

    /**
     * Hides the modal dialog
     * @param {any} [result] - Result to resolve promise with
     * @returns {Promise<void>}
     */
    async hide(result = null) {
        if (!this.#isVisible) return;

        await this.#hideModal();

        // Resolve pending promise if exists
        if (this.#promiseResolve) {
            this.#promiseResolve(result);
            this.#promiseResolve = null;
            this.#promiseReject = null;
            this.#pendingPromise = null;
        }

        this.emit('modal:hide', { result });
    }

    /**
     * Sets modal content
     * @param {string|HTMLElement} content - Content to set
     * @returns {Promise<void>}
     */
    async setContent(content) {
        if (!this.#content) return;

        if (typeof content === 'string') {
            this.#content.innerHTML = content;
        } else if (content instanceof HTMLElement) {
            this.#content.innerHTML = '';
            this.#content.appendChild(content);
        }

        await this.#updateFocusableElements();
        this.emit('modal:content-changed', { content });
    }

    /**
     * Sets modal title
     * @param {string} title - Title to set
     */
    setTitle(title) {
        const titleElement = this.#dialog.querySelector('.modal-title');
        if (titleElement) {
            titleElement.textContent = title;
        }
    }

    /**
     * Shows a confirm dialog
     * @param {string} message - Confirmation message
     * @param {string} [title='Confirm'] - Dialog title
     * @param {Object} [options] - Additional options
     * @returns {Promise<boolean>} Promise that resolves with user choice
     */
    async confirm(message, title = 'Confirm', options = {}) {
        const result = await this.show({
            title,
            content: `<div class="modal-message">${message}</div>`,
            buttons: [
                { text: 'OK', action: 'confirm', primary: true },
                { text: 'Cancel', action: 'cancel' }
            ],
            ...options
        });

        return result === 'confirm';
    }

    /**
     * Shows an alert dialog
     * @param {string} message - Alert message
     * @param {string} [title='Alert'] - Dialog title
     * @param {Object} [options] - Additional options
     * @returns {Promise<void>}
     */
    async alert(message, title = 'Alert', options = {}) {
        await this.show({
            title,
            content: `<div class="modal-message">${message}</div>`,
            buttons: [
                { text: 'OK', action: 'confirm', primary: true }
            ],
            ...options
        });
    }

    /**
     * Shows a prompt dialog
     * @param {string} message - Prompt message
     * @param {string} [defaultValue=''] - Default input value
     * @param {string} [title='Input'] - Dialog title
     * @param {Object} [options] - Additional options
     * @returns {Promise<string|null>} Promise that resolves with user input or null
     */
    async prompt(message, defaultValue = '', title = 'Input', options = {}) {
        const inputId = `modal-input-${Date.now()}`;
        const content = `
            <div class="modal-message">${message}</div>
            <input type="text" id="${inputId}" class="modal-input" value="${defaultValue}" />
            <div class="modal-error" id="${inputId}-error"></div>
        `;

        const result = await this.show({
            title,
            content,
            buttons: [
                { text: 'OK', action: 'confirm', primary: true },
                { text: 'Cancel', action: 'cancel' }
            ],
            validation: {
                enabled: true,
                inputId,
                validator: options.validator || null
            },
            ...options
        });

        if (result === 'confirm') {
            const input = document.getElementById(inputId);
            return input ? input.value : null;
        }

        return null;
    }

    /**
     * Checks if modal is visible
     * @returns {boolean} True if modal is visible
     */
    isVisible() {
        return this.#isVisible;
    }

    /**
     * Creates modal structure
     * @private
     */
    async #createModalStructure() {
        const container = this.getContainer();
        if (!container) return;

        // Create overlay
        this.#overlay = document.createElement('div');
        this.#overlay.className = 'modal-overlay';
        this.#overlay.style.display = 'none';

        // Create dialog
        this.#dialog = document.createElement('div');
        this.#dialog.className = 'modal-dialog';
        this.#dialog.setAttribute('role', 'dialog');
        this.#dialog.setAttribute('aria-modal', 'true');

        // Create dialog structure
        this.#dialog.innerHTML = `
            <div class="modal-header">
                <h3 class="modal-title"></h3>
                <button class="modal-close" aria-label="Close">×</button>
            </div>
            <div class="modal-content"></div>
            <div class="modal-footer">
                <div class="modal-buttons"></div>
            </div>
        `;

        this.#content = this.#dialog.querySelector('.modal-content');

        // Add to container
        container.appendChild(this.#overlay);
        container.appendChild(this.#dialog);
    }

    /**
     * Removes modal structure
     * @private
     */
    #removeModalStructure() {
        if (this.#overlay && this.#overlay.parentNode) {
            this.#overlay.parentNode.removeChild(this.#overlay);
        }
        if (this.#dialog && this.#dialog.parentNode) {
            this.#dialog.parentNode.removeChild(this.#dialog);
        }
        
        this.#overlay = null;
        this.#dialog = null;
        this.#content = null;
    }

    /**
     * Sets up event handlers
     * @private
     */
    async #setupEventHandlers() {
        // Keyboard handler
        this.#keyboardHandler = (event) => {
            if (!this.#isVisible) return;

            const config = this.getConfig();
            
            if (event.key === 'Escape' && config.closeOnEscape) {
                event.preventDefault();
                this.hide('cancel');
            } else if (event.key === 'Enter' && event.target.classList.contains('modal-input')) {
                event.preventDefault();
                const confirmBtn = this.#dialog.querySelector('.modal-button-primary');
                if (confirmBtn) {
                    confirmBtn.click();
                }
            } else if (event.key === 'Tab' && config.trapFocus) {
                this.#handleTabKey(event);
            }
        };

        // Click handler for overlay
        this.#clickHandler = (event) => {
            if (!this.#isVisible) return;

            const config = this.getConfig();
            if (event.target === this.#overlay && config.closeOnOverlayClick) {
                this.hide('cancel');
            }
        };

        // Resize handler
        this.#resizeHandler = () => {
            if (this.#isVisible) {
                this.#updatePosition();
            }
        };

        // Add event listeners
        document.addEventListener('keydown', this.#keyboardHandler);
        if (this.#overlay) {
            this.#overlay.addEventListener('click', this.#clickHandler);
        }
        window.addEventListener('resize', this.#resizeHandler);
    }

    /**
     * Removes event handlers
     * @private
     */
    #removeEventHandlers() {
        document.removeEventListener('keydown', this.#keyboardHandler);
        if (this.#overlay) {
            this.#overlay.removeEventListener('click', this.#clickHandler);
        }
        window.removeEventListener('resize', this.#resizeHandler);
    }

    /**
     * Sets up accessibility
     * @private
     */
    async #setupAccessibility() {
        const config = this.getConfig();
        
        if (config.accessibility.ariaLabelledBy) {
            this.#dialog.setAttribute('aria-labelledby', config.accessibility.ariaLabelledBy);
        }
        
        if (config.accessibility.ariaDescribedBy) {
            this.#dialog.setAttribute('aria-describedby', config.accessibility.ariaDescribedBy);
        }
    }

    /**
     * Sets up modal content
     * @param {Object} options - Content options
     * @private
     */
    async #setupContent(options) {
        // Set title
        if (options.title) {
            this.setTitle(options.title);
        }

        // Set content
        if (options.content) {
            await this.setContent(options.content);
        }

        // Setup buttons
        await this.#setupButtons(options.buttons);

        // Setup validation
        if (options.validation) {
            await this.#setupValidation(options.validation);
        }
    }

    /**
     * Sets up modal buttons
     * @param {Array} buttons - Button configurations
     * @private
     */
    async #setupButtons(buttons) {
        const buttonsContainer = this.#dialog.querySelector('.modal-buttons');
        if (!buttonsContainer) return;

        buttonsContainer.innerHTML = '';

        const config = this.getConfig();
        const buttonConfigs = buttons || [config.buttons.ok, config.buttons.cancel];

        for (const buttonConfig of buttonConfigs) {
            const button = document.createElement('button');
            button.className = `modal-button ${buttonConfig.primary ? 'modal-button-primary' : ''}`;
            button.textContent = buttonConfig.text;
            button.addEventListener('click', () => {
                this.#handleButtonClick(buttonConfig.action, buttonConfig);
            });
            buttonsContainer.appendChild(button);
        }
    }

    /**
     * Sets up validation
     * @param {Object} validation - Validation configuration
     * @private
     */
    async #setupValidation(validation) {
        if (!validation.enabled) return;

        const input = document.getElementById(validation.inputId);
        const errorContainer = document.getElementById(`${validation.inputId}-error`);
        
        if (input && validation.validateOnInput) {
            input.addEventListener('input', () => {
                this.#validateInput(input, validation.validator, errorContainer);
            });
        }
    }

    /**
     * Validates input
     * @param {HTMLElement} input - Input element
     * @param {Function} validator - Validation function
     * @param {HTMLElement} errorContainer - Error container
     * @returns {boolean} True if valid
     * @private
     */
    #validateInput(input, validator, errorContainer) {
        if (!validator) return true;

        const value = input.value;
        const result = validator(value);

        if (result === true) {
            input.classList.remove('error');
            if (errorContainer) {
                errorContainer.textContent = '';
            }
            return true;
        } else {
            input.classList.add('error');
            if (errorContainer && typeof result === 'string') {
                errorContainer.textContent = result;
            }
            return false;
        }
    }

    /**
     * Handles button click
     * @param {string} action - Button action
     * @param {Object} buttonConfig - Button configuration
     * @private
     */
    #handleButtonClick(action, buttonConfig) {
        // Validate if needed
        const validation = this.getConfig().validation;
        if (validation && validation.enabled && action === 'confirm') {
            const input = document.getElementById(validation.inputId);
            if (input && !this.#validateInput(input, validation.validator, 
                document.getElementById(`${validation.inputId}-error`))) {
                return;
            }
        }

        this.emit('modal:button-click', { action, buttonConfig });
        this.hide(action);
    }

    /**
     * Shows modal
     * @private
     */
    async #showModal() {
        if (!this.#overlay || !this.#dialog) return;

        const config = this.getConfig();

        // Save current focus
        if (config.restoreFocus) {
            this.#focusedElementBeforeModal = document.activeElement;
        }

        // Prevent body scroll
        if (config.preventScroll) {
            document.body.style.overflow = 'hidden';
        }

        // Show overlay
        this.#overlay.style.display = 'block';
        this.#dialog.style.display = 'block';

        // Update position
        this.#updatePosition();

        // Animation
        if (config.animation.enabled) {
            await this.#animateIn();
        }

        // Focus management
        if (config.focusFirstElement) {
            await this.#focusFirstElement();
        }

        // Update focusable elements
        await this.#updateFocusableElements();

        this.#isVisible = true;
        
        // Update state
        await this.getStateManager()?.setState('modal.visible', true);
        await this.getStateManager()?.setState('modal.id', this.getId());
    }

    /**
     * Hides modal
     * @private
     */
    async #hideModal() {
        if (!this.#overlay || !this.#dialog) return;

        const config = this.getConfig();

        // Animation
        if (config.animation.enabled) {
            await this.#animateOut();
        }

        // Hide elements
        this.#overlay.style.display = 'none';
        this.#dialog.style.display = 'none';

        // Restore body scroll
        if (config.preventScroll) {
            document.body.style.overflow = '';
        }

        // Restore focus
        if (config.restoreFocus && this.#focusedElementBeforeModal) {
            this.#focusedElementBeforeModal.focus();
            this.#focusedElementBeforeModal = null;
        }

        this.#isVisible = false;

        // Update state
        await this.getStateManager()?.setState('modal.visible', false);
        await this.getStateManager()?.setState('modal.id', null);
    }

    /**
     * Updates modal position
     * @private
     */
    #updatePosition() {
        if (!this.#dialog) return;

        const config = this.getConfig();
        if (config.position.centered) {
            this.#dialog.style.position = 'fixed';
            this.#dialog.style.top = '50%';
            this.#dialog.style.left = '50%';
            this.#dialog.style.transform = 'translate(-50%, -50%)';
        }
    }

    /**
     * Animates modal in
     * @private
     */
    async #animateIn() {
        const config = this.getConfig();
        this.#setAnimationState({
            overlayOpacity: '0',
            dialogOpacity: '0',
            dialogTransform: 'translate(-50%, -50%) scale(0.9)'
        });

        // Force reflow
        this.#overlay.offsetHeight;

        this.#applyAnimationTransitions(config);
        this.#setAnimationState({
            overlayOpacity: '1',
            dialogOpacity: '1',
            dialogTransform: 'translate(-50%, -50%) scale(1)'
        });

        return this.#waitForAnimation(config.animation.duration);
    }

    /**
     * Animates modal out
     * @private
     */
    async #animateOut() {
        const config = this.getConfig();
        this.#applyAnimationTransitions(config);
        this.#setAnimationState({
            overlayOpacity: '0',
            dialogOpacity: '0',
            dialogTransform: 'translate(-50%, -50%) scale(0.9)'
        });

        return this.#waitForAnimation(config.animation.duration);
    }

    #applyAnimationTransitions(config) {
        const duration = config.animation.duration;
        const easing = config.animation.easing;
        const opacityTransition = `opacity ${duration}ms ${easing}`;
        this.#overlay.style.transition = opacityTransition;
        this.#dialog.style.transition = `${opacityTransition}, transform ${duration}ms ${easing}`;
    }

    #setAnimationState({ overlayOpacity, dialogOpacity, dialogTransform }) {
        if (overlayOpacity !== undefined) {
            this.#overlay.style.opacity = overlayOpacity;
        }
        if (dialogOpacity !== undefined) {
            this.#dialog.style.opacity = dialogOpacity;
        }
        if (dialogTransform !== undefined) {
            this.#dialog.style.transform = dialogTransform;
        }
    }

    #waitForAnimation(duration) {
        return new Promise((resolve) => {
            setTimeout(resolve, duration);
        });
    }

    /**
     * Focuses first element
     * @private
     */
    async #focusFirstElement() {
        const input = this.#dialog.querySelector('.modal-input');
        if (input) {
            input.focus();
            if (input.select) {
                input.select();
            }
        } else {
            const firstButton = this.#dialog.querySelector('.modal-button-primary');
            if (firstButton) {
                firstButton.focus();
            }
        }
    }

    /**
     * Updates focusable elements
     * @private
     */
    async #updateFocusableElements() {
        const focusableElements = this.#dialog.querySelectorAll(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        );

        this.#firstFocusableElement = focusableElements[0];
        this.#lastFocusableElement = focusableElements[focusableElements.length - 1];
    }

    /**
     * Handles tab key for focus trapping
     * @param {KeyboardEvent} event - Keyboard event
     * @private
     */
    #handleTabKey(event) {
        if (event.shiftKey) {
            if (document.activeElement === this.#firstFocusableElement) {
                event.preventDefault();
                this.#lastFocusableElement.focus();
            }
        } else {
            if (document.activeElement === this.#lastFocusableElement) {
                event.preventDefault();
                this.#firstFocusableElement.focus();
            }
        }
    }

    /**
     * Applies configuration
     * @private
     */
    async #applyConfiguration() {
        const config = this.getConfig();

        // Apply size configuration
        if (this.#dialog) {
            this.#dialog.style.width = config.size.width;
            this.#dialog.style.height = config.size.height;
            this.#dialog.style.maxWidth = config.size.maxWidth;
            this.#dialog.style.maxHeight = config.size.maxHeight;
            this.#dialog.style.minWidth = config.size.minWidth;
            this.#dialog.style.minHeight = config.size.minHeight;
        }

        // Apply z-index
        if (this.#overlay) {
            this.#overlay.style.zIndex = config.zIndex.overlay;
        }
        if (this.#dialog) {
            this.#dialog.style.zIndex = config.zIndex.dialog;
        }

        // Apply overlay configuration
        if (this.#overlay) {
            this.#overlay.style.backgroundColor = config.overlay.color;
            if (config.overlay.blur) {
                this.#overlay.style.backdropFilter = 'blur(5px)';
            }
        }

        // Show/hide close button
        const closeButton = this.#dialog.querySelector('.modal-close');
        if (closeButton) {
            closeButton.style.display = config.showCloseButton ? 'block' : 'none';
            closeButton.addEventListener('click', () => this.hide('cancel'));
        }
    }

    /**
     * Applies theme
     * @private
     */
    async #applyTheme() {
        const config = this.getConfig();
        
        if (config.theme.useSDKTheme && this.#dialog) {
            this.#dialog.classList.add('sdk-modal');
        }
        
        if (config.theme.customClass && this.#dialog) {
            this.#dialog.classList.add(config.theme.customClass);
        }
    }

    /**
     * Logs messages with component prefix
     * @param {string} level - Log level
     * @param {string} message - Message to log
     * @param {...any} args - Additional arguments
     * @private
     */
    #log(level, message, ...args) {
        if (this.getSDK()?.getConfig()?.debug) {
            const prefix = `[Modal:${this.getId()}]`;
            console[level](prefix, message, ...args);
        }
    }
}

// Export Modal class
if (typeof window !== 'undefined') {
    window.Modal = Modal;
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { Modal };
}

export { Modal };
