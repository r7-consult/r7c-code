/**
 * @fileoverview WCAG 2.1 Accessibility Utilities for OnlyOffice UI SDK
 * @description Comprehensive accessibility support for legal compliance
 * @author OnlyOffice UI SDK Team
 * @version 1.0.0
 */

import '../utils/browser-compatibility.js'; // Ensure polyfills are loaded

/**
 * WCAG 2.1 compliance levels
 */
export const AccessibilityLevel = {
    A: 'A',
    AA: 'AA', 
    AAA: 'AAA'
};

/**
 * ARIA roles commonly used in the SDK
 */
export const AriaRoles = {
    // Interactive roles
    BUTTON: 'button',
    LINK: 'link',
    MENUITEM: 'menuitem',
    MENUITEMCHECKBOX: 'menuitemcheckbox',
    MENUITEMRADIO: 'menuitemradio',
    OPTION: 'option',
    TAB: 'tab',
    TEXTBOX: 'textbox',
    COMBOBOX: 'combobox',
    SLIDER: 'slider',
    SPINBUTTON: 'spinbutton',
    
    // Container roles
    MENU: 'menu',
    MENUBAR: 'menubar',
    TABLIST: 'tablist',
    TABPANEL: 'tabpanel',
    LISTBOX: 'listbox',
    TREE: 'tree',
    TREEITEM: 'treeitem',
    GRID: 'grid',
    GRIDCELL: 'gridcell',
    ROW: 'row',
    
    // Landmark roles
    BANNER: 'banner',
    MAIN: 'main',
    NAVIGATION: 'navigation',
    SEARCH: 'search',
    REGION: 'region',
    COMPLEMENTARY: 'complementary',
    CONTENTINFO: 'contentinfo',
    
    // Live region roles
    ALERT: 'alert',
    ALERTDIALOG: 'alertdialog',
    STATUS: 'status',
    LOG: 'log',
    MARQUEE: 'marquee',
    TIMER: 'timer',
    
    // Structure roles
    DIALOG: 'dialog',
    DOCUMENT: 'document',
    APPLICATION: 'application',
    PRESENTATION: 'presentation',
    NONE: 'none'
};

/**
 * ARIA properties and states
 */
export const AriaProperties = {
    // States
    CHECKED: 'aria-checked',
    DISABLED: 'aria-disabled',
    EXPANDED: 'aria-expanded',
    HIDDEN: 'aria-hidden',
    INVALID: 'aria-invalid',
    PRESSED: 'aria-pressed',
    SELECTED: 'aria-selected',
    
    // Properties
    LABEL: 'aria-label',
    LABELLEDBY: 'aria-labelledby',
    DESCRIBEDBY: 'aria-describedby',
    CONTROLS: 'aria-controls',
    OWNS: 'aria-owns',
    ACTIVEDESCENDANT: 'aria-activedescendant',
    HASPOPUP: 'aria-haspopup',
    LIVE: 'aria-live',
    ATOMIC: 'aria-atomic',
    RELEVANT: 'aria-relevant',
    BUSY: 'aria-busy',
    
    // Relationships
    SETSIZE: 'aria-setsize',
    POSINSET: 'aria-posinset',
    LEVEL: 'aria-level',
    
    // Input properties
    AUTOCOMPLETE: 'aria-autocomplete',
    MULTILINE: 'aria-multiline',
    MULTISELECTABLE: 'aria-multiselectable',
    READONLY: 'aria-readonly',
    REQUIRED: 'aria-required',
    
    // Range properties
    VALUEMAX: 'aria-valuemax',
    VALUEMIN: 'aria-valuemin',
    VALUENOW: 'aria-valuenow',
    VALUETEXT: 'aria-valuetext'
};

/**
 * Keyboard key codes for accessibility
 */
export const KeyCodes = {
    ENTER: 13,
    ESCAPE: 27,
    SPACE: 32,
    TAB: 9,
    ARROW_UP: 38,
    ARROW_DOWN: 40,
    ARROW_LEFT: 37,
    ARROW_RIGHT: 39,
    HOME: 36,
    END: 35,
    PAGE_UP: 33,
    PAGE_DOWN: 34,
    F10: 121
};

/**
 * Color contrast ratios for WCAG compliance
 */
export const ContrastRatios = {
    AA_NORMAL: 4.5,      // WCAG AA for normal text
    AA_LARGE: 3,         // WCAG AA for large text (18pt+ or 14pt+ bold)
    AAA_NORMAL: 7,       // WCAG AAA for normal text
    AAA_LARGE: 4.5       // WCAG AAA for large text
};

/**
 * Focus management utilities
 */
export class FocusManager {
    constructor() {
        this.focusableSelectors = [
            'a[href]',
            'button',
            'input',
            'textarea',
            'select',
            '[tabindex]:not([tabindex="-1"])',
            '[contenteditable]',
            'details summary'
        ].join(', ');
        
        this.trapStack = [];
    }

    /**
     * Gets all focusable elements within a container
     * @param {HTMLElement} container - Container element
     * @returns {NodeList} Focusable elements
     */
    getFocusableElements(container) {
        if (!container) return [];
        
        const elements = container.querySelectorAll(this.focusableSelectors);
        return Array.from(elements).filter(el => {
            return this.isElementVisible(el) && !el.disabled;
        });
    }

    /**
     * Checks if an element is visible
     * @param {HTMLElement} element - Element to check
     * @returns {boolean} True if visible
     */
    isElementVisible(element) {
        const style = window.getComputedStyle(element);
        return style.display !== 'none' && 
               style.visibility !== 'hidden' && 
               element.offsetParent !== null;
    }

    /**
     * Sets focus to an element with error handling
     * @param {HTMLElement} element - Element to focus
     * @returns {boolean} True if focus was set successfully
     */
    setFocus(element) {
        if (!element || typeof element.focus !== 'function') {
            return false;
        }
        
        try {
            element.focus();
            return document.activeElement === element;
        } catch (error) {
            console.warn('Failed to set focus:', error);
            return false;
        }
    }

    /**
     * Traps focus within a container (for modals, dialogs)
     * @param {HTMLElement} container - Container to trap focus in
     * @returns {Function} Function to release the focus trap
     */
    trapFocus(container) {
        if (!container) return () => {};
        
        const focusableElements = this.getFocusableElements(container);
        if (focusableElements.length === 0) return () => {};
        
        const firstElement = focusableElements[0];
        const lastElement = focusableElements[focusableElements.length - 1];
        
        const handleKeyDown = (event) => {
            if (event.key !== 'Tab') return;
            
            if (event.shiftKey) {
                // Shift + Tab
                if (document.activeElement === firstElement) {
                    event.preventDefault();
                    this.setFocus(lastElement);
                }
            } else {
                // Tab
                if (document.activeElement === lastElement) {
                    event.preventDefault();
                    this.setFocus(firstElement);
                }
            }
        };
        
        container.addEventListener('keydown', handleKeyDown);
        
        // Set initial focus
        this.setFocus(firstElement);
        
        // Store trap info
        const trap = {
            container: container,
            handler: handleKeyDown,
            previousFocus: document.activeElement
        };
        this.trapStack.push(trap);
        
        // Return release function
        return () => {
            const index = this.trapStack.indexOf(trap);
            if (index > -1) {
                this.trapStack.splice(index, 1);
            }
            
            container.removeEventListener('keydown', handleKeyDown);
            
            // Restore previous focus
            if (trap.previousFocus && trap.previousFocus.focus) {
                this.setFocus(trap.previousFocus);
            }
        };
    }

    /**
     * Creates a focus indicator for better visibility
     * @param {HTMLElement} element - Element to add indicator to
     * @param {Object} [options] - Indicator options
     */
    addFocusIndicator(element, options = {}) {
        if (!element) return;
        
        const defaults = {
            outlineColor: '#005fcc',
            outlineWidth: '2px',
            outlineStyle: 'solid',
            outlineOffset: '2px'
        };
        
        const config = Object.assign(defaults, options);
        
        const handleFocus = () => {
            element.style.outline = config.outlineWidth + ' ' + config.outlineStyle + ' ' + config.outlineColor;
            element.style.outlineOffset = config.outlineOffset;
        };
        
        const handleBlur = () => {
            element.style.outline = '';
            element.style.outlineOffset = '';
        };
        
        element.addEventListener('focus', handleFocus);
        element.addEventListener('blur', handleBlur);
        
        // Return cleanup function
        return () => {
            element.removeEventListener('focus', handleFocus);
            element.removeEventListener('blur', handleBlur);
        };
    }
}

/**
 * Screen reader utilities
 */
export class ScreenReaderSupport {
    constructor() {
        this.liveRegions = new Map();
        this.announceQueue = [];
        this.isAnnouncing = false;
    }

    /**
     * Creates a live region for screen reader announcements
     * @param {string} id - Unique ID for the live region
     * @param {string} [politeness='polite'] - ARIA live politeness setting
     * @returns {HTMLElement} Live region element
     */
    createLiveRegion(id, politeness = 'polite') {
        if (this.liveRegions.has(id)) {
            return this.liveRegions.get(id);
        }
        
        const liveRegion = document.createElement('div');
        liveRegion.id = id;
        liveRegion.setAttribute('aria-live', politeness);
        liveRegion.setAttribute('aria-atomic', 'true');
        liveRegion.style.position = 'absolute';
        liveRegion.style.left = '-10000px';
        liveRegion.style.width = '1px';
        liveRegion.style.height = '1px';
        liveRegion.style.overflow = 'hidden';
        
        document.body.appendChild(liveRegion);
        this.liveRegions.set(id, liveRegion);
        
        return liveRegion;
    }

    /**
     * Announces text to screen readers
     * @param {string} text - Text to announce
     * @param {string} [priority='polite'] - Announcement priority
     * @param {number} [delay=100] - Delay before announcement
     */
    announce(text, priority = 'polite', delay = 100) {
        if (!text || typeof text !== 'string') return;
        
        const regionId = 'sdk-live-region-' + priority;
        const liveRegion = this.createLiveRegion(regionId, priority);
        
        // Queue the announcement to prevent conflicts
        this.announceQueue.push({
            text: text,
            region: liveRegion,
            delay: delay
        });
        
        this.processAnnounceQueue();
    }

    /**
     * Processes the announcement queue
     * @private
     */
    processAnnounceQueue() {
        if (this.isAnnouncing || this.announceQueue.length === 0) {
            return;
        }
        
        this.isAnnouncing = true;
        const announcement = this.announceQueue.shift();
        
        setTimeout(() => {
            // Clear previous content
            announcement.region.textContent = '';
            
            // Brief delay for screen readers to register the change
            setTimeout(() => {
                announcement.region.textContent = announcement.text;
                
                // Mark as not announcing after a delay
                setTimeout(() => {
                    this.isAnnouncing = false;
                    this.processAnnounceQueue();
                }, 500);
            }, 50);
        }, announcement.delay);
    }

    /**
     * Announces form validation errors
     * @param {HTMLElement} field - Form field with error
     * @param {string} errorMessage - Error message
     */
    announceFieldError(field, errorMessage) {
        if (!field || !errorMessage) return;
        
        // Set aria-invalid
        field.setAttribute('aria-invalid', 'true');
        
        // Create or update error description
        const errorId = field.id + '-error';
        let errorElement = document.getElementById(errorId);
        
        if (!errorElement) {
            errorElement = document.createElement('div');
            errorElement.id = errorId;
            errorElement.setAttribute('role', 'alert');
            errorElement.className = 'sr-only error-message';
            field.parentNode.insertBefore(errorElement, field.nextSibling);
            
            // Link field to error description
            const describedBy = field.getAttribute('aria-describedby');
            field.setAttribute('aria-describedby', 
                describedBy ? describedBy + ' ' + errorId : errorId);
        }
        
        errorElement.textContent = errorMessage;
        this.announce('Error: ' + errorMessage, 'assertive');
    }

    /**
     * Clears field error state
     * @param {HTMLElement} field - Form field to clear
     */
    clearFieldError(field) {
        if (!field) return;
        
        field.removeAttribute('aria-invalid');
        
        const errorId = field.id + '-error';
        const errorElement = document.getElementById(errorId);
        if (errorElement) {
            errorElement.remove();
            
            // Update aria-describedby
            const describedBy = field.getAttribute('aria-describedby');
            if (describedBy) {
                const newDescribedBy = describedBy.split(' ')
                    .filter(id => id !== errorId)
                    .join(' ');
                    
                if (newDescribedBy) {
                    field.setAttribute('aria-describedby', newDescribedBy);
                } else {
                    field.removeAttribute('aria-describedby');
                }
            }
        }
    }

    /**
     * Destroys all live regions
     */
    destroy() {
        this.liveRegions.forEach(region => {
            if (region.parentNode) {
                region.parentNode.removeChild(region);
            }
        });
        this.liveRegions.clear();
        this.announceQueue = [];
    }
}

/**
 * Keyboard navigation utilities
 */
export class KeyboardNavigation {
    constructor() {
        this.navigationGroups = new Map();
    }

    /**
     * Creates keyboard navigation for a list of items
     * @param {HTMLElement} container - Container element
     * @param {string} itemSelector - Selector for navigable items
     * @param {Object} [options] - Navigation options
     * @returns {Function} Cleanup function
     */
    createListNavigation(container, itemSelector, options = {}) {
        if (!container) return () => {};
        
        const defaults = {
            circular: true,
            orientation: 'vertical', // 'vertical', 'horizontal', or 'both'
            activateOnFocus: false,
            skipDisabled: true
        };
        
        const config = Object.assign(defaults, options);
        
        const handleKeyDown = (event) => {
            const items = Array.from(container.querySelectorAll(itemSelector));
            const currentIndex = items.indexOf(event.target);
            
            if (currentIndex === -1) return;
            
            let nextIndex = currentIndex;
            let handled = false;
            
            switch (event.keyCode) {
                case KeyCodes.ARROW_DOWN:
                    if (config.orientation === 'vertical' || config.orientation === 'both') {
                        nextIndex = this.getNextIndex(items, currentIndex, 1, config);
                        handled = true;
                    }
                    break;
                    
                case KeyCodes.ARROW_UP:
                    if (config.orientation === 'vertical' || config.orientation === 'both') {
                        nextIndex = this.getNextIndex(items, currentIndex, -1, config);
                        handled = true;
                    }
                    break;
                    
                case KeyCodes.ARROW_RIGHT:
                    if (config.orientation === 'horizontal' || config.orientation === 'both') {
                        nextIndex = this.getNextIndex(items, currentIndex, 1, config);
                        handled = true;
                    }
                    break;
                    
                case KeyCodes.ARROW_LEFT:
                    if (config.orientation === 'horizontal' || config.orientation === 'both') {
                        nextIndex = this.getNextIndex(items, currentIndex, -1, config);
                        handled = true;
                    }
                    break;
                    
                case KeyCodes.HOME:
                    nextIndex = this.getNextIndex(items, -1, 1, config);
                    handled = true;
                    break;
                    
                case KeyCodes.END:
                    nextIndex = this.getNextIndex(items, items.length, -1, config);
                    handled = true;
                    break;
            }
            
            if (handled && nextIndex !== currentIndex && items[nextIndex]) {
                event.preventDefault();
                items[nextIndex].focus();
                
                if (config.activateOnFocus) {
                    items[nextIndex].click();
                }
            }
        };
        
        container.addEventListener('keydown', handleKeyDown);
        
        return () => {
            container.removeEventListener('keydown', handleKeyDown);
        };
    }

    /**
     * Gets the next valid index for navigation
     * @param {Array} items - Array of items
     * @param {number} currentIndex - Current index
     * @param {number} direction - Direction (1 or -1)
     * @param {Object} config - Configuration
     * @returns {number} Next index
     */
    getNextIndex(items, currentIndex, direction, config) {
        let nextIndex = currentIndex + direction;
        
        // Handle circular navigation
        if (config.circular) {
            if (nextIndex >= items.length) {
                nextIndex = 0;
            } else if (nextIndex < 0) {
                nextIndex = items.length - 1;
            }
        } else {
            nextIndex = Math.max(0, Math.min(items.length - 1, nextIndex));
        }
        
        // Skip disabled items
        if (config.skipDisabled && items[nextIndex]) {
            const item = items[nextIndex];
            if (item.disabled || item.getAttribute('aria-disabled') === 'true') {
                // Recursively find next valid item
                if (nextIndex !== currentIndex) {
                    return this.getNextIndex(items, nextIndex, direction, config);
                }
            }
        }
        
        return nextIndex;
    }

    /**
     * Adds keyboard support for custom buttons
     * @param {HTMLElement} element - Element to enhance
     * @param {Function} [clickHandler] - Click handler function
     * @returns {Function} Cleanup function
     */
    enhanceButton(element, clickHandler) {
        if (!element) return () => {};
        
        // Ensure proper role and tabindex
        if (!element.getAttribute('role')) {
            element.setAttribute('role', 'button');
        }
        
        if (!element.hasAttribute('tabindex')) {
            element.setAttribute('tabindex', '0');
        }
        
        const handleKeyDown = (event) => {
            if (event.keyCode === KeyCodes.ENTER || event.keyCode === KeyCodes.SPACE) {
                event.preventDefault();
                
                if (clickHandler) {
                    clickHandler(event);
                } else {
                    element.click();
                }
            }
        };
        
        element.addEventListener('keydown', handleKeyDown);
        
        return () => {
            element.removeEventListener('keydown', handleKeyDown);
        };
    }
}

/**
 * Color contrast utilities for WCAG compliance
 */
export class ColorContrastChecker {
    /**
     * Calculates the relative luminance of a color
     * @param {number} r - Red component (0-255)
     * @param {number} g - Green component (0-255)
     * @param {number} b - Blue component (0-255)
     * @returns {number} Relative luminance
     */
    getRelativeLuminance(r, g, b) {
        const [rs, gs, bs] = [r, g, b].map(c => {
            c = c / 255;
            return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
        });
        
        return 0.2126 * rs + 0.7152 * gs + 0.0722 * bs;
    }

    /**
     * Calculates contrast ratio between two colors
     * @param {string} color1 - First color (hex, rgb, or named)
     * @param {string} color2 - Second color (hex, rgb, or named)
     * @returns {number} Contrast ratio
     */
    getContrastRatio(color1, color2) {
        const rgb1 = this.parseColor(color1);
        const rgb2 = this.parseColor(color2);
        
        if (!rgb1 || !rgb2) return 0;
        
        const l1 = this.getRelativeLuminance(rgb1.r, rgb1.g, rgb1.b);
        const l2 = this.getRelativeLuminance(rgb2.r, rgb2.g, rgb2.b);
        
        const lighter = Math.max(l1, l2);
        const darker = Math.min(l1, l2);
        
        return (lighter + 0.05) / (darker + 0.05);
    }

    /**
     * Parses a color string to RGB values
     * @param {string} color - Color string
     * @returns {Object|null} RGB object or null if invalid
     */
    parseColor(color) {
        // Create a temporary element to parse the color
        const div = document.createElement('div');
        div.style.color = color;
        document.body.appendChild(div);
        
        const computedColor = window.getComputedStyle(div).color;
        document.body.removeChild(div);
        
        const match = computedColor.match(/rgb\((\d+),\s*(\d+),\s*(\d+)\)/);
        if (match) {
            return {
                r: parseInt(match[1]),
                g: parseInt(match[2]),
                b: parseInt(match[3])
            };
        }
        
        return null;
    }

    /**
     * Checks if color combination meets WCAG requirements
     * @param {string} foreground - Foreground color
     * @param {string} background - Background color
     * @param {string} [level='AA'] - WCAG level (A, AA, AAA)
     * @param {boolean} [isLargeText=false] - Is large text (18pt+ or 14pt+ bold)
     * @returns {Object} Compliance result
     */
    checkCompliance(foreground, background, level = 'AA', isLargeText = false) {
        const ratio = this.getContrastRatio(foreground, background);
        
        let required;
        if (level === 'AAA') {
            required = isLargeText ? ContrastRatios.AAA_LARGE : ContrastRatios.AAA_NORMAL;
        } else {
            required = isLargeText ? ContrastRatios.AA_LARGE : ContrastRatios.AA_NORMAL;
        }
        
        return {
            ratio: ratio,
            required: required,
            passes: ratio >= required,
            level: level,
            isLargeText: isLargeText
        };
    }
}

/**
 * Main accessibility manager
 */
export class AccessibilityManager {
    constructor(options = {}) {
        this.options = Object.assign({
            level: AccessibilityLevel.AA,
            enableFocusManagement: true,
            enableScreenReaderSupport: true,
            enableKeyboardNavigation: true,
            enableColorContrast: true,
            announceErrors: true,
            announceStateChanges: true
        }, options);
        
        this.focusManager = new FocusManager();
        this.screenReader = new ScreenReaderSupport();
        this.keyboardNav = new KeyboardNavigation();
        this.colorChecker = new ColorContrastChecker();
        
        this.components = new Set();
        this.initialized = false;
    }

    /**
     * Initializes the accessibility manager
     */
    initialize() {
        if (this.initialized) return;
        
        this.setupGlobalStyles();
        this.setupGlobalEventListeners();
        
        this.initialized = true;
        console.log('[Accessibility] WCAG 2.1 ' + this.options.level + ' support initialized');
    }

    /**
     * Registers a component for accessibility management
     * @param {Object} component - Component to register
     */
    registerComponent(component) {
        if (!component) return;
        
        this.components.add(component);
        
        // Apply accessibility enhancements
        if (component.element) {
            this.enhanceElement(component.element, component);
        }
    }

    /**
     * Unregisters a component
     * @param {Object} component - Component to unregister
     */
    unregisterComponent(component) {
        this.components.delete(component);
    }

    /**
     * Enhances an element with accessibility features
     * @param {HTMLElement} element - Element to enhance
     * @param {Object} [component] - Associated component
     */
    enhanceElement(element, component = null) {
        if (!element) return;
        
        // Add focus indicators
        if (this.options.enableFocusManagement) {
            this.focusManager.addFocusIndicator(element);
        }
        
        // Add keyboard navigation for interactive elements
        if (this.options.enableKeyboardNavigation) {
            if (element.getAttribute('role') === 'button' || element.tagName === 'BUTTON') {
                this.keyboardNav.enhanceButton(element);
            }
        }
        
        // Validate color contrast
        if (this.options.enableColorContrast) {
            this.validateElementContrast(element);
        }
    }

    /**
     * Validates color contrast for an element
     * @param {HTMLElement} element - Element to validate
     */
    validateElementContrast(element) {
        if (!element) return;
        
        const style = window.getComputedStyle(element);
        const color = style.color;
        const backgroundColor = style.backgroundColor;
        
        if (color && backgroundColor && backgroundColor !== 'transparent' && backgroundColor !== 'rgba(0, 0, 0, 0)') {
            const fontSize = parseFloat(style.fontSize);
            const fontWeight = style.fontWeight;
            const isLargeText = fontSize >= 18 || (fontSize >= 14 && (fontWeight === 'bold' || parseInt(fontWeight) >= 700));
            
            const compliance = this.colorChecker.checkCompliance(
                color, 
                backgroundColor, 
                this.options.level, 
                isLargeText
            );
            
            if (!compliance.passes) {
                console.warn('[Accessibility] Color contrast violation:', {
                    element: element,
                    ratio: compliance.ratio.toFixed(2),
                    required: compliance.required,
                    level: compliance.level
                });
            }
        }
    }

    /**
     * Sets up global accessibility styles
     * @private
     */
    setupGlobalStyles() {
        const style = document.createElement('style');
        style.textContent = `
            /* Screen reader only content */
            .sr-only {
                position: absolute !important;
                width: 1px !important;
                height: 1px !important;
                padding: 0 !important;
                margin: -1px !important;
                overflow: hidden !important;
                clip: rect(0, 0, 0, 0) !important;
                white-space: nowrap !important;
                border: 0 !important;
            }
            
            /* High contrast focus indicators */
            .sdk-focus-indicator {
                outline: 2px solid #005fcc !important;
                outline-offset: 2px !important;
            }
            
            /* Accessible error messages */
            .error-message {
                color: #d93025;
                font-size: 0.875em;
                margin-top: 0.25rem;
            }
            
            /* Skip links for keyboard navigation */
            .skip-link {
                position: absolute;
                top: -40px;
                left: 6px;
                background: #000;
                color: #fff;
                padding: 8px;
                text-decoration: none;
                z-index: 100000;
            }
            
            .skip-link:focus {
                top: 6px;
            }
            
            /* Reduced motion support */
            @media (prefers-reduced-motion: reduce) {
                *, *::before, *::after {
                    animation-duration: 0.01ms !important;
                    animation-iteration-count: 1 !important;
                    transition-duration: 0.01ms !important;
                }
            }
        `;
        
        document.head.appendChild(style);
    }

    /**
     * Sets up global event listeners for accessibility
     * @private
     */
    setupGlobalEventListeners() {
        // Handle escape key for modal/dialog dismissal
        document.addEventListener('keydown', (event) => {
            if (event.keyCode === KeyCodes.ESCAPE) {
                // Find the topmost modal/dialog
                const modals = document.querySelectorAll('[role="dialog"], [role="alertdialog"]');
                if (modals.length > 0) {
                    const topModal = modals[modals.length - 1];
                    const closeButton = topModal.querySelector('[data-dismiss]') || 
                                      topModal.querySelector('.close') ||
                                      topModal.querySelector('[aria-label*="close" i]');
                    
                    if (closeButton) {
                        closeButton.click();
                    }
                }
            }
        });
    }

    /**
     * Announces a message to screen readers
     * @param {string} message - Message to announce
     * @param {string} [priority='polite'] - Announcement priority
     */
    announce(message, priority = 'polite') {
        if (this.options.enableScreenReaderSupport) {
            this.screenReader.announce(message, priority);
        }
    }

    /**
     * Creates a focus trap for modals/dialogs
     * @param {HTMLElement} container - Container to trap focus in
     * @returns {Function} Function to release the trap
     */
    trapFocus(container) {
        if (this.options.enableFocusManagement) {
            return this.focusManager.trapFocus(container);
        }
        return () => {};
    }

    /**
     * Destroys the accessibility manager
     */
    destroy() {
        this.components.clear();
        this.screenReader.destroy();
        this.initialized = false;
    }
}

// Create default instance
export const accessibility = new AccessibilityManager();

// Auto-initialize when DOM is ready
if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => accessibility.initialize());
    } else {
        accessibility.initialize();
    }
}

export default {
    AccessibilityManager,
    FocusManager,
    ScreenReaderSupport,
    KeyboardNavigation,
    ColorContrastChecker,
    AccessibilityLevel,
    AriaRoles,
    AriaProperties,
    KeyCodes,
    ContrastRatios,
    accessibility
};