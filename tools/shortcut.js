// npm run shortcut: puts Dev'sword on your Desktop. A double-click then starts it, without a terminal.
//   node tools/shortcut.js [folder]      (another folder than the Desktop, for trying it out)
const { execFileSync } = require("node:child_process")
const path = require("node:path")

if (process.platform !== "win32") {
  console.error("Dev'sword runs on Windows only.")
  process.exit(1)
}
const ROOT = path.join(__dirname, "..")
const electron = require("electron") // in plain node this is the path of electron.exe; the first time it downloads it

// The values go in as environment variables, so no name or folder can break the command.
const script = `
$folder = if ($env:DS_FOLDER) { $env:DS_FOLDER } else { [Environment]::GetFolderPath('Desktop') }
$file = Join-Path $folder "Dev'sword.lnk"
$link = (New-Object -ComObject WScript.Shell).CreateShortcut($file)
$link.TargetPath = $env:DS_ELECTRON
$link.Arguments = '"' + $env:DS_ROOT + '" --show'
$link.WorkingDirectory = $env:DS_ROOT
$link.IconLocation = Join-Path $env:DS_ROOT 'assets\\icon.ico'
$link.Description = 'Hold a key, talk, get a prompt.'
$link.Save()
$file`
const env = { ...process.env, DS_FOLDER: process.argv[2] ? path.resolve(process.argv[2]) : "", DS_ELECTRON: electron, DS_ROOT: ROOT }
const made = execFileSync("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", script], { env }).toString().trim()
console.log(`Dev'sword is on your Desktop now: ${made}`)
