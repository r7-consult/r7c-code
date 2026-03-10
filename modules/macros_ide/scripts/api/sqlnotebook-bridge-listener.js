/**
 * @file sqlnotebook-bridge-listener.js
 * @description Plugin-side listener for Api.SqlNotebook.query() bridge
 *
 * Listens for query requests from document context (via localStorage)
 * and executes them using SqlNotebookApiExtension in plugin context.
 */

;(function() {
  'use strict';

  console.log('[SqlNotebook Bridge Listener] Initializing...');

  /**
   * Process query from localStorage
   * @param {string} queryId - Query ID key
   */
  function processQuery(queryId) {
    try {
      const queryJson = localStorage.getItem(queryId);
      if (!queryJson) {
        return;
      }

      console.log('[SqlNotebook Bridge] Processing query:', queryId);

      const queryData = JSON.parse(queryJson);
      const { sql, filename, options } = queryData;

      // Execute query using SqlNotebookApiExtension
      let result;
      if (window.SqlNotebookApiExtension && typeof window.SqlNotebookApiExtension.query === 'function') {
        result = window.SqlNotebookApiExtension.query(sql, filename, options);
      } else {
        result = {
          ok: false,
          error: {
            code: 'EXTENSION_NOT_LOADED',
            message: 'SqlNotebookApiExtension not available in plugin context'
          }
        };
      }

      // Store result in localStorage
      const resultKey = 'sqlnb_result_' + queryId.replace('sqlnb_query_', '');
      localStorage.setItem(resultKey, JSON.stringify(result));

      console.log('[SqlNotebook Bridge] Query completed:', queryId, result.ok ? 'SUCCESS' : 'FAILED');

    } catch (error) {
      console.error('[SqlNotebook Bridge] Error processing query:', error);

      // Try to write error result
      try {
        const resultKey = 'sqlnb_result_' + queryId.replace('sqlnb_query_', '');
        const errorResult = {
          ok: false,
          error: {
            code: 'BRIDGE_ERROR',
            message: error.message || String(error)
          }
        };
        localStorage.setItem(resultKey, JSON.stringify(errorResult));
      } catch (_) {
        // Failed to write error
      }
    }
  }

  /**
   * Poll localStorage for query requests
   */
  function pollForQueries() {
    try {
      // Check all localStorage keys for query requests
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.startsWith('sqlnb_query_')) {
          processQuery(key);
        }
      }
    } catch (error) {
      console.error('[SqlNotebook Bridge] Polling error:', error);
    }
  }

  // Start polling interval
  const POLL_INTERVAL_MS = 50; // 50ms - fast enough for responsiveness
  setInterval(pollForQueries, POLL_INTERVAL_MS);

  // Also listen for storage events (cross-tab communication)
  window.addEventListener('storage', function(event) {
    if (event.key && event.key.startsWith('sqlnb_query_')) {
      console.log('[SqlNotebook Bridge] Storage event received:', event.key);
      processQuery(event.key);
    }
  });

  console.log('[SqlNotebook Bridge Listener] Initialized successfully (polling every ' + POLL_INTERVAL_MS + 'ms)');
})();
