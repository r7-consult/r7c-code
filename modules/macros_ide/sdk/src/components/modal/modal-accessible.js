/**
 * @fileoverview Accessible Modal Component for OnlyOffice UI SDK (WCAG 2.1 AA Compliant)
 * @description Fully accessible modal dialog with comprehensive WCAG support
 * @author OnlyOffice UI SDK Team
 * @version 1.0.0
 */

import { ErrorHandler, ComponentError, ValidationError } from '../../core/error-handler.js';
import { createPrivateProperties } from '../../utils/private-properties.js';
import { 
    accessibility, 
    AriaRoles, 
    AriaProperties, 
    KeyCodes 
} from '../../utils/accessibility.js';
import '../../utils/browser-compatibility.js';

// Create private properties for browser compatibility
const _private = createPrivateProperties(AccessibleModal, [
    'element',
    'config',
    'state',
    'errorHandler',
    'overlay',
    'dialog',
    'content',
    'header',
    'footer',
    'isVisible',
    'focusedElementBeforeModal',
    'focusTrap',
    'firstFocusableElement',
    'lastFocusableElement',
    'pendingPromise',
    'promiseResolve',
    'promiseReject',
    'keyboardHandler',
    'clickHandler',
    'resizeHandler',
    'liveRegion',
    'titleId',
    'descriptionId'
]);

function applyAnimationState(target, state) {
    if (!target || !state) return;
    if (state.opacity !== undefined) {
        target.style.opacity = state.opacity;
    }
    if (state.transform !== undefined) {
        target.style.transform = state.transform;
    }
}

function animateOverlayAndDialog(instance, options) {
    const config = _private.config.get(instance);
    const overlay = _private.overlay.get(instance);
    const dialog = _private.dialog.get(instance);
    const duration = config.animation.duration;
    const easing = options.easing || 'ease-out';

    return new Promise((resolve) => {
        applyAnimationState(overlay, options.overlayStart);
        applyAnimationState(dialog, options.dialogStart);

        overlay.offsetHeight; // force reflow

        const overlayTransition = `opacity ${duration}ms ${easing}`;
        const dialogTransition = `opacity ${duration}ms ${easing}, transform ${duration}ms ${easing}`;

        overlay.style.transition = overlayTransition;
        dialog.style.transition = dialogTransition;

        applyAnimationState(overlay, options.overlayEnd);
        applyAnimationState(dialog, options.dialogEnd);

        setTimeout(resolve, duration);
    });
}

/**
 * Accessible Modal Component
 * WCAG 2.1 AA compliant modal dialog with comprehensive accessibility support
 */
class AccessibleModal {
    /**
     * Creates a new accessible modal instance
     * @param {Object} options - Component options
     */
    constructor(options) {
        options = options || {};
        
        try {
            // Initialize private properties
            _private.config.set(this, {
                closeOnEscape: true,
                closeOnOverlayClick: true,
                showCloseButton: true,
                focusFirstElement: true,
                restoreFocus: true,
                trapFocus: true,
                preventScroll: true,
                announceOnOpen: true,
                announceOnClose: true,
                size: {
                    width: 'auto',
                    height: 'auto',
                    maxWidth: '90vw',
                    maxHeight: '90vh',
                    minWidth: '300px',
                    minHeight: '200px'
                },
                position: {
                    centered: true
                },
                overlay: {
                    color: 'rgba(0, 0, 0, 0.75)', // Higher contrast for better visibility
                    blur: false
                },
                zIndex: {
                    overlay: 1000,
                    dialog: 1001
                },
                animation: {
                    enabled: true,
                    duration: 200, // Shorter for better UX
                    respectMotionPreference: true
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
                ...options
            });
            
            _private.state.set(this, {
                initialized: false,
                visible: false,
                type: 'dialog' // 'dialog', 'alert', 'confirm'
            });
            
            // Generate unique IDs for accessibility
            var timestamp = Date.now();
            _private.titleId.set(this, 'modal-title-' + timestamp);
            _private.descriptionId.set(this, 'modal-desc-' + timestamp);
            
            // Initialize error handler
            var errorHandler = new ErrorHandler({
                logLevel: options.debug ? 'debug' : 'error',
                enableRecovery: true
            });
            _private.errorHandler.set(this, errorHandler);
            
            // Initialize component
            this._initialize(options.container);
            
        } catch (error) {
            throw new ComponentError('AccessibleModal', 'constructor', error.message, error);
        }
    }

    /**
     * Shows the modal dialog
     * @param {Object} options - Show options
     * @param {string} [options.title] - Modal title
     * @param {string|HTMLElement} [options.content] - Modal content
     * @param {string} [options.type='dialog'] - Modal type (dialog, alert, confirm)
     * @param {Array} [options.buttons] - Custom buttons
     * @returns {Promise<any>} Promise that resolves with user action
     */
    show(options) {
        var self = this;
        options = options || {};
        
        return new Promise(function(resolve, reject) {
            try {
                if (_private.isVisible.get(self)) {
                    self.hide().then(function() {
                        self._showModal(options, resolve, reject);
                    });
                } else {
                    self._showModal(options, resolve, reject);
                }
            } catch (error) {
                reject(new ComponentError('AccessibleModal', 'show', error.message, error));
            }
        });
    }

    /**
     * Hides the modal dialog
     * @param {any} [result] - Result to resolve promise with
     * @returns {Promise<void>}
     */
    hide(result) {
        var self = this;
        result = result || null;
        
        return new Promise(function(resolve) {
            try {
                if (!_private.isVisible.get(self)) {
                    resolve();
                    return;
                }
                
                self._hideModal(result, resolve);
            } catch (error) {
                console.error('Error hiding modal:', error);
                resolve();
            }
        });
    }

    /**
     * Shows a confirm dialog
     * @param {string} message - Confirmation message
     * @param {string} [title='Confirm'] - Dialog title
     * @param {Object} [options] - Additional options
     * @returns {Promise<boolean>} Promise that resolves with user choice
     */
    confirm(message, title, options) {
        var self = this;
        title = title || 'Confirm';
        options = options || {};
        
        return new Promise(function(resolve) {
            self.show({
                title: title,
                content: '<div class="modal-message" role="status">' + self._escapeHtml(message) + '</div>',
                type: 'confirm',
                buttons: [
                    { text: 'OK', action: 'confirm', primary: true },
                    { text: 'Cancel', action: 'cancel' }
                ],
                ...options
            }).then(function(result) {
                resolve(result === 'confirm');
            });
        });
    }

    /**
     * Shows an alert dialog
     * @param {string} message - Alert message
     * @param {string} [title='Alert'] - Dialog title
     * @param {Object} [options] - Additional options
     * @returns {Promise<void>}
     */
    alert(message, title, options) {
        var self = this;
        title = title || 'Alert';
        options = options || {};
        
        return new Promise(function(resolve) {
            self.show({
                title: title,
                content: '<div class="modal-message" role="status">' + self._escapeHtml(message) + '</div>',
                type: 'alert',
                buttons: [
                    { text: 'OK', action: 'confirm', primary: true }
                ],
                ...options
            }).then(function() {
                resolve();
            });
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
    prompt(message, defaultValue, title, options) {
        var self = this;
        defaultValue = defaultValue || '';
        title = title || 'Input';
        options = options || {};
        
        return new Promise(function(resolve) {
            var inputId = 'modal-input-' + Date.now();
            var labelId = 'modal-label-' + Date.now();
            
            var content = [
                '<div class="modal-prompt">',
                '<label id="' + labelId + '" for="' + inputId + '" class="modal-prompt-label">',
                self._escapeHtml(message),
                '</label>',
                '<input type="text" id="' + inputId + '" class="modal-input" ',
                'value="' + self._escapeHtml(defaultValue) + '" ',
                'aria-labelledby="' + labelId + '" ',
                'aria-required="false" />',
                '</div>'
            ].join('');
            
            self.show({
                title: title,
                content: content,
                type: 'prompt',
                buttons: [
                    { text: 'OK', action: 'confirm', primary: true },
                    { text: 'Cancel', action: 'cancel' }
                ],
                ...options
            }).then(function(result) {
                if (result === 'confirm') {
                    var input = document.getElementById(inputId);
                    resolve(input ? input.value : null);
                } else {
                    resolve(null);
                }
            });
        });
    }

    /**
     * Checks if modal is visible
     * @returns {boolean} True if modal is visible
     */
    isVisible() {
        return _private.isVisible.get(this) || false;
    }

    /**
     * Gets the modal element
     * @returns {HTMLElement} Modal element
     */
    getElement() {
        return _private.element.get(this);
    }

    /**
     * Destroys the modal
     * @returns {Promise<void>}
     */
    destroy() {
        var self = this;
        
        return new Promise(function(resolve) {
            try {
                // Hide if visible
                if (_private.isVisible.get(self)) {
                    self.hide().then(function() {
                        self._cleanup();
                        resolve();
                    });
                } else {
                    self._cleanup();
                    resolve();
                }
            } catch (error) {
                console.error('Error destroying modal:', error);
                resolve();
            }
        });
    }

    /**
     * Initializes the modal
     * @param {HTMLElement|string} container - Container element or selector
     * @private
     */
    _initialize(container) {
        // Setup container
        this._setupContainer(container);
        
        // Create modal structure
        this._createModalStructure();
        
        // Setup accessibility
        this._setupAccessibility();
        
        // Setup event handlers
        this._setupEventHandlers();
        
        // Mark as initialized
        _private.state.get(this).initialized = true;
    }

    /**
     * Sets up the container
     * @param {HTMLElement|string} container - Container element or selector
     * @private
     */
    _setupContainer(container) {
        var element;
        
        if (typeof container === 'string') {
            element = document.querySelector(container);
            if (!element) {
                throw new Error('Container element not found: ' + container);
            }
        } else if (container && container.nodeType === Node.ELEMENT_NODE) {
            element = container;
        } else {
            // Default to body
            element = document.body;
        }
        
        _private.element.set(this, element);
    }

    /**
     * Creates the modal structure
     * @private
     */
    _createModalStructure() {
        var element = _private.element.get(this);
        if (!element) return;
        
        var titleId = _private.titleId.get(this);
        var descriptionId = _private.descriptionId.get(this);
        
        // Create overlay
        var overlay = document.createElement('div');
        overlay.className = 'accessible-modal-overlay';
        overlay.setAttribute('aria-hidden', 'true');
        overlay.style.display = 'none';
        _private.overlay.set(this, overlay);
        
        // Create dialog
        var dialog = document.createElement('div');
        dialog.className = 'accessible-modal-dialog';
        dialog.setAttribute('role', 'dialog');
        dialog.setAttribute('aria-modal', 'true');
        dialog.setAttribute('aria-labelledby', titleId);
        dialog.setAttribute('aria-describedby', descriptionId);
        dialog.tabIndex = -1;
        dialog.style.display = 'none';
        _private.dialog.set(this, dialog);
        
        // Create header
        var header = document.createElement('div');
        header.className = 'accessible-modal-header';
        header.setAttribute('role', 'banner');
        
        var title = document.createElement('h2');
        title.id = titleId;
        title.className = 'accessible-modal-title';
        
        var closeButton = document.createElement('button');
        closeButton.className = 'accessible-modal-close';
        closeButton.setAttribute('type', 'button');
        closeButton.setAttribute('aria-label', 'Close dialog');
        closeButton.innerHTML = '<span aria-hidden="true">&times;</span>';
        
        header.appendChild(title);
        header.appendChild(closeButton);
        _private.header.set(this, header);
        
        // Create content
        var content = document.createElement('div');
        content.id = descriptionId;
        content.className = 'accessible-modal-content';
        content.setAttribute('role', 'document');
        _private.content.set(this, content);
        
        // Create footer
        var footer = document.createElement('div');
        footer.className = 'accessible-modal-footer';
        footer.innerHTML = '<div class="accessible-modal-buttons" role="group" aria-label="Dialog actions"></div>';
        _private.footer.set(this, footer);
        
        // Assemble dialog
        dialog.appendChild(header);
        dialog.appendChild(content);
        dialog.appendChild(footer);
        
        // Add to container
        element.appendChild(overlay);
        element.appendChild(dialog);
        
        // Setup close button
        var self = this;
        closeButton.addEventListener('click', function() {
            self.hide('cancel');
        });
    }

    /**
     * Sets up accessibility features
     * @private
     */
    _setupAccessibility() {
        var config = _private.config.get(this);
        
        // Register with accessibility manager
        accessibility.registerComponent(this);
        
        // Create live region for announcements
        var liveRegion = accessibility.screenReader.createLiveRegion(
            'modal-announcements-' + Date.now(), 
            'polite'
        );
        _private.liveRegion.set(this, liveRegion);
        
        // Apply focus indicators to dialog
        accessibility.focusManager.addFocusIndicator(_private.dialog.get(this));
    }

    /**
     * Sets up event handlers
     * @private
     */
    _setupEventHandlers() {
        var self = this;
        var config = _private.config.get(this);
        
        // Keyboard handler
        var keyboardHandler = function(event) {
            if (!_private.isVisible.get(self)) return;
            
            if (event.keyCode === KeyCodes.ESCAPE && config.closeOnEscape) {
                event.preventDefault();
                self.hide('cancel');
            } else if (event.keyCode === KeyCodes.TAB && config.trapFocus) {
                self._handleTabKey(event);
            }
        };
        _private.keyboardHandler.set(this, keyboardHandler);
        
        // Click handler for overlay
        var clickHandler = function(event) {
            if (!_private.isVisible.get(self)) return;
            
            if (event.target === _private.overlay.get(self) && config.closeOnOverlayClick) {
                self.hide('cancel');
            }
        };
        _private.clickHandler.set(this, clickHandler);
        
        // Resize handler
        var resizeHandler = function() {
            if (_private.isVisible.get(self)) {
                self._updatePosition();
            }
        };
        _private.resizeHandler.set(this, resizeHandler);
        
        // Add event listeners
        document.addEventListener('keydown', keyboardHandler);
        _private.overlay.get(this).addEventListener('click', clickHandler);
        window.addEventListener('resize', resizeHandler);
    }

    /**
     * Shows the modal
     * @param {Object} options - Show options
     * @param {Function} resolve - Promise resolve function
     * @param {Function} reject - Promise reject function
     * @private
     */
    _showModal(options, resolve, reject) {
        var self = this;
        
        try {
            // Store promise functions
            _private.promiseResolve.set(this, resolve);
            _private.promiseReject.set(this, reject);
            
            // Setup content
            this._setupContent(options);
            
            // Save current focus
            var config = _private.config.get(this);
            if (config.restoreFocus) {
                _private.focusedElementBeforeModal.set(this, document.activeElement);
            }
            
            // Prevent body scroll
            if (config.preventScroll) {
                document.body.style.overflow = 'hidden';
            }
            
            // Show elements
            var overlay = _private.overlay.get(this);
            var dialog = _private.dialog.get(this);
            
            overlay.style.display = 'block';
            dialog.style.display = 'block';
            overlay.setAttribute('aria-hidden', 'false');
            
            // Update position
            this._updatePosition();
            
            // Setup focus trap
            if (config.trapFocus) {
                var focusTrap = accessibility.focusManager.trapFocus(dialog);
                _private.focusTrap.set(this, focusTrap);
            }
            
            // Animation
            var showPromise;
            if (config.animation.enabled && !this._shouldReduceMotion()) {
                showPromise = this._animateIn();
            } else {
                showPromise = Promise.resolve();
            }
            
            showPromise.then(function() {
                // Focus management
                if (config.focusFirstElement) {
                    self._focusFirstElement();
                }
                
                // Announce to screen readers
                if (config.announceOnOpen) {
                    var type = options.type || 'dialog';
                    var announcement = type + ' opened';
                    if (options.title) {
                        announcement += ': ' + options.title;
                    }
                    accessibility.announce(announcement, 'polite');
                }
                
                // Update state
                _private.isVisible.set(self, true);
                _private.state.get(self).visible = true;
                _private.state.get(self).type = options.type || 'dialog';
            });
            
        } catch (error) {
            reject(new ComponentError('AccessibleModal', '_showModal', error.message, error));
        }
    }

    /**
     * Hides the modal
     * @param {any} result - Result to resolve promise with
     * @param {Function} resolve - Promise resolve function
     * @private
     */
    _hideModal(result, resolve) {
        var self = this;
        var config = _private.config.get(this);
        
        // Release focus trap
        var focusTrap = _private.focusTrap.get(this);
        if (focusTrap) {
            focusTrap();
            _private.focusTrap.set(this, null);
        }
        
        // Animation
        var hidePromise;
        if (config.animation.enabled && !this._shouldReduceMotion()) {
            hidePromise = this._animateOut();
        } else {
            hidePromise = Promise.resolve();
        }
        
        hidePromise.then(function() {
            // Hide elements
            var overlay = _private.overlay.get(self);
            var dialog = _private.dialog.get(self);
            
            overlay.style.display = 'none';
            dialog.style.display = 'none';
            overlay.setAttribute('aria-hidden', 'true');
            
            // Restore body scroll
            if (config.preventScroll) {
                document.body.style.overflow = '';
            }
            
            // Restore focus
            if (config.restoreFocus) {
                var previousFocus = _private.focusedElementBeforeModal.get(self);
                if (previousFocus && previousFocus.focus) {
                    try {
                        previousFocus.focus();
                    } catch (error) {
                        // Focus restoration failed, focus document body
                        document.body.focus();
                    }
                }
                _private.focusedElementBeforeModal.set(self, null);
            }
            
            // Announce to screen readers
            if (config.announceOnClose) {
                var type = _private.state.get(self).type || 'dialog';
                accessibility.announce(type + ' closed', 'polite');
            }
            
            // Update state
            _private.isVisible.set(self, false);
            _private.state.get(self).visible = false;
            
            // Resolve promises
            var promiseResolve = _private.promiseResolve.get(self);
            if (promiseResolve) {
                promiseResolve(result);
                _private.promiseResolve.set(self, null);
                _private.promiseReject.set(self, null);
            }
            
            resolve();
        });
    }

    /**
     * Sets up modal content
     * @param {Object} options - Content options
     * @private
     */
    _setupContent(options) {
        var config = _private.config.get(this);
        
        // Set title
        var titleElement = _private.header.get(this).querySelector('.accessible-modal-title');
        if (titleElement && options.title) {
            titleElement.textContent = options.title;
        }
        
        // Set content
        var contentElement = _private.content.get(this);
        if (contentElement && options.content) {
            if (typeof options.content === 'string') {
                contentElement.innerHTML = options.content;
            } else if (options.content.nodeType) {
                contentElement.innerHTML = '';
                contentElement.appendChild(options.content);
            }
        }
        
        // Setup buttons
        this._setupButtons(options.buttons || [config.buttons.ok, config.buttons.cancel]);
        
        // Show/hide close button
        var closeButton = _private.header.get(this).querySelector('.accessible-modal-close');
        if (closeButton) {
            closeButton.style.display = config.showCloseButton ? 'block' : 'none';
        }
        
        // Update modal type for accessibility
        var type = options.type || 'dialog';
        var dialog = _private.dialog.get(this);
        if (type === 'alert') {
            dialog.setAttribute('role', 'alertdialog');
        } else {
            dialog.setAttribute('role', 'dialog');
        }
    }

    /**
     * Sets up modal buttons
     * @param {Array} buttons - Button configurations
     * @private
     */
    _setupButtons(buttons) {
        var buttonsContainer = _private.footer.get(this).querySelector('.accessible-modal-buttons');
        if (!buttonsContainer) return;
        
        buttonsContainer.innerHTML = '';
        
        var self = this;
        
        for (var i = 0; i < buttons.length; i++) {
            var buttonConfig = buttons[i];
            
            var button = document.createElement('button');
            button.type = 'button';
            button.className = 'accessible-modal-button';
            if (buttonConfig.primary) {
                button.className += ' accessible-modal-button-primary';
            }
            button.textContent = buttonConfig.text;
            
            // Add event listener
            (function(action) {
                button.addEventListener('click', function() {
                    self.hide(action);
                });
            })(buttonConfig.action);
            
            buttonsContainer.appendChild(button);
        }
    }

    /**
     * Updates modal position
     * @private
     */
    _updatePosition() {
        var dialog = _private.dialog.get(this);
        var config = _private.config.get(this);
        
        if (!dialog) return;
        
        if (config.position.centered) {
            dialog.style.position = 'fixed';
            dialog.style.top = '50%';
            dialog.style.left = '50%';
            dialog.style.transform = 'translate(-50%, -50%)';
        }
        
        // Apply size constraints
        dialog.style.maxWidth = config.size.maxWidth;
        dialog.style.maxHeight = config.size.maxHeight;
        dialog.style.minWidth = config.size.minWidth;
        dialog.style.minHeight = config.size.minHeight;
    }

    /**
     * Focuses the first element
     * @private
     */
    _focusFirstElement() {
        var dialog = _private.dialog.get(this);
        
        // Try to focus input first
        var input = dialog.querySelector('input, textarea, select');
        if (input && !input.disabled) {
            input.focus();
            if (input.select && input.type === 'text') {
                input.select();
            }
            return;
        }
        
        // Try to focus primary button
        var primaryButton = dialog.querySelector('.accessible-modal-button-primary');
        if (primaryButton && !primaryButton.disabled) {
            primaryButton.focus();
            return;
        }
        
        // Focus any button
        var button = dialog.querySelector('.accessible-modal-button');
        if (button && !button.disabled) {
            button.focus();
            return;
        }
        
        // Focus the dialog itself
        dialog.focus();
    }

    /**
     * Handles tab key for focus trapping
     * @param {KeyboardEvent} event - Keyboard event
     * @private
     */
    _handleTabKey(event) {
        var dialog = _private.dialog.get(this);
        var focusableElements = dialog.querySelectorAll(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        );
        
        var focusableArray = Array.from(focusableElements);
        var firstElement = focusableArray[0];
        var lastElement = focusableArray[focusableArray.length - 1];
        
        if (event.shiftKey) {
            // Shift + Tab
            if (document.activeElement === firstElement) {
                event.preventDefault();
                lastElement.focus();
            }
        } else {
            // Tab
            if (document.activeElement === lastElement) {
                event.preventDefault();
                firstElement.focus();
            }
        }
    }

    /**
     * Animates modal in
     * @returns {Promise<void>}
     * @private
     */
    _animateIn() {
        return animateOverlayAndDialog(this, {
            overlayStart: { opacity: '0' },
            overlayEnd: { opacity: '1' },
            dialogStart: {
                opacity: '0',
                transform: 'translate(-50%, -50%) scale(0.95)'
            },
            dialogEnd: {
                opacity: '1',
                transform: 'translate(-50%, -50%) scale(1)'
            },
            easing: 'ease-out'
        });
    }

    /**
     * Animates modal out
     * @returns {Promise<void>}
     * @private
     */
    _animateOut() {
        return animateOverlayAndDialog(this, {
            overlayStart: { opacity: '1' },
            overlayEnd: { opacity: '0' },
            dialogStart: {
                opacity: '1',
                transform: 'translate(-50%, -50%) scale(1)'
            },
            dialogEnd: {
                opacity: '0',
                transform: 'translate(-50%, -50%) scale(0.95)'
            },
            easing: 'ease-in'
        });
    }

    /**
     * Checks if motion should be reduced based on user preferences
     * @returns {boolean} True if motion should be reduced
     * @private
     */
    _shouldReduceMotion() {
        var config = _private.config.get(this);
        if (!config.animation.respectMotionPreference) return false;
        
        try {
            return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        } catch (error) {
            return false;
        }
    }

    /**
     * Escapes HTML to prevent XSS
     * @param {string} str - String to escape
     * @returns {string} Escaped string
     * @private
     */
    _escapeHtml(str) {
        if (typeof str !== 'string') return '';
        
        var div = document.createElement('div');
        div.textContent = str;
        return div.innerHTML;
    }

    /**
     * Cleans up the modal
     * @private
     */
    _cleanup() {
        // Remove event listeners
        var keyboardHandler = _private.keyboardHandler.get(this);
        var clickHandler = _private.clickHandler.get(this);
        var resizeHandler = _private.resizeHandler.get(this);
        
        if (keyboardHandler) {
            document.removeEventListener('keydown', keyboardHandler);
        }
        if (clickHandler) {
            var overlay = _private.overlay.get(this);
            if (overlay) {
                overlay.removeEventListener('click', clickHandler);
            }
        }
        if (resizeHandler) {
            window.removeEventListener('resize', resizeHandler);
        }
        
        // Release focus trap
        var focusTrap = _private.focusTrap.get(this);
        if (focusTrap) {
            focusTrap();
        }
        
        // Remove elements
        var overlay = _private.overlay.get(this);
        var dialog = _private.dialog.get(this);
        
        if (overlay && overlay.parentNode) {
            overlay.parentNode.removeChild(overlay);
        }
        if (dialog && dialog.parentNode) {
            dialog.parentNode.removeChild(dialog);
        }
        
        // Cleanup live region
        var liveRegion = _private.liveRegion.get(this);
        if (liveRegion && liveRegion.parentNode) {
            liveRegion.parentNode.removeChild(liveRegion);
        }
        
        // Unregister from accessibility manager
        accessibility.unregisterComponent(this);
        
        // Clear references
        _private.overlay.set(this, null);
        _private.dialog.set(this, null);
        _private.content.set(this, null);
        _private.header.set(this, null);
        _private.footer.set(this, null);
    }
}

// Export accessible modal
export { AccessibleModal };
export default AccessibleModal;
