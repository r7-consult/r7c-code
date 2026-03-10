/**
 * @fileoverview Essential Security Utils for OnlyOffice UI SDK
 * @description Basic XSS protection without over-engineering
 * @author OnlyOffice UI SDK Team
 * @version 2.0.0
 */

/**
 * Sanitize HTML input to prevent XSS attacks
 * @param {string} input - HTML input to sanitize
 * @returns {string} Sanitized HTML
 */
function sanitizeInput(input) {
    if (typeof input !== 'string') {
        return '';
    }
    
    // Remove dangerous tags and attributes
    return input
        .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
        .replace(/<iframe\b[^<]*(?:(?!<\/iframe>)<[^<]*)*<\/iframe>/gi, '')
        .replace(/<object\b[^<]*(?:(?!<\/object>)<[^<]*)*<\/object>/gi, '')
        .replace(/<embed\b[^<]*(?:(?!<\/embed>)<[^<]*)*<\/embed>/gi, '')
        .replace(/<form\b[^<]*(?:(?!<\/form>)<[^<]*)*<\/form>/gi, '')
        .replace(/on\w+\s*=/gi, '')
        .replace(/javascript:/gi, '')
        .replace(/vbscript:/gi, '')
        .replace(/data:(?!image\/)/gi, '');
}

/**
 * Sanitize URL to prevent XSS in href attributes
 * @param {string} url - URL to sanitize
 * @returns {string} Sanitized URL
 */
function sanitizeUrl(url) {
    if (typeof url !== 'string') {
        return '';
    }
    
    try {
        const parsed = new URL(url);
        
        // Allow only safe protocols
        const allowedProtocols = ['http:', 'https:', 'mailto:', 'tel:'];
        if (!allowedProtocols.includes(parsed.protocol)) {
            return '';
        }
        
        return parsed.toString();
    } catch (error) {
        // Invalid URL
        return '';
    }
}

/**
 * Escape HTML entities
 * @param {string} text - Text to escape
 * @returns {string} Escaped text
 */
function escapeHtml(text) {
    if (typeof text !== 'string') {
        return '';
    }
    
    const entityMap = {
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#x27;',
        '/': '&#x2F;'
    };
    
    return text.replace(/[&<>"'\/]/g, (char) => entityMap[char]);
}

/**
 * Validate input against basic patterns
 * @param {string} input - Input to validate
 * @param {Object} options - Validation options
 * @returns {boolean} True if input is valid
 */
function validateInput(input, options = {}) {
    if (typeof input !== 'string') {
        return false;
    }
    
    // Check length
    if (options.maxLength && input.length > options.maxLength) {
        return false;
    }
    
    if (options.minLength && input.length < options.minLength) {
        return false;
    }
    
    // Check for dangerous patterns
    const dangerousPatterns = [
        /<script/i,
        /javascript:/i,
        /vbscript:/i,
        /on\w+\s*=/i,
        /<iframe/i,
        /<object/i,
        /<embed/i
    ];
    
    return !dangerousPatterns.some(pattern => pattern.test(input));
}

/**
 * Create safe HTML element with sanitized content
 * @param {string} tagName - HTML tag name
 * @param {Object} attributes - Element attributes
 * @param {string} content - Element content
 * @returns {HTMLElement} Safe HTML element
 */
function createSafeElement(tagName, attributes = {}, content = '') {
    const element = document.createElement(tagName);
    
    // Set safe attributes
    Object.keys(attributes).forEach(attr => {
        const value = attributes[attr];
        
        if (attr === 'href') {
            element.setAttribute(attr, sanitizeUrl(value));
        } else if (typeof value === 'string') {
            element.setAttribute(attr, escapeHtml(value));
        } else {
            element.setAttribute(attr, value);
        }
    });
    
    // Set safe content
    if (content) {
        element.textContent = content; // Use textContent to prevent HTML injection
    }
    
    return element;
}

export {
    sanitizeInput,
    sanitizeUrl,
    escapeHtml,
    validateInput,
    createSafeElement
};