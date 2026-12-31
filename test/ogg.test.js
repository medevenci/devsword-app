// npm test: the same sound in another wrapping (src/main/ogg.js).
const test = require("node:test")
const assert = require("node:assert/strict")
const { webmToOgg } = require("../src/main/ogg")
const { recording, HEAD } = require("./recording")

// Reads an Ogg file back, page by page, and checks every page's sum the slow way.
function open(ogg) {
  const pages = []
  for (let at = 0; at < ogg.length; ) {
    assert.equal(ogg.toString("latin1", at, at + 4), "OggS")
    const sizes = [...ogg.subarray(at + 27, at + 27 + ogg[at + 26])]
    const end = at + 27 + sizes.length + sizes.reduce((sum, size) => sum + size, 0)
    const bare = Buffer.from(ogg.subarray(at, end))
    bare.fill(0, 22, 26)
    let crc = 0
    for (const byte of bare) {
      crc ^= byte << 24
      for (let bit = 0; bit < 8; bit++) crc = crc & 0x80000000 ? (crc << 1) ^ 0x04c11db7 : crc << 1
    }
    assert.equal(ogg.readUInt32LE(at + 22), crc >>> 0)
    const packets = []
    let from = at + 27 + sizes.length, length = 0
    for (const size of sizes) {
      length += size
      if (size === 255) continue
      packets.push(ogg.subarray(from, from + length))
      from += length
      length = 0
    }
    assert.equal(length, 0) // no packet runs on into the next page
    pages.push({ flag: ogg[at + 5], samples: Number(ogg.readBigUInt64LE(at + 6)), count: ogg.readUInt32LE(at + 18), packets })
    at = end
  }
  return pages
}

test("every packet comes through unchanged and in order, also the odd sizes", () => {
  // 0x78: one frame of 20 ms, which is 960 samples
  const packets = [3, 254, 255, 256, 510, 1200, 1, ...Array(130).fill(180)].map((size, i) => Buffer.alloc(size, i).fill(0x78, 0, 1))
  const pages = open(webmToOgg(recording(packets)))
  assert.deepEqual(pages[0].packets, [HEAD])
  assert.equal(pages[1].packets[0].toString("latin1", 0, 8), "OpusTags")
  assert.deepEqual(pages.slice(2).flatMap((page) => page.packets), packets)
  assert.deepEqual(pages.map((page) => page.count), pages.map((_, i) => i))
  assert.equal(pages[0].flag, 2)
  assert.equal(pages.at(-1).flag, 4)
  assert.equal(pages.at(-1).samples, packets.length * 960)
})

test("the length is right for packets with several frames, as the app's recordings have", () => {
  const three = Buffer.from([0x7b, 3, 9, 9, 9]) // three frames of 20 ms
  assert.equal(open(webmToOgg(recording([three, three]))).at(-1).samples, 2 * 3 * 960)
})

test("something that is not a recording is refused", () => {
  for (const bad of [Buffer.alloc(0), Buffer.from("RIFF....WAVE"), Buffer.alloc(200, 0xff), recording([])]) assert.throws(() => webmToOgg(bad))
})
