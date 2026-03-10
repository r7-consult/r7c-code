/**
 * @fileoverview ProgressBar Component for OnlyOffice UI SDK
 * @description Progress bar component with various styles and animations
 * @see {@link https://api.onlyoffice.com/plugin/basic} OnlyOffice Plugin API
 * @see {@link /CODE_STANDARD.MD} Plugin Architecture Guide
 * @author OnlyOffice UI SDK Team
 * @version 1.0.0
 */

import { ComponentBase } from '../../core/component.js';

/**
 * ProgressBar Component Class
 * Provides progress bar functionality with animations and customization
 */
class ProgressBar extends ComponentBase {
    #progressBar = null;
    #progressTrack = null;
    #progressFill = null;
    #progressText = null;
    #currentValue = 0;
    #animationId = null;
    #updateTimer = null;
    #animationTimer = null;

    /**
     * Gets default configuration for ProgressBar
     * @returns {Object} Default configuration
     */
    getDefaultConfig() {
        return {
            min: 0,
            max: 100,
            value: 0,
            orientation: 'horizontal', // 'horizontal', 'vertical'
            variant: 'default', // 'default', 'thin', 'thick', 'rounded'
            color: 'primary', // 'primary', 'secondary', 'success', 'warning', 'error', 'info'
            showText: true,
            textPosition: 'inside', // 'inside', 'outside', 'top', 'bottom', 'left', 'right'
            textFormat: 'percentage', // 'percentage', 'value', 'fraction', 'custom'
            customTextFormatter: null,
            animation: {
                enabled: true,
                duration: 300,
                easing: 'ease-out',
                type: 'smooth' // 'smooth', 'step', 'bounce'
            },
            striped: false,
            animated: false,
            indeterminate: false,
            size: 'medium', // 'small', 'medium', 'large'
            theme: {
                useSDKTheme: true,
                customClass: null
            },
            accessibility: {
                label: 'Progress',
                role: 'progressbar',
                live: 'polite'
            },
            gradient: {
                enabled: false,
                colors: ['#4CAF50', '#45a049'],
                direction: 'to right'
            },
            segments: {
                enabled: false,
                count: 10,
                gap: 2
            },
            pulse: {
                enabled: false,
                duration: 1000
            }
        };
    }

    /**
     * Component-specific initialization
     * @returns {Promise<void>}
     */
    async onInitialize() {
        await this.#setupStateManagement();
        await this.#createProgressStructure();
        this.#log('info', 'ProgressBar initialized');
    }

    /**
     * Component-specific rendering
     * @returns {Promise<void>}
     */
    async onRender() {
        if (!this.getContainer()) {
            throw new Error('ProgressBar container not set');
        }

        await this.#applyConfiguration();
        await this.#applyTheme();
        await this.#updateProgress();
        
        this.#log('info', 'ProgressBar rendered');
    }

    /**
     * Component-specific destruction
     * @returns {Promise<void>}
     */
    async onDestroy() {
        this.#clearAnimations();
        this.#removeProgressStructure();
        this.#log('info', 'ProgressBar destroyed');
    }

    /**
     * Sets progress value
     * @param {number} value - New progress value
     * @param {boolean} [animate=true] - Whether to animate the change
     * @returns {Promise<void>}
     */
    async setValue(value, animate = true) {
        const config = this.getConfig();
        const clampedValue = Math.max(config.min, Math.min(config.max, value));
        
        if (clampedValue === this.#currentValue) return;

        const previousValue = this.#currentValue;
        this.#currentValue = clampedValue;

        if (animate && config.animation.enabled) {
            await this.#animateToValue(previousValue, clampedValue);
        } else {
            await this.#updateProgress();
        }

        // Update state
        await this.getStateManager()?.setState('progressBar.value', clampedValue);

        this.emit('progress-bar:value-changed', { 
            value: clampedValue, 
            previousValue,
            percentage: this.getPercentage() 
        });
    }

    /**
     * Gets current progress value
     * @returns {number} Current progress value
     */
    getValue() {
        return this.#currentValue;
    }

    /**
     * Gets progress percentage
     * @returns {number} Progress percentage (0-100)
     */
    getPercentage() {
        const config = this.getConfig();
        const range = config.max - config.min;
        if (range === 0) return 0;
        return ((this.#currentValue - config.min) / range) * 100;
    }

    /**
     * Increments progress value
     * @param {number} [amount=1] - Amount to increment
     * @returns {Promise<void>}
     */
    async increment(amount = 1) {
        await this.setValue(this.#currentValue + amount);
    }

    /**
     * Decrements progress value
     * @param {number} [amount=1] - Amount to decrement
     * @returns {Promise<void>}
     */
    async decrement(amount = 1) {
        await this.setValue(this.#currentValue - amount);
    }

    /**
     * Resets progress to minimum value
     * @returns {Promise<void>}
     */
    async reset() {
        await this.setValue(this.getConfig().min);
    }

    /**
     * Completes progress to maximum value
     * @returns {Promise<void>}
     */
    async complete() {
        await this.setValue(this.getConfig().max);
    }

    /**
     * Starts indeterminate progress
     * @returns {Promise<void>}
     */
    async startIndeterminate() {
        const config = this.getConfig();
        if (config.indeterminate) {
            this.#progressBar.classList.add('indeterminate');
            this.#progressFill.style.width = '';
            this.#progressFill.style.height = '';
            
            // Update accessibility
            this.#progressBar.removeAttribute('aria-valuenow');
            this.#progressBar.removeAttribute('aria-valuetext');
            
            this.emit('progress-bar:indeterminate-started');
        }
    }

    /**
     * Stops indeterminate progress
     * @returns {Promise<void>}
     */
    async stopIndeterminate() {
        this.#progressBar.classList.remove('indeterminate');
        await this.#updateProgress();
        this.emit('progress-bar:indeterminate-stopped');
    }

    /**
     * Updates progress text
     * @param {string} text - Custom text to display
     * @returns {Promise<void>}
     */
    async updateText(text) {
        if (this.#progressText) {
            this.#progressText.textContent = text;
        }
        this.emit('progress-bar:text-updated', { text });
    }

    /**
     * Pauses current animation
     * @returns {Promise<void>}
     */
    async pauseAnimation() {
        if (this.#animationId) {
            cancelAnimationFrame(this.#animationId);
            this.#animationId = null;
        }
        if (this.#updateTimer) {
            clearTimeout(this.#updateTimer);
            this.#updateTimer = null;
        }
        this.emit('progress-bar:animation-paused');
    }

    /**
     * Resumes paused animation
     * @returns {Promise<void>}
     */
    async resumeAnimation() {
        await this.#updateProgress();
        this.emit('progress-bar:animation-resumed');
    }

    /**
     * Sets up state management
     * @private
     */
    async #setupStateManagement() {
        const stateManager = this.getStateManager();
        if (!stateManager) return;

        // Subscribe to state changes
        stateManager.subscribe('progressBar.value', (value) => {
            if (value !== this.#currentValue) {
                this.setValue(value);
            }
        });

        // Initialize state
        await stateManager.setState('progressBar.initialized', true);
        await stateManager.setState('progressBar.value', this.getConfig().value);
    }

    /**
     * Creates progress bar structure
     * @private
     */
    async #createProgressStructure() {
        const container = this.getContainer();
        if (!container) return;

        const config = this.getConfig();

        // Create main progress bar
        this.#progressBar = document.createElement('div');
        this.#progressBar.className = 'progress-bar';
        this.#progressBar.setAttribute('role', config.accessibility.role);
        this.#progressBar.setAttribute('aria-label', config.accessibility.label);
        this.#progressBar.setAttribute('aria-live', config.accessibility.live);
        this.#progressBar.setAttribute('aria-valuemin', config.min);
        this.#progressBar.setAttribute('aria-valuemax', config.max);

        // Create progress track
        this.#progressTrack = document.createElement('div');
        this.#progressTrack.className = 'progress-track';

        // Create progress fill
        this.#progressFill = document.createElement('div');
        this.#progressFill.className = 'progress-fill';

        // Create progress text if enabled
        if (config.showText) {
            this.#progressText = document.createElement('div');
            this.#progressText.className = 'progress-text';
        }

        // Assemble structure
        this.#progressTrack.appendChild(this.#progressFill);
        this.#progressBar.appendChild(this.#progressTrack);
        
        if (this.#progressText) {
            if (config.textPosition === 'inside') {
                this.#progressFill.appendChild(this.#progressText);
            } else {
                this.#progressBar.appendChild(this.#progressText);
            }
        }

        // Add to container
        container.appendChild(this.#progressBar);

        // Set initial value
        this.#currentValue = config.value;
    }

    /**
     * Removes progress bar structure
     * @private
     */
    #removeProgressStructure() {
        if (this.#progressBar && this.#progressBar.parentNode) {
            this.#progressBar.parentNode.removeChild(this.#progressBar);
        }
        this.#progressBar = null;
        this.#progressTrack = null;
        this.#progressFill = null;
        this.#progressText = null;
    }

    /**
     * Applies configuration
     * @private
     */
    async #applyConfiguration() {
        const config = this.getConfig();
        
        if (this.#progressBar) {
            this.#progressBar.setAttribute('data-orientation', config.orientation);
            this.#progressBar.setAttribute('data-variant', config.variant);
            this.#progressBar.setAttribute('data-color', config.color);
            this.#progressBar.setAttribute('data-size', config.size);
            this.#progressBar.setAttribute('data-text-position', config.textPosition);
            
            if (config.striped) {
                this.#progressBar.classList.add('striped');
            }
            
            if (config.animated) {
                this.#progressBar.classList.add('animated');
            }
            
            if (config.indeterminate) {
                this.#progressBar.classList.add('indeterminate');
            }
            
            if (config.segments.enabled) {
                this.#progressBar.classList.add('segmented');
                this.#progressBar.style.setProperty('--segments-count', config.segments.count);
                this.#progressBar.style.setProperty('--segments-gap', `${config.segments.gap}px`);
            }
            
            if (config.pulse.enabled) {
                this.#progressBar.classList.add('pulse');
                this.#progressBar.style.setProperty('--pulse-duration', `${config.pulse.duration}ms`);
            }
            
            if (config.gradient.enabled) {
                this.#progressBar.classList.add('gradient');
                const gradient = `linear-gradient(${config.gradient.direction}, ${config.gradient.colors.join(', ')})`;
                this.#progressBar.style.setProperty('--gradient-background', gradient);
            }
        }
    }

    /**
     * Applies theme
     * @private
     */
    async #applyTheme() {
        const config = this.getConfig();
        
        if (config.theme.useSDKTheme && this.#progressBar) {
            this.#progressBar.classList.add('sdk-progress-bar');
        }
        
        if (config.theme.customClass && this.#progressBar) {
            this.#progressBar.classList.add(config.theme.customClass);
        }
    }

    /**
     * Updates progress display
     * @private
     */
    async #updateProgress() {
        if (!this.#progressBar) return;

        const config = this.getConfig();
        const percentage = this.getPercentage();

        // Update progress fill
        if (config.orientation === 'horizontal') {
            this.#progressFill.style.width = `${percentage}%`;
            this.#progressFill.style.height = '100%';
        } else {
            this.#progressFill.style.width = '100%';
            this.#progressFill.style.height = `${percentage}%`;
        }

        // Update accessibility attributes
        this.#progressBar.setAttribute('aria-valuenow', this.#currentValue);
        this.#progressBar.setAttribute('aria-valuetext', `${Math.round(percentage)}%`);

        // Update text
        if (this.#progressText) {
            const text = this.#formatText();
            this.#progressText.textContent = text;
        }

        // Emit update event
        this.emit('progress-bar:updated', { 
            value: this.#currentValue, 
            percentage 
        });
    }

    /**
     * Animates progress to target value
     * @param {number} fromValue - Starting value
     * @param {number} toValue - Target value
     * @returns {Promise<void>}
     * @private
     */
    async #animateToValue(fromValue, toValue) {
        const config = this.getConfig();
        const duration = config.animation.duration;
        const easing = this.#getEasingFunction(config.animation.easing);
        
        let startTime = null;
        
        return new Promise((resolve) => {
            const animate = (currentTime) => {
                if (!startTime) startTime = currentTime;
                
                const elapsed = currentTime - startTime;
                const progress = Math.min(elapsed / duration, 1);
                const easedProgress = easing(progress);
                
                const currentValue = fromValue + (toValue - fromValue) * easedProgress;
                
                // Update display without triggering events
                const tempValue = this.#currentValue;
                this.#currentValue = currentValue;
                this.#updateProgress();
                this.#currentValue = tempValue;
                
                if (progress < 1) {
                    this.#animationId = requestAnimationFrame(animate);
                } else {
                    this.#animationId = null;
                    this.#updateProgress();
                    resolve();
                }
            };
            
            this.#animationId = requestAnimationFrame(animate);
        });
    }

    /**
     * Gets easing function
     * @param {string} easing - Easing type
     * @returns {Function} Easing function
     * @private
     */
    #getEasingFunction(easing) {
        const easings = {
            'linear': t => t,
            'ease-in': t => t * t,
            'ease-out': t => t * (2 - t),
            'ease-in-out': t => t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t,
            'bounce': t => {
                if (t < 1/2.75) return 7.5625 * t * t;
                if (t < 2/2.75) return 7.5625 * (t -= 1.5/2.75) * t + 0.75;
                if (t < 2.5/2.75) return 7.5625 * (t -= 2.25/2.75) * t + 0.9375;
                return 7.5625 * (t -= 2.625/2.75) * t + 0.984375;
            }
        };
        
        return easings[easing] || easings['ease-out'];
    }

    /**
     * Formats progress text
     * @returns {string} Formatted text
     * @private
     */
    #formatText() {
        const config = this.getConfig();
        const percentage = this.getPercentage();
        
        if (config.customTextFormatter) {
            return config.customTextFormatter(this.#currentValue, percentage, config.min, config.max);
        }
        
        switch (config.textFormat) {
            case 'percentage':
                return `${Math.round(percentage)}%`;
            case 'value':
                return `${this.#currentValue}`;
            case 'fraction':
                return `${this.#currentValue}/${config.max}`;
            default:
                return `${Math.round(percentage)}%`;
        }
    }

    /**
     * Clears all animations
     * @private
     */
    #clearAnimations() {
        if (this.#animationId) {
            cancelAnimationFrame(this.#animationId);
            this.#animationId = null;
        }
        if (this.#updateTimer) {
            clearTimeout(this.#updateTimer);
            this.#updateTimer = null;
        }
        if (this.#animationTimer) {
            clearTimeout(this.#animationTimer);
            this.#animationTimer = null;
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
            const prefix = `[ProgressBar:${this.getId()}]`;
            console[level](prefix, message, ...args);
        }
    }
}

// Export ProgressBar class
if (typeof window !== 'undefined') {
    window.ProgressBar = ProgressBar;
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { ProgressBar };
}

export { ProgressBar };