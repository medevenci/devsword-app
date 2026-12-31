// Focus mode: remembers the chosen project folder, lists folders for the in-app chooser, and asks
// Claude Code (through the user's own subscription, no API key) for a short brief of the project.
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")
const { spawn } = require("node:child_process")

const BRIEF_PROMPT = `Look at this project and describe it in under 150 words for someone who will turn spoken requests into prompts about it. Say what the project is, its technologies, its main folders and files, and the names of its important parts (components, commands, screens). Plain text only, no markdown. Only read; do not change, create, or run anything.`
const BRIEF_TIMEOUT = 120_000
const SKIP = new Set(["node_modules", "$RECYCLE.BIN", "System Volume Information", "AppData"])

// getToken (optional) returns the long-lived pass made with `claude setup-token`, or "". With it, the
// request does not depend on whether the terminal's own Claude Code happens to be signed in.
function createFocus({ stateFile, projectsRoot, claudePath, onStatus, getToken }) {
  const home = os.homedir()
  let state = { on: false, folder: null, recents: [] }
  try {
    state = { ...state, ...JSON.parse(fs.readFileSync(stateFile, "utf8")) }
  } catch {}
  const briefs = new Map() // folder -> { status: "loading" | "ready" | "failed", text, promise }

  const save = () => {
    try {
      fs.mkdirSync(path.dirname(stateFile), { recursive: true })
      fs.writeFileSync(stateFile, JSON.stringify(state, null, 2))
    } catch {}
  }

  // Only folders inside the user's home folder can be browsed or chosen.
  function safeDir(input) {
    if (!input || typeof input !== "string") return null
    const full = path.resolve(input)
    const rel = path.relative(home, full)
    if (rel.startsWith("..") || path.isAbsolute(rel)) return null
    try {
      return fs.statSync(full).isDirectory() ? full : null
    } catch {
      return null
    }
  }

  function snapshot() {
    const folder = state.folder && safeDir(state.folder)
    const entry = folder ? briefs.get(folder) : null
    const brief = entry?.status || "none"
    return {
      on: Boolean(state.on && folder),
      folder,
      name: folder ? path.basename(folder) : null,
      brief,
      briefError: entry?.status === "failed" ? entry.error : null,
      recents: state.recents.filter(safeDir).map((p) => ({ path: p, name: path.basename(p) })),
    }
  }

  function list(input) {
    const dir = safeDir(input) || safeDir(projectsRoot) || home
    let dirs = []
    try {
      dirs = fs
        .readdirSync(dir, { withFileTypes: true })
        .filter((e) => e.isDirectory() && !e.name.startsWith(".") && !SKIP.has(e.name))
        .map((e) => e.name)
        .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }))
    } catch {}
    const parent = dir === home ? null : path.dirname(dir)
    return { path: dir, name: path.basename(dir), parent, dirs: dirs.map((name) => ({ name, path: path.join(dir, name) })) }
  }

  function runClaude(folder) {
    return new Promise((resolve, reject) => {
      const env = { ...process.env }
      for (const key of Object.keys(env)) if (/^(CLAUDE|ANTHROPIC)/i.test(key)) delete env[key] // a clean, separate run of Claude Code
      delete env.ELECTRON_RUN_AS_NODE
      const token = getToken ? getToken() : ""
      if (token) env.CLAUDE_CODE_OAUTH_TOKEN = token // only this one request gets it
      const child = spawn(claudePath, [
        "-p", BRIEF_PROMPT,
        // Read-only, and nothing from the chosen folder itself is trusted: its own Claude settings, hooks and
        // MCP servers are not loaded, so picking a downloaded project cannot make it run commands here.
        "--tools", "Read,Glob,Grep",
        "--allowedTools", "Read,Glob,Grep",
        "--setting-sources", "user",
        "--strict-mcp-config",
        "--no-session-persistence",
      ], {
        cwd: folder,
        env,
        shell: false,
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
      })
      let out = ""
      let err = ""
      const timer = setTimeout(() => {
        child.kill()
        reject(new Error("Claude took too long."))
      }, BRIEF_TIMEOUT)
      child.stdout.on("data", (d) => (out += d))
      child.stderr.on("data", (d) => (err += d))
      child.on("error", (e) => {
        clearTimeout(timer)
        reject(e)
      })
      child.on("close", (code) => {
        clearTimeout(timer)
        const text = out.trim()
        if (code === 0 && text) resolve(text.slice(0, 2500))
        // Claude Code prints some failures (an expired sign-in, for one) as its answer, not as an error.
        else reject(new Error(`${err.trim()} ${text}`.trim().slice(0, 300) || `Claude exited with code ${code}.`))
      })
    })
  }

  // Starts the brief for a folder once per session. Never rejects: a failed brief is just "no brief".
  function loadBrief(folder) {
    const known = briefs.get(folder)
    if (known && known.status !== "failed") return known.promise
    const entry = { status: "loading", text: null }
    entry.promise = runClaude(folder).then(
      (text) => {
        entry.status = "ready"
        entry.text = text
        onStatus(snapshot())
        return text
      },
      (error) => {
        entry.status = "failed"
        entry.error = /authenticat|log ?in|401/i.test(error.message)
          ? "Claude Code is not signed in for Devsword. Run claude setup-token in a terminal and paste the pass it prints in Settings."
          : error.code === "ENOENT"
            ? "Claude Code was not found on this PC."
            : "Claude could not read this project."
        onStatus(snapshot())
        return null
      },
    )
    briefs.set(folder, entry)
    onStatus(snapshot())
    return entry.promise
  }

  return {
    get: snapshot,
    list,
    set(on) {
      const folder = state.folder && safeDir(state.folder)
      state.on = Boolean(on && folder)
      save()
      if (state.on) loadBrief(folder)
      return snapshot()
    },
    choose(input) {
      const folder = safeDir(input)
      if (!folder) return snapshot()
      state.folder = folder
      state.on = true
      state.recents = [folder, ...state.recents.filter((p) => p !== folder)].slice(0, 20)
      save()
      loadBrief(folder)
      return snapshot()
    },
    // The brief to add to a rewrite, or null. Waits if it is still being read.
    async brief() {
      const s = snapshot()
      if (!s.on) return null
      if (s.brief === "failed") return null // do not make every rewrite wait on a brief that already failed
      return loadBrief(s.folder)
    },
    start() {
      const s = snapshot()
      if (s.on) loadBrief(s.folder)
    },
  }
}

module.exports = { createFocus }
