// The app records sound as Opus in a WebM file, the only kind the window can make. Not every speech model opens WebM
// (Microsoft's does not), but they do open Ogg. The sound itself is the same Opus in both, so nothing is converted:
// the packets are taken out of the one wrapping and put in the other. Quick, no quality lost, and as small as before.

// The parts of a WebM file that are looked into. All others are skipped.
const INSIDE = new Set([0x18538067, 0x1654ae6b, 0xae, 0x1f43b675, 0xa0]) // segment, tracks, track, cluster, block group
const OPUS_HEAD = 0x63a2
const BLOCKS = new Set([0xa3, 0xa1])

// A WebM number says in its first bits how many bytes it takes.
function number(file, at, keepMark) {
  const first = file[at]
  const length = Math.clz32(first) - 23 // 1xxxxxxx is one byte, 01xxxxxx two, and so on
  if (!first || at + length > file.length) return null
  let value = keepMark ? first : first & (0xff >> length)
  for (let i = 1; i < length; i++) value = value * 256 + file[at + i]
  return { value, next: at + length }
}

function packetsOf(webm) {
  let head = null
  const packets = []
  for (let at = 0; at < webm.length; ) {
    const id = number(webm, at, true)
    const size = id && number(webm, id.next, false)
    if (!size) break
    at = size.next
    if (INSIDE.has(id.value)) continue // its own size does not matter: what is in it comes next
    const part = webm.subarray(at, at + size.value)
    if (id.value === OPUS_HEAD) head = part
    else if (BLOCKS.has(id.value)) {
      const track = number(part, 0, false) // then two bytes of time and one of flags
      if (part[track.next + 2] & 0x06) throw new Error("Several packets in one block.")
      packets.push(part.subarray(track.next + 3))
    }
    at += size.value
  }
  if (head?.toString("latin1", 0, 8) !== "OpusHead" || !packets.length) throw new Error("No Opus sound in this file.")
  return { head, packets }
}

// How long one Opus packet lasts, in samples (48,000 a second). Its first byte tells.
function samplesIn(packet) {
  const kind = packet[0] >> 3
  const frame = kind < 12 ? [480, 960, 1920, 2880][kind & 3] : kind < 16 ? [480, 960][kind & 1] : [120, 240, 480, 960][kind & 3]
  const frames = [1, 2, 2, packet[1] & 0x3f][packet[0] & 3]
  return frame * frames
}

const CRC = Uint32Array.from({ length: 256 }, (_, i) => {
  let r = i << 24
  for (let bit = 0; bit < 8; bit++) r = r & 0x80000000 ? (r << 1) ^ 0x04c11db7 : r << 1
  return r >>> 0
})

const FIRST = 2, LAST = 4
function page(packets, { flag = 0, samples = 0, count }) {
  const sizes = packets.flatMap((packet) => [...Array(Math.floor(packet.length / 255)).fill(255), packet.length % 255])
  const head = Buffer.alloc(27)
  head.write("OggS", 0, "latin1")
  head[5] = flag
  head.writeBigUInt64LE(BigInt(samples), 6)
  head.writeUInt32LE(1, 14) // the number of this stream: there is only one
  head.writeUInt32LE(count, 18)
  head[26] = sizes.length
  const all = Buffer.concat([head, Buffer.from(sizes), ...packets])
  let crc = 0
  for (const byte of all) crc = ((crc << 8) ^ CRC[((crc >>> 24) ^ byte) & 0xff]) >>> 0
  all.writeUInt32LE(crc, 22)
  return all
}

// webm: Buffer of a recording made by the app. Returns the same sound as an Ogg file. Throws when it is something else.
function webmToOgg(webm) {
  const { head, packets } = packetsOf(webm)
  const tags = Buffer.concat([Buffer.from("OpusTags\x09\0\0\0Dev'sword", "latin1"), Buffer.alloc(4)])
  const pages = [page([head], { flag: FIRST, count: 0 }), page([tags], { count: 1 })]
  let group = [], room = 255, samples = 0
  packets.forEach((packet, index) => {
    const needs = Math.floor(packet.length / 255) + 1
    if (needs > room || group.length === 50) {
      pages.push(page(group, { samples, count: pages.length }))
      group = []
      room = 255
    }
    group.push(packet)
    room -= needs
    samples += samplesIn(packet)
    if (index === packets.length - 1) pages.push(page(group, { flag: LAST, samples, count: pages.length }))
  })
  return Buffer.concat(pages)
}

module.exports = { webmToOgg }
