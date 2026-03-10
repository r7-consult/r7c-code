/**
 * Legacy VBAExtractor shim – JS decoder removed.
 *
 * All VBA extraction is now handled by the C++/WASM extractor
 * (`modules/macros_ide/scripts/wasm/vba/vba_extractor.wasm`) via
 * `VBAExtractionWorkerHost` / `vba-extractor-wasm.worker.js`.
 *
 * This file exists only to keep older call sites and tests from
 * crashing hard; every public method now throws and directs callers
 * to the WASM-based path instead.
 */

;(function () {
  const DECODER_VERSION = 'wasm-only'

  function notSupported (name) {
    throw new Error(`[VBAExtractor] ${name} is no longer supported. Use the WASM extractor via VBAExtractionWorkerHost instead.`)
  }

  function extractFromVbaProjectBin () {
    notSupported('extractFromVbaProjectBin')
  }

  async function extractFromVbaProjectBinWithFallback () {
    notSupported('extractFromVbaProjectBinWithFallback')
  }

  function extractModulesFromWorkbook () {
    notSupported('extractModulesFromWorkbook')
  }

  async function extractModulesFromWorkbookWithFallback () {
    notSupported('extractModulesFromWorkbookWithFallback')
  }

  const API = {
    extractModulesFromWorkbook,
    extractFromVbaProjectBin,
    extractModulesFromWorkbookWithFallback,
    extractFromVbaProjectBinWithFallback,
    DECODER_VERSION
  }

  if (typeof window !== 'undefined') window.VBAExtractor = API
  if (typeof self !== 'undefined' && typeof window === 'undefined') self.VBAExtractor = API
  if (typeof module !== 'undefined' && module.exports) module.exports = API
})()

