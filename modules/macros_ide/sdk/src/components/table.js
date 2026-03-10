/**
 * @fileoverview Simple Table Component for OnlyOffice UI SDK
 * @description Basic data table with built-in accessibility
 * @author OnlyOffice UI SDK Team
 * @version 2.0.0
 */

/**
 * Simple Table Component
 * Basic data table with essential accessibility features
 */
class Table {
    constructor(options = {}) {
        this.options = {
            columns: options.columns || [],
            data: options.data || [],
            sortable: options.sortable !== false,
            selectable: options.selectable || false,
            container: options.container || document.body,
            className: options.className || '',
            caption: options.caption || '',
            ...options
        };
        
        this.id = 'table-' + Date.now() + '-' + Math.random().toString(36).substr(2, 9);
        this.element = null;
        this.sortDirection = {};
        this.selectedRows = new Set();
        
        // Get event system from options
        this.events = options.events;
        this.state = options.state;
        
        this._create();
        this._render();
    }

    /**
     * Set table data
     * @param {Array} data - Table data
     */
    setData(data) {
        this.options.data = data;
        this.selectedRows.clear();
        this._render();
        
        if (this.events) {
            this.events.emit('table:data-changed', { id: this.id, data });
        }
        
        if (this.state) {
            this.state.set(`table.${this.id}.data`, data);
        }
    }

    /**
     * Add row to table
     * @param {Object} row - Row data
     */
    addRow(row) {
        this.options.data.push(row);
        this._render();
        
        if (this.events) {
            this.events.emit('table:row-added', { id: this.id, row });
        }
    }

    /**
     * Remove row from table
     * @param {number} index - Row index
     */
    removeRow(index) {
        if (index >= 0 && index < this.options.data.length) {
            const row = this.options.data.splice(index, 1)[0];
            this.selectedRows.delete(index);
            this._render();
            
            if (this.events) {
                this.events.emit('table:row-removed', { id: this.id, row, index });
            }
        }
    }

    /**
     * Sort table by column
     * @param {string} column - Column key
     */
    sort(column) {
        if (!this.options.sortable) return;
        
        const direction = this.sortDirection[column] === 'asc' ? 'desc' : 'asc';
        this.sortDirection = { [column]: direction };
        
        this.options.data.sort((a, b) => {
            const aVal = a[column];
            const bVal = b[column];
            
            if (aVal < bVal) return direction === 'asc' ? -1 : 1;
            if (aVal > bVal) return direction === 'asc' ? 1 : -1;
            return 0;
        });
        
        this._render();
        
        if (this.events) {
            this.events.emit('table:sorted', { id: this.id, column, direction });
        }
    }

    /**
     * Get selected rows
     * @returns {Array} Selected row data
     */
    getSelectedRows() {
        return Array.from(this.selectedRows).map(index => this.options.data[index]);
    }

    /**
     * Clear selection
     */
    clearSelection() {
        this.selectedRows.clear();
        this._updateSelection();
        
        if (this.events) {
            this.events.emit('table:selection-cleared', { id: this.id });
        }
    }

    /**
     * Destroy table
     */
    destroy() {
        if (this.element && this.element.parentNode) {
            this.element.parentNode.removeChild(this.element);
        }
        
        this.element = null;
        
        if (this.events) {
            this.events.emit('table:destroy', { id: this.id });
        }
    }

    /**
     * Create table elements
     * @private
     */
    _create() {
        this.element = document.createElement('div');
        this.element.id = this.id;
        this.element.className = `table-container ${this.options.className}`.trim();
        
        // Add to container
        this.options.container.appendChild(this.element);
        
        // Add basic styles
        this._addStyles();
    }

    /**
     * Render table content
     * @private
     */
    _render() {
        const { columns, data, caption, sortable, selectable } = this.options;
        
        let html = '<table class="data-table" role="table">';
        
        // Caption
        if (caption) {
            html += `<caption>${caption}</caption>`;
        }
        
        // Header
        html += '<thead><tr>';
        
        if (selectable) {
            html += `
                <th scope="col" class="select-column">
                    <input type="checkbox" id="${this.id}-select-all" aria-label="Select all rows">
                </th>
            `;
        }
        
        columns.forEach(column => {
            const sortClass = this.sortDirection[column.key] ? `sorted-${this.sortDirection[column.key]}` : '';
            const sortable_attr = sortable ? 'data-sortable="true"' : '';
            const aria_sort = this.sortDirection[column.key] ? `aria-sort="${this.sortDirection[column.key]}ending"` : 'aria-sort="none"';
            
            html += `
                <th scope="col" 
                    class="column-header ${sortClass}" 
                    data-column="${column.key}"
                    ${sortable_attr}
                    ${sortable ? 'tabindex="0"' : ''}
                    ${sortable ? aria_sort : ''}>
                    ${column.title}
                    ${sortable ? '<span class="sort-indicator" aria-hidden="true"></span>' : ''}
                </th>
            `;
        });
        
        html += '</tr></thead>';
        
        // Body
        html += '<tbody>';
        
        data.forEach((row, index) => {
            const selected = this.selectedRows.has(index);
            html += `<tr class="${selected ? 'selected' : ''}" data-index="${index}">`;
            
            if (selectable) {
                html += `
                    <td class="select-column">
                        <input type="checkbox" 
                               id="${this.id}-row-${index}" 
                               ${selected ? 'checked' : ''}
                               aria-label="Select row ${index + 1}">
                    </td>
                `;
            }
            
            columns.forEach(column => {
                const value = row[column.key] || '';
                html += `<td data-column="${column.key}">${value}</td>`;
            });
            
            html += '</tr>';
        });
        
        html += '</tbody></table>';
        
        this.element.innerHTML = html;
        
        // Add event listeners
        this._addEventListeners();
    }

    /**
     * Add event listeners
     * @private
     */
    _addEventListeners() {
        const table = this.element.querySelector('table');
        
        // Column sorting
        if (this.options.sortable) {
            table.addEventListener('click', (e) => {
                const header = e.target.closest('th[data-sortable="true"]');
                if (header) {
                    const column = header.getAttribute('data-column');
                    this.sort(column);
                }
            });
            
            // Keyboard sorting
            table.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    const header = e.target.closest('th[data-sortable="true"]');
                    if (header) {
                        e.preventDefault();
                        const column = header.getAttribute('data-column');
                        this.sort(column);
                    }
                }
            });
        }
        
        // Row selection
        if (this.options.selectable) {
            // Select all checkbox
            const selectAll = table.querySelector('#' + this.id + '-select-all');
            if (selectAll) {
                selectAll.addEventListener('change', (e) => {
                    if (e.target.checked) {
                        this.options.data.forEach((_, index) => {
                            this.selectedRows.add(index);
                        });
                    } else {
                        this.selectedRows.clear();
                    }
                    this._updateSelection();
                });
            }
            
            // Individual row checkboxes
            table.addEventListener('change', (e) => {
                if (e.target.type === 'checkbox' && e.target !== selectAll) {
                    const row = e.target.closest('tr');
                    const index = parseInt(row.getAttribute('data-index'));
                    
                    if (e.target.checked) {
                        this.selectedRows.add(index);
                    } else {
                        this.selectedRows.delete(index);
                    }
                    
                    this._updateSelection();
                    
                    if (this.events) {
                        this.events.emit('table:row-selected', { 
                            id: this.id, 
                            index, 
                            selected: e.target.checked,
                            row: this.options.data[index]
                        });
                    }
                }
            });
        }
    }

    /**
     * Update selection UI
     * @private
     */
    _updateSelection() {
        const table = this.element.querySelector('table');
        const selectAll = table.querySelector('#' + this.id + '-select-all');
        
        // Update row classes
        table.querySelectorAll('tbody tr').forEach((row) => {
            const index = parseInt(row.getAttribute('data-index'));
            const checkbox = row.querySelector('input[type="checkbox"]');
            
            if (this.selectedRows.has(index)) {
                row.classList.add('selected');
                if (checkbox) checkbox.checked = true;
            } else {
                row.classList.remove('selected');
                if (checkbox) checkbox.checked = false;
            }
        });
        
        // Update select all checkbox
        if (selectAll) {
            const totalRows = this.options.data.length;
            const selectedCount = this.selectedRows.size;
            
            selectAll.checked = selectedCount === totalRows && totalRows > 0;
            selectAll.indeterminate = selectedCount > 0 && selectedCount < totalRows;
        }
    }

    /**
     * Add basic table styles
     * @private
     */
    _addStyles() {
        const styleId = 'onlyoffice-table-styles';
        
        if (document.getElementById(styleId)) return;
        
        const style = document.createElement('style');
        style.id = styleId;
        style.textContent = `
            .table-container {
                overflow-x: auto;
            }
            
            .data-table {
                width: 100%;
                border-collapse: collapse;
                font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
            }
            
            .data-table th,
            .data-table td {
                padding: 8px 12px;
                text-align: left;
                border-bottom: 1px solid #e1e4e8;
            }
            
            .data-table th {
                background-color: #f6f8fa;
                font-weight: 600;
                color: #24292e;
            }
            
            .data-table th[data-sortable="true"] {
                cursor: pointer;
                user-select: none;
                position: relative;
            }
            
            .data-table th[data-sortable="true"]:hover {
                background-color: #f1f3f4;
            }
            
            .data-table th[data-sortable="true"]:focus {
                outline: 2px solid #0366d6;
                outline-offset: -2px;
            }
            
            .sort-indicator {
                position: absolute;
                right: 4px;
                top: 50%;
                transform: translateY(-50%);
            }
            
            .sorted-asc .sort-indicator::after {
                content: '↑';
            }
            
            .sorted-desc .sort-indicator::after {
                content: '↓';
            }
            
            .data-table tbody tr:hover {
                background-color: #f6f8fa;
            }
            
            .data-table tbody tr.selected {
                background-color: #e1f5fe;
            }
            
            .select-column {
                width: 40px;
                text-align: center;
            }
            
            .data-table caption {
                text-align: left;
                font-weight: 600;
                margin-bottom: 8px;
                color: #24292e;
            }
        `;
        
        document.head.appendChild(style);
    }
}

export { Table };
export default Table;