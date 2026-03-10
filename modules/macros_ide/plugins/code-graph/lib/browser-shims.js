/**
 * Browser Shims for Node.js Globals
 * Minimal shims for process and other Node.js globals needed by Babel
 */
(function() {
  'use strict';

  // Shim for process global (required by Babel parser)
  if (typeof process === 'undefined') {
    window.process = {
      env: {
        NODE_ENV: 'production'
      },
      version: 'v16.0.0',
      versions: {},
      platform: 'browser',
      browser: true
    };
  }

  console.log('[code-graph] Browser shims installed');
})();
