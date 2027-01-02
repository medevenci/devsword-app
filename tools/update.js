// The second half of an update. Dev'sword starts this as it closes, when src/main/update.js has put the new files in place:
// the packages can only be replaced while it is not running. Then it starts Dev'sword again. When the packages cannot be
// brought up to date, the old files come back first, so there is always a version that works.
//   node tools/update.js <the app's process number> <the commit it was on>
const { spawn, spawnSync } = require("node:child_process")
const path = require("node:path")

const ROOT = path.join(__dirname, "..")
const [pid, old] = process.argv.slice(2)
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const run = (command, args = [], more = {}) => spawnSync(command, args, { cwd: ROOT, stdio: "ignore", windowsHide: true, ...more }).status === 0
const running = () => {
  try {
    return process.kill(Number(pid), 0) // 0: only asks whether it is there
  } catch {
    return false
  }
}
// The second command downloads Electron itself when there is a new one. Otherwise that would happen at the next start.
const packages = () => run("npm install --no-audit --no-fund", [], { shell: true }) && run(process.execPath, [path.join("node_modules", "electron", "install.js")])

;(async () => {
  if (!Number(pid) || !/^[0-9a-f]{40,}$/.test(old)) return console.error("This is started by Dev'sword itself: Settings > Update.")
  for (let i = 0; running() && i < 200; i++) await wait(100)
  await wait(700) // its other processes close a moment later
  let done = packages()
  if (!done) {
    await wait(3000) // a file was still in use, perhaps
    done = packages()
  }
  if (!done) {
    run("git", ["checkout", "--quiet", "HEAD", "--", "package-lock.json"])
    run("git", ["reset", "--quiet", "--keep", old]) // (--keep: never touches files you changed yourself)
    packages()
  }
  spawn(require("electron"), [ROOT, "--show", done ? "--updated" : "--not-updated"], { cwd: ROOT, detached: true, stdio: "ignore" }).unref()
})()
