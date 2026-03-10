/**
 * @fileoverview Tooltip Component for OnlyOffice UI SDK
 * @description Tooltip component with positioning and interactive features
 * @see {@link https://api.onlyoffice.com/plugin/basic} OnlyOffice Plugin API
 * @see {@link /CODE_STANDARD.MD} Plugin Architecture Guide
 * @author OnlyOffice UI SDK Team
 * @version 1.0.0
 */

import { ComponentBase } from '../../core/component.js';

/**
 * Tooltip Component Class
 * Provides tooltip functionality with smart positioning and interactive content
 */
class Tooltip extends ComponentBase {
    #tooltip = null;
    #tooltipContent = null;
    #tooltipArrow = null;
    #isVisible = false;
    #currentTarget = null;
    #currentContent = null;
    #showTimer = null;
    #hideTimer = null;
    #mouseHandler = null;
    #focusHandler = null;
    #blurHandler = null;
    #scrollHandler = null;
    #resizeHandler = null;
    #observer = null;

    /**
     * Gets default configuration for Tooltip
     * @returns {Object} Default configuration
     */
    getDefaultConfig() {
        return {
            content: '',
            position: 'auto', // 'auto', 'top', 'bottom', 'left', 'right'
            trigger: 'hover', // 'hover', 'focus', 'click', 'manual'
            showDelay: 500,
            hideDelay: 300,
            maxWidth: 300,
            offset: 8,
            animation: {
                enabled: true,
                duration: 200,
                easing: 'ease-out'
            },
            arrow: {
                enabled: true,
                size: 8
            },
            positioning: {
                strategy: 'smart', // 'smart', 'fixed'
                boundary: 'viewport', // 'viewport', 'parent', 'none'
                flip: true,
                adjust: true
            },
            interactive: {
                enabled: false,
                hideOnClick: true,
                closeButton: false
            },
            accessibility: {
                role: 'tooltip',
                describedBy: true
            },
            theme: {
                useSDKTheme: true,
                customClass: null,
                variant: 'default' // 'default', 'light', 'dark', 'error', 'warning', 'success'
            },
            persistence: {
                enabled: false,
                hideOnScroll: true,
                hideOnResize: true,
                hideOnEscape: true
            },
            zIndex: 1000
        };
    }

    /**
     * Component-specific initialization
     * @returns {Promise<void>}
     */
    async onInitialize() {
        await this.#setupStateManagement();
        await this.#createTooltipStructure();
        await this.#setupEventHandlers();
        await this.#setupObserver();
        this.#log('info', 'Tooltip initialized');
    }

    /**
     * Component-specific rendering
     * @returns {Promise<void>}
     */
    async onRender() {
        if (!this.getContainer()) {
            throw new Error('Tooltip container not set');
        }

        await this.#applyConfiguration();
        await this.#applyTheme();
        
        this.#log('info', 'Tooltip rendered');
    }

    /**
     * Component-specific destruction
     * @returns {Promise<void>}
     */
    async onDestroy() {
        await this.hide();
        this.#removeEventHandlers();
        this.#destroyObserver();
        this.#removeTooltipStructure();
        this.#log('info', 'Tooltip destroyed');
    }

    /**
     * Shows the tooltip
     * @param {Object} options - Show options
     * @param {HTMLElement} options.target - Target element
     * @param {string} [options.content] - Tooltip content
     * @param {string} [options.position] - Tooltip position
     * @param {Object} [options.data] - Additional data
     * @returns {Promise<void>}
     */
    async show(options = {}) {
        if (!options.target) {
            throw new Error('Target element is required');
        }

        // Clear existing timers
        this.#clearTimers();

        // Set current context
        this.#currentTarget = options.target;
        this.#currentContent = options.content || this.getConfig().content;

        // Update content
        await this.#updateContent();

        // Position tooltip
        await this.#positionTooltip(options.position);

        // Show tooltip
        await this.#showTooltip();

        // Set up accessibility
        await this.#setupAccessibility();

        this.emit('tooltip:show', { 
            target: this.#currentTarget, 
            content: this.#currentContent,
            data: options.data
        });
    }

    /**
     * Hides the tooltip
     * @returns {Promise<void>}
     */
    async hide() {
        if (!this.#isVisible) return;

        // Clear timers
        this.#clearTimers();

        // Hide tooltip
        await this.#hideTooltip();

        // Clean up accessibility
        await this.#cleanupAccessibility();

        // Clear current context
        this.#currentTarget = null;
        this.#currentContent = null;

        this.emit('tooltip:hide');
    }

    /**
     * Updates tooltip content
     * @param {string} content - New content
     * @returns {Promise<void>}
     */
    async updateContent(content) {
        this.#currentContent = content;
        await this.#updateContent();
        
        if (this.#isVisible) {
            await this.#positionTooltip();
        }

        this.emit('tooltip:content-updated', { content });
    }

    /**
     * Attaches tooltip to a target element
     * @param {HTMLElement} target - Target element
     * @param {string|Object} content - Tooltip content or options
     * @returns {Promise<void>}
     */
    async attachTo(target, content) {
        if (!target) {
            throw new Error('Target element is required');
        }

        const config = this.getConfig();
        const tooltipContent = typeof content === 'string' ? content : content.content;
        const options = typeof content === 'object' ? content : {};

        // Store tooltip data on target
        target.setAttribute('data-tooltip-content', tooltipContent);
        target.setAttribute('data-tooltip-id', this.getId());

        // Set up trigger event listeners
        switch (config.trigger) {
            case 'hover':
                target.addEventListener('mouseenter', (e) => this.#handleMouseEnter(e));
                target.addEventListener('mouseleave', (e) => this.#handleMouseLeave(e));
                break;
            case 'focus':
                target.addEventListener('focusin', (e) => this.#handleFocusIn(e));
                target.addEventListener('focusout', (e) => this.#handleFocusOut(e));
                break;
            case 'click':
                target.addEventListener('click', (e) => this.#handleClick(e));
                break;
        }

        this.emit('tooltip:attached', { target, content: tooltipContent });
    }

    /**
     * Detaches tooltip from a target element
     * @param {HTMLElement} target - Target element
     * @returns {Promise<void>}
     */
    async detachFrom(target) {
        if (!target) return;

        // Remove tooltip data
        target.removeAttribute('data-tooltip-content');
        target.removeAttribute('data-tooltip-id');

        // Remove event listeners (clone and replace to remove all listeners)
        const newTarget = target.cloneNode(true);
        target.parentNode.replaceChild(newTarget, target);

        this.emit('tooltip:detached', { target });
    }

    /**
     * Checks if tooltip is visible
     * @returns {boolean} True if tooltip is visible
     */
    isVisible() {
        return this.#isVisible;
    }

    /**
     * Gets current target element
     * @returns {HTMLElement|null} Current target element
     */
    getCurrentTarget() {
        return this.#currentTarget;
    }

    /**
     * Gets current content
     * @returns {string|null} Current content
     */
    getCurrentContent() {
        return this.#currentContent;
    }

    /**
     * Sets up state management
     * @private
     */
    async #setupStateManagement() {
        const stateManager = this.getStateManager();
        if (!stateManager) return;

        // Subscribe to state changes
        stateManager.subscribe('tooltip.visible', (visible) => {
            if (visible !== this.#isVisible) {
                if (visible) {
                    // External show request would need target
                } else {
                    this.hide();
                }
            }
        });

        // Initialize state
        await stateManager.setState('tooltip.initialized', true);
    }

    /**
     * Creates tooltip structure
     * @private
     */
    async #createTooltipStructure() {
        const container = this.getContainer();
        if (!container) return;

        const config = this.getConfig();

        // Create tooltip element
        this.#tooltip = document.createElement('div');
        this.#tooltip.className = 'tooltip';
        this.#tooltip.setAttribute('role', config.accessibility.role);
        this.#tooltip.style.display = 'none';
        this.#tooltip.style.position = 'absolute';
        this.#tooltip.style.zIndex = config.zIndex;

        // Create tooltip content
        this.#tooltipContent = document.createElement('div');
        this.#tooltipContent.className = 'tooltip-content';

        // Create arrow if enabled
        if (config.arrow.enabled) {
            this.#tooltipArrow = document.createElement('div');
            this.#tooltipArrow.className = 'tooltip-arrow';
        }

        // Add close button if interactive
        if (config.interactive.enabled && config.interactive.closeButton) {
            const closeButton = document.createElement('button');
            closeButton.className = 'tooltip-close';
            closeButton.innerHTML = '×';
            closeButton.setAttribute('aria-label', 'Close tooltip');
            closeButton.addEventListener('click', () => this.hide());
            this.#tooltipContent.appendChild(closeButton);
        }

        // Assemble tooltip
        this.#tooltip.appendChild(this.#tooltipContent);
        if (this.#tooltipArrow) {
            this.#tooltip.appendChild(this.#tooltipArrow);
        }

        // Add to container
        container.appendChild(this.#tooltip);
    }

    /**
     * Removes tooltip structure
     * @private
     */
    #removeTooltipStructure() {
        if (this.#tooltip && this.#tooltip.parentNode) {
            this.#tooltip.parentNode.removeChild(this.#tooltip);
        }
        this.#tooltip = null;
        this.#tooltipContent = null;
        this.#tooltipArrow = null;
    }

    /**
     * Sets up event handlers
     * @private
     */
    async #setupEventHandlers() {
        const config = this.getConfig();

        // Global handlers for persistence
        if (config.persistence.hideOnScroll) {
            this.#scrollHandler = () => {
                if (this.#isVisible) this.hide();
            };
            window.addEventListener('scroll', this.#scrollHandler, true);
        }

        if (config.persistence.hideOnResize) {
            this.#resizeHandler = () => {
                if (this.#isVisible) this.hide();
            };
            window.addEventListener('resize', this.#resizeHandler);
        }

        if (config.persistence.hideOnEscape) {
            document.addEventListener('keydown', (event) => {
                if (event.key === 'Escape' && this.#isVisible) {
                    this.hide();
                }
            });
        }

        // Interactive tooltip handlers
        if (config.interactive.enabled) {
            this.#tooltip.addEventListener('mouseenter', () => {
                this.#clearTimers();
            });

            this.#tooltip.addEventListener('mouseleave', () => {
                this.#scheduleHide();
            });

            if (config.interactive.hideOnClick) {
                this.#tooltip.addEventListener('click', (event) => {
                    if (!event.target.closest('.tooltip-close')) {
                        this.hide();
                    }
                });
            }
        }
    }

    /**
     * Removes event handlers
     * @private
     */
    #removeEventHandlers() {
        if (this.#scrollHandler) {
            window.removeEventListener('scroll', this.#scrollHandler, true);
        }
        if (this.#resizeHandler) {
            window.removeEventListener('resize', this.#resizeHandler);
        }
    }

    /**
     * Sets up mutation observer
     * @private
     */
    async #setupObserver() {
        if (typeof MutationObserver === 'undefined') return;

        this.#observer = new MutationObserver((mutations) => {
            mutations.forEach((mutation) => {
                if (mutation.type === 'childList') {
                    // Check if current target was removed
                    if (this.#currentTarget && !document.contains(this.#currentTarget)) {
                        this.hide();
                    }
                }
            });
        });

        this.#observer.observe(document.body, {
            childList: true,
            subtree: true
        });
    }

    /**
     * Destroys mutation observer
     * @private
     */
    #destroyObserver() {
        if (this.#observer) {
            this.#observer.disconnect();
            this.#observer = null;
        }
    }

    /**
     * Handles mouse enter event
     * @param {Event} event - Mouse enter event
     * @private
     */
    #handleMouseEnter(event) {
        const target = event.currentTarget;
        const content = target.getAttribute('data-tooltip-content');
        
        this.#clearTimers();
        this.#scheduleShow(target, content);
    }

    /**
     * Handles mouse leave event
     * @param {Event} event - Mouse leave event
     * @private
     */
    #handleMouseLeave(event) {
        this.#clearTimers();
        this.#scheduleHide();
    }

    /**
     * Handles focus in event
     * @param {Event} event - Focus in event
     * @private
     */
    #handleFocusIn(event) {
        const target = event.currentTarget;
        const content = target.getAttribute('data-tooltip-content');
        
        this.#clearTimers();
        this.show({ target, content });
    }

    /**
     * Handles focus out event
     * @param {Event} event - Focus out event
     * @private
     */
    #handleFocusOut(event) {
        this.#clearTimers();
        this.hide();
    }

    /**
     * Handles click event
     * @param {Event} event - Click event
     * @private
     */
    #handleClick(event) {
        const target = event.currentTarget;
        const content = target.getAttribute('data-tooltip-content');
        
        if (this.#isVisible && this.#currentTarget === target) {
            this.hide();
        } else {
            this.show({ target, content });
        }
    }

    /**
     * Schedules showing tooltip
     * @param {HTMLElement} target - Target element
     * @param {string} content - Tooltip content
     * @private
     */
    #scheduleShow(target, content) {
        const config = this.getConfig();
        
        this.#showTimer = setTimeout(() => {
            this.show({ target, content });
        }, config.showDelay);
    }

    /**
     * Schedules hiding tooltip
     * @private
     */
    #scheduleHide() {
        const config = this.getConfig();
        
        this.#hideTimer = setTimeout(() => {
            this.hide();
        }, config.hideDelay);
    }

    /**
     * Clears all timers
     * @private
     */
    #clearTimers() {
        if (this.#showTimer) {
            clearTimeout(this.#showTimer);
            this.#showTimer = null;
        }
        if (this.#hideTimer) {
            clearTimeout(this.#hideTimer);
            this.#hideTimer = null;
        }
    }

    /**
     * Updates tooltip content
     * @private
     */
    async #updateContent() {
        if (!this.#tooltipContent) return;

        // Clear existing content
        const closeButton = this.#tooltipContent.querySelector('.tooltip-close');
        this.#tooltipContent.innerHTML = '';

        // Add new content
        if (typeof this.#currentContent === 'string') {
            this.#tooltipContent.innerHTML = this.#escapeHtml(this.#currentContent);
        } else if (this.#currentContent instanceof HTMLElement) {
            this.#tooltipContent.appendChild(this.#currentContent);
        }

        // Re-add close button if it existed
        if (closeButton) {
            this.#tooltipContent.appendChild(closeButton);
        }
    }

    /**
     * Positions tooltip relative to target
     * @param {string} [preferredPosition] - Preferred position
     * @private
     */
    async #positionTooltip(preferredPosition = null) {
        if (!this.#tooltip || !this.#currentTarget) return;

        const config = this.getConfig();
        const position = preferredPosition || config.position;

        // Make tooltip visible but hidden to calculate dimensions
        this.#tooltip.style.visibility = 'hidden';
        this.#tooltip.style.display = 'block';

        const targetRect = this.#currentTarget.getBoundingClientRect();
        const tooltipRect = this.#tooltip.getBoundingClientRect();
        const viewportWidth = window.innerWidth;
        const viewportHeight = window.innerHeight;

        let finalPosition = position;
        let x = 0;
        let y = 0;

        // Calculate position based on preference
        const positions = this.#calculatePositions(targetRect, tooltipRect, config.offset);

        if (position === 'auto' || config.positioning.strategy === 'smart') {
            // Find best position that fits in viewport
            finalPosition = this.#findBestPosition(positions, viewportWidth, viewportHeight);
        }

        const coords = positions[finalPosition] || positions.top;
        x = coords.x;
        y = coords.y;

        // Apply boundary constraints
        if (config.positioning.boundary === 'viewport') {
            x = Math.max(0, Math.min(x, viewportWidth - tooltipRect.width));
            y = Math.max(0, Math.min(y, viewportHeight - tooltipRect.height));
        }

        // Set final position
        this.#tooltip.style.left = `${x}px`;
        this.#tooltip.style.top = `${y}px`;

        // Position arrow
        if (this.#tooltipArrow) {
            this.#positionArrow(finalPosition, targetRect, tooltipRect);
        }

        // Update position class
        this.#tooltip.setAttribute('data-position', finalPosition);
        this.#tooltip.style.visibility = 'visible';
    }

    /**
     * Calculates all possible positions
     * @param {DOMRect} targetRect - Target element bounds
     * @param {DOMRect} tooltipRect - Tooltip element bounds
     * @param {number} offset - Offset distance
     * @returns {Object} Position coordinates
     * @private
     */
    #calculatePositions(targetRect, tooltipRect, offset) {
        return {
            top: {
                x: targetRect.left + (targetRect.width - tooltipRect.width) / 2,
                y: targetRect.top - tooltipRect.height - offset
            },
            bottom: {
                x: targetRect.left + (targetRect.width - tooltipRect.width) / 2,
                y: targetRect.bottom + offset
            },
            left: {
                x: targetRect.left - tooltipRect.width - offset,
                y: targetRect.top + (targetRect.height - tooltipRect.height) / 2
            },
            right: {
                x: targetRect.right + offset,
                y: targetRect.top + (targetRect.height - tooltipRect.height) / 2
            }
        };
    }

    /**
     * Finds best position that fits in viewport
     * @param {Object} positions - All position coordinates
     * @param {number} viewportWidth - Viewport width
     * @param {number} viewportHeight - Viewport height
     * @returns {string} Best position
     * @private
     */
    #findBestPosition(positions, viewportWidth, viewportHeight) {
        const tooltipRect = this.#tooltip.getBoundingClientRect();
        
        // Check each position to see if it fits
        for (const [position, coords] of Object.entries(positions)) {
            const fitsX = coords.x >= 0 && coords.x + tooltipRect.width <= viewportWidth;
            const fitsY = coords.y >= 0 && coords.y + tooltipRect.height <= viewportHeight;
            
            if (fitsX && fitsY) {
                return position;
            }
        }

        // Default to top if none fit perfectly
        return 'top';
    }

    /**
     * Positions arrow element
     * @param {string} position - Tooltip position
     * @param {DOMRect} targetRect - Target element bounds
     * @param {DOMRect} tooltipRect - Tooltip element bounds
     * @private
     */
    #positionArrow(position, targetRect, tooltipRect) {
        if (!this.#tooltipArrow) return;

        const config = this.getConfig();
        const arrowSize = config.arrow.size;

        // Reset arrow styles
        this.#tooltipArrow.style.left = '';
        this.#tooltipArrow.style.top = '';
        this.#tooltipArrow.style.right = '';
        this.#tooltipArrow.style.bottom = '';

        switch (position) {
            case 'top':
                this.#tooltipArrow.style.left = '50%';
                this.#tooltipArrow.style.bottom = `-${arrowSize}px`;
                this.#tooltipArrow.style.transform = 'translateX(-50%)';
                break;
            case 'bottom':
                this.#tooltipArrow.style.left = '50%';
                this.#tooltipArrow.style.top = `-${arrowSize}px`;
                this.#tooltipArrow.style.transform = 'translateX(-50%)';
                break;
            case 'left':
                this.#tooltipArrow.style.top = '50%';
                this.#tooltipArrow.style.right = `-${arrowSize}px`;
                this.#tooltipArrow.style.transform = 'translateY(-50%)';
                break;
            case 'right':
                this.#tooltipArrow.style.top = '50%';
                this.#tooltipArrow.style.left = `-${arrowSize}px`;
                this.#tooltipArrow.style.transform = 'translateY(-50%)';
                break;
        }
    }

    /**
     * Shows tooltip with animation
     * @private
     */
    async #showTooltip() {
        if (!this.#tooltip || this.#isVisible) return;

        const config = this.getConfig();

        this.#tooltip.style.display = 'block';
        this.#isVisible = true;

        // Animation
        if (config.animation.enabled) {
            this.#tooltip.style.opacity = '0';
            this.#tooltip.style.transform = 'scale(0.8)';
            this.#tooltip.style.transition = `opacity ${config.animation.duration}ms ${config.animation.easing}, transform ${config.animation.duration}ms ${config.animation.easing}`;

            // Force reflow
            this.#tooltip.offsetHeight;

            this.#tooltip.style.opacity = '1';
            this.#tooltip.style.transform = 'scale(1)';
        }

        // Update state
        await this.getStateManager()?.setState('tooltip.visible', true);
    }

    /**
     * Hides tooltip with animation
     * @private
     */
    async #hideTooltip() {
        if (!this.#tooltip || !this.#isVisible) return;

        const config = this.getConfig();

        if (config.animation.enabled) {
            this.#tooltip.style.opacity = '0';
            this.#tooltip.style.transform = 'scale(0.8)';

            setTimeout(() => {
                if (this.#tooltip) {
                    this.#tooltip.style.display = 'none';
                    this.#tooltip.style.transition = '';
                }
            }, config.animation.duration);
        } else {
            this.#tooltip.style.display = 'none';
        }

        this.#isVisible = false;

        // Update state
        await this.getStateManager()?.setState('tooltip.visible', false);
    }

    /**
     * Sets up accessibility attributes
     * @private
     */
    async #setupAccessibility() {
        const config = this.getConfig();
        
        if (config.accessibility.describedBy && this.#currentTarget) {
            const tooltipId = `tooltip-${this.getId()}`;
            this.#tooltip.id = tooltipId;
            this.#currentTarget.setAttribute('aria-describedby', tooltipId);
        }
    }

    /**
     * Cleans up accessibility attributes
     * @private
     */
    async #cleanupAccessibility() {
        if (this.#currentTarget) {
            this.#currentTarget.removeAttribute('aria-describedby');
        }
        if (this.#tooltip) {
            this.#tooltip.removeAttribute('id');
        }
    }

    /**
     * Applies configuration
     * @private
     */
    async #applyConfiguration() {
        const config = this.getConfig();
        
        if (this.#tooltip) {
            this.#tooltip.style.maxWidth = `${config.maxWidth}px`;
            this.#tooltip.setAttribute('data-variant', config.theme.variant);
        }
    }

    /**
     * Applies theme
     * @private
     */
    async #applyTheme() {
        const config = this.getConfig();
        
        if (config.theme.useSDKTheme && this.#tooltip) {
            this.#tooltip.classList.add('sdk-tooltip');
        }
        
        if (config.theme.customClass && this.#tooltip) {
            this.#tooltip.classList.add(config.theme.customClass);
        }
    }

    /**
     * Escapes HTML characters
     * @param {string} text - Text to escape
     * @returns {string} Escaped text
     * @private
     */
    #escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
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
            const prefix = `[Tooltip:${this.getId()}]`;
            console[level](prefix, message, ...args);
        }
    }
}

// Export Tooltip class
if (typeof window !== 'undefined') {
    window.Tooltip = Tooltip;
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { Tooltip };
}

export { Tooltip };