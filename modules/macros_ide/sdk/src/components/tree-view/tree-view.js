/**
 * @fileoverview TreeView Component for OnlyOffice UI SDK
 * @description Hierarchical tree view component with drag-and-drop support
 * @see {@link https://api.onlyoffice.com/plugin/basic} OnlyOffice Plugin API
 * @see {@link /CODE_STANDARD.MD} Plugin Architecture Guide
 * @author OnlyOffice UI SDK Team
 * @version 1.0.0
 */

import { ComponentBase } from '../../core/component.js';

/**
 * TreeView Component Class
 * Provides hierarchical tree view with drag-and-drop, context menus, and action buttons
 */
class TreeView extends ComponentBase {
    #scrollInstance = null;
    #draggedItem = null;
    #expandedNodes = new Set();
    #selectedItems = new Set();
    #itemIdCounter = 0;

    /**
     * Gets default configuration for TreeView
     * @returns {Object} Default configuration
     */
    getDefaultConfig() {
        return {
            multiSelect: false,
            draggable: true,
            showIcons: true,
            showActions: true,
            showContextMenu: true,
            showHoverEffects: true,
            allowSelection: true,
            allowExpansion: true,
            showScrollbar: true,
            showCheckboxes: false,
            showRootIcon: true,
            animation: {
                enabled: true,
                duration: 200
            },
            icons: {
                expandedIcon: '▼',
                collapsedIcon: '▶',
                leafIcon: '•',
                rootIcon: '📁'
            },
            actions: {
                showRunButton: true,
                showCopyButton: true,
                showMenuButton: true,
                showDeleteButton: false
            },
            contextMenu: {
                enabled: true,
                items: ['run', 'copy', 'separator', 'delete']
            },
            theme: {
                showAlternatingRows: true,
                compactMode: false
            }
        };
    }

    /**
     * Component-specific initialization
     * @returns {Promise<void>}
     */
    async onInitialize() {
        await this.#setupDataStructures();
        await this.#setupEventHandlers();
        await this.#initializeScrollbar();
        this.#log('info', 'TreeView initialized');
    }

    /**
     * Component-specific rendering
     * @returns {Promise<void>}
     */
    async onRender() {
        if (!this.getContainer()) {
            throw new Error('TreeView container not set');
        }

        await this.#renderTreeStructure();
        await this.#attachEventListeners();
        await this.#updateScrollbar();
        this.#log('info', 'TreeView rendered');
    }

    /**
     * Component-specific destruction
     * @returns {Promise<void>}
     */
    async onDestroy() {
        this.#destroyScrollbar();
        this.#clearEventListeners();
        this.#selectedItems.clear();
        this.#expandedNodes.clear();
        this.#log('info', 'TreeView destroyed');
    }

    /**
     * Sets tree data
     * @param {Array} data - Tree data array
     * @param {boolean} [preserveState=true] - Preserve expanded/selected state
     * @returns {Promise<void>}
     */
    async setData(data, preserveState = true) {
        if (!Array.isArray(data)) {
            throw new Error('Tree data must be an array');
        }

        // Store old state if preserving
        const oldExpanded = preserveState ? new Set(this.#expandedNodes) : new Set();
        const oldSelected = preserveState ? new Set(this.#selectedItems) : new Set();

        // Update state
        await this.getStateManager()?.setState('treeView.data', data);
        
        // Clear current state
        if (!preserveState) {
            this.#expandedNodes.clear();
            this.#selectedItems.clear();
        }

        // Re-render
        await this.#renderTreeStructure();
        
        // Restore state if preserving
        if (preserveState) {
            this.#expandedNodes = new Set([...oldExpanded]);
            this.#selectedItems = new Set([...oldSelected]);
            this.#updateExpandedNodesDisplay();
            this.#updateSelectedItemsDisplay();
        }

        this.emit('tree:data-changed', { data, preserveState });
    }

    /**
     * Gets tree data
     * @returns {Array} Tree data array
     */
    getData() {
        return this.getStateManager()?.getState('treeView.data') || [];
    }

    /**
     * Adds a new item to the tree
     * @param {Object} item - Item to add
     * @param {string} [parentId=null] - Parent item ID
     * @param {number} [position=-1] - Position to insert (-1 for end)
     * @returns {Promise<string>} Added item ID
     */
    async addItem(item, parentId = null, position = -1) {
        if (!item || typeof item !== 'object') {
            throw new Error('Item must be an object');
        }

        const itemId = item.id || this.#generateItemId();
        const newItem = {
            id: itemId,
            name: item.name || 'Untitled',
            value: item.value || '',
            children: item.children || [],
            expanded: item.expanded || false,
            selected: item.selected || false,
            disabled: item.disabled || false,
            draggable: item.draggable !== false,
            icon: item.icon || null,
            actions: item.actions || [],
            data: item.data || {},
            ...item
        };

        const treeData = this.getData();
        
        if (parentId) {
            const parent = this.#findItemById(treeData, parentId);
            if (parent) {
                if (!parent.children) parent.children = [];
                if (position === -1) {
                    parent.children.push(newItem);
                } else {
                    parent.children.splice(position, 0, newItem);
                }
            }
        } else {
            if (position === -1) {
                treeData.push(newItem);
            } else {
                treeData.splice(position, 0, newItem);
            }
        }

        await this.setData(treeData);
        this.emit('tree:item-added', { item: newItem, parentId, position });
        
        return itemId;
    }

    /**
     * Removes an item from the tree
     * @param {string} itemId - Item ID to remove
     * @returns {Promise<boolean>} True if item was removed
     */
    async removeItem(itemId) {
        const treeData = this.getData();
        const result = this.#removeItemFromData(treeData, itemId);
        
        if (result.removed) {
            await this.setData(treeData);
            this.#selectedItems.delete(itemId);
            this.#expandedNodes.delete(itemId);
            this.emit('tree:item-removed', { itemId, item: result.item });
            return true;
        }
        
        return false;
    }

    /**
     * Updates an item in the tree
     * @param {string} itemId - Item ID to update
     * @param {Object} updates - Updates to apply
     * @returns {Promise<boolean>} True if item was updated
     */
    async updateItem(itemId, updates) {
        const treeData = this.getData();
        const item = this.#findItemById(treeData, itemId);
        
        if (item) {
            Object.assign(item, updates);
            await this.setData(treeData);
            this.emit('tree:item-updated', { itemId, item, updates });
            return true;
        }
        
        return false;
    }

    /**
     * Expands a node
     * @param {string} itemId - Item ID to expand
     * @returns {Promise<void>}
     */
    async expandNode(itemId) {
        if (!this.#expandedNodes.has(itemId)) {
            this.#expandedNodes.add(itemId);
            await this.#updateNodeExpansion(itemId, true);
            this.emit('tree:node-expanded', { itemId });
        }
    }

    /**
     * Collapses a node
     * @param {string} itemId - Item ID to collapse
     * @returns {Promise<void>}
     */
    async collapseNode(itemId) {
        if (this.#expandedNodes.has(itemId)) {
            this.#expandedNodes.delete(itemId);
            await this.#updateNodeExpansion(itemId, false);
            this.emit('tree:node-collapsed', { itemId });
        }
    }

    /**
     * Toggles node expansion
     * @param {string} itemId - Item ID to toggle
     * @returns {Promise<void>}
     */
    async toggleNode(itemId) {
        if (this.#expandedNodes.has(itemId)) {
            await this.collapseNode(itemId);
        } else {
            await this.expandNode(itemId);
        }
    }

    /**
     * Selects an item
     * @param {string} itemId - Item ID to select
     * @param {boolean} [addToSelection=false] - Add to existing selection
     * @returns {Promise<void>}
     */
    async selectItem(itemId, addToSelection = false) {
        const config = this.getConfig();
        
        if (!config.multiSelect || !addToSelection) {
            this.#selectedItems.clear();
        }
        
        this.#selectedItems.add(itemId);
        this.#updateSelectedItemsDisplay();
        
        const selectedItems = Array.from(this.#selectedItems);
        this.emit('tree:selection-changed', { 
            selectedItems, 
            addedItem: itemId, 
            multiSelect: config.multiSelect 
        });
    }

    /**
     * Deselects an item
     * @param {string} itemId - Item ID to deselect
     * @returns {Promise<void>}
     */
    async deselectItem(itemId) {
        if (this.#selectedItems.has(itemId)) {
            this.#selectedItems.delete(itemId);
            this.#updateSelectedItemsDisplay();
            
            const selectedItems = Array.from(this.#selectedItems);
            this.emit('tree:selection-changed', { 
                selectedItems, 
                removedItem: itemId 
            });
        }
    }

    /**
     * Gets selected items
     * @returns {Array<string>} Array of selected item IDs
     */
    getSelectedItems() {
        return Array.from(this.#selectedItems);
    }

    /**
     * Clears all selections
     * @returns {Promise<void>}
     */
    async clearSelection() {
        if (this.#selectedItems.size > 0) {
            this.#selectedItems.clear();
            this.#updateSelectedItemsDisplay();
            this.emit('tree:selection-cleared');
        }
    }

    /**
     * Sets up data structures
     * @private
     */
    async #setupDataStructures() {
        // Initialize with empty data if none provided
        const currentData = this.getData();
        if (currentData.length === 0) {
            await this.getStateManager()?.setState('treeView.data', []);
        }
    }

    /**
     * Sets up event handlers
     * @private
     */
    async #setupEventHandlers() {
        // Listen for state changes
        this.getStateManager()?.subscribe('treeView.data', (newData, prevData) => {
            if (newData !== prevData) {
                this.#renderTreeStructure();
            }
        });

        // Listen for theme changes
        this.addEventListener('theme:changed', (theme) => {
            this.#updateTheme(theme);
        });
    }

    /**
     * Initializes scrollbar
     * @private
     */
    async #initializeScrollbar() {
        const config = this.getConfig();
        if (config.showScrollbar && typeof PerfectScrollbar !== 'undefined') {
            const container = this.getContainer();
            if (container) {
                this.#scrollInstance = new PerfectScrollbar(container, {
                    wheelSpeed: 1,
                    wheelPropagation: true,
                    minScrollbarLength: 20
                });
            }
        }
    }

    /**
     * Updates scrollbar
     * @private
     */
    async #updateScrollbar() {
        if (this.#scrollInstance) {
            this.#scrollInstance.update();
        }
    }

    /**
     * Destroys scrollbar
     * @private
     */
    #destroyScrollbar() {
        if (this.#scrollInstance) {
            this.#scrollInstance.destroy();
            this.#scrollInstance = null;
        }
    }

    /**
     * Renders tree structure
     * @private
     */
    async #renderTreeStructure() {
        const container = this.getContainer();
        if (!container) return;

        const treeData = this.getData();
        const config = this.getConfig();
        
        container.innerHTML = '';
        container.className = this.#getContainerClasses();

        if (treeData.length === 0) {
            container.innerHTML = this.#renderEmptyState();
            return;
        }

        const treeHtml = this.#generateTreeHtml(treeData, 0);
        container.innerHTML = treeHtml;
        
        await this.#updateScrollbar();
    }

    /**
     * Generates tree HTML
     * @param {Array} items - Tree items
     * @param {number} level - Nesting level
     * @returns {string} Generated HTML
     * @private
     */
    #generateTreeHtml(items, level) {
        const config = this.getConfig();
        let html = '';

        for (const item of items) {
            const isExpanded = this.#expandedNodes.has(item.id);
            const isSelected = this.#selectedItems.has(item.id);
            const hasChildren = item.children && item.children.length > 0;
            
            html += `<div class="tree-item" data-item-id="${item.id}" data-level="${level}">`;
            html += `<div class="tree-item-content ${isSelected ? 'selected' : ''}" 
                          style="padding-left: ${level * 20}px">`;
            
            // Expansion icon
            if (config.allowExpansion && hasChildren) {
                const icon = isExpanded ? config.icons.expandedIcon : config.icons.collapsedIcon;
                html += `<span class="tree-item-expander" data-action="toggle">${icon}</span>`;
            } else {
                html += `<span class="tree-item-spacer"></span>`;
            }
            
            // Item icon
            if (config.showIcons) {
                const icon = item.icon || (hasChildren ? config.icons.rootIcon : config.icons.leafIcon);
                html += `<span class="tree-item-icon">${icon}</span>`;
            }
            
            // Item name
            html += `<span class="tree-item-name" data-action="select">${this.#escapeHtml(item.name)}</span>`;
            
            // Actions
            if (config.showActions && item.actions !== false) {
                html += this.#generateActionsHtml(item);
            }
            
            html += `</div>`;
            
            // Children
            if (hasChildren && isExpanded) {
                html += `<div class="tree-item-children">`;
                html += this.#generateTreeHtml(item.children, level + 1);
                html += `</div>`;
            }
            
            html += `</div>`;
        }

        return html;
    }

    /**
     * Generates actions HTML
     * @param {Object} item - Tree item
     * @returns {string} Actions HTML
     * @private
     */
    #generateActionsHtml(item) {
        const config = this.getConfig();
        let html = `<div class="tree-item-actions">`;

        if (config.actions.showRunButton) {
            html += `<button class="tree-item-action-btn run" data-action="run" data-item-id="${item.id}" title="Run">
                        <span class="action-icon">▶</span>
                     </button>`;
        }

        if (config.actions.showCopyButton) {
            html += `<button class="tree-item-action-btn copy" data-action="copy" data-item-id="${item.id}" title="Copy">
                        <span class="action-icon">📋</span>
                     </button>`;
        }

        if (config.actions.showMenuButton) {
            html += `<button class="tree-item-action-btn menu" data-action="menu" data-item-id="${item.id}" title="More">
                        <span class="action-icon">⋮</span>
                     </button>`;
        }

        if (config.actions.showDeleteButton) {
            html += `<button class="tree-item-action-btn delete" data-action="delete" data-item-id="${item.id}" title="Delete">
                        <span class="action-icon">🗑</span>
                     </button>`;
        }

        html += `</div>`;
        return html;
    }

    /**
     * Renders empty state
     * @returns {string} Empty state HTML
     * @private
     */
    #renderEmptyState() {
        return `
            <div class="tree-empty-state">
                <div class="tree-empty-icon">📁</div>
                <div class="tree-empty-text">No items to display</div>
            </div>
        `;
    }

    /**
     * Attaches event listeners
     * @private
     */
    async #attachEventListeners() {
        const container = this.getContainer();
        if (!container) return;

        // Delegate event handling
        container.addEventListener('click', this.#handleClick.bind(this));
        container.addEventListener('dblclick', this.#handleDoubleClick.bind(this));
        container.addEventListener('contextmenu', this.#handleContextMenu.bind(this));

        // Drag and drop
        if (this.getConfig().draggable) {
            container.addEventListener('dragstart', this.#handleDragStart.bind(this));
            container.addEventListener('dragover', this.#handleDragOver.bind(this));
            container.addEventListener('drop', this.#handleDrop.bind(this));
            container.addEventListener('dragend', this.#handleDragEnd.bind(this));
        }
    }

    /**
     * Handles click events
     * @param {Event} event - Click event
     * @private
     */
    #handleClick(event) {
        const target = event.target.closest('[data-action]');
        if (!target) return;

        const action = target.dataset.action;
        const itemId = target.dataset.itemId || target.closest('[data-item-id]')?.dataset.itemId;
        
        if (!itemId) return;

        event.preventDefault();
        event.stopPropagation();

        switch (action) {
            case 'toggle':
                this.toggleNode(itemId);
                break;
            case 'select':
                this.selectItem(itemId, event.ctrlKey || event.metaKey);
                break;
            case 'run':
                this.emit('tree:action-run', { itemId });
                break;
            case 'copy':
                this.emit('tree:action-copy', { itemId });
                break;
            case 'menu':
                this.emit('tree:action-menu', { itemId, event });
                break;
            case 'delete':
                this.emit('tree:action-delete', { itemId });
                break;
        }
    }

    /**
     * Handles double-click events
     * @param {Event} event - Double-click event
     * @private
     */
    #handleDoubleClick(event) {
        const itemElement = event.target.closest('[data-item-id]');
        if (itemElement) {
            const itemId = itemElement.dataset.itemId;
            this.emit('tree:item-double-click', { itemId, event });
        }
    }

    /**
     * Handles context menu events
     * @param {Event} event - Context menu event
     * @private
     */
    #handleContextMenu(event) {
        const config = this.getConfig();
        if (!config.contextMenu.enabled) return;

        const itemElement = event.target.closest('[data-item-id]');
        if (itemElement) {
            event.preventDefault();
            const itemId = itemElement.dataset.itemId;
            this.emit('tree:context-menu', { itemId, event });
        }
    }

    /**
     * Handles drag start
     * @param {Event} event - Drag start event
     * @private
     */
    #handleDragStart(event) {
        const itemElement = event.target.closest('[data-item-id]');
        if (itemElement) {
            const itemId = itemElement.dataset.itemId;
            this.#draggedItem = itemId;
            event.dataTransfer.setData('text/plain', itemId);
            event.dataTransfer.effectAllowed = 'move';
            itemElement.classList.add('dragging');
        }
    }

    /**
     * Handles drag over
     * @param {Event} event - Drag over event
     * @private
     */
    #handleDragOver(event) {
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
    }

    /**
     * Handles drop
     * @param {Event} event - Drop event
     * @private
     */
    #handleDrop(event) {
        event.preventDefault();
        
        const targetElement = event.target.closest('[data-item-id]');
        if (targetElement && this.#draggedItem) {
            const targetId = targetElement.dataset.itemId;
            const draggedId = this.#draggedItem;
            
            if (targetId !== draggedId) {
                this.emit('tree:item-dropped', { 
                    draggedId, 
                    targetId, 
                    event 
                });
            }
        }
    }

    /**
     * Handles drag end
     * @param {Event} event - Drag end event
     * @private
     */
    #handleDragEnd(event) {
        const itemElement = event.target.closest('[data-item-id]');
        if (itemElement) {
            itemElement.classList.remove('dragging');
        }
        this.#draggedItem = null;
    }

    /**
     * Updates node expansion display
     * @param {string} itemId - Item ID
     * @param {boolean} expanded - Expanded state
     * @private
     */
    async #updateNodeExpansion(itemId, expanded) {
        const container = this.getContainer();
        if (!container) return;

        const itemElement = container.querySelector(`[data-item-id="${itemId}"]`);
        if (itemElement) {
            const expander = itemElement.querySelector('.tree-item-expander');
            const children = itemElement.querySelector('.tree-item-children');
            const config = this.getConfig();
            
            if (expander) {
                expander.textContent = expanded ? config.icons.expandedIcon : config.icons.collapsedIcon;
            }
            
            if (children) {
                if (config.animation.enabled) {
                    children.style.transition = `height ${config.animation.duration}ms ease`;
                    if (expanded) {
                        children.style.display = 'block';
                        children.style.height = 'auto';
                    } else {
                        children.style.height = '0px';
                        setTimeout(() => {
                            children.style.display = 'none';
                        }, config.animation.duration);
                    }
                } else {
                    children.style.display = expanded ? 'block' : 'none';
                }
            }
        }
        
        await this.#updateScrollbar();
    }

    /**
     * Updates selected items display
     * @private
     */
    #updateSelectedItemsDisplay() {
        const container = this.getContainer();
        if (!container) return;

        // Clear all selections
        const selectedElements = container.querySelectorAll('.tree-item-content.selected');
        selectedElements.forEach(el => el.classList.remove('selected'));

        // Add selections
        for (const itemId of this.#selectedItems) {
            const itemElement = container.querySelector(`[data-item-id="${itemId}"] .tree-item-content`);
            if (itemElement) {
                itemElement.classList.add('selected');
            }
        }
    }

    /**
     * Updates expanded nodes display
     * @private
     */
    #updateExpandedNodesDisplay() {
        for (const itemId of this.#expandedNodes) {
            this.#updateNodeExpansion(itemId, true);
        }
    }

    /**
     * Updates theme
     * @param {Object} theme - Theme data
     * @private
     */
    #updateTheme(theme) {
        const container = this.getContainer();
        if (container) {
            container.className = this.#getContainerClasses();
        }
    }

    /**
     * Gets container CSS classes
     * @returns {string} CSS classes
     * @private
     */
    #getContainerClasses() {
        const config = this.getConfig();
        const classes = ['tree-view'];
        
        if (config.theme.compactMode) classes.push('compact');
        if (config.theme.showAlternatingRows) classes.push('alternating-rows');
        if (config.draggable) classes.push('draggable');
        if (config.showHoverEffects) classes.push('hover-effects');
        
        return classes.join(' ');
    }

    /**
     * Finds item by ID in tree data
     * @param {Array} data - Tree data
     * @param {string} itemId - Item ID to find
     * @returns {Object|null} Found item or null
     * @private
     */
    #findItemById(data, itemId) {
        for (const item of data) {
            if (item.id === itemId) {
                return item;
            }
            if (item.children) {
                const found = this.#findItemById(item.children, itemId);
                if (found) return found;
            }
        }
        return null;
    }

    /**
     * Removes item from tree data
     * @param {Array} data - Tree data
     * @param {string} itemId - Item ID to remove
     * @returns {Object} Removal result
     * @private
     */
    #removeItemFromData(data, itemId) {
        for (let i = 0; i < data.length; i++) {
            if (data[i].id === itemId) {
                const item = data.splice(i, 1)[0];
                return { removed: true, item };
            }
            if (data[i].children) {
                const result = this.#removeItemFromData(data[i].children, itemId);
                if (result.removed) return result;
            }
        }
        return { removed: false, item: null };
    }

    /**
     * Generates unique item ID
     * @returns {string} Unique ID
     * @private
     */
    #generateItemId() {
        return `tree-item-${Date.now()}-${++this.#itemIdCounter}`;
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
     * Clears event listeners
     * @private
     */
    #clearEventListeners() {
        const container = this.getContainer();
        if (container) {
            container.replaceWith(container.cloneNode(true));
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
            const prefix = `[TreeView:${this.getId()}]`;
            console[level](prefix, message, ...args);
        }
    }
}

// Export TreeView class
if (typeof window !== 'undefined') {
    window.TreeView = TreeView;
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { TreeView };
}

export { TreeView };