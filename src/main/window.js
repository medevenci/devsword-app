// Dev'sword's own window: your past prompts, your words, and Settings. An ordinary window (it is in the taskbar, can
// be moved, resized, minimised and closed), drawn by the app itself in its own look (src/renderer/window.html). It is
// made when you open it and gone when you close it. It keeps nothing itself: `state()` and `prompts()` say what to
// show, and `act(name, value)` makes a change. The two keys are never sent to it.
const { BrowserWindow, ipcMain, nativeTheme, screen } = require("electron")
const path = require("node:path")
const { keepPage } = require("./alive")

const SIZE = { width: 1000, height: 700 }
const PAGE = { light: "#f2f2f5", dark: "#1a1a1f" } // must match --page in src/renderer/settings.css
const pageColour = () => (nativeTheme.shouldUseDarkColors ? PAGE.dark : PAGE.light)

// bounds: where it was last time, or null. onBounds is told where you leave it.
function createWindow({ root, appId, state, prompts, act, bounds, onBounds }) {
  let win = null
  let wanted = "all" // the page to open on
  const icon = path.join(root, "assets", "icon.ico")
  const alive = () => win && !win.isDestroyed()
  const mine = (event) => alive() && event.sender === win.webContents
  const send = (channel, value) => alive() && win.webContents.send(channel, value)

  // Where it was, if that is still on a screen; else, in the size it had, in the middle of the screen the mouse is on.
  function place() {
    const last = bounds()
    if (last) {
      const area = screen.getDisplayMatching(last).workArea
      const seen = last.x + last.width > area.x + 80 && last.x < area.x + area.width - 80 && last.y >= area.y - 8 && last.y < area.y + area.height - 60
      if (seen) return last
    }
    const size = last || SIZE
    const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea
    const width = Math.min(size.width, area.width - 40)
    const height = Math.min(size.height, area.height - 40)
    return { x: Math.round(area.x + (area.width - width) / 2), y: Math.round(area.y + (area.height - height) / 2), width, height }
  }

  // page: "all", "words", "settings" or "add" (choose a project).
  function open(page = "") {
    if (alive()) {
      if (page) send("app:go", page)
      if (win.isMinimized()) win.restore()
      win.show()
      win.focus()
      return
    }
    wanted = page || "all"
    win = new BrowserWindow({
      ...place(),
      minWidth: 720,
      minHeight: 460,
      show: false,
      frame: false, // the page draws its own title bar; Windows still gives the window its shadow, corners and edges
      fullscreenable: false,
      title: "Dev'sword",
      icon,
      backgroundColor: pageColour(),
      webPreferences: { preload: path.join(__dirname, "..", "window-preload.js"), contextIsolation: true, sandbox: true, nodeIntegration: false },
    })
    // The name and icon of its button in the taskbar, and what Windows starts when you pin it there.
    win.setAppDetails({ appId, appIconPath: icon, appIconIndex: 0, relaunchCommand: `"${process.execPath}" "${root}" --show`, relaunchDisplayName: "Dev'sword" })
    keepPage(win, path.join(root, "src", "renderer", "window.html"), () => act("hotkey:pause", false)) // it may have been waiting for a new shortcut
    win.webContents.on("will-navigate", (event) => event.preventDefault())
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }))
    for (const change of ["maximize", "unmaximize"]) win.on(change, () => send("app:maximized", win.isMaximized()))
    win.on("close", () => onBounds(win.getNormalBounds()))
    win.on("closed", () => {
      win = null
      act("hotkey:pause", false) // closed while a new shortcut was being pressed: the old one works again
      act("closed")
    })
  }

  ipcMain.handle("app:get", (event) => (mine(event) ? { state: state(), prompts: prompts(), page: wanted } : null))
  ipcMain.handle("app:act", async (event, name, value) => {
    if (!mine(event)) return {}
    const answer = (await act(String(name), value)) || {}
    return { ...answer, state: state() }
  })
  ipcMain.on("app:ready", (event) => {
    if (!mine(event) || win.isVisible()) return
    win.show()
    win.focus()
  })
  ipcMain.on("app:minimize", (event) => mine(event) && win.minimize())
  ipcMain.on("app:maximize", (event) => mine(event) && (win.isMaximized() ? win.unmaximize() : win.maximize()))
  ipcMain.on("app:close", (event) => mine(event) && win.close())

  return {
    open,
    window: () => (alive() ? win : null),
    // Something changed elsewhere: bring the open window up to date.
    tell() {
      if (!alive()) return
      win.setBackgroundColor(pageColour())
      send("app:state", state())
    },
    tellPrompts: () => alive() && send("app:prompts", prompts()),
  }
}

module.exports = { createWindow }
