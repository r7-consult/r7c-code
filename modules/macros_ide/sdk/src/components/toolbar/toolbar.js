/**
 * @fileoverview Toolbar Component for OnlyOffice UI SDK
 * @description Customizable toolbar component with action buttons and groups
 * @see {@link https://api.onlyoffice.com/plugin/basic} OnlyOffice Plugin API
 * @see {@link /CODE_STANDARD.MD} Plugin Architecture Guide
 * @author OnlyOffice UI SDK Team
 * @version 1.0.0
 */

import { ComponentBase } from '../../core/component.js';

/**
 * Toolbar Component Class
 * Provides toolbar functionality with action buttons, groups, and overflow handling
 */
class Toolbar extends ComponentBase {
    #toolbar = null;
    #toolbarContent = null;
    #overflowMenu = null;
    #items = new Map();
    #groups = new Map();
    #itemIdCounter = 0;
    #overflowItems = new Set();
    #resizeObserver = null;
    #keyboardHandler = null;

    /**
     * Gets default configuration for Toolbar
     * @returns {Object} Default configuration
     */
    getDefaultConfig() {
        return {
            orientation: 'horizontal', // 'horizontal', 'vertical'
            size: 'medium', // 'small', 'medium', 'large'
            variant: 'default', // 'default', 'compact', 'minimal'
            overflow: {
                enabled: true,
                strategy: 'menu', // 'menu', 'wrap', 'scroll'
                threshold: 50, // minimum width/height before overflow
                menuIcon: '⋯',
                menuPosition: 'bottom-right'
            },
            grouping: {
                enabled: true,
                showSeparators: true,
                allowCollapse: true
            },
            animation: {
                enabled: true,
                duration: 200,
                easing: 'ease-out'
            },
            keyboard: {
                enabled: true,
                navigation: true,
                shortcuts: true
            },
            icons: {
                separator: '|',
                overflow: '⋯',
                dropdown: '▼'
            },
            accessibility: {
                toolbarLabel: 'Toolbar',
                overflowLabel: 'More actions',
                groupLabel: 'Action group'
            },
            persistence: {
                enabled: false,
                storageKey: null,
                saveOrder: true,
                saveVisibility: true
            },
            contextMenu: {
                enabled: true,
                items: ['hide', 'separator', 'customize']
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
        await this.#setupStateManagement();
        await this.#createToolbarStructure();
        await this.#setupEventHandlers();
        await this.#setupResizeObserver();
        this.#log('info', 'Toolbar initialized');
    }

    /**
     * Component-specific rendering
     * @returns {Promise<void>}
     */
    async onRender() {
        if (!this.getContainer()) {
            throw new Error('Toolbar container not set');
        }

        await this.#applyConfiguration();
        await this.#loadPersistedState();
        await this.#applyTheme();
        await this.#updateLayout();
        
        this.#log('info', 'Toolbar rendered');
    }

    /**
     * Component-specific destruction
     * @returns {Promise<void>}
     */
    async onDestroy() {
        await this.#savePersistedState();
        this.#removeEventHandlers();
        this.#destroyResizeObserver();
        this.#removeToolbarStructure();
        this.#items.clear();
        this.#groups.clear();
        this.#log('info', 'Toolbar destroyed');
    }

    /**
     * Adds a toolbar item
     * @param {Object} itemData - Item configuration
     * @param {string} itemData.type - Item type ('button', 'separator', 'dropdown', 'toggle')
     * @param {string} [itemData.id] - Item ID
     * @param {string} [itemData.text] - Item text
     * @param {string} [itemData.icon] - Item icon
     * @param {string} [itemData.tooltip] - Item tooltip
     * @param {Function} [itemData.onClick] - Click handler
     * @param {string} [itemData.group] - Group ID
     * @param {boolean} [itemData.disabled=false] - Whether item is disabled
     * @param {boolean} [itemData.visible=true] - Whether item is visible
     * @param {Object} [itemData.dropdown] - Dropdown configuration
     * @param {number} [index] - Position to insert item
     * @returns {Promise<string>} Item ID
     */
    async addItem(itemData, index = null) {
        if (!itemData || !itemData.type) {
            throw new Error('Item type is required');
        }

        // Generate item ID if not provided
        const itemId = itemData.id || `item-${++this.#itemIdCounter}-${Date.now()}`;

        // Create item object
        const item = {
            id: itemId,
            type: itemData.type,
            text: itemData.text || '',
            icon: itemData.icon || null,
            tooltip: itemData.tooltip || itemData.text || '',
            onClick: itemData.onClick || null,
            group: itemData.group || null,
            disabled: itemData.disabled || false,
            visible: itemData.visible !== false,
            dropdown: itemData.dropdown || null,
            data: itemData.data || {},
            created: new Date().toISOString()
        };

        // Add to items map
        this.#items.set(itemId, item);

        // Add to group if specified
        if (item.group) {
            await this.#ensureGroup(item.group);
        }

        // Create item element
        await this.#createItemElement(item, index);

        // Update layout
        await this.#updateLayout();

        // Update state
        await this.getStateManager()?.setState('toolbar.items', Array.from(this.#items.values()));

        this.emit('toolbar:item-added', { item, index });
        return itemId;
    }

    /**
     * Removes a toolbar item
     * @param {string} itemId - Item ID to remove
     * @returns {Promise<boolean>} True if item was removed
     */
    async removeItem(itemId) {
        const item = this.#items.get(itemId);
        if (!item) return false;

        // Remove from DOM
        await this.#removeItemElement(itemId);

        // Remove from items map
        this.#items.delete(itemId);

        // Remove from overflow if present
        this.#overflowItems.delete(itemId);

        // Update layout
        await this.#updateLayout();

        // Update state
        await this.getStateManager()?.setState('toolbar.items', Array.from(this.#items.values()));

        this.emit('toolbar:item-removed', { item });
        return true;
    }

    /**
     * Updates a toolbar item
     * @param {string} itemId - Item ID
     * @param {Object} updates - Properties to update
     * @returns {Promise<boolean>} True if item was updated
     */
    async updateItem(itemId, updates) {
        const item = this.#items.get(itemId);
        if (!item) return false;

        // Update item object
        Object.assign(item, updates);

        // Update item element
        await this.#updateItemElement(itemId);

        // Update layout if visibility changed
        if (updates.visible !== undefined) {
            await this.#updateLayout();
        }

        // Update state
        await this.getStateManager()?.setState('toolbar.items', Array.from(this.#items.values()));

        this.emit('toolbar:item-updated', { item, updates });
        return true;
    }

    /**
     * Gets all toolbar items
     * @returns {Array<Object>} Array of item objects
     */
    getItems() {
        return Array.from(this.#items.values());
    }

    /**
     * Gets a specific toolbar item
     * @param {string} itemId - Item ID
     * @returns {Object|null} Item object or null
     */
    getItem(itemId) {
        return this.#items.get(itemId) || null;
    }

    /**
     * Adds a toolbar group
     * @param {Object} groupData - Group configuration
     * @param {string} groupData.id - Group ID
     * @param {string} [groupData.label] - Group label
     * @param {boolean} [groupData.collapsible=false] - Whether group can be collapsed
     * @param {boolean} [groupData.collapsed=false] - Whether group is initially collapsed
     * @returns {Promise<string>} Group ID
     */
    async addGroup(groupData) {
        if (!groupData || !groupData.id) {
            throw new Error('Group ID is required');
        }

        const group = {
            id: groupData.id,
            label: groupData.label || groupData.id,
            collapsible: groupData.collapsible || false,
            collapsed: groupData.collapsed || false,
            items: new Set(),
            created: new Date().toISOString()
        };

        this.#groups.set(groupData.id, group);
        await this.#updateLayout();

        this.emit('toolbar:group-added', { group });
        return groupData.id;
    }

    /**
     * Removes a toolbar group
     * @param {string} groupId - Group ID
     * @returns {Promise<boolean>} True if group was removed
     */
    async removeGroup(groupId) {
        const group = this.#groups.get(groupId);
        if (!group) return false;

        // Remove all items in the group
        for (const itemId of group.items) {
            await this.removeItem(itemId);
        }

        // Remove group
        this.#groups.delete(groupId);
        await this.#updateLayout();

        this.emit('toolbar:group-removed', { group });
        return true;
    }

    /**
     * Toggles group collapse state
     * @param {string} groupId - Group ID
     * @returns {Promise<boolean>} True if group was toggled
     */
    async toggleGroup(groupId) {
        const group = this.#groups.get(groupId);
        if (!group || !group.collapsible) return false;

        group.collapsed = !group.collapsed;
        await this.#updateGroupVisibility(groupId);

        this.emit('toolbar:group-toggled', { group });
        return true;
    }

    /**
     * Enables or disables a toolbar item
     * @param {string} itemId - Item ID
     * @param {boolean} enabled - Whether item should be enabled
     * @returns {Promise<boolean>} True if item was updated
     */
    async setItemEnabled(itemId, enabled) {
        return this.updateItem(itemId, { disabled: !enabled });
    }

    /**
     * Shows or hides a toolbar item
     * @param {string} itemId - Item ID
     * @param {boolean} visible - Whether item should be visible
     * @returns {Promise<boolean>} True if item was updated
     */
    async setItemVisible(itemId, visible) {
        return this.updateItem(itemId, { visible });
    }

    /**
     * Moves a toolbar item to a new position
     * @param {string} itemId - Item ID
     * @param {number} newIndex - New position
     * @returns {Promise<boolean>} True if item was moved
     */
    async moveItem(itemId, newIndex) {
        const item = this.#items.get(itemId);
        if (!item) return false;

        // Remove and re-add element at new position
        await this.#removeItemElement(itemId);
        await this.#createItemElement(item, newIndex);

        this.emit('toolbar:item-moved', { item, newIndex });
        return true;
    }

    /**
     * Clears all toolbar items
     * @returns {Promise<void>}
     */
    async clearItems() {
        const items = Array.from(this.#items.keys());
        for (const itemId of items) {
            await this.removeItem(itemId);
        }

        this.emit('toolbar:items-cleared');
    }

    /**
     * Sets up state management
     * @private
     */
    async #setupStateManagement() {
        const stateManager = this.getStateManager();
        if (!stateManager) return;

        // Subscribe to state changes
        stateManager.subscribe('toolbar.items', (items) => {
            this.#updateLayout();
        });

        // Initialize state
        await stateManager.setState('toolbar.initialized', true);
    }

    /**
     * Creates toolbar structure
     * @private
     */
    async #createToolbarStructure() {
        const container = this.getContainer();
        if (!container) return;

        const config = this.getConfig();

        // Create main toolbar
        this.#toolbar = document.createElement('div');
        this.#toolbar.className = 'toolbar';
        this.#toolbar.setAttribute('role', 'toolbar');
        this.#toolbar.setAttribute('aria-label', config.accessibility.toolbarLabel);
        this.#toolbar.setAttribute('data-orientation', config.orientation);
        this.#toolbar.setAttribute('data-size', config.size);
        this.#toolbar.setAttribute('data-variant', config.variant);

        // Create toolbar content
        this.#toolbarContent = document.createElement('div');
        this.#toolbarContent.className = 'toolbar-content';

        // Create overflow menu if enabled
        if (config.overflow.enabled) {
            this.#overflowMenu = document.createElement('div');
            this.#overflowMenu.className = 'toolbar-overflow';
            this.#overflowMenu.style.display = 'none';

            const overflowButton = document.createElement('button');
            overflowButton.className = 'toolbar-overflow-button';
            overflowButton.setAttribute('aria-label', config.accessibility.overflowLabel);
            overflowButton.innerHTML = config.icons.overflow;
            overflowButton.addEventListener('click', () => this.#toggleOverflowMenu());

            const overflowContent = document.createElement('div');
            overflowContent.className = 'toolbar-overflow-content';

            this.#overflowMenu.appendChild(overflowButton);
            this.#overflowMenu.appendChild(overflowContent);
        }

        // Add to container
        this.#toolbar.appendChild(this.#toolbarContent);
        if (this.#overflowMenu) {
            this.#toolbar.appendChild(this.#overflowMenu);
        }
        container.appendChild(this.#toolbar);
    }

    /**
     * Removes toolbar structure
     * @private
     */
    #removeToolbarStructure() {
        const container = this.getContainer();
        if (container) {
            container.innerHTML = '';
        }
        
        this.#toolbar = null;
        this.#toolbarContent = null;
        this.#overflowMenu = null;
    }

    /**
     * Sets up event handlers
     * @private
     */
    async #setupEventHandlers() {
        const config = this.getConfig();

        // Keyboard navigation
        if (config.keyboard.enabled) {
            this.#keyboardHandler = (event) => {
                if (!this.#toolbar.contains(event.target)) return;

                switch (event.key) {
                    case 'ArrowRight':
                    case 'ArrowDown':
                        event.preventDefault();
                        this.#focusNext();
                        break;
                    case 'ArrowLeft':
                    case 'ArrowUp':
                        event.preventDefault();
                        this.#focusPrevious();
                        break;
                    case 'Home':
                        event.preventDefault();
                        this.#focusFirst();
                        break;
                    case 'End':
                        event.preventDefault();
                        this.#focusLast();
                        break;
                }
            };

            document.addEventListener('keydown', this.#keyboardHandler);
        }

        // Click handler
        if (this.#toolbar) {
            this.#toolbar.addEventListener('click', (event) => {
                const itemElement = event.target.closest('.toolbar-item');
                if (itemElement) {
                    const itemId = itemElement.dataset.itemId;
                    this.#handleItemClick(itemId, event);
                }
            });

            // Context menu
            if (config.contextMenu.enabled) {
                this.#toolbar.addEventListener('contextmenu', (event) => {
                    event.preventDefault();
                    this.#showContextMenu(event);
                });
            }
        }
    }

    /**
     * Removes event handlers
     * @private
     */
    #removeEventHandlers() {
        if (this.#keyboardHandler) {
            document.removeEventListener('keydown', this.#keyboardHandler);
            this.#keyboardHandler = null;
        }
    }

    /**
     * Sets up resize observer
     * @private
     */
    async #setupResizeObserver() {
        if (typeof ResizeObserver === 'undefined') return;

        this.#resizeObserver = new ResizeObserver((entries) => {
            for (const entry of entries) {
                if (entry.target === this.#toolbar) {
                    this.#handleResize();
                    break;
                }
            }
        });

        if (this.#toolbar) {
            this.#resizeObserver.observe(this.#toolbar);
        }
    }

    /**
     * Destroys resize observer
     * @private
     */
    #destroyResizeObserver() {
        if (this.#resizeObserver) {
            this.#resizeObserver.disconnect();
            this.#resizeObserver = null;
        }
    }

    /**
     * Creates item element
     * @param {Object} item - Item object
     * @param {number} [index] - Position to insert
     * @private
     */
    async #createItemElement(item, index = null) {
        const config = this.getConfig();
        
        let itemElement;
        
        switch (item.type) {
            case 'button':
                itemElement = this.#createButtonElement(item);
                break;
            case 'separator':
                itemElement = this.#createSeparatorElement(item);
                break;
            case 'dropdown':
                itemElement = this.#createDropdownElement(item);
                break;
            case 'toggle':
                itemElement = this.#createToggleElement(item);
                break;
            default:
                itemElement = this.#createButtonElement(item);
        }

        itemElement.setAttribute('data-item-id', item.id);
        itemElement.setAttribute('data-group', item.group || '');

        // Insert at position
        if (index !== null && index < this.#toolbarContent.children.length) {
            this.#toolbarContent.insertBefore(itemElement, this.#toolbarContent.children[index]);
        } else {
            this.#toolbarContent.appendChild(itemElement);
        }

        // Apply group separator if needed
        if (item.group && config.grouping.showSeparators) {
            await this.#updateGroupSeparators();
        }
    }

    /**
     * Creates button element
     * @param {Object} item - Item object
     * @returns {HTMLElement} Button element
     * @private
     */
    #createButtonElement(item) {
        const button = document.createElement('button');
        button.className = 'toolbar-item toolbar-button';
        button.setAttribute('type', 'button');
        button.setAttribute('title', item.tooltip);
        button.disabled = item.disabled;
        
        if (!item.visible) {
            button.style.display = 'none';
        }

        let content = '';
        if (item.icon) {
            content += `<span class="toolbar-icon">${item.icon}</span>`;
        }
        if (item.text) {
            content += `<span class="toolbar-text">${this.#escapeHtml(item.text)}</span>`;
        }
        
        button.innerHTML = content;
        return button;
    }

    /**
     * Creates separator element
     * @param {Object} item - Item object
     * @returns {HTMLElement} Separator element
     * @private
     */
    #createSeparatorElement(item) {
        const separator = document.createElement('div');
        separator.className = 'toolbar-item toolbar-separator';
        separator.setAttribute('role', 'separator');
        
        if (!item.visible) {
            separator.style.display = 'none';
        }

        return separator;
    }

    /**
     * Creates dropdown element
     * @param {Object} item - Item object
     * @returns {HTMLElement} Dropdown element
     * @private
     */
    #createDropdownElement(item) {
        const dropdown = document.createElement('div');
        dropdown.className = 'toolbar-item toolbar-dropdown';
        
        if (!item.visible) {
            dropdown.style.display = 'none';
        }

        const button = document.createElement('button');
        button.className = 'toolbar-dropdown-button';
        button.setAttribute('type', 'button');
        button.setAttribute('title', item.tooltip);
        button.disabled = item.disabled;

        let content = '';
        if (item.icon) {
            content += `<span class="toolbar-icon">${item.icon}</span>`;
        }
        if (item.text) {
            content += `<span class="toolbar-text">${this.#escapeHtml(item.text)}</span>`;
        }
        content += `<span class="toolbar-dropdown-arrow">${this.getConfig().icons.dropdown}</span>`;
        
        button.innerHTML = content;

        const menu = document.createElement('div');
        menu.className = 'toolbar-dropdown-menu';
        menu.style.display = 'none';

        // Add dropdown items
        if (item.dropdown && item.dropdown.items) {
            for (const dropdownItem of item.dropdown.items) {
                const menuItem = document.createElement('div');
                menuItem.className = 'toolbar-dropdown-item';
                menuItem.textContent = dropdownItem.text;
                menuItem.addEventListener('click', (e) => {
                    e.stopPropagation();
                    if (dropdownItem.onClick) {
                        dropdownItem.onClick(dropdownItem);
                    }
                    menu.style.display = 'none';
                });
                menu.appendChild(menuItem);
            }
        }

        button.addEventListener('click', (e) => {
            e.stopPropagation();
            const isVisible = menu.style.display !== 'none';
            menu.style.display = isVisible ? 'none' : 'block';
        });

        dropdown.appendChild(button);
        dropdown.appendChild(menu);
        return dropdown;
    }

    /**
     * Creates toggle element
     * @param {Object} item - Item object
     * @returns {HTMLElement} Toggle element
     * @private
     */
    #createToggleElement(item) {
        const toggle = document.createElement('button');
        toggle.className = 'toolbar-item toolbar-toggle';
        toggle.setAttribute('type', 'button');
        toggle.setAttribute('title', item.tooltip);
        toggle.setAttribute('aria-pressed', 'false');
        toggle.disabled = item.disabled;
        
        if (!item.visible) {
            toggle.style.display = 'none';
        }

        let content = '';
        if (item.icon) {
            content += `<span class="toolbar-icon">${item.icon}</span>`;
        }
        if (item.text) {
            content += `<span class="toolbar-text">${this.#escapeHtml(item.text)}</span>`;
        }
        
        toggle.innerHTML = content;
        return toggle;
    }

    /**
     * Removes item element
     * @param {string} itemId - Item ID
     * @private
     */
    async #removeItemElement(itemId) {
        const itemElement = this.#toolbar.querySelector(`[data-item-id="${itemId}"]`);
        if (itemElement) {
            itemElement.remove();
        }
    }

    /**
     * Updates item element
     * @param {string} itemId - Item ID
     * @private
     */
    async #updateItemElement(itemId) {
        const item = this.#items.get(itemId);
        const itemElement = this.#toolbar.querySelector(`[data-item-id="${itemId}"]`);
        
        if (item && itemElement) {
            // Update text
            const textElement = itemElement.querySelector('.toolbar-text');
            if (textElement) {
                textElement.textContent = item.text;
            }

            // Update icon
            const iconElement = itemElement.querySelector('.toolbar-icon');
            if (iconElement) {
                iconElement.textContent = item.icon;
            }

            // Update disabled state
            if (itemElement.tagName === 'BUTTON') {
                itemElement.disabled = item.disabled;
            }

            // Update visibility
            itemElement.style.display = item.visible ? '' : 'none';

            // Update tooltip
            itemElement.setAttribute('title', item.tooltip);
        }
    }

    /**
     * Ensures group exists
     * @param {string} groupId - Group ID
     * @private
     */
    async #ensureGroup(groupId) {
        if (!this.#groups.has(groupId)) {
            await this.addGroup({ id: groupId });
        }
        
        const group = this.#groups.get(groupId);
        if (group) {
            group.items.add(groupId);
        }
    }

    /**
     * Updates group visibility
     * @param {string} groupId - Group ID
     * @private
     */
    async #updateGroupVisibility(groupId) {
        const group = this.#groups.get(groupId);
        if (!group) return;

        const groupItems = this.#toolbar.querySelectorAll(`[data-group="${groupId}"]`);
        
        for (const itemElement of groupItems) {
            if (group.collapsed) {
                itemElement.style.display = 'none';
            } else {
                const itemId = itemElement.dataset.itemId;
                const item = this.#items.get(itemId);
                itemElement.style.display = item && item.visible ? '' : 'none';
            }
        }
    }

    /**
     * Updates group separators
     * @private
     */
    async #updateGroupSeparators() {
        const config = this.getConfig();
        if (!config.grouping.showSeparators) return;

        // Remove existing group separators
        const existingSeparators = this.#toolbar.querySelectorAll('.toolbar-group-separator');
        existingSeparators.forEach(sep => sep.remove());

        // Add new group separators
        const items = Array.from(this.#toolbarContent.children);
        let currentGroup = null;
        
        for (let i = 0; i < items.length; i++) {
            const item = items[i];
            const itemGroup = item.dataset.group;
            
            if (itemGroup && itemGroup !== currentGroup && currentGroup !== null) {
                const separator = document.createElement('div');
                separator.className = 'toolbar-group-separator';
                this.#toolbarContent.insertBefore(separator, item);
            }
            
            currentGroup = itemGroup;
        }
    }

    /**
     * Handles item click
     * @param {string} itemId - Item ID
     * @param {Event} event - Click event
     * @private
     */
    #handleItemClick(itemId, event) {
        const item = this.#items.get(itemId);
        if (!item || item.disabled) return;

        // Handle toggle
        if (item.type === 'toggle') {
            const toggleElement = event.currentTarget;
            const pressed = toggleElement.getAttribute('aria-pressed') === 'true';
            toggleElement.setAttribute('aria-pressed', !pressed);
            toggleElement.classList.toggle('active', !pressed);
        }

        // Call click handler
        if (item.onClick) {
            item.onClick(item, event);
        }

        this.emit('toolbar:item-clicked', { item, event });
    }

    /**
     * Handles resize
     * @private
     */
    #handleResize() {
        const config = this.getConfig();
        if (!config.overflow.enabled) return;

        this.#updateOverflow();
    }

    /**
     * Updates overflow handling
     * @private
     */
    #updateOverflow() {
        const config = this.getConfig();
        if (!config.overflow.enabled || !this.#overflowMenu) return;

        const toolbarRect = this.#toolbar.getBoundingClientRect();
        const contentRect = this.#toolbarContent.getBoundingClientRect();
        const overflowRect = this.#overflowMenu.getBoundingClientRect();

        const availableSpace = config.orientation === 'horizontal' 
            ? toolbarRect.width - overflowRect.width
            : toolbarRect.height - overflowRect.height;

        const requiredSpace = config.orientation === 'horizontal'
            ? contentRect.width
            : contentRect.height;

        if (requiredSpace > availableSpace) {
            this.#showOverflowMenu();
            this.#moveItemsToOverflow();
        } else {
            this.#hideOverflowMenu();
            this.#moveItemsFromOverflow();
        }
    }

    /**
     * Shows overflow menu
     * @private
     */
    #showOverflowMenu() {
        if (this.#overflowMenu) {
            this.#overflowMenu.style.display = 'block';
        }
    }

    /**
     * Hides overflow menu
     * @private
     */
    #hideOverflowMenu() {
        if (this.#overflowMenu) {
            this.#overflowMenu.style.display = 'none';
        }
    }

    /**
     * Toggles overflow menu
     * @private
     */
    #toggleOverflowMenu() {
        const overflowContent = this.#overflowMenu.querySelector('.toolbar-overflow-content');
        if (overflowContent) {
            const isVisible = overflowContent.style.display !== 'none';
            overflowContent.style.display = isVisible ? 'none' : 'block';
        }
    }

    /**
     * Moves items to overflow
     * @private
     */
    #moveItemsToOverflow() {
        // Implementation for moving items to overflow menu
        // This would involve calculating which items don't fit
        // and moving them to the overflow menu
    }

    /**
     * Moves items from overflow
     * @private
     */
    #moveItemsFromOverflow() {
        // Implementation for moving items back from overflow menu
        // This would restore items to the main toolbar when space is available
    }

    /**
     * Shows context menu
     * @param {Event} event - Context menu event
     * @private
     */
    #showContextMenu(event) {
        const config = this.getConfig();
        const menu = {
            x: event.clientX,
            y: event.clientY,
            items: []
        };

        // Add menu items based on configuration
        if (config.contextMenu.items.includes('hide')) {
            menu.items.push({
                label: 'Hide Toolbar',
                action: () => this.getContainer().style.display = 'none'
            });
        }

        if (config.contextMenu.items.includes('customize')) {
            menu.items.push({
                label: 'Customize',
                action: () => this.emit('toolbar:customize-requested')
            });
        }

        this.emit('toolbar:context-menu', { menu, event });
    }

    /**
     * Focus management methods
     * @private
     */
    #focusNext() {
        const focusableItems = this.#getFocusableItems();
        const currentIndex = focusableItems.indexOf(document.activeElement);
        const nextIndex = (currentIndex + 1) % focusableItems.length;
        focusableItems[nextIndex]?.focus();
    }

    #focusPrevious() {
        const focusableItems = this.#getFocusableItems();
        const currentIndex = focusableItems.indexOf(document.activeElement);
        const prevIndex = (currentIndex - 1 + focusableItems.length) % focusableItems.length;
        focusableItems[prevIndex]?.focus();
    }

    #focusFirst() {
        const focusableItems = this.#getFocusableItems();
        focusableItems[0]?.focus();
    }

    #focusLast() {
        const focusableItems = this.#getFocusableItems();
        focusableItems[focusableItems.length - 1]?.focus();
    }

    #getFocusableItems() {
        return Array.from(this.#toolbar.querySelectorAll(
            'button:not([disabled]):not([style*="display: none"]), [tabindex]:not([tabindex="-1"]):not([style*="display: none"])'
        ));
    }

    /**
     * Updates layout
     * @private
     */
    async #updateLayout() {
        await this.#updateGroupSeparators();
        this.#updateOverflow();
    }

    /**
     * Applies configuration
     * @private
     */
    async #applyConfiguration() {
        const config = this.getConfig();
        
        if (this.#toolbar) {
            this.#toolbar.setAttribute('data-orientation', config.orientation);
            this.#toolbar.setAttribute('data-size', config.size);
            this.#toolbar.setAttribute('data-variant', config.variant);
        }
    }

    /**
     * Loads persisted state
     * @private
     */
    async #loadPersistedState() {
        const config = this.getConfig();
        if (!config.persistence.enabled || !config.persistence.storageKey) return;

        try {
            const savedState = localStorage.getItem(config.persistence.storageKey);
            if (savedState) {
                const state = JSON.parse(savedState);
                
                // Restore items
                if (state.items) {
                    for (const itemData of state.items) {
                        await this.addItem(itemData);
                    }
                }
            }
        } catch (error) {
            this.#log('warn', 'Failed to load persisted state:', error);
        }
    }

    /**
     * Saves persisted state
     * @private
     */
    async #savePersistedState() {
        const config = this.getConfig();
        if (!config.persistence.enabled || !config.persistence.storageKey) return;

        try {
            const state = {
                items: Array.from(this.#items.values())
            };
            
            localStorage.setItem(config.persistence.storageKey, JSON.stringify(state));
        } catch (error) {
            this.#log('warn', 'Failed to save persisted state:', error);
        }
    }

    /**
     * Applies theme
     * @private
     */
    async #applyTheme() {
        const config = this.getConfig();
        const container = this.getContainer();
        
        if (config.theme.useSDKTheme && container) {
            container.classList.add('sdk-toolbar');
        }
        
        if (config.theme.customClass && container) {
            container.classList.add(config.theme.customClass);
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
            const prefix = `[Toolbar:${this.getId()}]`;
            console[level](prefix, message, ...args);
        }
    }
}

// Export Toolbar class
if (typeof window !== 'undefined') {
    window.Toolbar = Toolbar;
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { Toolbar };
}

export { Toolbar };