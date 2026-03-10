/**
 * Reference-style OVBA decompressor (alternate engine)
 * Intentionally independent from primary implementation to serve as a fallback.
 * Tries to follow MS-OVBA behaviour closely with a simple, clear byte-by-byte copy.
 */
;(function(){
  function toU8(d){ return d instanceof Uint8Array ? d : new Uint8Array(d) }

  function le16(b,i){ return (b[i] | (b[i+1]<<8)) & 0xFFFF }

  function copyTokenHelpRef(difference){
    // Alternative dynamic bit allocation: floor(log2(diff)) + 1, clamped [4..12]
    let bitCount = difference > 0 ? (Math.floor(Math.log2(difference)) + 1) : 4
    if (bitCount < 4) bitCount = 4
    if (bitCount > 12) bitCount = 12
    const lengthBits = 16 - bitCount
    const lengthMask = (1 << lengthBits) - 1
    const offsetMask = ((1 << bitCount) - 1) << lengthBits
    const maximumLength = lengthMask + 3
    return { lengthMask, offsetMask, bitCount, maximumLength }
  }

  function decompress(comp){
    const inb = toU8(comp)
    let pos = 0
    const out = []
    // Optional signature 0x01
    if (inb.length >= 1 && inb[0] === 0x01) pos = 1

    while (pos + 2 <= inb.length){
      const headerOff = pos
      const header = inb[pos] | (inb[pos+1]<<8)
      pos += 2
      const sig = (header >> 12) & 0x7
      if (sig !== 0x3){
        // resync: step by one
        pos = headerOff + 1
        continue
      }
      const compressed = (header & 0x8000) !== 0
      const size = (header & 0x0FFF) + 3
      const end = Math.min(pos + size, inb.length)
      if (!compressed){
        for (let i=pos;i<end;i++) out.push(inb[i])
        pos = end
        continue
      }
      let cpos = pos
      const chunkStart = out.length
      const chunk = []
      let produced = 0
      for (; cpos < end && produced < 4096;) {
        const flags = inb[cpos++]
        for (let bit=0; bit<8 && cpos<end && produced<4096; bit++){
          if ((flags & (1<<bit)) === 0){
            // literal
            chunk.push(inb[cpos++])
            produced++
          } else {
            if (cpos + 1 >= end) break
            const t = inb[cpos++] | (inb[cpos++]<<8)
            const currentPos = chunkStart + chunk.length
            const diff = currentPos - chunkStart
            const { lengthMask, offsetMask, bitCount, maximumLength } = copyTokenHelpRef(diff)
            let length = (t & lengthMask) + 3
            if (length > maximumLength) length = maximumLength
            const offset = ((t & offsetMask) >> (16 - bitCount)) + 1
            for (let k=0;k<length && produced<4096;k++){
              const ref = chunk.length - offset
              if (ref < 0){
                chunk.push(0x20)
              } else {
                chunk.push(chunk[ref])
              }
              produced++
            }
          }
        }
      }
      for (let i=0;i<chunk.length;i++) out.push(chunk[i])
      pos = end
    }
    return new Uint8Array(out)
  }

  const API = { decompress }
  if (typeof window !== 'undefined') window.OVBARefDec = API
  if (typeof self !== 'undefined' && typeof window === 'undefined') self.OVBARefDec = API
  if (typeof module !== 'undefined' && module.exports) module.exports = API
})();
