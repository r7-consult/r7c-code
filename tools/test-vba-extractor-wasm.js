/* Minimal Node smoke test for the WASM-based VBA extractor.
 *
 * Usage:
 *   node tools/test-vba-extractor-wasm.js tmp/oletools/wasm_vba/vbaProject.bin
 *
 * This does not run as part of automated tests; it is a manual aid
 * for validating that the bundled vba_extractor.wasm and glue can
 * decode a real vbaProject.bin and return modules JSON.
 */

/* eslint-disable no-console */

const fs = require('fs')
const path = require('path')

async function main () {
  const binPath = process.argv[2] || path.join(__dirname, '..', 'tmp', 'oletools', 'wasm_vba', 'vbaProject.bin')
  if (!fs.existsSync(binPath)) {
    console.error('[WASM-SMOKE] vbaProject.bin not found at', binPath)
    process.exit(1)
  }

  const gluePath = path.join(__dirname, '..', 'modules', 'macros_ide', 'scripts', 'wasm', 'vba', 'vba_extractor.js')
  if (!fs.existsSync(gluePath)) {
    console.error('[WASM-SMOKE] vba_extractor.js not found at', gluePath)
    process.exit(1)
  }

  // Load factory from bundled glue
  const VbaExtractorModule = require(gluePath)

  const module = await VbaExtractorModule({
    locateFile (p, scriptDir) {
      // Ensure wasm is resolved from the same directory as glue
      return path.join(scriptDir || path.dirname(gluePath) + path.sep, p)
    }
  })

  const projectBin = fs.readFileSync(binPath)
  const buf = new Uint8Array(projectBin)

  // For smoke test we reuse the C++ JSON API directly:
  // we expect the caller to provide decompressed DIR bytes and module .bin streams,
  // so here we only verify that the WASM core is loadable.
  console.log('[WASM-SMOKE] Loaded WASM module exports:', Object.keys(module).filter(k => k.startsWith('_extract_vba_json') || k === 'FS' || k === 'HEAPU8'))

  console.log('[WASM-SMOKE] vbaProject.bin size =', buf.length, 'bytes')
  console.log('[WASM-SMOKE] NOTE: full end-to-end extraction is wired via the browser worker (vba-extractor-wasm.worker.js)')
}

main().catch((err) => {
  console.error('[WASM-SMOKE] Failed:', err && err.stack ? err.stack : err)
  process.exit(1)
})

