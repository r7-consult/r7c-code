/**
 * Variable Overlay Module
 *
 * Renders runtime variable values as visual "bubbles" on D3 graph nodes
 * with type-based color coding and hover tooltips.
 *
 * Part of TASK-123 Phase 1 Task 1.2: Runtime Data Overlay
 */

// Initialize LogService for proper logging (TASK-124 Phase 1)
const LogService = window.LogService;
const logger = LogService ? LogService.createLogger('variable-overlay') : null;

/**
 * Variable type to color mapping
 * @type {Object.<string, string>}
 */
const TYPE_COLORS = {
    number: '#4A90E2',      // Blue
    string: '#7ED321',      // Green
    object: '#F5A623',      // Orange
    boolean: '#9013FE',     // Purple
    undefined: '#D0021B',   // Red
    null: '#D0021B',        // Red
    function: '#50E3C2',    // Teal
    error: '#D0021B'        // Red
};

/**
 * Get color for variable type
 * @param {*} value - The variable value
 * @returns {string} Hex color code
 */
function getTypeColor(value) {
    if (value === undefined) return TYPE_COLORS.undefined;
    if (value === null) return TYPE_COLORS.null;

    const type = typeof value;

    // Check for error objects
    if (value instanceof Error || (type === 'object' && value.name && value.message)) {
        return TYPE_COLORS.error;
    }

    return TYPE_COLORS[type] || TYPE_COLORS.object;
}

/**
 * Get human-readable type name
 * @param {*} value - The variable value
 * @returns {string} Type name
 */
function getTypeName(value) {
    if (value === undefined) return 'undefined';
    if (value === null) return 'null';
    if (value instanceof Error) return 'Error';
    if (Array.isArray(value)) return 'Array';
    return typeof value;
}

/**
 * Format variable value for display
 * Handles complex types, circular references, and truncation
 * @param {*} value - The variable value
 * @param {number} maxLength - Maximum string length (default 100)
 * @param {number} maxDepth - Maximum object depth (default 3)
 * @returns {string} Formatted value
 */
function formatVariableValue(value, maxLength = 100, maxDepth = 3) {
    const seen = new WeakSet();

    function format(val, depth = 0) {
        // Primitives
        if (val === undefined) return 'undefined';
        if (val === null) return 'null';
        if (typeof val === 'string') {
            const truncated = val.length > maxLength ? val.substring(0, maxLength) + '...' : val;
            return `"${truncated}"`;
        }
        if (typeof val === 'number' || typeof val === 'boolean') {
            return String(val);
        }
        if (typeof val === 'function') {
            return `[Function: ${val.name || 'anonymous'}]`;
        }

        // Objects
        if (typeof val === 'object') {
            // Circular reference detection
            if (seen.has(val)) {
                return '[Circular Reference]';
            }
            seen.add(val);

            // Max depth reached
            if (depth >= maxDepth) {
                return Array.isArray(val) ? '[Array]' : '[Object]';
            }

            // Error objects
            if (val instanceof Error) {
                return `${val.name}: ${val.message}`;
            }

            // Arrays
            if (Array.isArray(val)) {
                if (val.length === 0) return '[]';
                const items = val.slice(0, 5).map(item => format(item, depth + 1));
                const suffix = val.length > 5 ? `, ... +${val.length - 5} more` : '';
                return `[${items.join(', ')}${suffix}]`;
            }

            // Plain objects
            const keys = Object.keys(val);
            if (keys.length === 0) return '{}';
            const pairs = keys.slice(0, 5).map(key => {
                return `${key}: ${format(val[key], depth + 1)}`;
            });
            const suffix = keys.length > 5 ? `, ... +${keys.length - 5} more` : '';
            return `{ ${pairs.join(', ')}${suffix} }`;
        }

        return String(val);
    }

    return format(value);
}

/**
 * Render variable bubbles on D3 graph nodes
 * @param {d3.Selection} svg - D3 SVG selection
 * @param {Object} snapshot - Execution snapshot with variables
 */
function renderVariableBubbles(svg, snapshot) {
    if (!snapshot || !snapshot.variables) return;

    const variables = snapshot.variables;
    const nodeId = snapshot.nodeId;

    // Find the target node
    const nodeGroup = svg.select(`#node-${nodeId}`);
    if (nodeGroup.empty()) {
        if (logger) logger.warn(`Node not found: ${nodeId}`);
        return;
    }

    // Remove existing variable bubbles for this node
    nodeGroup.selectAll('.variable-bubble-group').remove();

    // Get variable entries
    const varEntries = Object.entries(variables);
    if (varEntries.length === 0) return;

    // Create bubble group
    const bubbleGroup = nodeGroup.append('g')
        .attr('class', 'variable-bubble-group');

    // Render each variable as a bubble
    varEntries.forEach(([varName, varValue], index) => {
        const bubble = bubbleGroup.append('g')
            .attr('class', 'variable-bubble')
            .attr('transform', `translate(${20 + (index * 15)}, -10)`);

        // Bubble circle
        bubble.append('circle')
            .attr('r', 6)
            .attr('fill', getTypeColor(varValue))
            .attr('stroke', '#fff')
            .attr('stroke-width', 1.5)
            .attr('opacity', 0)
            .transition()
            .duration(300)
            .attr('opacity', 0.9);

        // Tooltip on hover
        bubble.append('title')
            .text(`${varName}: ${formatVariableValue(varValue)}\n(${getTypeName(varValue)})`);

        // Hover effects
        bubble
            .on('mouseover', function() {
                d3.select(this).select('circle')
                    .transition()
                    .duration(150)
                    .attr('r', 8)
                    .attr('opacity', 1);
            })
            .on('mouseout', function() {
                d3.select(this).select('circle')
                    .transition()
                    .duration(150)
                    .attr('r', 6)
                    .attr('opacity', 0.9);
            });
    });
}

/**
 * Clear all variable bubbles from graph
 * @param {d3.Selection} svg - D3 SVG selection
 */
function clearVariableBubbles(svg) {
    svg.selectAll('.variable-bubble-group')
        .transition()
        .duration(200)
        .attr('opacity', 0)
        .remove();
}

/**
 * Update variable bubbles for current execution state
 * @param {d3.Selection} svg - D3 SVG selection
 * @param {Array} trace - Execution trace array
 * @param {number} stepIndex - Current step index
 */
function updateVariableBubbles(svg, trace, stepIndex) {
    if (!trace || stepIndex < 0 || stepIndex >= trace.length) {
        clearVariableBubbles(svg);
        return;
    }

    const snapshot = trace[stepIndex];
    renderVariableBubbles(svg, snapshot);
}

/**
 * Render variable bubbles for all snapshots in trace
 * (useful for showing final state of all nodes)
 * @param {d3.Selection} svg - D3 SVG selection
 * @param {Array} trace - Execution trace array
 */
function renderAllVariableBubbles(svg, trace) {
    if (!trace || trace.length === 0) return;

    // Group snapshots by nodeId (keep last snapshot per node)
    const nodeSnapshots = new Map();
    trace.forEach(snapshot => {
        if (snapshot.nodeId && snapshot.variables) {
            nodeSnapshots.set(snapshot.nodeId, snapshot);
        }
    });

    // Render bubbles for each node
    nodeSnapshots.forEach((snapshot, nodeId) => {
        renderVariableBubbles(svg, snapshot);
    });
}

// Export for use in sidebar.js and timeline controller
if (typeof window !== 'undefined') {
    window.VariableOverlay = {
        renderVariableBubbles,
        clearVariableBubbles,
        updateVariableBubbles,
        renderAllVariableBubbles,
        formatVariableValue,
        getTypeColor,
        getTypeName
    };
}
