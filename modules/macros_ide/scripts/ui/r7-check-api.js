/**
 * @fileoverview Slider AI flyout logo embedding (r7-check-api entry)
 * @description Lightweight shim used by test harnesses; the main
 *              base64 embedding logic lives inline in index.html.
 *
 * ADR References:
 * - ADR-067-slider-data-branding-entrypoints
 */
;(function () {
  if (typeof document === 'undefined') return

  try {
    var img = document.getElementById('slider-flyout-logo')
    if (!img || img.src) return

    // Fallback used when the inline base64
    // embed in index.html did not run
    var fallbackSrc = img.getAttribute('data-src') || 'modules/macros_ide/resources/img/slider_logo.png'
    img.src = fallbackSrc
  } catch (e) {
    // Silent failure: the flyout remains usable without an icon
  }
})()

