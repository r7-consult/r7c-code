#!/usr/bin/env node
/*
 * Simple Node.js CLI to extract VBA modules from a vbaProject.bin (CFB) file
 * Usage:
 *   node modules/macros_ide/scripts/tools/vba-extract-cli.js /path/to/vbaProject.bin [--hexdump]
 *
 * Note: If you have a .xlsm, first extract xl/vbaProject.bin from the ZIP
 * (e.g., using `unzip -p file.xlsm xl/vbaProject.bin > vbaProject.bin`),
 * then pass that file to this CLI.
 */

const fs = require('fs');
const path = require('path');

// Polyfill TextDecoder in Node if not global
try {
  if (typeof TextDecoder === 'undefined') {
    const { TextDecoder } = require('util');
    global.TextDecoder = TextDecoder;
  }
} catch (_) {}

// Provide globals expected by extractor
global.window = undefined;
global.self = global;

// Load logger (defines VBALogger global)
try {
  require('../utils/vba-logger.js');
} catch (e) {
  console.warn('[CLI] Failed to load vba-logger.js:', e?.message || e);
}

// Minimal VBALogger fallback in Node
if (typeof global.VBALogger === 'undefined') {
  global.VBALogger = {
    debug: (...a) => {},
    info: (...a) => console.log('[VBA:INFO]', ...a),
    warn: (...a) => console.warn('[VBA:WARN]', ...a),
    error: (...a) => console.error('[VBA:ERROR]', ...a),
    setLevel: () => {},
    getLevel: () => 'INFO',
    isDebugEnabled: () => false,
    isInfoEnabled: () => true
  };
}

// Load reference decoder (fallback engine)
try {
  require('../utils/ovba-decoder-reference.js');
} catch (e) {
  console.warn('[CLI] Failed to load ovba-decoder-reference.js:', e?.message || e);
}

function usage(code = 1) {
  const msg = [
    'Usage:',
    '  node modules/macros_ide/scripts/tools/vba-extract-cli.js /path/to/vbaProject.bin [--hexdump]',
    '',
    'Notes:',
    '  - Pass the OOXML macro container vbaProject.bin (OLE/CFB).',
    '  - For .xlsm, extract xl/vbaProject.bin first, then run this tool.',
  ].join('\n');
  console.error(msg);
  process.exit(code);
}

const argv = process.argv.slice(2);
if (argv.length < 1) usage();

const hexdump = argv.includes('--hexdump');
const file = argv.find(a => !a.startsWith('--'));

if (!file) usage();

if (!fs.existsSync(file)) {
  console.error('File not found:', file);
  process.exit(2);
}

const buf = fs.readFileSync(file);
const bytes = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);

// Load extractor
const extractor = require('../utils/vba-extractor.js');
const decoderVersion = extractor && extractor.DECODER_VERSION ? String(extractor.DECODER_VERSION) : 'unknown';

function dumpHex(bytes, max = 256) {
  const end = Math.min(max, bytes.length);
  for (let i = 0; i < end; i += 16) {
    const lineEnd = Math.min(i + 16, end);
    let hex = '';
    let ascii = '';
    for (let j = i; j < lineEnd; j++) {
      const b = bytes[j];
      hex += b.toString(16).padStart(2, '0') + ' ';
      ascii += (b >= 0x20 && b <= 0x7E) ? String.fromCharCode(b) : '.';
    }
    console.log(i.toString(16).padStart(6, '0'), hex.padEnd(48), ascii);
  }
}

try {
  console.log('[VBA:INFO] Decoder version:', decoderVersion);
  const modules = extractor.extractFromVbaProjectBin(bytes) || [];
  console.log(`Extracted ${modules.length} module(s) from ${path.basename(file)}`);
  if (modules.length === 0 && hexdump) {
    console.log('No modules found. First 256 bytes of file:');
    dumpHex(bytes, 256);
  }
  modules.forEach((m, idx) => {
    console.log(`\n[${idx + 1}/${modules.length}] Module: ${m.name}`);
    const preview = (m.code || '').slice(0, 400);
    console.log('Preview:\n' + preview);
    if (!/\b(Sub |Function |Attribute VB_|Option )/.test(m.code || '')) {
      console.warn('  [warn] No common VBA anchors detected in this module');
    }
  });
} catch (e) {
  console.error('Extraction failed:', e && e.stack || e);
  process.exit(3);
}
