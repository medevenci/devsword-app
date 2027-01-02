const test = require("node:test")
const assert = require("node:assert")
const { execFileSync } = require("node:child_process")
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")
const { createUpdater, newer, source } = require("../src/main/update")

const folder = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "devsword-update-"))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }))
  return dir
}
const github = (t, answer) => t.mock.method(globalThis, "fetch", async () => answer())
const release = (tag) => () => new Response(JSON.stringify({ tag_name: tag }))
const make = (root, version = "0.2.0") => createUpdater({ root, version, changed() {}, quit() {} })

test("a version is newer by its numbers, and nothing else counts as one", () => {
  for (const [one, other] of [["0.2.1", "0.2.0"], ["v0.10.0", "0.9.9"], ["1.0.0", "0.99.99"]]) assert.ok(newer(one, other) && !newer(other, one), `${one} > ${other}`)
  for (const odd of ["0.2.0", "v0.2.0", "", "v9", "9.0.0-beta", "v9.0.0; rm"]) assert.ok(!newer(odd, "0.2.0"), odd)
})

test("it tells when there is a newer version, and when there is none", async (t) => {
  const dir = folder(t)
  const answers = [[release("v0.3.0"), "0.3.0"], [release("v0.2.0"), ""], [release("v0.1.0"), ""], [release("../../evil"), ""], [() => new Response("", { status: 404 }), ""]]
  let answer
  github(t, () => answer())
  for (const [next, version] of answers) {
    answer = next
    const updater = make(dir)
    await updater.look()
    assert.deepEqual([updater.get().version, updater.get().looked, updater.get().error], [version, true, ""])
  }
})

test("without internet it only says so when you asked", async (t) => {
  github(t, () => { throw new TypeError("fetch failed") })
  const updater = make(folder(t))
  await updater.look()
  assert.equal(updater.get().error, "")
  await updater.look(true)
  assert.match(updater.get().error, /GitHub cannot be reached/)
})

test("a cloned copy updates itself, a downloaded one sends you to GitHub, and the folder it is made from does neither", async (t) => {
  const dir = folder(t)
  assert.equal(make(dir).get().way, "page")
  fs.mkdirSync(path.join(dir, ".git"))
  assert.equal(make(dir).get().way, "git")
  fs.mkdirSync(path.join(dir, "tools"))
  fs.writeFileSync(path.join(dir, "tools", "make-public.js"), "")
  const mine = make(dir)
  const asked = github(t, release("v9.0.0"))
  await mine.look(true)
  assert.deepEqual([mine.get().way, mine.get().version, asked.mock.callCount()], ["", "", 0])
})

test("files you changed yourself are never overwritten: it says so and changes nothing", async (t) => {
  const dir = folder(t), from = path.join(dir, "from"), mine = path.join(dir, "mine")
  const git = (cwd, ...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, stdio: ["ignore", "pipe", "ignore"] }).toString().trim()
  const write = (at, text) => { for (const name of ["app.js", "package-lock.json"]) fs.writeFileSync(path.join(at, name), text) }
  fs.mkdirSync(from)
  git(from, "init", "-q")
  write(from, "one\n")
  git(from, "add", "-A"); git(from, "commit", "-qm", "one")
  git(dir, "clone", "-q", from, mine)
  write(from, "two\n")
  git(from, "commit", "-qam", "two"); git(from, "tag", "v0.3.0")
  write(mine, "my own change\n")
  const was = git(mine, "rev-parse", "HEAD"), { code } = source
  source.code = from
  t.after(() => (source.code = code))
  github(t, release("v0.3.0"))
  let quits = 0
  const updater = createUpdater({ root: mine, version: "0.2.0", changed() {}, quit: () => quits++ })
  await updater.look()
  await updater.update()
  assert.match(updater.get().error, /files were changed on this computer/)
  assert.deepEqual([quits, git(mine, "rev-parse", "HEAD"), fs.readFileSync(path.join(mine, "app.js"), "utf8")], [0, was, "my own change\n"])
})
