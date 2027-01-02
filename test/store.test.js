// npm test: what is remembered on this computer, and what is not.
const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")
const { createPrompts } = require("../src/main/store")

const fresh = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), "devsword-store-")), "prompts.json")
const onDisk = (file) => JSON.parse(fs.readFileSync(file, "utf8")).map((entry) => entry.said)

test("a loose prompt is there to read, but never reaches the disk", () => {
  const file = fresh()
  const prompts = createPrompts(file)
  prompts.add({ said: "kept", text: "Kept." })
  const loose = prompts.add({ said: "loose", text: "Loose.", loose: true })
  assert.deepEqual(prompts.all().map((entry) => entry.said), ["loose", "kept"])
  assert.deepEqual(onDisk(file), ["kept"])
  prompts.change(loose.id, { text: "Written again." })
  assert.deepEqual(onDisk(file), ["kept"])
})

test("only the last loose prompt stays, until it is forgotten", () => {
  const prompts = createPrompts(fresh())
  prompts.add({ said: "kept", text: "Kept." })
  prompts.add({ said: "one", loose: true })
  prompts.add({ said: "two", loose: true })
  assert.deepEqual(prompts.all().map((entry) => entry.said), ["two", "kept"])
  prompts.forget()
  assert.deepEqual(prompts.all().map((entry) => entry.said), ["kept"])
})

test("a prompt remembers that you typed it", () => {
  const prompts = createPrompts(fresh())
  assert.equal(prompts.add({ said: "typed", typed: true }).typed, true)
  assert.equal("typed" in prompts.add({ said: "spoken" }), false)
})
