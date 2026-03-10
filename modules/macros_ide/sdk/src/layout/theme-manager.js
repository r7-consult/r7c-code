/**
 * @fileoverview Theme Manager for OnlyOffice UI SDK
 * @description Handles theme management and integration with OnlyOffice themes
 * @see {@link https://api.onlyoffice.com/plugin/basic} OnlyOffice Plugin API
 * @see {@link /CODE_STANDARD.MD} Plugin Architecture Guide
 * @author OnlyOffice UI SDK Team
 * @version 1.0.0
 */

/**
 * Theme Manager Class
 * Handles theme detection, switching, and CSS variable management
 */
class ThemeManager {
    #currentTheme = 'light';
    #themes = new Map();
    #cssVariables = new Map();
    #observers = new Set();
    #debugMode = false;
    #styleElement = null;

    /**
     * Creates a new theme manager instance
     * @param {Object} config - Theme manager configuration
     * @param {boolean} [config.debug=false] - Enable debug mode
     * @param {string} [config.defaultTheme='light'] - Default theme
     */
    constructor(config = {}) {
        this.#debugMode = config.debug || false;
        this.#currentTheme = config.defaultTheme || 'light';
        
        this.#initializeDefaultThemes();
        this.#initializeStyleElement();
        
        this.#log('info', 'Theme manager created');
    }

    /**
     * Initializes the theme manager
     * @returns {Promise<void>}
     */
    async initialize() {
        this.#log('info', 'Initializing theme manager...');
        
        // Detect initial theme
        this.#detectInitialTheme();
        
        // Setup OnlyOffice theme integration
        await this.#setupOnlyOfficeIntegration();
        
        // Setup system theme detection
        this.#setupSystemThemeDetection();
        
        // Apply initial theme
        await this.applyTheme(this.#currentTheme);
        
        this.#log('info', 'Theme manager initialized');
    }

    /**
     * Registers a theme
     * @param {string} name - Theme name
     * @param {Object} theme - Theme configuration
     * @param {Object} theme.colors - Color definitions
     * @param {Object} theme.typography - Typography settings
     * @param {Object} theme.spacing - Spacing values
     * @param {Object} theme.components - Component-specific styles
     */
    registerTheme(name, theme) {
        if (!name || typeof name !== 'string') {
            throw new Error('Theme name must be a non-empty string');
        }

        if (!theme || typeof theme !== 'object') {
            throw new Error('Theme must be an object');
        }

        this.#themes.set(name, this.#normalizeTheme(theme));
        this.#log('debug', `Theme registered: ${name}`);
    }

    /**
     * Gets a registered theme
     * @param {string} name - Theme name
     * @returns {Object|null} Theme object or null if not found
     */
    getTheme(name) {
        return this.#themes.get(name) || null;
    }

    /**
     * Gets all registered theme names
     * @returns {Array<string>} Array of theme names
     */
    getThemeNames() {
        return Array.from(this.#themes.keys());
    }

    /**
     * Gets the current theme name
     * @returns {string} Current theme name
     */
    getCurrentTheme() {
        return this.#currentTheme;
    }

    /**
     * Applies a theme
     * @param {string} name - Theme name
     * @returns {Promise<void>}
     */
    async applyTheme(name) {
        const theme = this.#themes.get(name);
        if (!theme) {
            throw new Error(`Theme not found: ${name}`);
        }

        this.#log('info', `Applying theme: ${name}`);

        // Update current theme
        this.#currentTheme = name;

        // Generate CSS variables
        await this.#generateCSSVariables(theme);

        // Apply CSS variables to DOM
        this.#applyCSSVariables();

        // Update body class
        this.#updateBodyClass(name);

        // Notify observers
        this.#notifyObservers(name, theme);

        this.#log('info', `Theme applied: ${name}`);
    }

    /**
     * Updates theme based on OnlyOffice theme data
     * @param {Object} onlyOfficeTheme - OnlyOffice theme data
     * @returns {Promise<void>}
     */
    async updateTheme(onlyOfficeTheme) {
        if (!onlyOfficeTheme) {
            return;
        }

        this.#log('debug', 'Updating theme from OnlyOffice:', onlyOfficeTheme);

        // Detect theme type
        const themeType = this.#detectThemeType(onlyOfficeTheme);
        
        // Create dynamic theme from OnlyOffice data
        const dynamicTheme = this.#createDynamicTheme(onlyOfficeTheme, themeType);
        
        // Register dynamic theme
        this.registerTheme(`onlyoffice-${themeType}`, dynamicTheme);
        
        // Apply theme
        await this.applyTheme(`onlyoffice-${themeType}`);
    }

    /**
     * Adds a theme observer
     * @param {Function} callback - Callback function
     * @returns {Function} Unsubscribe function
     */
    addObserver(callback) {
        if (typeof callback !== 'function') {
            throw new Error('Observer callback must be a function');
        }

        this.#observers.add(callback);
        this.#log('debug', 'Theme observer added');

        return () => {
            this.#observers.delete(callback);
            this.#log('debug', 'Theme observer removed');
        };
    }

    /**
     * Sets a CSS variable
     * @param {string} name - Variable name (without --)
     * @param {string} value - Variable value
     */
    setCSSVariable(name, value) {
        this.#cssVariables.set(name, value);
        this.#updateCSSVariable(name, value);
        this.#log('debug', `CSS variable set: --${name} = ${value}`);
    }

    /**
     * Gets a CSS variable value
     * @param {string} name - Variable name (without --)
     * @returns {string|null} Variable value or null if not found
     */
    getCSSVariable(name) {
        return this.#cssVariables.get(name) || null;
    }

    /**
     * Gets all CSS variables
     * @returns {Object} Object with all CSS variables
     */
    getAllCSSVariables() {
        return Object.fromEntries(this.#cssVariables);
    }

    /**
     * Toggles between light and dark themes
     * @returns {Promise<void>}
     */
    async toggleTheme() {
        const currentTheme = this.#currentTheme;
        let newTheme;

        if (currentTheme.includes('light')) {
            newTheme = currentTheme.replace('light', 'dark');
        } else if (currentTheme.includes('dark')) {
            newTheme = currentTheme.replace('dark', 'light');
        } else {
            newTheme = currentTheme === 'light' ? 'dark' : 'light';
        }

        if (this.#themes.has(newTheme)) {
            await this.applyTheme(newTheme);
        } else {
            this.#log('warn', `Theme not found for toggle: ${newTheme}`);
        }
    }

    /**
     * Destroys the theme manager
     * @returns {Promise<void>}
     */
    async destroy() {
        this.#log('info', 'Destroying theme manager...');
        
        // Clear observers
        this.#observers.clear();
        
        // Remove style element
        if (this.#styleElement && this.#styleElement.parentNode) {
            this.#styleElement.parentNode.removeChild(this.#styleElement);
        }
        
        this.#log('info', 'Theme manager destroyed');
    }

    /**
     * Initializes default themes
     * @private
     */
    #initializeDefaultThemes() {
        const baseTypography = {
            fontSize: '14px',
            fontFamily: 'Arial, sans-serif',
            lineHeight: '1.4'
        };

        const baseSpacing = {
            xs: '4px',
            sm: '8px',
            md: '16px',
            lg: '24px',
            xl: '32px'
        };

        const baseComponents = {
            button: {
                borderRadius: '4px',
                padding: '8px 16px'
            },
            modal: {
                borderRadius: '8px'
            }
        };

        const createTheme = (colors, modalShadow) => ({
            colors,
            typography: { ...baseTypography },
            spacing: { ...baseSpacing },
            components: {
                button: { ...baseComponents.button },
                modal: { ...baseComponents.modal, shadow: modalShadow }
            }
        });

        this.registerTheme('light', createTheme({
            primary: '#4CAF50',
            secondary: '#2196F3',
            background: '#FFFFFF',
            surface: '#F5F5F5',
            text: '#333333',
            textSecondary: '#666666',
            border: '#E0E0E0',
            success: '#4CAF50',
            warning: '#FF9800',
            error: '#F44336',
            info: '#2196F3'
        }, '0 4px 20px rgba(0, 0, 0, 0.1)'));

        this.registerTheme('dark', createTheme({
            primary: '#66BB6A',
            secondary: '#42A5F5',
            background: '#1E1E1E',
            surface: '#2D2D2D',
            text: '#FFFFFF',
            textSecondary: '#CCCCCC',
            border: '#404040',
            success: '#66BB6A',
            warning: '#FFA726',
            error: '#EF5350',
            info: '#42A5F5'
        }, '0 4px 20px rgba(0, 0, 0, 0.3)'));
    }

    /**
     * Initializes the style element
     * @private
     */
    #initializeStyleElement() {
        if (typeof document !== 'undefined') {
            this.#styleElement = document.createElement('style');
            this.#styleElement.setAttribute('id', 'onlyoffice-sdk-theme');
            document.head.appendChild(this.#styleElement);
        }
    }

    /**
     * Detects initial theme
     * @private
     */
    #detectInitialTheme() {
        // Check URL parameters
        const urlParams = new URLSearchParams(window.location.search);
        const urlTheme = urlParams.get('theme');
        if (urlTheme && this.#themes.has(urlTheme)) {
            this.#currentTheme = urlTheme;
            return;
        }

        // Check for OnlyOffice theme in URL
        if (window.location.href.includes('theme-type=dark')) {
            this.#currentTheme = 'dark';
            return;
        }

        // Check system preference
        if (typeof window !== 'undefined' && window.matchMedia) {
            const darkModeQuery = window.matchMedia('(prefers-color-scheme: dark)');
            if (darkModeQuery.matches) {
                this.#currentTheme = 'dark';
            }
        }
    }

    /**
     * Sets up OnlyOffice theme integration
     * @private
     */
    async #setupOnlyOfficeIntegration() {
        if (typeof window !== 'undefined' && window.Asc?.plugin) {
            // Check if OnlyOffice theme is already available
            if (window.Asc.plugin.theme) {
                await this.updateTheme(window.Asc.plugin.theme);
            }
        }
    }

    /**
     * Sets up system theme detection
     * @private
     */
    #setupSystemThemeDetection() {
        if (typeof window !== 'undefined' && window.matchMedia) {
            const darkModeQuery = window.matchMedia('(prefers-color-scheme: dark)');
            
            darkModeQuery.addEventListener('change', async (e) => {
                const newTheme = e.matches ? 'dark' : 'light';
                if (this.#themes.has(newTheme)) {
                    await this.applyTheme(newTheme);
                }
            });
        }
    }

    /**
     * Detects theme type from OnlyOffice theme data
     * @param {Object} onlyOfficeTheme - OnlyOffice theme data
     * @returns {string} Theme type (light or dark)
     * @private
     */
    #detectThemeType(onlyOfficeTheme) {
        if (onlyOfficeTheme.type) {
            return onlyOfficeTheme.type;
        }

        // Analyze background color to determine theme type
        const bgColor = onlyOfficeTheme['background-normal'] || onlyOfficeTheme.background;
        if (bgColor) {
            const rgb = this.#hexToRgb(bgColor);
            if (rgb) {
                const brightness = (rgb.r * 299 + rgb.g * 587 + rgb.b * 114) / 1000;
                return brightness > 128 ? 'light' : 'dark';
            }
        }

        return 'light'; // Default to light
    }

    /**
     * Creates dynamic theme from OnlyOffice theme data
     * @param {Object} onlyOfficeTheme - OnlyOffice theme data
     * @param {string} themeType - Theme type (light or dark)
     * @returns {Object} Dynamic theme object
     * @private
     */
    #createDynamicTheme(onlyOfficeTheme, themeType) {
        const baseTheme = this.#themes.get(themeType) || this.#themes.get('light');
        
        return {
            ...baseTheme,
            colors: {
                ...baseTheme.colors,
                background: onlyOfficeTheme['background-normal'] || baseTheme.colors.background,
                surface: onlyOfficeTheme['background-toolbar'] || baseTheme.colors.surface,
                text: onlyOfficeTheme['text-normal'] || baseTheme.colors.text,
                textSecondary: onlyOfficeTheme['text-normal-pressed'] || baseTheme.colors.textSecondary,
                border: onlyOfficeTheme['border-toolbar'] || baseTheme.colors.border,
                primary: onlyOfficeTheme['highlight-button-pressed'] || baseTheme.colors.primary
            }
        };
    }

    /**
     * Normalizes theme object
     * @param {Object} theme - Theme object
     * @returns {Object} Normalized theme
     * @private
     */
    #normalizeTheme(theme) {
        return {
            colors: theme.colors || {},
            typography: theme.typography || {},
            spacing: theme.spacing || {},
            components: theme.components || {}
        };
    }

    /**
     * Generates CSS variables from theme
     * @param {Object} theme - Theme object
     * @private
     */
    async #generateCSSVariables(theme) {
        this.#cssVariables.clear();

        // Generate color variables
        Object.entries(theme.colors).forEach(([key, value]) => {
            this.#cssVariables.set(`color-${key}`, value);
        });

        // Generate typography variables
        Object.entries(theme.typography).forEach(([key, value]) => {
            this.#cssVariables.set(`typography-${key}`, value);
        });

        // Generate spacing variables
        Object.entries(theme.spacing).forEach(([key, value]) => {
            this.#cssVariables.set(`spacing-${key}`, value);
        });

        // Generate component variables
        Object.entries(theme.components).forEach(([component, styles]) => {
            Object.entries(styles).forEach(([key, value]) => {
                this.#cssVariables.set(`${component}-${key}`, value);
            });
        });
    }

    /**
     * Applies CSS variables to DOM
     * @private
     */
    #applyCSSVariables() {
        if (!this.#styleElement) return;

        let css = ':root {\n';
        for (const [name, value] of this.#cssVariables) {
            css += `  --sdk-${name}: ${value};\n`;
        }
        css += '}\n';

        this.#styleElement.textContent = css;
    }

    /**
     * Updates a single CSS variable
     * @param {string} name - Variable name
     * @param {string} value - Variable value
     * @private
     */
    #updateCSSVariable(name, value) {
        if (typeof document !== 'undefined') {
            document.documentElement.style.setProperty(`--sdk-${name}`, value);
        }
    }

    /**
     * Updates body class for theme
     * @param {string} themeName - Theme name
     * @private
     */
    #updateBodyClass(themeName) {
        if (typeof document !== 'undefined') {
            // Remove existing theme classes
            document.body.classList.remove('sdk-theme-light', 'sdk-theme-dark');
            
            // Add new theme class
            document.body.classList.add(`sdk-theme-${themeName}`);
        }
    }

    /**
     * Notifies theme observers
     * @param {string} themeName - Theme name
     * @param {Object} theme - Theme object
     * @private
     */
    #notifyObservers(themeName, theme) {
        for (const observer of this.#observers) {
            try {
                observer(themeName, theme);
            } catch (error) {
                this.#log('error', 'Error in theme observer:', error);
            }
        }
    }

    /**
     * Converts hex color to RGB
     * @param {string} hex - Hex color
     * @returns {Object|null} RGB object or null
     * @private
     */
    #hexToRgb(hex) {
        const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
        return result ? {
            r: parseInt(result[1], 16),
            g: parseInt(result[2], 16),
            b: parseInt(result[3], 16)
        } : null;
    }

    /**
     * Logs messages with theme manager prefix
     * @param {string} level - Log level
     * @param {string} message - Message to log
     * @param {...any} args - Additional arguments
     * @private
     */
    #log(level, message, ...args) {
        if (this.#debugMode) {
            const prefix = '[ThemeManager]';
            console[level](prefix, message, ...args);
        }
    }
}

// Export theme manager class
if (typeof window !== 'undefined') {
    window.ThemeManager = ThemeManager;
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { ThemeManager };
}

export { ThemeManager };
