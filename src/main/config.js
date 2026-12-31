// config.json in the app folder: the OpenRouter key, the Claude pass, the shortcut and the models. Nobody has to
// open it: the Settings window changes what is in it. It holds secrets, so its contents are never shown or logged.
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")

const FILE = path.join(__dirname, "..", "..", "config.json")
const read = (file) => JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "")) // some editors put an invisible mark in front

function loadConfig(file = FILE) {
  const defaults = {
    apiKey: "",
    hotkey: "Ctrl+Shift+Space",
    sttModel: "microsoft/mai-transcribe-2.5",
    rewriteModel: "deepseek/deepseek-v4.1-flash-1214",
    projectsRoot: "", // the folder "Add a project" starts in; empty is your home folder
    claudePath: path.join(os.homedir(), ".local", "bin", "claude.exe"),
    claudeToken: "",
    autoPaste: true, // put the finished prompt where the typing cursor is
  }
  let saved = {}
  try {
    saved = read(file)
  } catch {}
  const config = { ...defaults, ...saved }
  if (!config.apiKey || config.apiKey.startsWith("PASTE")) config.apiKey = process.env.OPENROUTER_API_KEY || ""
  return config
}

// Changes only what is in `patch` and keeps the rest. Written beside the file first and then swapped in, so a
// crash halfway cannot lose the keys. A file that cannot be read is left alone: this throws instead.
function saveConfig(patch, file = FILE) {
  const current = fs.existsSync(file) ? read(file) : {}
  const temp = file + ".tmp"
  try {
    fs.writeFileSync(temp, JSON.stringify({ ...current, ...patch }, null, 2) + "\n")
    fs.renameSync(temp, file)
  } catch (error) {
    fs.rmSync(temp, { force: true })
    throw error
  }
}

module.exports = { loadConfig, saveConfig }
