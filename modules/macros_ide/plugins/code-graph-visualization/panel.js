/**
 * TASK-129-PHASE-C: Code Graph Visualization Panel UI
 *
 * @fileoverview UI panel displaying interactive dependency graphs
 * @description Renders code dependency graphs using D3 + dagre-d3 with
 * interactive features (zoom, pan, node click).
 *
 * Architecture References:
 * - Implementation Plan: TASK-129-PHASE-C Integration Plan
 * - Base Class: modules/macros_ide/scripts/ui/panel-base.js
 * - Plugin: modules/macros_ide/plugins/code-graph-visualization/plugin.js
 * - Coding Standards: .memory_bank/analysis/reference/guides/coding_standards.md
 *
 * External Dependencies:
 * - PanelBase: Base class for panel lifecycle
 * - window.OnlyOfficeDependencyViz: For graph rendering
 * - DOM: For panel rendering
 *
 * @module CodeGraphVisualizationPanel
 * @version 1.0.0
 * @author R7 Team
 *
 * @task_id TASK-129-PHASE-C
 * @coding_standard Adheres to: .memory_bank/analysis/reference/guides/coding_standards.md
 * @history
 *  - 2025-11-06: Created - TASK-129-PHASE-C: Phase 2 Code Graph Integration
 */

/**
 * Code Graph Visualization Panel
 *
 * @class CodeGraphVisualizationPanel
 * @extends PanelBase
 * @description Displays interactive dependency graphs with D3 + dagre-d3.
 *
 * Display Sections:
 * - Graph Metadata: Node count, edge count, variables
 * - Interactive SVG: Zoom/pan enabled graph visualization
 * - Legend: Color-coded API categories
 * - Empty State: Instructions when no data
 *
 * Visual Elements:
 * - Nodes: API calls (color-coded by category)
 * - Edges: Dependencies between API calls
 * - Labels: Variable names on edges
 * - Controls: Zoom in/out, reset, export
 *
 * @example
 * const panel = new CodeGraphVisualizationPanel();
 * panel.mount(document.getElementById('code-graph-panel'));
 * panel.show();
 * panel.update({
 *   nodes: [...],
 *   edges: [...],
 *   metadata: { totalAPICalls: 10, uniqueAPIs: 5 }
 * });
 */
class CodeGraphVisualizationPanel extends PanelBase {
    /**
     * Current graph data
     * @private
     * @type {Object|null}
     */
    #graphData = null;

    /**
     * SVG container element
     * @private
     * @type {HTMLElement|null}
     */
    #svgContainer = null;

    /**
     * Creates a new CodeGraphVisualizationPanel instance
     */
    constructor() {
        super();
        window.debug?.debug('CodeGraphVisualizationPanel', 'Panel instance created');
    }

    /**
     * Get panel HTML
     * @override
     * @returns {string} HTML string
     */
    getHTML() {
        if (!this.#graphData) {
            return this.#getEmptyStateHTML();
        }

        const { nodes, edges, metadata } = this.#graphData;

        return `
            <div class="code-graph-panel">
                <h3 class="panel-title">Code Graph Visualization</h3>

                <!-- Metadata Section -->
                <div class="graph-metadata">
                    <div class="metadata-item">
                        <span class="metadata-label">Nodes:</span>
                        <span class="metadata-value">${nodes.length}</span>
                    </div>
                    <div class="metadata-item">
                        <span class="metadata-label">Edges:</span>
                        <span class="metadata-value">${edges.length}</span>
                    </div>
                    <div class="metadata-item">
                        <span class="metadata-label">Variables:</span>
                        <span class="metadata-value">${metadata.variables}</span>
                    </div>
                    <div class="metadata-item">
                        <span class="metadata-label">Total API Calls:</span>
                        <span class="metadata-value">${metadata.totalAPICalls}</span>
                    </div>
                </div>

                <!-- Graph Controls -->
                <div class="graph-controls">
                    <button class="graph-btn" onclick="window.codeGraphPanel?.zoomIn()">
                        <span>Zoom In</span>
                    </button>
                    <button class="graph-btn" onclick="window.codeGraphPanel?.zoomOut()">
                        <span>Zoom Out</span>
                    </button>
                    <button class="graph-btn" onclick="window.codeGraphPanel?.resetZoom()">
                        <span>Reset View</span>
                    </button>
                    <button class="graph-btn" onclick="window.codeGraphPanel?.exportGraph()">
                        <span>Export JSON</span>
                    </button>
                </div>

                <!-- Graph Visualization Container -->
                <div class="graph-container" id="code-graph-svg-container">
                    <svg id="code-graph-svg" width="100%" height="500"></svg>
                </div>

                <!-- Legend -->
                <div class="graph-legend">
                    <h4>Legend</h4>
                    <div class="legend-items">
                        <div class="legend-item">
                            <span class="legend-color" style="background: #4CAF50;"></span>
                            <span>Api (Core)</span>
                        </div>
                        <div class="legend-item">
                            <span class="legend-color" style="background: #2196F3;"></span>
                            <span>ApiRange</span>
                        </div>
                        <div class="legend-item">
                            <span class="legend-color" style="background: #FF9800;"></span>
                            <span>ApiWorksheet</span>
                        </div>
                        <div class="legend-item">
                            <span class="legend-color" style="background: #9C27B0;"></span>
                            <span>ApiChart</span>
                        </div>
                        <div class="legend-item">
                            <span class="legend-color" style="background: #F44336;"></span>
                            <span>ApiComment</span>
                        </div>
                        <div class="legend-item">
                            <span class="legend-color" style="background: #757575;"></span>
                            <span>Unknown</span>
                        </div>
                    </div>
                </div>

                <!-- Node Details (shows on click) -->
                <div class="node-details" id="code-graph-node-details" style="display: none;">
                    <h4>Node Details</h4>
                    <div id="code-graph-node-info"></div>
                </div>
            </div>
        `;
    }

    /**
     * Get empty state HTML
     * @private
     * @returns {string} HTML string
     */
    #getEmptyStateHTML() {
        return `
            <div class="code-graph-panel">
                <h3 class="panel-title">Code Graph Visualization</h3>
                <div class="empty-state">
                    <div class="empty-icon">📊</div>
                    <h4>No Graph Data</h4>
                    <p>Enable this plugin and run a macro to see the dependency graph.</p>
                    <p class="empty-hint">
                        The graph will show:
                        <ul>
                            <li>API method calls as nodes</li>
                            <li>Variable dependencies as edges</li>
                            <li>Call flow between APIs</li>
                            <li>Color-coded categories</li>
                        </ul>
                    </p>
                </div>
            </div>
        `;
    }

    /**
     * Update panel with new graph data
     * @param {Object|null} graphData - Graph data or null to clear
     * @returns {void}
     */
    update(graphData) {
        this.#graphData = graphData;
        this.refresh();

        if (graphData && this._isVisible()) {
            // Render graph visualization after DOM update
            setTimeout(() => this.#renderGraph(), 100);
        }
    }

    /**
     * Render graph visualization using bundle
     * @private
     * @returns {void}
     */
    #renderGraph() {
        if (!this.#graphData) {
            window.debug?.warn('CodeGraphVisualizationPanel', 'No graph data to render');
            return;
        }

        if (typeof window.OnlyOfficeDependencyViz === 'undefined') {
            window.debug?.error('CodeGraphVisualizationPanel', 'Bundle not loaded');
            return;
        }

        try {
            const svgElement = document.getElementById('code-graph-svg');
            if (!svgElement) {
                window.debug?.warn('CodeGraphVisualizationPanel', 'SVG element not found');
                return;
            }

            // For now, render basic text representation
            // Phase 4 will add full D3 + dagre-d3 visualization
            const { nodes, edges } = this.#graphData;

            // Clear previous content
            svgElement.innerHTML = '';

            // Add text representation
            const text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
            text.setAttribute('x', '50');
            text.setAttribute('y', '50');
            text.setAttribute('fill', '#333');
            text.textContent = `Graph: ${nodes.length} nodes, ${edges.length} edges`;
            svgElement.appendChild(text);

            // Add node list
            nodes.forEach((node, index) => {
                const nodeText = document.createElementNS('http://www.w3.org/2000/svg', 'text');
                nodeText.setAttribute('x', '50');
                nodeText.setAttribute('y', `${80 + index * 20}`);
                nodeText.setAttribute('fill', this.#getNodeColor(node.type));
                nodeText.setAttribute('font-size', '12');
                nodeText.textContent = `• ${node.label}`;
                svgElement.appendChild(nodeText);
            });

            window.debug?.info('CodeGraphVisualizationPanel', 'Graph rendered successfully');

        } catch (error) {
            window.debug?.error('CodeGraphVisualizationPanel', 'Error rendering graph:', error);
        }
    }

    /**
     * Get node color by type
     * @private
     * @param {string} type - API type
     * @returns {string} Color hex
     */
    #getNodeColor(type) {
        const colors = {
            'Api': '#4CAF50',
            'ApiRange': '#2196F3',
            'ApiWorksheet': '#FF9800',
            'ApiChart': '#9C27B0',
            'ApiComment': '#F44336',
            'Unknown': '#757575'
        };
        return colors[type] || colors['Unknown'];
    }

    /**
     * Zoom in graph
     * @returns {void}
     */
    zoomIn() {
        window.debug?.info('CodeGraphVisualizationPanel', 'Zoom in requested (to be implemented in Phase 4)');
    }

    /**
     * Zoom out graph
     * @returns {void}
     */
    zoomOut() {
        window.debug?.info('CodeGraphVisualizationPanel', 'Zoom out requested (to be implemented in Phase 4)');
    }

    /**
     * Reset zoom to default
     * @returns {void}
     */
    resetZoom() {
        window.debug?.info('CodeGraphVisualizationPanel', 'Reset zoom requested (to be implemented in Phase 4)');
    }

    /**
     * Export graph as JSON
     * @returns {void}
     */
    exportGraph() {
        if (!this.#graphData) {
            window.debug?.warn('CodeGraphVisualizationPanel', 'No graph to export');
            return;
        }

        try {
            const json = JSON.stringify(this.#graphData, null, 2);
            const blob = new Blob([json], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `code-graph-${Date.now()}.json`;
            a.click();
            URL.revokeObjectURL(url);

            window.debug?.info('CodeGraphVisualizationPanel', 'Graph exported successfully');
        } catch (error) {
            window.debug?.error('CodeGraphVisualizationPanel', 'Error exporting graph:', error);
        }
    }

    /**
     * Show panel
     * @override
     * @returns {void}
     */
    show() {
        super.show();
        if (this.#graphData) {
            setTimeout(() => this.#renderGraph(), 100);
        }
    }
}

// Export to window for global access
if (typeof window !== 'undefined') {
    window.CodeGraphVisualizationPanel = CodeGraphVisualizationPanel;
    window.debug?.debug?.('CodeGraphVisualizationPanel', 'Panel class loaded successfully', {
      panel: typeof window.CodeGraphVisualizationPanel
    });
}
