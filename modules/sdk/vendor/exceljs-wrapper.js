/**
 * ExcelJS Wrapper for SliderDataSDK
 *
 * This wrapper ensures ExcelJS is properly exposed to the global window object
 * even when the UMD detection fails in file:// protocol environments.
 *
 * TASK-089: Fix ExcelJS library not exposing global object
 * Phase 1 of METHOD 5 (Hybrid Smart Fix)
 *
 * Strategy:
 * 1. Load exceljs.bare.js if not already loaded
 * 2. Wait for script to execute
 * 3. Verify window.ExcelJS exists
 * 4. If missing, attempt recovery by checking alternate scopes
 * 5. Notify SDK integration manager when ready
 */

(function() {
  'use strict';

  // Check if ExcelJS is already loaded globally
  if (typeof window.ExcelJS !== 'undefined' && window.ExcelJS !== null) {
    console.log('[ExcelJS Wrapper] ✓ ExcelJS already loaded globally');
    // Still dispatch event for compatibility
    setTimeout(() => {
      const event = new CustomEvent('exceljs-wrapper-loaded', {
        detail: { success: true, alreadyLoaded: true }
      });
      document.dispatchEvent(event);
    }, 0);
    return;
  }

  // Check if exceljs.bare.js script tag already exists (loaded by dataProxy.js)
  const vendorPath = (document.currentScript ? document.currentScript.src : '')
    .substring(0, (document.currentScript ? document.currentScript.src : '').lastIndexOf('/') + 1);
  const exceljsPath = vendorPath + 'exceljs.bare.js';

  const existingScript = document.querySelector(`script[src="${exceljsPath}"]`);
  if (existingScript) {
    console.log('[ExcelJS Wrapper] exceljs.bare.js script tag found, waiting for load...');

    // Script already injected (probably by dataProxy), wait for it to load
    existingScript.addEventListener('load', function onExistingLoad() {
      setTimeout(() => verifyAndNotify(), 100); // Small delay for UMD execution
    });

    // If script already loaded, check immediately
    if (existingScript.readyState === 'complete' || existingScript.readyState === 'loaded') {
      setTimeout(() => verifyAndNotify(), 100);
    }
    return;
  }

  // Script not loaded yet - load it ourselves (AMD-safe)
  console.log('[ExcelJS Wrapper] Loading exceljs.bare.js (AMD-safe)...');
  const originalDefine = window.define;
  const hadAMD = !!(originalDefine && originalDefine.amd);
  try { if (hadAMD) window.define = undefined; } catch (_) {}

  const script = document.createElement('script');
  script.src = exceljsPath;
  script.async = false; // Synchronous loading to maintain order

  script.onload = function() {
    console.log('[ExcelJS Wrapper] exceljs.bare.js loaded, verifying...');
    try { if (hadAMD) window.define = originalDefine; } catch (_) {}
    // Small delay to allow UMD wrapper to execute
    setTimeout(() => verifyAndNotify(), 50);
  };

  script.onerror = function(error) {
    console.error('[ExcelJS Wrapper] ❌ Failed to load exceljs.bare.js:', error);
    try { if (hadAMD) window.define = originalDefine; } catch (_) {}
    dispatchEvent(false, 'Failed to load exceljs.bare.js');
  };

  // Inject script
  try {
    document.head.appendChild(script);
    console.log('[ExcelJS Wrapper] Script tag injected:', exceljsPath);
  } catch (e) {
    console.error('[ExcelJS Wrapper] ❌ Failed to inject script:', e);
    try { if (hadAMD) window.define = originalDefine; } catch (_) {}
    dispatchEvent(false, e.message);
  }

  /**
   * Verify window.ExcelJS exists and attempt recovery if missing
   */
  function verifyAndNotify() {
    if (typeof window.ExcelJS !== 'undefined' && window.ExcelJS !== null) {
      console.log('[ExcelJS Wrapper] ✓ ExcelJS verified on window object');
      dispatchEvent(true);
      return;
    }

    // UMD wrapper didn't set window.ExcelJS - attempt recovery
    console.warn('[ExcelJS Wrapper] ⚠️ window.ExcelJS not found, attempting recovery...');

    // Try global scope (without window prefix)
    if (typeof ExcelJS !== 'undefined') {
      console.warn('[ExcelJS Wrapper] Found ExcelJS in global scope, assigning to window');
      window.ExcelJS = ExcelJS;
      dispatchEvent(true);
      return;
    }

    // Try module.exports (CommonJS fallback)
    if (typeof module !== 'undefined' && module.exports) {
      if (typeof module.exports === 'function' || typeof module.exports === 'object') {
        console.warn('[ExcelJS Wrapper] Found ExcelJS in module.exports, assigning to window');
        window.ExcelJS = module.exports;
        dispatchEvent(true);
        return;
      }
    }

    // All recovery attempts failed
    console.error('[ExcelJS Wrapper] ❌ FATAL: Cannot find ExcelJS in any scope');
    console.error('[ExcelJS Wrapper] UMD pattern failed - file:// protocol issue or library version mismatch');
    dispatchEvent(false, 'ExcelJS not found in any scope after load');
  }

  /**
   * Dispatch custom event to notify SDK
   */
  function dispatchEvent(success, errorMessage) {
    const event = new CustomEvent('exceljs-wrapper-loaded', {
      detail: {
        success: success,
        error: errorMessage || null,
        hasGlobal: typeof window.ExcelJS !== 'undefined'
      }
    });
    document.dispatchEvent(event);
  }

})();
