// A read-only tar reader, just enough to pull one file out of Apple's
// `resources-*.tar`. Downloaded archives are untrusted data: we never write
// a member to disk, we only return the bytes of names we asked for.
const BLOCK = 512

function readString(buffer, offset, length) {
  const slice = buffer.subarray(offset, offset + length)
  const end = slice.indexOf(0)
  return slice.subarray(0, end === -1 ? slice.length : end).toString('utf8')
}

function readOctal(buffer, offset, length) {
  const text = readString(buffer, offset, length).trim()
  return text ? Number.parseInt(text, 8) : 0
}

function checksumOk(buffer, offset) {
  const stored = readOctal(buffer, offset + 148, 8)
  let signed = 0
  let unsigned = 0
  for (let index = 0; index < BLOCK; index += 1) {
    const byte = index >= 148 && index < 156 ? 0x20 : buffer[offset + index]
    unsigned += byte
    signed += byte > 127 ? byte - 256 : byte
  }
  return stored === unsigned || stored === signed
}

/**
 * Return a Map of the wanted members' contents. Names are matched exactly
 * against the archive's own paths; nothing is resolved against the file system,
 * so a crafted `../` member cannot escape anywhere.
 */
export function extractFiles(buffer, wanted) {
  const want = new Set(wanted)
  const found = new Map()
  let offset = 0
  while (offset + BLOCK <= buffer.length && found.size < want.size) {
    if (buffer[offset] === 0) { offset += BLOCK; continue }
    if (!checksumOk(buffer, offset)) throw new Error('corrupt tar header')
    const name = readString(buffer, offset, 100)
    const size = readOctal(buffer, offset + 124, 12)
    const type = String.fromCharCode(buffer[offset + 156] || 0x30)
    const body = offset + BLOCK
    if ((type === '0' || type === '\u0000') && want.has(name)) {
      found.set(name, buffer.subarray(body, body + size))
    }
    offset = body + Math.ceil(size / BLOCK) * BLOCK
  }
  return found
}
