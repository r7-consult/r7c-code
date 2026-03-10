#!/usr/bin/env node
/**
 * VBA Oletools Fallback - Demo CLI
 *
 * Demonstrates the oletools fallback functionality:
 * 1. Checks oletools availability
 * 2. Tests P-code detection on a file
 * 3. Extracts VBA using fallback if needed
 *
 * Usage:
 *   node vba-fallback-demo.js <vbaProject.bin>
 */

const fs = require('fs');
const path = require('path');
const {
  checkOletoolsAvailability,
  extractViaOletools,
  isPcodeDetected
} = require('../utils/vba-oletools-fallback.js');

// Load vba-extractor for internal decoder
const vbaExtractor = require('../utils/vba-extractor.js');

async function main() {
  const args = process.argv.slice(2);

  if (args.length === 0) {
    console.error('Usage: node vba-fallback-demo.js <vbaProject.bin>');
    process.exit(1);
  }

  const filePath = args[0];

  if (!fs.existsSync(filePath)) {
    console.error(`Error: File not found: ${filePath}`);
    process.exit(1);
  }

  console.log('='.repeat(80));
  console.log('VBA OLETOOLS FALLBACK - DEMONSTRATION');
  console.log('='.repeat(80));
  console.log('');

  // Step 1: Check oletools availability
  console.log('[Step 1] Checking oletools availability...');
  const availability = await checkOletoolsAvailability();

  if (availability.available) {
    console.log(`✅ oletools ${availability.version} is available`);
  } else {
    console.log(`❌ oletools is not installed`);
    console.log(`   Install with: pip install oletools`);
    process.exit(1);
  }

  console.log('');

  // Step 2: Load file
  console.log('[Step 2] Loading vbaProject.bin...');
  const vbaProjectBin = fs.readFileSync(filePath);
  console.log(`✅ Loaded ${vbaProjectBin.length} bytes`);
  console.log('');

  // Step 3: Try internal decoder
  console.log('[Step 3] Testing internal VBA decoder...');
  let internalResult;
  try {
    internalResult = vbaExtractor.extractFromVbaProjectBin(vbaProjectBin, { silent: true });
    console.log(`✅ Internal decoder extracted ${internalResult.modules.length} module(s)`);

    // Check for P-code in results
    let pcodeDetected = false;
    for (const module of internalResult.modules) {
      if (module.codeRaw && isPcodeDetected(module.codeRaw)) {
        console.log(`⚠️  P-code detected in module "${module.name}"`);
        pcodeDetected = true;
      }
    }

    if (!pcodeDetected) {
      console.log(`✅ No P-code detected - internal decoder output is clean`);
    }

  } catch (err) {
    console.log(`❌ Internal decoder failed: ${err.message}`);
    internalResult = { modules: [] };
  }

  console.log('');

  // Step 4: Extract via oletools
  console.log('[Step 4] Extracting via oletools fallback...');
  const startTime = Date.now();

  try {
    const oletoolsModules = await extractViaOletools(vbaProjectBin, { timeout: 30000 });
    const latency = Date.now() - startTime;

    console.log(`✅ Oletools extracted ${oletoolsModules.length} module(s) in ${latency}ms`);

    // Display comparison
    console.log('');
    console.log('[Step 5] Comparison Results:');
    console.log('');
    console.log('┌─────────────────────┬──────────────────┬──────────────────┐');
    console.log('│ Module Name         │ Internal (chars) │ Oletools (chars) │');
    console.log('├─────────────────────┼──────────────────┼──────────────────┤');

    // Build module map from internal results
    const internalMap = new Map();
    if (internalResult.modules) {
      internalResult.modules.forEach(m => {
        internalMap.set(m.name, m.code?.length || 0);
      });
    }

    // Compare
    oletoolsModules.forEach(oModule => {
      const internalLength = internalMap.get(oModule.name) || 0;
      const oletoolsLength = oModule.code.length;

      const namePadded = oModule.name.padEnd(19).substring(0, 19);
      const internalPadded = internalLength.toString().padStart(16);
      const oletoolsPadded = oletoolsLength.toString().padStart(16);

      // Highlight differences
      const marker = (oletoolsLength > internalLength * 2) ? ' ⚠️' : '   ';

      console.log(`│ ${namePadded} │ ${internalPadded} │ ${oletoolsPadded} │${marker}`);
    });

    console.log('└─────────────────────┴──────────────────┴──────────────────┘');

    // Show sample from first module
    if (oletoolsModules.length > 0) {
      console.log('');
      console.log('[Step 6] Sample Output (first module):');
      console.log('');
      const firstModule = oletoolsModules[0];
      console.log(`Module: ${firstModule.name}`);
      console.log('─'.repeat(80));
      console.log(firstModule.code.substring(0, 500));
      if (firstModule.code.length > 500) {
        console.log(`\n... (truncated, total ${firstModule.code.length} characters)`);
      }
    }

  } catch (err) {
    console.log(`❌ Oletools extraction failed: ${err.message}`);
    console.error(err.stack);
    process.exit(1);
  }

  console.log('');
  console.log('='.repeat(80));
  console.log('Demo complete!');
  console.log('='.repeat(80));
}

main().catch(err => {
  console.error('Fatal error:', err);
  process.exit(1);
});
