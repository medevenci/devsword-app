// Makes a WebM file the way the app's window does: sizes left open, an Opus head, then one block per packet.
const part = (id, body) => {
  const size = Buffer.alloc(4)
  size.writeUInt32BE(0x10000000 + body.length) // a size in four bytes
  return Buffer.concat([Buffer.from(id, "hex"), size, body])
}
const open = (id, ...parts) => Buffer.concat([Buffer.from(id, "hex"), Buffer.from("01ffffffffffffff", "hex"), ...parts])
const HEAD = Buffer.concat([Buffer.from("OpusHead\x01\x01", "latin1"), Buffer.from("380180bb0000000000", "hex")])

function recording(packets) {
  const half = Math.ceil(packets.length / 2)
  const cluster = (some) => open("1f43b675", part("e7", Buffer.from([0])), ...some.map((packet) => part("a3", Buffer.concat([Buffer.from([0x81, 0, 0, 0x80]), packet]))))
  return Buffer.concat([
    part("1a45dfa3", Buffer.from("428284" + Buffer.from("webm").toString("hex"), "hex")),
    open("18538067", part("1654ae6b", part("ae", Buffer.concat([part("86", Buffer.from("A_OPUS")), part("63a2", HEAD)]))), cluster(packets.slice(0, half)), cluster(packets.slice(half))),
  ])
}

module.exports = { recording, HEAD }
