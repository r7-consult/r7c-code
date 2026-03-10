/**
 * @fileoverview Simple Event System for OnlyOffice UI SDK
 * @description Basic pub/sub event system without over-engineering
 * @author OnlyOffice UI SDK Team
 * @version 2.0.0
 */

/**
 * Simple Event System
 * Basic pub/sub functionality for OnlyOffice plugin integration
 */
class Events {
    constructor() {
        this.listeners = new Map();
    }

    /**
     * Add event listener
     * @param {string} event - Event name
     * @param {Function} handler - Event handler
     * @returns {Function} Unsubscribe function
     */
    on(event, handler) {
        if (!this.listeners.has(event)) {
            this.listeners.set(event, []);
        }
        
        this.listeners.get(event).push(handler);
        
        // Return unsubscribe function
        return () => this.off(event, handler);
    }

    /**
     * Add one-time event listener
     * @param {string} event - Event name
     * @param {Function} handler - Event handler
     * @returns {Function} Unsubscribe function
     */
    once(event, handler) {
        const onceHandler = (...args) => {
            handler(...args);
            this.off(event, onceHandler);
        };
        
        return this.on(event, onceHandler);
    }

    /**
     * Remove event listener
     * @param {string} event - Event name
     * @param {Function} handler - Event handler
     */
    off(event, handler) {
        const handlers = this.listeners.get(event);
        if (!handlers) return;
        
        const index = handlers.indexOf(handler);
        if (index > -1) {
            handlers.splice(index, 1);
        }
        
        if (handlers.length === 0) {
            this.listeners.delete(event);
        }
    }

    /**
     * Emit event
     * @param {string} event - Event name
     * @param {...any} args - Event arguments
     */
    emit(event, ...args) {
        const handlers = this.listeners.get(event);
        if (!handlers) return;
        
        handlers.forEach(handler => {
            try {
                handler(...args);
            } catch (error) {
                console.error(`[Events] Error in handler for ${event}:`, error);
            }
        });
    }

    /**
     * Remove all listeners
     * @param {string} [event] - Specific event (if not provided, removes all)
     */
    removeAll(event) {
        if (event) {
            this.listeners.delete(event);
        } else {
            this.listeners.clear();
        }
    }

    /**
     * Get listener count
     * @param {string} [event] - Event name
     * @returns {number} Number of listeners
     */
    listenerCount(event) {
        if (event) {
            const handlers = this.listeners.get(event);
            return handlers ? handlers.length : 0;
        }
        
        let total = 0;
        this.listeners.forEach(handlers => {
            total += handlers.length;
        });
        return total;
    }

    /**
     * Destroy event system
     */
    destroy() {
        this.listeners.clear();
    }
}

export { Events };
export default Events;