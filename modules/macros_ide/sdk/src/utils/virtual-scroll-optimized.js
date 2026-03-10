/**
 * @fileoverview Optimized Virtual Scrolling Utilities for OnlyOffice UI SDK
 * @description Memory-efficient virtual scrolling with performance optimization
 * @author OnlyOffice UI SDK Team
 * @version 1.0.0
 */

import { createPrivateProperties } from './private-properties.js';
import './browser-compatibility.js';

// Create private properties for browser compatibility
const _private = createPrivateProperties(VirtualScrollOptimizer, [
    'container',
    'config',
    'state',
    'cache',
    'renderCache',
    'scrollHandler',
    'resizeHandler',
    'itemRenderer',
    'performanceMonitor',
    'cleanupTasks',
    'requestId',
    'lastRenderTime',
    'frameCounter',
    'recycledElements'
]);

/**
 * Optimized Virtual Scroll Utility
 * High-performance virtual scrolling with memory optimization and element recycling
 */
class VirtualScrollOptimizer {
    /**
     * Creates a new virtual scroll optimizer
     * @param {Object} options - Virtual scroll options
     */
    constructor(options) {
        options = options || {};
        
        // Initialize private properties
        _private.config.set(this, {
            itemHeight: 32,
            bufferSize: 5,
            enableItemCaching: true,
            enableElementRecycling: true,
            maxCacheSize: 1000,
            enablePreloading: true,
            preloadDistance: 10,
            enableProfiling: false,
            throttleDelay: 16, // 60fps
            recycleThreshold: 100,
            estimatedItemHeight: 32,
            overscan: 5,
            ...options
        });
        
        _private.state.set(this, {
            data: [],
            visibleRange: { start: 0, end: 0 },
            renderedRange: { start: 0, end: 0 },
            scrollTop: 0,
            containerHeight: 0,
            totalHeight: 0,
            isScrolling: false,
            lastScrollTime: 0,
            viewportTop: 0,
            viewportBottom: 0
        });
        
        _private.cache.set(this, new Map());
        _private.renderCache.set(this, new Map());
        _private.cleanupTasks.set(this, []);
        _private.recycledElements.set(this, []);
        _private.frameCounter.set(this, 0);
        _private.lastRenderTime.set(this, 0);
        
        this._setupContainer(options.container);
        this._bindEvents();
    }

    /**
     * Sets data for virtual scrolling
     * @param {Array} data - Data array
     * @returns {Promise<void>}
     */
    setData(data) {
        var self = this;
        
        return new Promise(function(resolve) {
            var state = _private.state.get(self);
            var config = _private.config.get(self);
            
            state.data = data || [];
            state.totalHeight = state.data.length * config.itemHeight;
            
            // Clear caches for new data
            self._clearCaches();
            
            // Reset scroll position
            state.scrollTop = 0;
            state.visibleRange = { start: 0, end: 0 };
            state.renderedRange = { start: 0, end: 0 };
            
            // Recalculate visible range
            self._updateVisibleRange();
            
            // Render initial items
            self._scheduleRender().then(resolve);
        });
    }

    /**
     * Updates the item renderer function
     * @param {Function} renderer - Item renderer function
     */
    setItemRenderer(renderer) {
        _private.itemRenderer.set(this, renderer);
        
        // Clear render cache since renderer changed
        _private.renderCache.get(this).clear();
        
        // Re-render visible items
        this._scheduleRender();
    }

    /**
     * Scrolls to specific item index
     * @param {number} index - Item index
     * @param {string} [alignment='start'] - Alignment ('start', 'center', 'end')
     * @returns {Promise<void>}
     */
    scrollToIndex(index, alignment) {
        var self = this;
        alignment = alignment || 'start';
        
        return new Promise(function(resolve) {
            var state = _private.state.get(self);
            var config = _private.config.get(self);
            var container = _private.container.get(self);
            
            if (!container || index < 0 || index >= state.data.length) {
                resolve();
                return;
            }
            
            var targetScrollTop;
            var itemTop = index * config.itemHeight;
            
            switch (alignment) {
                case 'center':
                    targetScrollTop = itemTop - (state.containerHeight / 2) + (config.itemHeight / 2);
                    break;
                case 'end':
                    targetScrollTop = itemTop - state.containerHeight + config.itemHeight;
                    break;
                default: // 'start'
                    targetScrollTop = itemTop;
            }
            
            // Clamp to valid range
            var maxScrollTop = Math.max(0, state.totalHeight - state.containerHeight);
            targetScrollTop = Math.max(0, Math.min(targetScrollTop, maxScrollTop));
            
            // Smooth scroll
            self._smoothScrollTo(targetScrollTop).then(resolve);
        });
    }

    /**
     * Gets current metrics
     * @returns {Object} Performance metrics
     */
    getMetrics() {
        var state = _private.state.get(this);
        var cache = _private.cache.get(this);
        var renderCache = _private.renderCache.get(this);
        var recycledElements = _private.recycledElements.get(this);
        
        return {
            totalItems: state.data.length,
            visibleItems: state.visibleRange.end - state.visibleRange.start,
            renderedItems: state.renderedRange.end - state.renderedRange.start,
            cacheSize: cache.size,
            renderCacheSize: renderCache.size,
            recycledElementsCount: recycledElements.length,
            isScrolling: state.isScrolling,
            frameRate: this._getFrameRate(),
            memoryEstimate: this._estimateMemoryUsage()
        };
    }

    /**
     * Forces cleanup of caches and unused elements
     * @returns {Promise<void>}
     */
    cleanup() {
        var self = this;
        
        return new Promise(function(resolve) {
            self._clearCaches();
            self._recycleUnusedElements();
            self._runCleanupTasks();
            
            console.log('[VirtualScroll] Cleanup completed');
            resolve();
        });
    }

    /**
     * Destroys the virtual scroll optimizer
     * @returns {Promise<void>}
     */
    destroy() {
        var self = this;
        
        return new Promise(function(resolve) {
            // Cancel pending operations
            var requestId = _private.requestId.get(self);
            if (requestId) {
                cancelAnimationFrame(requestId);
                _private.requestId.set(self, null);
            }
            
            // Remove event listeners
            self._removeEventListeners();
            
            // Clear container
            var container = _private.container.get(self);
            if (container) {
                container.innerHTML = '';
            }
            
            // Clear all caches
            self._clearCaches();
            
            // Run cleanup tasks
            self._runCleanupTasks();
            
            console.log('[VirtualScroll] Destroyed');
            resolve();
        });
    }

    /**
     * Sets up the scroll container
     * @param {HTMLElement|string} container - Container element or selector
     * @private
     */
    _setupContainer(container) {
        var element;
        
        if (typeof container === 'string') {
            element = document.querySelector(container);
            if (!element) {
                throw new Error('Virtual scroll container not found: ' + container);
            }
        } else if (container && container.nodeType === Node.ELEMENT_NODE) {
            element = container;
        } else {
            throw new Error('Invalid container for virtual scroll');
        }
        
        // Setup container styles
        var computedStyle = window.getComputedStyle(element);
        if (computedStyle.position === 'static') {
            element.style.position = 'relative';
        }
        element.style.overflow = 'auto';
        
        _private.container.set(this, element);
        
        // Update container dimensions
        this._updateContainerDimensions();
    }

    /**
     * Binds scroll and resize events
     * @private
     */
    _bindEvents() {
        var self = this;
        var config = _private.config.get(this);
        
        // Throttled scroll handler
        var scrollHandler = this._throttle(function(event) {
            self._handleScroll(event);
        }, config.throttleDelay);
        
        // Debounced resize handler
        var resizeHandler = this._debounce(function() {
            self._handleResize();
        }, 150);
        
        _private.scrollHandler.set(this, scrollHandler);
        _private.resizeHandler.set(this, resizeHandler);
        
        // Add event listeners
        var container = _private.container.get(this);
        container.addEventListener('scroll', scrollHandler, { passive: true });
        window.addEventListener('resize', resizeHandler);
        
        // Add cleanup tasks
        var cleanupTasks = _private.cleanupTasks.get(this);
        cleanupTasks.push(function() {
            container.removeEventListener('scroll', scrollHandler);
            window.removeEventListener('resize', resizeHandler);
        });
    }

    /**
     * Removes event listeners
     * @private
     */
    _removeEventListeners() {
        var cleanupTasks = _private.cleanupTasks.get(this);
        cleanupTasks.forEach(function(task) {
            try {
                task();
            } catch (error) {
                console.warn('[VirtualScroll] Cleanup task failed:', error);
            }
        });
        _private.cleanupTasks.set(this, []);
    }

    /**
     * Handles scroll events
     * @param {Event} event - Scroll event
     * @private
     */
    _handleScroll(event) {
        var state = _private.state.get(this);
        var container = _private.container.get(this);
        
        state.scrollTop = container.scrollTop;
        state.isScrolling = true;
        state.lastScrollTime = Date.now();
        
        // Update visible range
        this._updateVisibleRange();
        
        // Schedule render
        this._scheduleRender();
        
        // Set scrolling state to false after delay
        var self = this;
        setTimeout(function() {
            if (Date.now() - state.lastScrollTime >= 150) {
                state.isScrolling = false;
            }
        }, 150);
    }

    /**
     * Handles resize events
     * @private
     */
    _handleResize() {
        this._updateContainerDimensions();
        this._updateVisibleRange();
        this._scheduleRender();
    }

    /**
     * Updates container dimensions
     * @private
     */
    _updateContainerDimensions() {
        var container = _private.container.get(this);
        var state = _private.state.get(this);
        
        if (!container) return;
        
        var rect = container.getBoundingClientRect();
        state.containerHeight = rect.height;
        state.viewportTop = container.scrollTop;
        state.viewportBottom = state.viewportTop + state.containerHeight;
    }

    /**
     * Updates visible range based on scroll position
     * @private
     */
    _updateVisibleRange() {
        var state = _private.state.get(this);
        var config = _private.config.get(this);
        
        if (state.data.length === 0) {
            state.visibleRange = { start: 0, end: 0 };
            return;
        }
        
        var itemHeight = config.itemHeight;
        var bufferSize = config.bufferSize;
        var overscan = config.overscan;
        
        // Calculate visible range with buffer
        var startIndex = Math.floor(state.scrollTop / itemHeight);
        var endIndex = Math.ceil((state.scrollTop + state.containerHeight) / itemHeight);
        
        // Add buffer and overscan
        startIndex = Math.max(0, startIndex - bufferSize - overscan);
        endIndex = Math.min(state.data.length, endIndex + bufferSize + overscan);
        
        state.visibleRange = { start: startIndex, end: endIndex };
    }

    /**
     * Schedules rendering for next frame
     * @returns {Promise<void>}
     * @private
     */
    _scheduleRender() {
        var self = this;
        
        return new Promise(function(resolve) {
            var requestId = _private.requestId.get(self);
            if (requestId) {
                return; // Already scheduled
            }
            
            requestId = requestAnimationFrame(function() {
                _private.requestId.set(self, null);
                self._render().then(resolve);
            });
            
            _private.requestId.set(self, requestId);
        });
    }

    /**
     * Renders visible items
     * @returns {Promise<void>}
     * @private
     */
    _render() {
        var self = this;
        
        return new Promise(function(resolve) {
            var state = _private.state.get(self);
            var config = _private.config.get(self);
            var container = _private.container.get(self);
            var itemRenderer = _private.itemRenderer.get(self);
            
            if (!container || !itemRenderer) {
                resolve();
                return;
            }
            
            var startTime = performance.now();
            _private.frameCounter.set(self, _private.frameCounter.get(self) + 1);
            
            // Calculate what needs to be rendered
            var visibleRange = state.visibleRange;
            var renderedRange = state.renderedRange;
            
            // Remove items that are no longer visible
            self._removeInvisibleItems(renderedRange, visibleRange);
            
            // Add new visible items
            self._addVisibleItems(renderedRange, visibleRange);
            
            // Update rendered range
            state.renderedRange = { start: visibleRange.start, end: visibleRange.end };
            
            // Update container height for proper scrollbar
            self._updateContainerHeight();
            
            // Performance tracking
            var renderTime = performance.now() - startTime;
            _private.lastRenderTime.set(self, renderTime);
            
            if (config.enableProfiling && renderTime > 16) {
                console.warn('[VirtualScroll] Slow render: ' + renderTime.toFixed(2) + 'ms');
            }
            
            resolve();
        });
    }

    /**
     * Removes items that are no longer visible
     * @param {Object} renderedRange - Currently rendered range
     * @param {Object} visibleRange - New visible range
     * @private
     */
    _removeInvisibleItems(renderedRange, visibleRange) {
        var container = _private.container.get(this);
        var config = _private.config.get(this);
        
        var beforeEnd = Math.min(visibleRange.start, renderedRange.end);
        this._removeRange(container, config, renderedRange.start, beforeEnd);

        var afterStart = Math.max(visibleRange.end, renderedRange.start);
        this._removeRange(container, config, afterStart, renderedRange.end);
    }

    _removeRange(container, config, start, end) {
        for (var index = start; index < end; index++) {
            var element = container.querySelector('[data-virtual-index="' + index + '"]');
            if (!element) continue;
            if (config.enableElementRecycling) {
                this._recycleElement(element);
            } else {
                container.removeChild(element);
            }
        }
    }

    /**
     * Adds new visible items
     * @param {Object} renderedRange - Currently rendered range
     * @param {Object} visibleRange - New visible range
     * @private
     */
    _addVisibleItems(renderedRange, visibleRange) {
        var state = _private.state.get(this);
        var config = _private.config.get(this);
        var container = _private.container.get(this);
        var itemRenderer = _private.itemRenderer.get(this);
        
        for (var i = visibleRange.start; i < visibleRange.end; i++) {
            // Skip if already rendered
            if (i >= renderedRange.start && i < renderedRange.end) {
                continue;
            }
            
            // Skip if out of data bounds
            if (i >= state.data.length) {
                continue;
            }
            
            var item = state.data[i];
            var element = this._renderItem(item, i, itemRenderer);
            
            if (element) {
                element.setAttribute('data-virtual-index', i.toString());
                element.style.position = 'absolute';
                element.style.top = (i * config.itemHeight) + 'px';
                element.style.height = config.itemHeight + 'px';
                element.style.width = '100%';
                
                container.appendChild(element);
            }
        }
    }

    /**
     * Renders a single item with caching
     * @param {any} item - Item data
     * @param {number} index - Item index
     * @param {Function} renderer - Item renderer function
     * @returns {HTMLElement} Rendered element
     * @private
     */
    _renderItem(item, index, renderer) {
        var config = _private.config.get(this);
        var renderCache = _private.renderCache.get(this);
        
        // Check render cache first
        var cacheKey = this._getCacheKey(item, index);
        if (config.enableItemCaching && renderCache.has(cacheKey)) {
            var cached = renderCache.get(cacheKey);
            return cached.cloneNode(true);
        }
        
        // Get recycled element or create new one
        var element = this._getRecycledElement() || document.createElement('div');
        
        try {
            // Clear element content
            element.innerHTML = '';
            element.className = 'virtual-scroll-item';
            
            // Render item content
            var content = renderer(item, index);
            
            if (typeof content === 'string') {
                element.innerHTML = content;
            } else if (content && content.nodeType) {
                element.appendChild(content);
            }
            
            // Cache rendered element
            if (config.enableItemCaching && renderCache.size < config.maxCacheSize) {
                renderCache.set(cacheKey, element.cloneNode(true));
            }
            
            return element;
            
        } catch (error) {
            console.error('[VirtualScroll] Item render error:', error);
            element.textContent = 'Render Error';
            return element;
        }
    }

    /**
     * Gets recycled element or creates new one
     * @returns {HTMLElement} Element
     * @private
     */
    _getRecycledElement() {
        var recycledElements = _private.recycledElements.get(this);
        return recycledElements.length > 0 ? recycledElements.pop() : null;
    }

    /**
     * Recycles element for reuse
     * @param {HTMLElement} element - Element to recycle
     * @private
     */
    _recycleElement(element) {
        var config = _private.config.get(this);
        var recycledElements = _private.recycledElements.get(this);
        var container = _private.container.get(this);
        
        // Remove from container
        if (element.parentNode === container) {
            container.removeChild(element);
        }
        
        // Clean element
        element.removeAttribute('data-virtual-index');
        element.style.top = '';
        element.className = 'virtual-scroll-item';
        
        // Add to recycle pool if under threshold
        if (recycledElements.length < config.recycleThreshold) {
            recycledElements.push(element);
        }
    }

    /**
     * Recycles unused elements
     * @private
     */
    _recycleUnusedElements() {
        var recycledElements = _private.recycledElements.get(this);
        var config = _private.config.get(this);
        
        // Keep only reasonable number of recycled elements
        var maxRecycled = Math.max(10, config.recycleThreshold / 2);
        if (recycledElements.length > maxRecycled) {
            _private.recycledElements.set(this, recycledElements.slice(0, maxRecycled));
        }
    }

    /**
     * Updates container height for scrollbar
     * @private
     */
    _updateContainerHeight() {
        var state = _private.state.get(this);
        var container = _private.container.get(this);
        
        if (!container) return;
        
        // Create or update spacer element for proper scrollbar
        var spacer = container.querySelector('.virtual-scroll-spacer');
        if (!spacer) {
            spacer = document.createElement('div');
            spacer.className = 'virtual-scroll-spacer';
            spacer.style.position = 'absolute';
            spacer.style.top = '0';
            spacer.style.left = '0';
            spacer.style.width = '1px';
            spacer.style.pointerEvents = 'none';
            spacer.style.visibility = 'hidden';
            container.appendChild(spacer);
        }
        
        spacer.style.height = state.totalHeight + 'px';
    }

    /**
     * Smooth scrolls to target position
     * @param {number} targetScrollTop - Target scroll position
     * @returns {Promise<void>}
     * @private
     */
    _smoothScrollTo(targetScrollTop) {
        var self = this;
        var container = _private.container.get(this);
        
        return new Promise(function(resolve) {
            if (!container) {
                resolve();
                return;
            }
            
            var startScrollTop = container.scrollTop;
            var distance = targetScrollTop - startScrollTop;
            var duration = Math.min(500, Math.abs(distance) / 2); // Adaptive duration
            var startTime = performance.now();
            
            function animate(currentTime) {
                var elapsed = currentTime - startTime;
                var progress = Math.min(elapsed / duration, 1);
                
                // Easing function (ease-out)
                var easedProgress = 1 - Math.pow(1 - progress, 3);
                
                var currentScrollTop = startScrollTop + (distance * easedProgress);
                container.scrollTop = currentScrollTop;
                
                if (progress < 1) {
                    requestAnimationFrame(animate);
                } else {
                    resolve();
                }
            }
            
            requestAnimationFrame(animate);
        });
    }

    /**
     * Generates cache key for item
     * @param {any} item - Item data
     * @param {number} index - Item index
     * @returns {string} Cache key
     * @private
     */
    _getCacheKey(item, index) {
        // Simple hash based on item content and index
        var content = JSON.stringify(item);
        var hash = 0;
        
        for (var i = 0; i < content.length; i++) {
            var char = content.charCodeAt(i);
            hash = ((hash << 5) - hash) + char;
            hash = hash & hash; // Convert to 32bit integer
        }
        
        return 'item_' + index + '_' + Math.abs(hash);
    }

    /**
     * Clears all caches
     * @private
     */
    _clearCaches() {
        _private.cache.get(this).clear();
        _private.renderCache.get(this).clear();
    }

    /**
     * Runs cleanup tasks
     * @private
     */
    _runCleanupTasks() {
        var cleanupTasks = _private.cleanupTasks.get(this);
        cleanupTasks.forEach(function(task) {
            try {
                task();
            } catch (error) {
                console.warn('[VirtualScroll] Cleanup task failed:', error);
            }
        });
    }

    /**
     * Gets current frame rate
     * @returns {number} Frame rate
     * @private
     */
    _getFrameRate() {
        var frameCounter = _private.frameCounter.get(this);
        // Simple frame rate calculation (rough estimate)
        return Math.min(60, frameCounter); // Cap at 60fps
    }

    /**
     * Estimates memory usage
     * @returns {number} Estimated memory usage in bytes
     * @private
     */
    _estimateMemoryUsage() {
        var cache = _private.cache.get(this);
        var renderCache = _private.renderCache.get(this);
        var recycledElements = _private.recycledElements.get(this);
        var state = _private.state.get(this);
        
        // Rough estimation
        var cacheSize = cache.size * 500; // ~500 bytes per cache entry
        var renderCacheSize = renderCache.size * 1000; // ~1KB per rendered element
        var recycledSize = recycledElements.length * 200; // ~200 bytes per recycled element
        var stateSize = state.data.length * 100; // ~100 bytes per data item
        
        return cacheSize + renderCacheSize + recycledSize + stateSize;
    }

    /**
     * Throttle function
     * @param {Function} func - Function to throttle
     * @param {number} delay - Delay in ms
     * @returns {Function} Throttled function
     * @private
     */
    _throttle(func, delay) {
        var lastCall = 0;
        return function() {
            var now = Date.now();
            if (now - lastCall >= delay) {
                lastCall = now;
                func.apply(this, arguments);
            }
        };
    }

    /**
     * Debounce function
     * @param {Function} func - Function to debounce
     * @param {number} delay - Delay in ms
     * @returns {Function} Debounced function
     * @private
     */
    _debounce(func, delay) {
        var timeoutId;
        return function() {
            var context = this;
            var args = arguments;
            clearTimeout(timeoutId);
            timeoutId = setTimeout(function() {
                func.apply(context, args);
            }, delay);
        };
    }
}

// Export virtual scroll optimizer
export { VirtualScrollOptimizer };
export default VirtualScrollOptimizer;
