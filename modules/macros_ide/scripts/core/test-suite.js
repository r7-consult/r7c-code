/**
 * # TASK-097.1: Test Suite Infrastructure
 *
 * TestSuite - Singleton test runner for ADR-003 plugin system testing
 *
 * This module provides a simple, developer-mode-only test infrastructure for
 * comprehensive testing of the macros IDE plugin. Tests are organized by category
 * (unit, integration, validation, performance, hot-reload) and executed asynchronously.
 *
 * Architecture References:
 * - Project Overview: .memory_bank/README.md
 * - Coding Standards: .memory_bank/analysis/reference/guides/coding_standards.md
 * - ADR-003: Plugin System Architecture
 *
 * @task_id TASK-097.1
 * @coding_standard Adheres to: .memory_bank/analysis/reference/guides/coding_standards.md
 * @history
 *  - 2025-10-25: Created by dev-agent - TASK-097.1: Phase 4.1 Test Infrastructure
 */

// =============================================================================
// 1. IMPORTS AND DEPENDENCIES
// =============================================================================

// No external dependencies - uses built-in browser APIs

// =============================================================================
// 2. CONSTANTS AND CONFIGURATION
// =============================================================================

const TEST_CATEGORIES = ['unit', 'integration', 'validation', 'performance', 'hot-reload', 'wasm-sdk', 'examples-hc', 'macro-run-progress'];
const DEVELOPER_MODE_KEY = 'developerMode';

// =============================================================================
// 3. DATA MODELS AND TYPE DEFINITIONS
// =============================================================================

/**
 * Test result structure
 * @typedef {Object} TestResult
 * @property {string} category - Test category (unit, integration, etc.)
 * @property {string} name - Test name
 * @property {'PASS'|'FAIL'} status - Test status
 * @property {number} duration - Test duration in milliseconds
 * @property {string} [error] - Error message if test failed
 * @property {string} [stack] - Error stack trace if test failed
 */

/**
 * Test function structure
 * @typedef {Object} Test
 * @property {string} name - Test name
 * @property {Function} fn - Async test function
 */

// =============================================================================
// 4. UTILITY FUNCTIONS AND HELPERS
// =============================================================================

// No utility functions needed

// =============================================================================
// 5. CORE BUSINESS LOGIC
// =============================================================================

/**
 * TestSuite - Singleton test runner
 *
 * Provides a simple test infrastructure for ADR-003 plugin system testing.
 * Only loads in developer mode (localStorage.developerMode === 'true').
 *
 * Features:
 * - Singleton pattern for global access
 * - Async test support
 * - Category-based organization
 * - Performance tracking
 * - Console and HTML results display
 *
 * @example
 * const testSuite = TestSuite.getInstance();
 *
 * testSuite.registerTest('unit', 'Example test', async () => {
 *   const result = 2 + 2;
 *   if (result !== 4) {
 *     throw new Error(`Expected 4, got ${result}`);
 *   }
 * });
 *
 * await testSuite.runAll();
 */
class TestSuite {
  static instance = null;

  /**
   * Private constructor (use getInstance())
   */
  constructor() {
    if (TestSuite.instance) {
      throw new Error('TestSuite is a singleton. Use TestSuite.getInstance()');
    }

    /**
     * Map of category -> tests[]
     * @type {Map<string, Test[]>}
     */
    this.tests = new Map();

    /**
     * Array of test results
     * @type {TestResult[]}
     */
    this.results = [];

    // Initialize categories
    TEST_CATEGORIES.forEach(category => {
      this.tests.set(category, []);
    });
  }

  /**
   * Get TestSuite singleton instance
   * @returns {TestSuite}
   */
  static getInstance() {
    if (!TestSuite.instance) {
      TestSuite.instance = new TestSuite();
    }
    return TestSuite.instance;
  }

  /**
   * Check if developer mode is enabled
   * @returns {boolean}
   */
  static isDeveloperMode() {
    try {
      return localStorage.getItem(DEVELOPER_MODE_KEY) === 'true';
    } catch (error) {
      console.warn('[TestSuite] Cannot access localStorage:', error);
      return false;
    }
  }

  /**
   * Register a test
   *
   * @param {string} category - Test category (unit, integration, validation, performance, hot-reload)
   * @param {string} name - Test name (descriptive, unique within category)
   * @param {Function} asyncTestFn - Async test function (throw error to fail)
   *
   * @example
   * testSuite.registerTest('unit', 'Math addition works', async () => {
   *   if (2 + 2 !== 4) {
   *     throw new Error('Math is broken!');
   *   }
   * });
   */
  registerTest(category, name, asyncTestFn) {
    if (!TEST_CATEGORIES.includes(category)) {
      console.warn(`[TestSuite] Unknown category: ${category}. Valid: ${TEST_CATEGORIES.join(', ')}`);
      return;
    }

    if (typeof asyncTestFn !== 'function') {
      console.error(`[TestSuite] Test function must be a function, got: ${typeof asyncTestFn}`);
      return;
    }

    if (!this.tests.has(category)) {
      this.tests.set(category, []);
    }

    this.tests.get(category).push({ name, fn: asyncTestFn });
    console.log(`[TestSuite] Registered test: [${category}] ${name}`);
  }

  /**
   * Run all registered tests
   * @returns {Promise<TestResult[]>}
   */
  async runAll() {
    console.group('[TestSuite] Running all tests');
    console.time('[TestSuite] Total duration');

    this.results = [];

    for (const category of TEST_CATEGORIES) {
      await this.runCategory(category);
    }

    console.timeEnd('[TestSuite] Total duration');
    this.displayResults();
    console.groupEnd();

    return this.results;
  }

  /**
   * Run all tests in a category
   *
   * @param {string} category - Category to run
   * @returns {Promise<void>}
   */
  async runCategory(category) {
    const tests = this.tests.get(category) || [];

    if (tests.length === 0) {
      console.log(`[TestSuite] No tests registered for category: ${category}`);
      return;
    }

    console.group(`[TestSuite] Running ${category} tests (${tests.length} total)`);

    for (const test of tests) {
      const result = await this.runSingleTest(category, test);
      this.results.push(result);

      const statusSymbol = result.status === 'PASS' ? '✓' : '✗';
      const statusColor = result.status === 'PASS' ? 'color: green' : 'color: red';
      console.log(`%c${statusSymbol} ${result.name} (${result.duration.toFixed(2)}ms)`, statusColor);

      if (result.error) {
        console.error(`  Error: ${result.error}`);
      }
    }

    console.groupEnd();
  }

  /**
   * Run a single test
   *
   * @param {string} category - Test category
   * @param {Test} test - Test to run
   * @returns {Promise<TestResult>}
   */
  async runSingleTest(category, test) {
    const startTime = performance.now();

    try {
      await test.fn();

      return {
        category,
        name: test.name,
        status: 'PASS',
        duration: performance.now() - startTime
      };
    } catch (error) {
      return {
        category,
        name: test.name,
        status: 'FAIL',
        error: error.message,
        stack: error.stack,
        duration: performance.now() - startTime
      };
    }
  }

  /**
   * Display test results
   *
   * Outputs to console.table() and optionally to HTML element with id 'test-results-panel'
   */
  displayResults() {
    // Console output
    console.group('[TestSuite] Test Results');
    console.table(this.results.map(r => ({
      Category: r.category,
      Test: r.name,
      Status: r.status,
      'Duration (ms)': r.duration.toFixed(2),
      Error: r.error || ''
    })));

    const summary = this.getSummary();
    const successRate = ((summary.passed / summary.total) * 100).toFixed(1);

    console.log(`Summary: ${summary.passed}/${summary.total} passed (${successRate}% success rate)`);
    console.groupEnd();

    // Optional: HTML display
    const resultsDiv = document.getElementById('test-results-panel');
    if (resultsDiv) {
      resultsDiv.innerHTML = this.formatResultsHTML();
      resultsDiv.style.display = 'block';
    }
  }

  /**
   * Get test summary statistics
   * @returns {{total: number, passed: number, failed: number, successRate: number}}
   */
  getSummary() {
    const total = this.results.length;
    const passed = this.results.filter(r => r.status === 'PASS').length;
    const failed = total - passed;
    const successRate = total > 0 ? (passed / total) * 100 : 0;

    return { total, passed, failed, successRate };
  }

  /**
   * Format results as HTML
   * @returns {string}
   */
  formatResultsHTML() {
    const summary = this.getSummary();
    let html = `<h3>Test Results: ${summary.passed}/${summary.total} passed (${summary.successRate.toFixed(1)}%)</h3>`;

    // Group by category
    const byCategory = new Map();
    this.results.forEach(result => {
      if (!byCategory.has(result.category)) {
        byCategory.set(result.category, []);
      }
      byCategory.get(result.category).push(result);
    });

    // Render each category
    for (const [category, tests] of byCategory) {
      html += `<h4>${category} (${tests.length} tests)</h4>`;

      for (const result of tests) {
        const statusClass = result.status === 'PASS' ? 'pass' : 'fail';
        const statusSymbol = result.status === 'PASS' ? '✓' : '✗';

        html += `<div class="test-result ${statusClass}">`;
        html += `<strong>${statusSymbol} ${result.status}</strong> ${result.name}`;
        html += ` <span class="duration">(${result.duration.toFixed(2)}ms)</span>`;

        if (result.error) {
          html += `<pre class="error">${result.error}</pre>`;
        }

        html += `</div>`;
      }
    }

    return html;
  }

  /**
   * Get total test count
   * @returns {number}
   */
  getTotalTestCount() {
    let count = 0;
    for (const tests of this.tests.values()) {
      count += tests.length;
    }
    return count;
  }

  /**
   * Clear all test results (for re-running)
   */
  clearResults() {
    this.results = [];
  }

  /**
   * Clear all registered tests (useful for testing)
   */
  clearTests() {
    TEST_CATEGORIES.forEach(category => {
      this.tests.set(category, []);
    });
  }
}

// =============================================================================
// 6. API ENDPOINTS AND ROUTES
// =============================================================================

// Not applicable for test infrastructure

// =============================================================================
// 7. INITIALIZATION AND STARTUP
// =============================================================================

// Export to window for global access
if (typeof window !== 'undefined') {
  window.TestSuite = TestSuite;
  console.log('[TestSuite] TestSuite class exported to window');
}
