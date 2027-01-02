// Looks on GitHub whether there is a newer Dev'sword, and puts it in place when you press Update. It never does that by
// itself. The new files are fetched and put in place while the app runs, so that anything in the way is said in the
// window. The packages (Electron is one of them) are in use until the app closes: tools/update.js does those, and then
// starts Dev'sword again.
const { execFile, spawn } = require("node:child_process")
const fs = require("node:fs")
const path = require("node:path")

// Where new versions come from (the releases, not every change).
const source = {
  latest: "https://api.github.com/repos/medevenci/devsword-app/releases/latest",
  code: "https://github.com/medevenci/devsword-app",
}
const FIRST_LOOK = 15000 // ms after the start, when the rest is done
const DAY = 24 * 3600000
const BY_HAND = "To do it by hand, run git pull and then npm install in its folder."

const numbers = (version) => /^v?(\d+)\.(\d+)\.(\d+)$/.exec(version)?.slice(1).map(Number)
function newer(one, other) {
  const a = numbers(one), b = numbers(other)
  if (!a || !b) return false
  const i = a.findIndex((n, at) => n !== b[at])
  return i >= 0 && a[i] > b[i]
}

// changed: called when there is something new to show. quit: closes the app.
function createUpdater({ root, version, changed, quit }) {
  // How this copy can be updated: "git" when it was cloned; "page" when it was downloaded as a ZIP, so the new one has to
  // be downloaded too; "" in the folder the public copy is made from.
  const way = fs.existsSync(path.join(root, "tools", "make-public.js")) ? "" : fs.existsSync(path.join(root, ".git")) ? "git" : "page"
  // version: the newer one; now: "looking" or "updating"; updated: this is the first start after an update.
  const state = { way, version: "", now: "", looked: false, error: "", updated: process.argv.includes("--updated") }
  if (process.argv.includes("--not-updated")) state.error = `The update did not work, so this is still version ${version}. ${BY_HAND}` // tools/update.js put the old one back
  const set = (next) => {
    Object.assign(state, next)
    changed()
  }

  const run = (command, args) => new Promise((done, failed) => {
    const env = { ...process.env, GIT_TERMINAL_PROMPT: "0", LC_ALL: "C" } // never ask for a password; answer in English
    execFile(command, args, { cwd: root, env, windowsHide: true, timeout: 120000 }, (error, out, err) => (error ? failed(Object.assign(error, { command, said: String(err) })) : done(String(out).trim())))
  })

  // asked: you pressed the button, so you also hear it when GitHub cannot be reached.
  async function look(asked = false) {
    if (!way || state.now) return
    set({ now: "looking", error: "" })
    try {
      const answer = await fetch(source.latest, { headers: { accept: "application/vnd.github+json", "user-agent": "devsword" }, signal: AbortSignal.timeout(15000) })
      if (!answer.ok && answer.status !== 404) throw new Error(`GitHub answered ${answer.status}`) // 404: there is no release yet
      const tag = answer.ok ? String((await answer.json()).tag_name) : ""
      set({ now: "", looked: true, version: newer(tag, version) ? tag.replace(/^v/, "") : "" })
    } catch {
      set({ now: "", error: asked ? "GitHub cannot be reached. Try again later." : "" })
    }
  }

  async function update() {
    if (way !== "git" || state.now || !state.version) return
    set({ now: "updating", error: "" })
    try {
      await run("node", ["--version"]) // tools/update.js runs in it
      await run("git", ["fetch", "--quiet", source.code, `refs/tags/v${state.version}`])
      const old = await run("git", ["rev-parse", "HEAD"])
      await run("git", ["checkout", "--quiet", "HEAD", "--", "package-lock.json"]) // npm rewrites this one by itself, which would stop the next step
      await run("git", ["merge", "--quiet", "--ff-only", "FETCH_HEAD"])
      spawn("node", [path.join(root, "tools", "update.js"), String(process.pid), old], { cwd: root, detached: true, stdio: "ignore", windowsHide: true }).unref()
      quit()
    } catch (error) {
      set({ now: "", error: why(error) })
    }
  }

  function why({ code, command, said = "" }) {
    if (code === "ENOENT") return `${command === "git" ? "Git" : "Node.js"} was not found on this computer, so Dev'sword can't update itself.`
    if (/could not resolve|unable to access|timed out/i.test(said)) return "GitHub cannot be reached. Try again later."
    if (/overwritten|fast-forward/i.test(said)) return `Some of Dev'sword's own files were changed on this computer, so it can't update itself. ${BY_HAND}`
    return `The update did not work, and nothing was changed. ${BY_HAND}`
  }

  return {
    get: () => ({ ...state }),
    look,
    update,
    told: () => set({ updated: false }),
    page: () => `${source.code}/releases/tag/v${state.version || version}`,
    start() {
      setTimeout(look, FIRST_LOOK)
      setInterval(look, DAY)
    },
  }
}

module.exports = { createUpdater, newer, source }
