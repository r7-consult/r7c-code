/*
 * WASM-based VBA extractor worker
 *
 * Responsibilities:
 *  - Accept vbaProject.bin bytes from main thread
 *  - Read CFB structure and extract:
 *      - Decompressed VBA/dir stream bytes
 *      - Module stream bytes for each DIR-listed module
 *  - Mount module streams as <streamName>.bin in the WASM FS
 *  - Call _extract_vba_json(dirPtr, dirSize, fileTypeCode)
 *  - Return modules in the same shape as the JS extractor
 *
 * Messages:
 *  - { type: 'start', jobId, payload: { bytes, engineMode, timeoutMs } }
 *  - { type: 'cancel', jobId }
 * Responses:
 *  - { type: 'progress', jobId, payload }
 *  - { type: 'result', jobId, payload: { modules, report } }
 *  - { type: 'error', jobId, error }
 */

/* global VbaExtractorModule */

try {
  importScripts('./job-worker-utils.js')
  importScripts('../utils/vba-logger.js')
  importScripts('../wasm/vba/vba_extractor.js')
} catch (e) {
  try {
    importScripts('modules/macros_ide/scripts/workers/job-worker-utils.js')
    importScripts('modules/macros_ide/scripts/utils/vba-logger.js')
    importScripts('modules/macros_ide/scripts/wasm/vba/vba_extractor.js')
  } catch (err) {
    self.__vbaWasmImportError = String(err && err.message ? err.message : err)
  }
}

function logInfo (msg, extra) {
  try {
    if (typeof VBALogger !== 'undefined' && VBALogger && typeof VBALogger.info === 'function') {
      VBALogger.info('[VBA-WASM] ' + msg, extra || {})
    } else if (console && console.log) {
      console.log('[VBA-WASM] ' + msg, extra || {})
    }
  } catch (_) {}
}

function logWarn (msg, extra) {
  try {
    if (typeof VBALogger !== 'undefined' && VBALogger && typeof VBALogger.warn === 'function') {
      VBALogger.warn('[VBA-WASM] ' + msg, extra || {})
    } else if (console && console.warn) {
      console.warn('[VBA-WASM] ' + msg, extra || {})
    }
  } catch (_) {}
}

let wasmModulePromise = null

function getWasmModule () {
  if (!wasmModulePromise) {
    if (typeof VbaExtractorModule !== 'function') {
      throw new Error('VbaExtractorModule factory not available in worker')
    }
    wasmModulePromise = VbaExtractorModule({
      locateFile (path, scriptDirectory) {
        // Ensure the .wasm is loaded from the plugin wasm folder, not the workers folder.
        // scriptDirectory typically ends with ".../scripts/workers/" so we step up and into "wasm/vba/".
        try {
          if (path === 'vba_extractor.wasm') {
            return new URL('../wasm/vba/' + path, scriptDirectory).href
          }
        } catch (_) {}
        return scriptDirectory + path
      }
    })
  }
  return wasmModulePromise
}

// ---------- Shared helpers (lightly copied from vba-extractor.js) ----------

function toUint8 (data) {
  if (data instanceof Uint8Array) return data
  if (data instanceof ArrayBuffer) return new Uint8Array(data)
  if (typeof data === 'string') {
    const out = new Uint8Array(data.length)
    for (let i = 0; i < data.length; i++) out[i] = data.charCodeAt(i) & 0xff
    return out
  }
  throw new Error('Unsupported data type for VBA WASM extractor')
}

function le32 (b, off) {
  return (b[off] | (b[off + 1] << 8) | (b[off + 2] << 16) | (b[off + 3] << 24)) >>> 0
}

function le16 (b, off) {
  return (b[off] | (b[off + 1] << 8)) & 0xffff
}

// CFB header / FAT / streams

function readHeader (b) {
  // Magic: D0 CF 11 E0 A1 B1 1A E1
  if (!(b[0] === 0xD0 && b[1] === 0xCF && b[2] === 0x11 && b[3] === 0xE0)) {
    throw new Error('Not a CFB file')
  }
  const sectorShift = le16(b, 0x1E)
  const miniSectorShift = le16(b, 0x20)
  const numDirSectors = le32(b, 0x28)
  const numFATSectors = le32(b, 0x2C)
  const firstDirSID = le32(b, 0x30)
  const miniCutoff = le32(b, 0x38)
  const firstMiniFATSID = le32(b, 0x3C)
  const numMiniFATSectors = le32(b, 0x40)
  const firstDIFATSID = le32(b, 0x44)
  const numDIFATSectors = le32(b, 0x48)
  const headerDIFAT = []
  for (let i = 0; i < 109; i++) {
    const sid = le32(b, 0x4C + i * 4)
    if (sid !== 0xFFFFFFFF >>> 0) headerDIFAT.push(sid)
  }
  return {
    sectorShift,
    miniSectorShift,
    sectorSize: 1 << sectorShift,
    miniSectorSize: 1 << miniSectorShift,
    numDirSectors,
    numFATSectors,
    firstDirSID,
    miniCutoff,
    firstMiniFATSID,
    numMiniFATSectors,
    firstDIFATSID,
    numDIFATSectors,
    headerDIFAT
  }
}

function buildFAT (b, hdr) {
  const sectorSize = hdr.sectorSize
  const totalSectors = Math.floor((b.length - sectorSize) / sectorSize)
  const fatSectorIds = []

  for (let i = 0; i < hdr.headerDIFAT.length && fatSectorIds.length < hdr.numFATSectors; i++) {
    const sid = hdr.headerDIFAT[i] >>> 0
    if (sid !== 0xFFFFFFFF >>> 0) fatSectorIds.push(sid)
  }

  if (hdr.numDIFATSectors > 0 && hdr.firstDIFATSID !== (0xFFFFFFFF >>> 0)) {
    const entriesPerDIFATSector = (sectorSize / 4) - 1
    let next = hdr.firstDIFATSID >>> 0
    let count = 0
    while (next !== (0xFFFFFFFF >>> 0) && count < hdr.numDIFATSectors) {
      if (!Number.isFinite(next) || next >= totalSectors) {
        logWarn('CFB DIFAT chain out of bounds', { next, totalSectors })
        break
      }
      const off = (next + 1) * sectorSize
      for (let i = 0; i < entriesPerDIFATSector && fatSectorIds.length < hdr.numFATSectors; i++) {
        const sid = le32(b, off + (i * 4)) >>> 0
        if (sid !== (0xFFFFFFFF >>> 0)) fatSectorIds.push(sid)
      }
      next = le32(b, off + sectorSize - 4) >>> 0
      count++
    }
  }

  const FAT = []
  for (const sid of fatSectorIds) {
    if (!Number.isFinite(sid) || sid >= totalSectors) {
      logWarn('CFB FAT SID out of bounds', { sid, totalSectors })
      continue
    }
    const off = (sid + 1) * sectorSize
    for (let i = 0; i < sectorSize; i += 4) FAT.push(le32(b, off + i))
  }
  return FAT
}

function getChain (FAT, startSid) {
  const chain = []
  const visited = new Set()
  let sid = startSid >>> 0
  const EOC = 0xFFFFFFFE >>> 0
  const FREE = 0xFFFFFFFF >>> 0
  const max = FAT.length + 8
  let steps = 0
  while (sid !== EOC && sid !== FREE && steps++ < max) {
    if (!Number.isFinite(sid) || sid < 0 || sid >= FAT.length) {
      logWarn('CFB_BAD_CHAIN: SID out of bounds', { sid, fatLen: FAT.length })
      break
    }
    if (visited.has(sid)) {
      logWarn('CFB_BAD_CHAIN: cycle detected', { sid, length: chain.length })
      break
    }
    visited.add(sid)
    chain.push(sid)
    const next = FAT[sid]
    if (next === undefined) {
      logWarn('CFB_BAD_CHAIN: missing FAT entry', { sid })
      break
    }
    sid = next >>> 0
  }
  return chain
}

function readSectors (b, sectorSize, chain) {
  const out = new Uint8Array(chain.length * sectorSize)
  let p = 0
  for (const sid of chain) {
    const off = (sid + 1) * sectorSize
    out.set(b.subarray(off, off + sectorSize), p)
    p += sectorSize
  }
  return out
}

function parseDirectory (dirBytes) {
  const entries = []
  for (let off = 0; off + 128 <= dirBytes.length; off += 128) {
    const nameLen = le16(dirBytes, off + 0x40)
    let name = ''
    if (nameLen >= 2) {
      for (let p = off; p < off + 64 && p < off + nameLen - 2; p += 2) {
        const ch = dirBytes[p] | (dirBytes[p + 1] << 8)
        if (ch === 0) break
        name += String.fromCharCode(ch)
      }
    }
    const objType = dirBytes[off + 0x42]
    const startSector = le32(dirBytes, off + 0x74)
    const sizeLow = le32(dirBytes, off + 0x78)
    entries.push({ name, objType, startSector, size: sizeLow })
  }
  return entries
}

function buildMiniFAT (b, hdr, FAT) {
  if (hdr.firstMiniFATSID === 0xFFFFFFFF || hdr.numMiniFATSectors === 0) return []
  const chain = getChain(FAT, hdr.firstMiniFATSID)
  const miniFATBytes = readSectors(b, hdr.sectorSize, chain)
  const miniFAT = []
  for (let i = 0; i < hdr.numMiniFATSectors * hdr.sectorSize; i += 4) {
    if (i + 4 > miniFATBytes.length) break
    miniFAT.push(le32(miniFATBytes, i))
  }
  return miniFAT
}

function readMiniStream (b, hdr, FAT, rootEntry) {
  if (!rootEntry) return new Uint8Array(0)
  const chain = getChain(FAT, rootEntry.startSector)
  return readSectors(b, hdr.sectorSize, chain)
}

function readStream (b, hdr, FAT, miniFAT, miniStreamBytes, entry) {
  if (entry.size >= hdr.miniCutoff || entry.startSector === 0xFFFFFFFF) {
    const chain = getChain(FAT, entry.startSector)
    const buf = readSectors(b, hdr.sectorSize, chain)
    return buf.subarray(0, entry.size)
  } else {
    const miniSectorSize = hdr.miniSectorSize
    const EOC = 0xFFFFFFFE >>> 0
    let sid = entry.startSector >>> 0
    const out = new Uint8Array(entry.size >>> 0)
    let written = 0
    let guard = 0
    while (sid !== EOC && guard++ < 100000 && written < out.length) {
      if (!Number.isFinite(sid) || sid < 0 || sid >= miniFAT.length) break
      const off = sid * miniSectorSize
      const chunk = miniStreamBytes.subarray(off, off + miniSectorSize)
      const remaining = out.length - written
      const slice = chunk.subarray(0, Math.min(remaining, chunk.length))
      out.set(slice, written)
      written += slice.length
      const next = miniFAT[sid]
      if (next === undefined) break
      sid = next >>> 0
    }
    return out
  }
}

// DIR helpers (robustDecompressDir + tolerant parser) – trimmed for WASM path

function isLikelyDir (bytes) {
  if (!bytes || bytes.length < 16) return false
  let off = 0
  let seen = 0
  let hasCodePage = false
  let hasModuleRecord = false
  const total = bytes.length

  while (off + 6 <= bytes.length && seen < 100) {
    const recId = le16(bytes, off); off += 2
    const recSize = le32(bytes, off); off += 4
    if (recSize < 0 || recSize > total * 2 || off + recSize > bytes.length + 100) {
      return (hasCodePage || hasModuleRecord || seen >= 5)
    }
    if (recId === 0x0003 && recSize >= 2) hasCodePage = true
    if (recId === 0x0019 && recSize >= 2) hasModuleRecord = true
    if (recId === 0x0031 && recSize === 4) hasModuleRecord = true
    off += recSize
    seen++
  }
  return hasCodePage || hasModuleRecord || seen >= 5
}

function tryParseDirRaw (bytes) {
  const synthetic = []
  let found = 0
  for (let i = 0; i + 6 < bytes.length; i++) {
    const recId = bytes[i] | (bytes[i + 1] << 8)
    const recSize = le32(bytes, i + 2)
    if (recId === 0x0003 && recSize >= 2 && recSize <= 8 && i + 6 + recSize <= bytes.length) {
      synthetic.push(...bytes.subarray(i, i + 6 + recSize))
      found++
    }
  }
  if (found > 0) return new Uint8Array(synthetic)
  return null
}

function alignOvbaStart (buf) {
  const b = toUint8(buf)
  const limit = Math.min(b.length - 4, 4096)
  for (let i = 0; i <= limit; i++) {
    if (b[i] === 0x01 && b[i + 1] === 0x00) {
      const hdr = b[i + 2] | (b[i + 3] << 8)
      if ((hdr & 0x7000) === 0x3000) return b.subarray(i)
    }
  }
  for (let i = 0; i <= limit; i++) {
    const hdr = b[i] | (b[i + 1] << 8)
    if ((hdr & 0x7000) === 0x3000) return b.subarray(i)
  }
  return b
}

function copyTokenHelp (difference) {
  let bitCount = Math.ceil(Math.log2(Math.max(1, difference)))
  bitCount = Math.max(4, Math.min(bitCount, 12))
  const lengthBits = 16 - bitCount
  const lengthMask = (1 << lengthBits) - 1
  const offsetMask = ((1 << bitCount) - 1) << lengthBits
  const maximumLength = lengthMask + 3
  return { lengthMask, offsetMask, bitCount, maximumLength }
}

function decompressVBA (comp, opts) {
  const options = opts || {}
  const bit15MeansCompressed = (options.bit15MeansCompressed !== false)
  const silent = options.silent || false
  const inb = toUint8(comp)
  let pos = 0
  let resyncAttempts = 0
  const out = []

  if (inb.length >= 1 && inb[0] === 0x01) {
    pos = 1
  } else {
    if (!silent) logInfo('Missing compression signature 0x01')
  }

  while (pos + 2 <= inb.length) {
    const headerOffset = pos
    const header = inb[pos] | (inb[pos + 1] << 8)
    pos += 2

    const chunkSig = (header >> 12) & 0x7
    if (chunkSig !== 0x3) {
      if (!options.strict && resyncAttempts < 64) {
        if (!silent) logInfo('Resync chunk header at ' + headerOffset)
        resyncAttempts++
        pos = headerOffset + 1
        continue
      }
      if (!silent) logWarn('Invalid chunk sig: 0x' + chunkSig.toString(16), { header, offset: headerOffset })
      if (options.strict) {
        const err = new Error('OVBA_INVALID_CHUNK_SIG')
        err.code = 'OVBA_INVALID_CHUNK_SIG'
        throw err
      }
      break
    }
    resyncAttempts = 0

    const compressed = bit15MeansCompressed ? ((header & 0x8000) !== 0) : ((header & 0x8000) === 0)
    const chunkSize = (header & 0x0FFF) + 3
    const end = Math.min(pos + chunkSize, inb.length)

    if (!compressed) {
      for (let i = pos; i < end; i++) out.push(inb[i])
      pos = end
      continue
    }

    let cpos = pos
    const chunkOut = []
    const chunkStartPos = out.length
    let produced = 0

    while (cpos < end && produced < 4096) {
      const flags = inb[cpos++]
      for (let bit = 0; bit < 8 && cpos < end && produced < 4096; bit++) {
        if ((flags & (1 << bit)) === 0) {
          if (cpos >= end) break
          chunkOut.push(inb[cpos++])
          produced++
        } else {
          if (cpos + 1 >= end) break
          const b1 = inb[cpos++]
          const b2 = inb[cpos++]
          const token = b1 | (b2 << 8)
          const currentPos = chunkStartPos + chunkOut.length
          const helper = copyTokenHelp(currentPos - chunkStartPos)
          let length = (token & helper.lengthMask) + 3
          const offset = ((token & helper.offsetMask) >> (16 - helper.bitCount)) + 1
          if (length > helper.maximumLength) length = helper.maximumLength
          for (let k = 0; k < length && produced < 4096; k++) {
            const refPos = chunkOut.length - offset
            if (refPos < 0) {
              if (options.strict) throw new Error('OVBA_E_TOKEN_OOB')
              chunkOut.push(0x20)
            } else {
              chunkOut.push(chunkOut[refPos])
            }
            produced++
          }
        }
      }
    }
    for (let i = 0; i < chunkOut.length; i++) out.push(chunkOut[i])
    pos = end
  }
  return new Uint8Array(out)
}

function robustDecompressDir (buf) {
  const b = toUint8(buf)

  if (isLikelyDir(b)) return b

  let a = alignOvbaStart(b)
  try {
    const d = decompressVBA(a, { strict: true, silent: true })
    if (isLikelyDir(d)) return d
  } catch (_) {}
  try {
    const d = decompressVBA(a, { strict: true, bit15MeansCompressed: false, silent: true })
    if (isLikelyDir(d)) return d
  } catch (_) {}

  const prefixLengths = [2, 4, 6, 8, 10, 12, 16, 20, 24, 28, 32]
  for (const skipBytes of prefixLengths) {
    if (skipBytes >= b.length) break
    try {
      const d = decompressVBA(b.subarray(skipBytes), { strict: false, silent: true })
      if (isLikelyDir(d)) return d
    } catch (_) {}
    try {
      const d2 = decompressVBA(b.subarray(skipBytes), { strict: true, bit15MeansCompressed: false, silent: true })
      if (isLikelyDir(d2)) return d2
    } catch (_) {}
  }

  const trialLimit = Math.min(b.length - 4, 4096)
  for (let i = 0; i <= trialLimit; i++) {
    try {
      const d = decompressVBA(b.subarray(i), { strict: false, silent: true })
      if (isLikelyDir(d)) return d
    } catch (_) {}
    try {
      const d2 = decompressVBA(b.subarray(i), { strict: true, bit15MeansCompressed: false, silent: true })
      if (isLikelyDir(d2)) return d2
    } catch (_) {}
  }

  try {
    const d3 = decompressVBA(a, { strict: false, silent: true })
    if (isLikelyDir(d3)) return d3
  } catch (_) {}
  try {
    const d4 = decompressVBA(a, { strict: false, bit15MeansCompressed: false, silent: true })
    if (isLikelyDir(d4)) return d4
  } catch (_) {}

  const fb = tryParseDirRaw(b)
  if (fb && fb.length > 0) return fb

  return new Uint8Array(0)
}

function normalizeStreamKey (s) {
  return String(s || '').replace(/\u0000/g, '').trim().toLowerCase()
}

function buildModuleMapStrict (parsed) {
  const map = {}
  if (!parsed || !Array.isArray(parsed.modules)) return map
  for (const m of parsed.modules) {
    const info = {}
    if (Number.isFinite(m.textOffset)) info.textOffset = m.textOffset
    const keys = [m.streamNameUnicode, m.streamName, m.nameUnicode, m.name]
    for (const k of keys) {
      const key = normalizeStreamKey(k)
      if (key && !map[key]) {
        info.streamName = m.streamName || m.streamNameUnicode || m.name || m.nameUnicode || key
        map[key] = { streamName: info.streamName, textOffset: info.textOffset }
      }
    }
  }
  return map
}

function decodeDirAscii (arr) {
  return String.fromCharCode.apply(null, Array.from(arr || []))
}

function decodeDirUcs2 (arr) {
  let s = ''
  for (let i = 0; i + 1 < arr.length; i += 2) s += String.fromCharCode(arr[i] | (arr[i + 1] << 8))
  return s.replace(/\u0000+$/, '')
}

function applyDirRecord (recId, recSize, payload, state) {
  switch (recId) {
    case 0x0003: {
      if (recSize >= 2) state.codePage = le16(payload, 0)
      break
    }
    case 0x0019: {
      if (state.current) state.modules.push(state.current)
      state.current = {}
      break
    }
    case 0x001A: {
      if (state.current && recSize >= 2) {
        const len = le16(payload, 0)
        if (len > 0 && 2 + len <= recSize) state.current.name = decodeDirAscii(payload.subarray(2, 2 + len))
      }
      break
    }
    case 0x0047: {
      if (state.current && recSize >= 2) {
        const chars = le16(payload, 0)
        const bytesLen = Math.min(recSize - 2, chars * 2)
        state.current.nameUnicode = decodeDirUcs2(payload.subarray(2, 2 + bytesLen))
      }
      break
    }
    case 0x001C: {
      if (state.current && recSize >= 2) {
        const len = le16(payload, 0)
        if (len > 0 && 2 + len <= recSize) state.current.streamName = decodeDirAscii(payload.subarray(2, 2 + len))
      }
      break
    }
    case 0x0032: {
      if (state.current && recSize >= 2) {
        const chars = le16(payload, 0)
        const bytesLen = Math.min(recSize - 2, chars * 2)
        state.current.streamNameUnicode = decodeDirUcs2(payload.subarray(2, 2 + bytesLen))
      }
      break
    }
    case 0x0031: {
      if (state.current && recSize >= 4) state.current.textOffset = le32(payload, 0)
      break
    }
    default:
      break
  }
}

function parseDirRecords (dirBytes) {
  const state = {
    modules: [],
    current: null,
    codePage: null
  }
  let off = 0
  const n = dirBytes.length
  let parseError = false

  while (off + 6 <= n) {
    const recId = le16(dirBytes, off); off += 2
    const recSize = le32(dirBytes, off); off += 4
    if (recSize < 0 || off + recSize > n) {
      parseError = true
      break
    }
    const payload = dirBytes.subarray(off, off + recSize)
    applyDirRecord(recId, recSize, payload, state)
    off += recSize
  }
  if (state.current) state.modules.push(state.current)
  return { codePage: state.codePage, modules: state.modules, parseError }
}

function parseDirRecordsTolerant (dirBytes) {
  const n = dirBytes.length
  const state = {
    modules: [],
    current: null,
    codePage: null
  }

  let off = 0
  let steps = 0
  const MAX_STEPS = n * 2

  while (off + 6 <= n && steps++ < MAX_STEPS) {
    const recId = le16(dirBytes, off)
    const recSize = le32(dirBytes, off + 2)
    if (recSize < 0 || recSize > n || off + 6 + recSize > n) {
      off += 1
      continue
    }
    const payload = dirBytes.subarray(off + 6, off + 6 + recSize)
    applyDirRecord(recId, recSize, payload, state)

    off += 6 + recSize
  }
  if (state.current) state.modules.push(state.current)
  return { codePage: state.codePage, modules: state.modules }
}

function sanitizeVbaText (text) {
  if (!text) return ''
  let out = text.replace(/[\x00-\x1F\x80-\x9F]/g, c => {
    const code = c.charCodeAt(0)
    return (code === 9 || code === 10 || code === 13) ? c : ' '
  })
  out = out.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  return out
}

// ---------- WASM extraction core ----------

// New API integration:
//  - Accepts the entire Office container (e.g. .xlsm ZIP or legacy OLE file)
//  - Delegates all container parsing (ZIP/OLE + VBA) to the C++ core
//  - Receives a JSON project description and maps it into the plugin module shape
async function extractViaWasm (fileBytes, fileTypeCode) {
  const mod = await getWasmModule()
  const data = toUint8(fileBytes)
  if (!data.length) {
    throw new Error('Empty buffer passed to WASM extractor')
  }

  const ptr = mod._malloc(data.length)
  if (!ptr) {
    throw new Error('WASM malloc failed')
  }

  let jsonPtr
  try {
    mod.HEAPU8.set(data, ptr)
    // fileTypeCode: see VBA_Extractor_WASM_Architecture.md (0 = AutoDetect, 1 = Xlsm, 2 = Xls, 3 = Docm, 4 = Doc, 5 = Pptm, 6 = Ppt)
    const ft = (typeof fileTypeCode === 'number' && fileTypeCode >= 0) ? fileTypeCode : 0
    jsonPtr = mod._extract_vba_json(ptr, data.length, ft)
  } finally {
    try { mod._free(ptr) } catch (_) {}
  }

  if (!jsonPtr) {
    throw new Error('WASM extractor returned null JSON pointer')
  }

  const jsonStr = mod.UTF8ToString(jsonPtr)
  try {
    mod._free_vba_json(jsonPtr)
  } catch (_) {}

  let project
  try {
    project = JSON.parse(jsonStr)
  } catch (e) {
    throw new Error('Failed to parse WASM JSON: ' + (e && e.message ? e.message : e))
  }

  if (project && project.error) {
    throw new Error('WASM extractor error: ' + project.error)
  }

  const resultModules = []
  const modulesJson = Array.isArray(project.modules) ? project.modules : []
  for (const m of modulesJson) {
    const name = m && (m.name || m.stream) || 'Module'
    const source = m && m.source ? String(m.source) : ''
    const clean = sanitizeVbaText(source)
    resultModules.push({
      name,
      code: clean,
      codeRaw: source,
      codeReconstructed: clean,
      codeProcedures: clean,
      decoderVersion: 'wasm-v1',
      codePage: project.codePage || 0,
      meta: {
        redactionCount: 0,
        procedureCount: 0,
        warnings: source && source.trim() ? [] : ['decoder:no-source:wasm']
      }
    })
  }

  return {
    projectName: project.projectName || '',
    codePage: project.codePage || 0,
    modules: resultModules
  }
}

// ---------- Worker wiring ----------
self.JobWorkerUtils?.installJobWorker({
  onStart: async ({ jobId, payload, job, post }) => {
    if (self.__vbaWasmImportError) {
      throw new Error(self.__vbaWasmImportError)
    }
    if (typeof VbaExtractorModule !== 'function') {
      throw new Error('VbaExtractorModule factory not available')
    }

    const bytes = payload && (payload.bytes || payload.arrayBuffer || payload.raw)
    if (!bytes) throw new Error('No bytes payload provided')
    const fileTypeCode = (payload && typeof payload.fileTypeCode === 'number') ? payload.fileTypeCode : 0

    const timeoutMs = (payload && typeof payload.timeoutMs === 'number') ? payload.timeoutMs : 20000
    post(jobId, 'progress', { stage: 'start', percent: 5 })
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
    post(jobId, 'progress', { stage: 'decode', percent: 20 })

    const t0 = Date.now()
    let project
    if (timeoutMs > 0) {
      project = await Promise.race([
        extractViaWasm(u8, fileTypeCode),
        new Promise((_, reject) => {
          const id = setTimeout(() => {
            try { clearTimeout(id) } catch (_) {}
            reject(new Error('VBA WASM extraction timed out'))
          }, Math.max(500, timeoutMs))
        })
      ])
    } else {
      project = await extractViaWasm(u8, fileTypeCode)
    }
    const dt = Date.now() - t0

    if (job.cancelled) return

    const modules = project.modules || []
    const report = {
      decoderVersion: 'wasm-v1',
      totalModules: modules.length,
      durationMs: dt,
      codePage: project.codePage,
      projectName: project.projectName || ''
    }

    post(jobId, 'progress', { stage: 'complete', percent: 100, durationMs: dt, totalModules: modules.length })
    return { modules, report }
  }
})
