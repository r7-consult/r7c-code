/**
 * @fileoverview OnlyOffice UI SDK SearchBox Component
 * @description Advanced search input with autocomplete, history, and filtering capabilities
 * @see {@link https://api.onlyoffice.com/plugin/basic} OnlyOffice Plugin API
 * @see {@link /CODE_STANDARD.MD} Plugin Architecture Guide
 * @author OnlyOffice UI SDK Team
 * @version 1.0.0
 */

/**
 * SearchBox Component for advanced search functionality
 * Provides autocomplete, search history, filters, and real-time search
 */
class SearchBox {
    #element = null;
    #config = {};
    #state = {
        value: '',
        suggestions: [],
        history: [],
        isOpen: false,
        selectedIndex: -1,
        filters: {},
        isLoading: false
    };
    #eventSystem = null;
    #stateManager = null;
    #debounceTimer = null;
    #suggestionElements = [];

    /**
     * Creates a new SearchBox instance
     * @param {Object} options - Component options
     * @param {HTMLElement|string} options.container - Container element or selector
     * @param {string} [options.placeholder='Search...'] - Input placeholder
     * @param {boolean} [options.autocomplete=true] - Enable autocomplete
     * @param {boolean} [options.history=true] - Enable search history
     * @param {boolean} [options.filters=false] - Enable search filters
     * @param {number} [options.debounceDelay=300] - Debounce delay in ms
     * @param {number} [options.maxSuggestions=10] - Maximum suggestions to show
     * @param {number} [options.maxHistory=20] - Maximum history items
     * @param {Array} [options.suggestions=[]] - Static suggestions
     * @param {Function} [options.onSearch] - Search callback function
     * @param {Function} [options.getSuggestions] - Dynamic suggestions function
     * @param {Array} [options.availableFilters=[]] - Available filter options
     * @param {Object} options.eventSystem - Event system instance
     * @param {Object} options.stateManager - State manager instance
     */
    constructor(options = {}) {
        this.#config = {
            placeholder: 'Search...',
            autocomplete: true,
            history: true,
            filters: false,
            debounceDelay: 300,
            maxSuggestions: 10,
            maxHistory: 20,
            suggestions: [],
            availableFilters: [],
            clearable: true,
            focusOnMount: false,
            showSearchIcon: true,
            showClearIcon: true,
            minSearchLength: 1,
            caseSensitive: false,
            ...options
        };

        this.#eventSystem = options.eventSystem;
        this.#stateManager = options.stateManager;

        this.#setupContainer(options.container);
        this.#loadHistory();
        this.#bindEvents();
    }

    /**
     * Initializes the SearchBox component
     * @returns {Promise<void>}
     */
    async initialize() {
        try {
            this.#createSearchBoxStructure();
            this.#setupEventListeners();
            
            if (this.#config.focusOnMount) {
                this.focus();
            }

            this.#eventSystem?.emit('searchbox:initialized', {
                component: this,
                timestamp: new Date().toISOString()
            });

        } catch (error) {
            console.error('SearchBox initialization failed:', error);
            throw error;
        }
    }

    /**
     * Sets the search value
     * @param {string} value - Search value
     * @param {boolean} [triggerSearch=true] - Whether to trigger search
     */
    setValue(value, triggerSearch = true) {
        this.#state.value = value;
        const input = this.#getInputElement();
        
        if (input && input.value !== value) {
            input.value = value;
        }

        this.#updateClearButton();

        if (triggerSearch && value.length >= this.#config.minSearchLength) {
            this.#performSearch(value);
        } else if (value.length === 0) {
            this.#clearSuggestions();
        }

        this.#eventSystem?.emit('searchbox:value:changed', {
            value,
            component: this
        });
    }

    /**
     * Gets the current search value
     * @returns {string} Current search value
     */
    getValue() {
        return this.#state.value;
    }

    /**
     * Sets suggestions for autocomplete
     * @param {Array} suggestions - Array of suggestion objects or strings
     */
    setSuggestions(suggestions) {
        this.#state.suggestions = suggestions.map(suggestion => {
            if (typeof suggestion === 'string') {
                return { text: suggestion, value: suggestion };
            }
            return {
                text: suggestion.text || suggestion.value,
                value: suggestion.value,
                category: suggestion.category,
                description: suggestion.description,
                icon: suggestion.icon,
                ...suggestion
            };
        });

        if (this.#state.isOpen) {
            this.#renderSuggestions();
        }
    }

    /**
     * Adds suggestions to existing list
     * @param {Array} suggestions - Suggestions to add
     */
    addSuggestions(suggestions) {
        const currentSuggestions = this.#state.suggestions;
        const newSuggestions = suggestions.map(suggestion => {
            if (typeof suggestion === 'string') {
                return { text: suggestion, value: suggestion };
            }
            return suggestion;
        });

        this.setSuggestions([...currentSuggestions, ...newSuggestions]);
    }

    /**
     * Sets active filters
     * @param {Object} filters - Filter object
     */
    setFilters(filters) {
        this.#state.filters = { ...filters };
        this.#updateFilterDisplay();
        
        if (this.#state.value) {
            this.#performSearch(this.#state.value);
        }

        this.#eventSystem?.emit('searchbox:filters:changed', {
            filters: this.#state.filters,
            component: this
        });
    }

    /**
     * Gets active filters
     * @returns {Object} Active filters
     */
    getFilters() {
        return { ...this.#state.filters };
    }

    /**
     * Clears the search
     */
    clear() {
        this.setValue('', false);
        this.#clearSuggestions();
        this.focus();
        
        this.#eventSystem?.emit('searchbox:cleared', {
            component: this
        });
    }

    /**
     * Focuses the search input
     */
    focus() {
        const input = this.#getInputElement();
        if (input) {
            input.focus();
        }
    }

    /**
     * Shows the suggestions dropdown
     */
    showSuggestions() {
        if (!this.#config.autocomplete) return;

        this.#state.isOpen = true;
        this.#state.selectedIndex = -1;
        
        const dropdown = this.#element.querySelector('.searchbox-dropdown');
        if (dropdown) {
            dropdown.style.display = 'block';
            dropdown.classList.add('open');
        }

        this.#renderSuggestions();
        this.#updateAriaStates();
    }

    /**
     * Hides the suggestions dropdown
     */
    hideSuggestions() {
        this.#state.isOpen = false;
        this.#state.selectedIndex = -1;
        
        const dropdown = this.#element.querySelector('.searchbox-dropdown');
        if (dropdown) {
            dropdown.style.display = 'none';
            dropdown.classList.remove('open');
        }

        this.#updateAriaStates();
    }

    /**
     * Performs search with current value
     */
    search() {
        const value = this.#state.value.trim();
        if (value) {
            this.#addToHistory(value);
            this.#performSearch(value);
            this.hideSuggestions();
        }
    }

    /**
     * Gets search history
     * @returns {Array} Search history
     */
    getHistory() {
        return [...this.#state.history];
    }

    /**
     * Clears search history
     */
    clearHistory() {
        this.#state.history = [];
        this.#saveHistory();
        
        this.#eventSystem?.emit('searchbox:history:cleared', {
            component: this
        });
    }

    /**
     * Sets loading state
     * @param {boolean} loading - Whether component is loading
     */
    setLoading(loading) {
        this.#state.isLoading = loading;
        this.#updateLoadingState();
    }

    /**
     * Destroys the component and cleans up resources
     * @returns {Promise<void>}
     */
    async destroy() {
        this.#removeEventListeners();
        this.#clearDebounceTimer();
        
        if (this.#element) {
            this.#element.innerHTML = '';
            this.#element.classList.remove('onlyoffice-searchbox');
        }

        this.#element = null;
        this.#eventSystem = null;
        this.#stateManager = null;
    }

    /**
     * Sets up container element
     * @param {HTMLElement|string} container - Container element or selector
     * @private
     */
    #setupContainer(container) {
        if (typeof container === 'string') {
            this.#element = document.querySelector(container);
        } else if (container instanceof HTMLElement) {
            this.#element = container;
        } else {
            throw new Error('Invalid container provided to SearchBox');
        }

        if (!this.#element) {
            throw new Error('SearchBox container not found');
        }

        this.#element.classList.add('onlyoffice-searchbox');
    }

    /**
     * Creates the SearchBox DOM structure
     * @private
     */
    #createSearchBoxStructure() {
        const searchIcon = this.#config.showSearchIcon ? 
            '<div class="searchbox-icon search-icon">🔍</div>' : '';
        
        const clearIcon = this.#config.showClearIcon ? 
            '<div class="searchbox-icon clear-icon" style="display: none;">✕</div>' : '';

        const loadingIcon = '<div class="searchbox-icon loading-icon" style="display: none;">⟳</div>';

        const filtersSection = this.#config.filters ? 
            '<div class="searchbox-filters"></div>' : '';

        this.#element.innerHTML = `
            <div class="searchbox-container">
                <div class="searchbox-input-wrapper">
                    ${searchIcon}
                    <input 
                        type="text" 
                        class="searchbox-input"
                        placeholder="${this.#config.placeholder}"
                        autocomplete="off"
                        role="combobox"
                        aria-expanded="false"
                        aria-haspopup="listbox"
                        aria-autocomplete="list"
                    />
                    ${loadingIcon}
                    ${clearIcon}
                </div>
                ${filtersSection}
                <div class="searchbox-dropdown" role="listbox" style="display: none;">
                    <div class="searchbox-dropdown-content"></div>
                </div>
            </div>
        `;

        // Initialize filters if enabled
        if (this.#config.filters) {
            this.#initializeFilters();
        }
    }

    /**
     * Sets up event listeners
     * @private
     */
    #setupEventListeners() {
        const input = this.#getInputElement();
        const clearIcon = this.#element.querySelector('.clear-icon');
        const dropdown = this.#element.querySelector('.searchbox-dropdown');

        // Input events
        if (input) {
            input.addEventListener('input', this.#handleInput.bind(this));
            input.addEventListener('keydown', this.#handleKeyDown.bind(this));
            input.addEventListener('focus', this.#handleFocus.bind(this));
            input.addEventListener('blur', this.#handleBlur.bind(this));
        }

        // Clear button
        if (clearIcon) {
            clearIcon.addEventListener('click', this.#handleClear.bind(this));
        }

        // Dropdown events
        if (dropdown) {
            dropdown.addEventListener('click', this.#handleDropdownClick.bind(this));
            dropdown.addEventListener('mousedown', this.#handleDropdownMouseDown.bind(this));
        }

        // Global click to close dropdown
        document.addEventListener('click', this.#handleDocumentClick.bind(this));
    }

    /**
     * Removes event listeners
     * @private
     */
    #removeEventListeners() {
        const input = this.#getInputElement();
        const clearIcon = this.#element?.querySelector('.clear-icon');
        const dropdown = this.#element?.querySelector('.searchbox-dropdown');

        if (input) {
            input.removeEventListener('input', this.#handleInput.bind(this));
            input.removeEventListener('keydown', this.#handleKeyDown.bind(this));
            input.removeEventListener('focus', this.#handleFocus.bind(this));
            input.removeEventListener('blur', this.#handleBlur.bind(this));
        }

        if (clearIcon) {
            clearIcon.removeEventListener('click', this.#handleClear.bind(this));
        }

        if (dropdown) {
            dropdown.removeEventListener('click', this.#handleDropdownClick.bind(this));
            dropdown.removeEventListener('mousedown', this.#handleDropdownMouseDown.bind(this));
        }

        document.removeEventListener('click', this.#handleDocumentClick.bind(this));
    }

    /**
     * Gets the input element
     * @returns {HTMLElement} Input element
     * @private
     */
    #getInputElement() {
        return this.#element?.querySelector('.searchbox-input');
    }

    /**
     * Handles input events
     * @param {Event} event - Input event
     * @private
     */
    #handleInput(event) {
        const value = event.target.value;
        this.#state.value = value;
        this.#updateClearButton();

        this.#clearDebounceTimer();
        
        if (value.length >= this.#config.minSearchLength) {
            this.#debounceTimer = setTimeout(() => {
                this.#getSuggestions(value);
            }, this.#config.debounceDelay);
        } else if (value.length === 0) {
            this.#clearSuggestions();
        }

        this.#eventSystem?.emit('searchbox:input', {
            value,
            component: this
        });
    }

    /**
     * Handles keydown events
     * @param {Event} event - Keydown event
     * @private
     */
    #handleKeyDown(event) {
        const { key } = event;

        switch (key) {
            case 'ArrowDown':
                event.preventDefault();
                this.#selectNextSuggestion();
                break;
            case 'ArrowUp':
                event.preventDefault();
                this.#selectPreviousSuggestion();
                break;
            case 'Enter':
                event.preventDefault();
                this.#selectCurrentSuggestion();
                break;
            case 'Escape':
                this.hideSuggestions();
                break;
            case 'Tab':
                if (this.#state.isOpen) {
                    this.hideSuggestions();
                }
                break;
        }
    }

    /**
     * Handles focus events
     * @param {Event} event - Focus event
     * @private
     */
    #handleFocus(event) {
        if (this.#state.value && this.#config.autocomplete) {
            this.#getSuggestions(this.#state.value);
        } else if (this.#config.history && this.#state.history.length > 0) {
            this.#showHistory();
        }

        this.#eventSystem?.emit('searchbox:focus', {
            component: this
        });
    }

    /**
     * Handles blur events
     * @param {Event} event - Blur event
     * @private
     */
    #handleBlur(event) {
        // Delay hiding to allow for dropdown clicks
        setTimeout(() => {
            if (!this.#element.contains(document.activeElement)) {
                this.hideSuggestions();
            }
        }, 150);

        this.#eventSystem?.emit('searchbox:blur', {
            component: this
        });
    }

    /**
     * Handles clear button click
     * @param {Event} event - Click event
     * @private
     */
    #handleClear(event) {
        event.stopPropagation();
        this.clear();
    }

    /**
     * Handles dropdown click events
     * @param {Event} event - Click event
     * @private
     */
    #handleDropdownClick(event) {
        const suggestionElement = event.target.closest('.searchbox-suggestion');
        if (suggestionElement) {
            const index = parseInt(suggestionElement.dataset.index);
            this.#selectSuggestion(index);
        }
    }

    /**
     * Handles dropdown mousedown to prevent blur
     * @param {Event} event - Mousedown event
     * @private
     */
    #handleDropdownMouseDown(event) {
        event.preventDefault();
    }

    /**
     * Handles document click to close dropdown
     * @param {Event} event - Click event
     * @private
     */
    #handleDocumentClick(event) {
        if (!this.#element.contains(event.target)) {
            this.hideSuggestions();
        }
    }

    /**
     * Gets suggestions for current value
     * @param {string} value - Search value
     * @private
     */
    async #getSuggestions(value) {
        if (!this.#config.autocomplete) return;

        try {
            this.setLoading(true);

            let suggestions = [];

            // Get dynamic suggestions if function provided
            if (this.#config.getSuggestions) {
                const dynamicSuggestions = await this.#config.getSuggestions(value, this.#state.filters);
                suggestions = suggestions.concat(dynamicSuggestions || []);
            }

            // Filter static suggestions
            const staticSuggestions = this.#config.suggestions.filter(suggestion => {
                const text = typeof suggestion === 'string' ? suggestion : suggestion.text;
                return this.#config.caseSensitive ? 
                    text.includes(value) : 
                    text.toLowerCase().includes(value.toLowerCase());
            });

            suggestions = suggestions.concat(staticSuggestions);

            // Limit suggestions
            if (suggestions.length > this.#config.maxSuggestions) {
                suggestions = suggestions.slice(0, this.#config.maxSuggestions);
            }

            this.setSuggestions(suggestions);
            
            if (suggestions.length > 0) {
                this.showSuggestions();
            } else {
                this.hideSuggestions();
            }

        } catch (error) {
            console.error('Error getting suggestions:', error);
        } finally {
            this.setLoading(false);
        }
    }

    /**
     * Shows search history
     * @private
     */
    #showHistory() {
        if (!this.#config.history || this.#state.history.length === 0) return;

        const historySuggestions = this.#state.history.map(item => ({
            text: item,
            value: item,
            isHistory: true
        }));

        this.setSuggestions(historySuggestions);
        this.showSuggestions();
    }

    /**
     * Renders suggestions in dropdown
     * @private
     */
    #renderSuggestions() {
        const dropdownContent = this.#element.querySelector('.searchbox-dropdown-content');
        if (!dropdownContent) return;

        if (this.#state.suggestions.length === 0) {
            dropdownContent.innerHTML = '<div class="searchbox-no-results">No suggestions found</div>';
            return;
        }

        const suggestionsHtml = this.#state.suggestions.map((suggestion, index) => {
            const isSelected = index === this.#state.selectedIndex;
            const icon = suggestion.icon ? `<span class="suggestion-icon">${suggestion.icon}</span>` : '';
            const category = suggestion.category ? `<span class="suggestion-category">${suggestion.category}</span>` : '';
            const description = suggestion.description ? `<div class="suggestion-description">${suggestion.description}</div>` : '';
            const historyIcon = suggestion.isHistory ? '<span class="suggestion-history-icon">🕒</span>' : '';

            return `
                <div class="searchbox-suggestion ${isSelected ? 'selected' : ''}" 
                     data-index="${index}"
                     role="option"
                     aria-selected="${isSelected}">
                    <div class="suggestion-main">
                        ${historyIcon}
                        ${icon}
                        <span class="suggestion-text">${this.#highlightMatch(suggestion.text, this.#state.value)}</span>
                        ${category}
                    </div>
                    ${description}
                </div>
            `;
        }).join('');

        dropdownContent.innerHTML = suggestionsHtml;
        this.#suggestionElements = dropdownContent.querySelectorAll('.searchbox-suggestion');
    }

    /**
     * Highlights matching text in suggestions
     * @param {string} text - Original text
     * @param {string} query - Search query
     * @returns {string} Highlighted text
     * @private
     */
    #highlightMatch(text, query) {
        if (!query) return text;

        const regex = new RegExp(`(${query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 
            this.#config.caseSensitive ? 'g' : 'gi');
        
        return text.replace(regex, '<mark>$1</mark>');
    }

    /**
     * Selects next suggestion
     * @private
     */
    #selectNextSuggestion() {
        if (!this.#state.isOpen || this.#state.suggestions.length === 0) return;

        this.#state.selectedIndex = Math.min(
            this.#state.selectedIndex + 1, 
            this.#state.suggestions.length - 1
        );

        this.#updateSuggestionSelection();
    }

    /**
     * Selects previous suggestion
     * @private
     */
    #selectPreviousSuggestion() {
        if (!this.#state.isOpen || this.#state.suggestions.length === 0) return;

        this.#state.selectedIndex = Math.max(this.#state.selectedIndex - 1, 0);
        this.#updateSuggestionSelection();
    }

    /**
     * Selects current highlighted suggestion
     * @private
     */
    #selectCurrentSuggestion() {
        if (this.#state.selectedIndex >= 0) {
            this.#selectSuggestion(this.#state.selectedIndex);
        } else {
            this.search();
        }
    }

    /**
     * Selects suggestion by index
     * @param {number} index - Suggestion index
     * @private
     */
    #selectSuggestion(index) {
        const suggestion = this.#state.suggestions[index];
        if (!suggestion) return;

        this.setValue(suggestion.value, false);
        this.hideSuggestions();
        this.#addToHistory(suggestion.value);
        this.#performSearch(suggestion.value);

        this.#eventSystem?.emit('searchbox:suggestion:selected', {
            suggestion,
            index,
            component: this
        });
    }

    /**
     * Updates suggestion selection visual state
     * @private
     */
    #updateSuggestionSelection() {
        this.#suggestionElements.forEach((element, index) => {
            const isSelected = index === this.#state.selectedIndex;
            element.classList.toggle('selected', isSelected);
            element.setAttribute('aria-selected', isSelected);
        });

        // Scroll selected item into view
        if (this.#state.selectedIndex >= 0) {
            const selectedElement = this.#suggestionElements[this.#state.selectedIndex];
            if (selectedElement) {
                selectedElement.scrollIntoView({ block: 'nearest' });
            }
        }

        this.#updateAriaStates();
    }

    /**
     * Updates ARIA states for accessibility
     * @private
     */
    #updateAriaStates() {
        const input = this.#getInputElement();
        if (!input) return;

        input.setAttribute('aria-expanded', this.#state.isOpen);
        
        if (this.#state.selectedIndex >= 0) {
            input.setAttribute('aria-activedescendant', `suggestion-${this.#state.selectedIndex}`);
        } else {
            input.removeAttribute('aria-activedescendant');
        }
    }

    /**
     * Performs search operation
     * @param {string} value - Search value
     * @private
     */
    #performSearch(value) {
        const searchData = {
            query: value,
            filters: this.#state.filters,
            timestamp: new Date().toISOString()
        };

        if (this.#config.onSearch) {
            this.#config.onSearch(searchData);
        }

        this.#eventSystem?.emit('searchbox:search', {
            ...searchData,
            component: this
        });
    }

    /**
     * Adds value to search history
     * @param {string} value - Search value
     * @private
     */
    #addToHistory(value) {
        if (!this.#config.history || !value.trim()) return;

        // Remove existing occurrence
        this.#state.history = this.#state.history.filter(item => item !== value);
        
        // Add to beginning
        this.#state.history.unshift(value);
        
        // Limit history size
        if (this.#state.history.length > this.#config.maxHistory) {
            this.#state.history = this.#state.history.slice(0, this.#config.maxHistory);
        }

        this.#saveHistory();
    }

    /**
     * Loads search history from storage
     * @private
     */
    #loadHistory() {
        if (!this.#config.history) return;

        try {
            const stored = localStorage.getItem('onlyoffice-searchbox-history');
            if (stored) {
                this.#state.history = JSON.parse(stored);
            }
        } catch (error) {
            console.warn('Failed to load search history:', error);
        }
    }

    /**
     * Saves search history to storage
     * @private
     */
    #saveHistory() {
        if (!this.#config.history) return;

        try {
            localStorage.setItem('onlyoffice-searchbox-history', JSON.stringify(this.#state.history));
        } catch (error) {
            console.warn('Failed to save search history:', error);
        }
    }

    /**
     * Clears suggestions
     * @private
     */
    #clearSuggestions() {
        this.#state.suggestions = [];
        this.hideSuggestions();
    }

    /**
     * Updates clear button visibility
     * @private
     */
    #updateClearButton() {
        if (!this.#config.showClearIcon) return;

        const clearIcon = this.#element.querySelector('.clear-icon');
        if (clearIcon) {
            clearIcon.style.display = this.#state.value ? 'flex' : 'none';
        }
    }

    /**
     * Updates loading state
     * @private
     */
    #updateLoadingState() {
        const loadingIcon = this.#element.querySelector('.loading-icon');
        const searchIcon = this.#element.querySelector('.search-icon');
        
        if (loadingIcon) {
            loadingIcon.style.display = this.#state.isLoading ? 'flex' : 'none';
        }
        
        if (searchIcon) {
            searchIcon.style.display = this.#state.isLoading ? 'none' : 'flex';
        }
    }

    /**
     * Initializes filter interface
     * @private
     */
    #initializeFilters() {
        const filtersContainer = this.#element.querySelector('.searchbox-filters');
        if (!filtersContainer || !this.#config.availableFilters.length) return;

        const filtersHtml = this.#config.availableFilters.map(filter => {
            return `
                <label class="filter-option">
                    <input type="checkbox" value="${filter.value}" data-filter="${filter.key}">
                    <span>${filter.label}</span>
                </label>
            `;
        }).join('');

        filtersContainer.innerHTML = `
            <div class="filters-header">Filters:</div>
            <div class="filters-options">${filtersHtml}</div>
        `;

        // Add filter event listeners
        filtersContainer.addEventListener('change', this.#handleFilterChange.bind(this));
    }

    /**
     * Handles filter changes
     * @param {Event} event - Change event
     * @private
     */
    #handleFilterChange(event) {
        const input = event.target;
        if (input.type === 'checkbox') {
            const filterKey = input.dataset.filter;
            const filterValue = input.value;
            
            if (input.checked) {
                if (!this.#state.filters[filterKey]) {
                    this.#state.filters[filterKey] = [];
                }
                this.#state.filters[filterKey].push(filterValue);
            } else {
                if (this.#state.filters[filterKey]) {
                    this.#state.filters[filterKey] = this.#state.filters[filterKey].filter(v => v !== filterValue);
                    if (this.#state.filters[filterKey].length === 0) {
                        delete this.#state.filters[filterKey];
                    }
                }
            }

            this.setFilters(this.#state.filters);
        }
    }

    /**
     * Updates filter display
     * @private
     */
    #updateFilterDisplay() {
        const filtersContainer = this.#element.querySelector('.searchbox-filters');
        if (!filtersContainer) return;

        const checkboxes = filtersContainer.querySelectorAll('input[type="checkbox"]');
        checkboxes.forEach(checkbox => {
            const filterKey = checkbox.dataset.filter;
            const filterValue = checkbox.value;
            
            checkbox.checked = this.#state.filters[filterKey]?.includes(filterValue) || false;
        });
    }

    /**
     * Clears debounce timer
     * @private
     */
    #clearDebounceTimer() {
        if (this.#debounceTimer) {
            clearTimeout(this.#debounceTimer);
            this.#debounceTimer = null;
        }
    }

    /**
     * Binds component events
     * @private
     */
    #bindEvents() {
        // No additional event binding needed here
    }
}

// Export SearchBox component
if (typeof window !== 'undefined') {
    window.SearchBox = SearchBox;
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = SearchBox;
}

export default SearchBox;