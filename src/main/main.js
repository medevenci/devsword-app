// Devsword main process: the tray icon, the global hotkey, the floating window, and every call that
// needs the API key or the file system.
const { app, BrowserWindow, Tray, globalShortcut, ipcMain, clipboard, screen, session, nativeImage, nativeTheme, Notification } = require("electron")
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")
const openrouter = require("./openrouter")
const { findTerms } = require("./terms")
const { createFocus } = require("./focus")
const keys = require("./keys")
const { loadConfig, saveConfig } = require("./config")
const { createPrompts, createWords } = require("./store")
const { createWindow: createAppWindow } = require("./window")

const ROOT = path.join(__dirname, "..", "..")
// The names Words starts with, the first time: { the right spelling, then how it gets misheard }.
const FIRST_WORDS = [["Dev'sword", "dev's word", "dev sword"], ["Claude Code", "cloud code"], ["OpenRouter", "open router"], ["GitHub", "git hub"]]
const TEST = Boolean(process.env.DEVSWORD_TEST) // set by the helpers in tools/: nothing lasting is changed on the PC
const WIDTH = 780 // much larger than the card, so its glow fades out before the window ends
const HEIGHT = 540
const CARD_GAP = 32 // px between the card's bottom edge and the taskbar (where the display's work area ends)
const GLOW_BELOW = 96 // px of empty window under the card, room for its glow: must match `.stage { padding-bottom }` in src/renderer/app.css
const CARD_WIDTH = 540 // must match `.shell { width }` in app.css; the card is centred in the window
const DISC = 64 // the round disc the logo sits in while you talk
const SIDE_GAP = 24 // px between the card and the side of the screen when it rests at the left or the right
const NUDGE_KEYS = { enter: 0x0d, esc: 0x1b, click: 0x01 } // Enter, Escape and the left mouse button, as Windows names them
const REPEAT_GAP = 1000 // ms: hotkey firings closer than this are the key being held down, not a new press

let config = loadConfig()
let win = null
let tray = null
let focus = null
let appWin = null // Dev'sword's own window: your prompts, your words, Settings (see window.js)
let prompts = null, words = null // what is remembered on this computer (see store.js)
let job = null // AbortController of the request in flight
let lastFire = 0
let hot = keys.parseHotkey(config.hotkey) // the shortcut's keys, as Windows names them
let watching = false // the shortcut's keys are being watched until they are all up
let escapeClaimed = false
let escapeTimer = null
let nudges = null // the timer that looks for Enter, Escape or a click while a finished result is on screen
// With this, Devsword can tell when you let go without taking the keyboard from the app you are in.
const tracking = () => keys.available && hot.known

// Every helper in tools/ gets an empty profile of its own, so it sees none of your choices and changes none, and
// several can run at the same time, next to the real Devsword.
if (TEST) {
  const apart = path.join(os.tmpdir(), "devsword-test")
  fs.mkdirSync(apart, { recursive: true })
  for (const old of fs.readdirSync(apart)) {
    const dir = path.join(apart, old)
    try {
      if (Date.now() - fs.statSync(dir).mtimeMs > 3600000) fs.rmSync(dir, { recursive: true, force: true })
    } catch {}
  }
  app.setPath("userData", path.join(apart, String(process.pid)))
  if (process.env.DEVSWORD_HOTKEY) {
    config.hotkey = process.env.DEVSWORD_HOTKEY // only one program can have a shortcut
    hot = keys.parseHotkey(config.hotkey)
  }
}
if (!app.requestSingleInstanceLock()) app.quit()

// ---------- where it sits on the screen ----------
// prefs.place says where the logo's disc rests: side "left" | "center" | "right", and y, the height of the
// disc's middle as a share of the screen (0 top, 1 bottom; null = the default, just above the taskbar).
// It is changed by dragging (see settle below).
let placed = { side: "center", top: false } // how the window was last laid out; the page is told the same
let dragFrom = null // the window's place when a drag began
let gliding = null

const cardLeftIn = (WIDTH - CARD_WIDTH) / 2 // the card's left edge inside the window
const discIn = (side) => (side === "left" ? DISC / 2 : side === "right" ? CARD_WIDTH - DISC / 2 : CARD_WIDTH / 2) // the disc's middle inside the card

// The window's place on a display so that the disc rests where `place` says. The window is much bigger than
// what it shows (room for the glow), so it may hang over the taskbar or past the side of the screen: that is
// meant, it lets clicks through everywhere except the card. In the lower half of the screen the disc is on
// the card's bottom edge and the card opens upward; in the upper half it is on the top edge and the card
// opens downward, so the card always has room.
function boundsFor(area, place) {
  const side = place.side === "left" || place.side === "right" ? place.side : "center"
  const lowest = area.y + area.height - CARD_GAP - DISC / 2
  const highest = area.y + CARD_GAP + DISC / 2
  const discY = typeof place.y === "number" ? Math.min(lowest, Math.max(highest, area.y + place.y * area.height)) : lowest
  const top = discY < area.y + area.height / 2
  const cardLeft = side === "left" ? area.x + SIDE_GAP : side === "right" ? area.x + area.width - SIDE_GAP - CARD_WIDTH : area.x + (area.width - CARD_WIDTH) / 2
  const y = top ? discY - DISC / 2 - GLOW_BELOW : discY + DISC / 2 + GLOW_BELOW - HEIGHT
  return { x: Math.round(cardLeft - cardLeftIn), y: Math.round(y), width: WIDTH, height: HEIGHT, side, top }
}

function tellPlace(next) {
  placed = { side: next.side, top: next.top }
  if (win && !win.isDestroyed()) win.webContents.send("place", placed)
}

// On which display. An orb that is always there keeps to the one you left it on; one that only comes when you
// talk comes to the display the mouse is on.
function homeArea() {
  if (!orbAlways()) return screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea
  const kept = screen.getAllDisplays().find((display) => display.id === prefs.place?.display)
  return (kept || screen.getPrimaryDisplay()).workArea
}

function placeWindow() {
  const area = homeArea()
  const b = boundsFor(area, prefs.place || {})
  clearInterval(gliding)
  win.setBounds({ x: b.x, y: b.y, width: WIDTH, height: HEIGHT })
  tellPlace(b)
}

// You let go after dragging. Work out where the thing you were holding is, pick the nearest of left, middle
// and right, keep the height, remember it, and glide sideways into place.
// `how` comes from the page: { mode: "orb" | "card", height: the card's height }.
function settle(how = {}) {
  const now = win.getBounds()
  const asCard = how.mode === "card"
  const cardHeight = Math.min(HEIGHT, Math.max(DISC, Number(how.height) || DISC))
  // The card's edges on the screen. One of them is the edge the disc sits on.
  const cardTop = placed.top ? now.y + GLOW_BELOW : now.y + HEIGHT - GLOW_BELOW - cardHeight
  const cardBottom = cardTop + cardHeight
  const discX = now.x + cardLeftIn + discIn(placed.side)
  const discY = placed.top ? cardTop + DISC / 2 : cardBottom - DISC / 2
  // What decides: the disc when only the logo shows, the middle of the card when the card is open.
  const holdX = asCard ? now.x + WIDTH / 2 : discX
  const holdY = asCard ? (cardTop + cardBottom) / 2 : discY
  const display = screen.getDisplayNearestPoint({ x: Math.round(holdX), y: Math.round(holdY) })
  const area = display.workArea
  const across = (holdX - area.x) / area.width
  const side = across < 1 / 3 ? "left" : across > 2 / 3 ? "right" : "center"
  const top = holdY < area.y + area.height / 2
  // With the card open, the card stays where it is: the disc is put on whichever of its edges now applies.
  const restY = asCard ? (top ? cardTop + DISC / 2 : cardBottom - DISC / 2) : discY
  prefs.place = { side, y: Math.min(1, Math.max(0, (restY - area.y) / area.height)), display: display.id }
  savePrefs()
  const target = boundsFor(area, prefs.place)
  tellPlace(target)
  // The page has just moved the disc to another end of the card if the side changed. Start from where that
  // leaves what you were holding exactly under the mouse, then glide.
  const fromX = asCard ? now.x : Math.round(discX - cardLeftIn - discIn(target.side))
  glide(fromX, target)
}

function glide(fromX, target) {
  clearInterval(gliding)
  const started = Date.now()
  const LENGTH = 220
  const step = () => {
    const t = Math.min(1, (Date.now() - started) / LENGTH)
    const eased = 1 - (1 - t) ** 3 // quick start, soft landing
    if (win && !win.isDestroyed()) win.setBounds({ x: Math.round(fromX + (target.x - fromX) * eased), y: target.y, width: WIDTH, height: HEIGHT })
    if (t >= 1) clearInterval(gliding)
  }
  step()
  gliding = setInterval(step, 8)
}

// Whether the window may take the keyboard. Without it, a click or a drag on the orb leaves the app you are
// typing in the active one, which is where the prompt is pasted.
function setKeyboard(on) {
  win.setFocusable(on)
  win.setSkipTaskbar(true) // allowing the keyboard would also put the window in the taskbar
}

// reason "hotkey" or "talk" (the menu's "Start talking"): you are dictating, so the window shows without taking
// the keyboard. "open": it opens normally, as the card. With an orb that is always there the window is on
// screen already; the page is then told to open the card out of it ("wake").
function showWindow(reason = "open") {
  const fresh = !win.isVisible()
  const dictating = reason === "talk" || (reason === "hotkey" && tracking())
  if (fresh) placeWindow()
  if (dictating) {
    if (fresh) {
      setKeyboard(false)
      win.showInactive()
    }
  } else {
    setKeyboard(true) // an ordinary window again, even if it was already on screen from a dictation
    win.show()
    win.focus()
  }
  if (fresh) win.webContents.send("shown", reason)
  else if (!dictating) win.webContents.send("wake")
}

// ---------- the orb that is always there ----------
// Settings > Orb. "talking": the orb shows only while you dictate. "always": it rests on the screen, small and
// still, and a click on it starts talking. The page decides when the card has had its time and closes it into
// the resting orb; it says so with "rest".
const orbAlways = () => prefs.orb === "always"

function showResting() {
  if (!win || win.isDestroyed() || win.isVisible()) return // on screen already: it comes to rest by itself
  placeWindow()
  setKeyboard(false)
  win.showInactive()
  win.webContents.send("shown", "rest")
}

// The card has closed into the orb: give the keyboard back and stop watching keys.
function rested() {
  claimEscape(false)
  watchNudges(false)
  if (win.isFocused()) win.blur()
  setKeyboard(false)
}

function setOrb(choice) {
  if (!["always", "talking"].includes(choice)) return
  prefs.orb = choice
  savePrefs()
  tellInfo() // the page puts a resting orb away by itself
  if (orbAlways()) showResting()
}

function hideWindow() {
  claimEscape(false)
  watchNudges(false)
  if (win.isVisible()) win.hide()
}

function createWindow() {
  win = new BrowserWindow({
    width: WIDTH,
    height: HEIGHT,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: "#00000000",
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: true,
    webPreferences: {
      preload: path.join(__dirname, "..", "preload.js"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  })
  win.setAlwaysOnTop(true, "screen-saver")
  win.setIgnoreMouseEvents(true, { forward: true }) // clicks pass through everywhere except the card
  win.loadFile(path.join(ROOT, "src", "renderer", "index.html"))
  win.on("blur", () => win.webContents.send("blur"))
  win.on("close", (event) => {
    if (!app.isQuitting) {
      event.preventDefault()
      if (orbAlways()) win.webContents.send("rest")
      else hideWindow()
    }
  })
  win.webContents.once("did-finish-load", () => orbAlways() && showResting())
  win.webContents.on("will-navigate", (event) => event.preventDefault())
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }))
}

function onHotkey() {
  const now = Date.now()
  const gap = now - lastFire
  lastFire = now
  if (tracking() ? watching : gap < REPEAT_GAP) return // still the same press, held down
  showWindow("hotkey")
  win.webContents.send("hotkey")
  if (tracking()) watchRelease()
}

// Ask Windows every few milliseconds whether the shortcut's keys are still down, and tell the window the
// moment one of them is not. (Electron reports a shortcut being pressed, never it being released.)
function watchRelease() {
  const started = Date.now()
  watching = true
  claimPartials(true)
  const held = setInterval(() => {
    if (keys.allDown(hot.vks) && Date.now() - started < 10 * 60000) return
    clearInterval(held)
    if (win && !win.isDestroyed()) win.webContents.send("hotkey:up", Date.now() - started)
    // Fingers leave one after the other: keep the partial shortcuts until every key is up.
    const let_go = Date.now()
    const rest = setInterval(() => {
      if (keys.anyDown(hot.vks) && Date.now() - let_go < 3000) return
      clearInterval(rest)
      claimPartials(false)
      watching = false
    }, 20)
  }, 15)
}

// While the shortcut is held, also claim its main key with fewer modifiers (Space, Ctrl+Space, Shift+Space),
// so letting go of Ctrl a moment before Space does not type spaces into the app underneath.
function claimPartials(on) {
  for (const combo of keys.partialShortcuts(hot)) {
    try {
      if (on) globalShortcut.register(combo, () => {})
      else globalShortcut.unregister(combo)
    } catch {}
  }
}

// Escape cancels a dictation from anywhere, but only while one is running.
function claimEscape(on) {
  clearTimeout(escapeTimer)
  if (on === escapeClaimed) return
  escapeClaimed = on
  try {
    if (on) globalShortcut.register("Escape", () => win && !win.isDestroyed() && win.webContents.send("cancel:key"))
    else globalShortcut.unregister("Escape")
  } catch {}
  if (on) escapeTimer = setTimeout(() => claimEscape(false), 5 * 60000) // never keep Escape by accident
}

// While a finished result lingers on screen, Enter, Escape or a click anywhere tells the window, so the card
// can get out of the way. The window does not have the keyboard then, so (as in watchRelease) Windows is
// asked "is this key down right now?" for these three keys, and only while a result is on screen. It is
// not a keyboard hook: it sees no other keys and nothing of what you type.
function watchNudges(on) {
  clearInterval(nudges)
  nudges = null
  if (!on || !keys.available) return
  // Remembered as down at the start: a key already held when the watching begins is not a new press.
  const was = { enter: true, esc: true, click: true }
  nudges = setInterval(() => {
    for (const [name, vk] of Object.entries(NUDGE_KEYS)) {
      const down = keys.down(vk)
      if (down && !was[name] && win && !win.isDestroyed()) win.webContents.send("nudge", name)
      was[name] = down
    }
  }, 30)
}

function registerHotkey(quiet = false) {
  globalShortcut.unregisterAll()
  escapeClaimed = false
  hot = keys.parseHotkey(config.hotkey)
  let ok = false
  try {
    ok = globalShortcut.register(config.hotkey, onHotkey)
  } catch {}
  if (!ok && !quiet && !TEST && Notification.isSupported()) {
    const notice = new Notification({ title: "Dev'sword", body: `Another app already uses ${config.hotkey}. Click here to choose a different shortcut.` })
    notice.on("click", () => appWin?.open("settings"))
    notice.show()
  }
  return ok
}

// A new shortcut from Settings. Returns what is wrong with it, or "" when it works; then it is saved.
function changeHotkey(text) {
  if (!keys.parseHotkey(text).known) return "That key can't be part of a shortcut. Try another one."
  const before = config.hotkey
  const back = (problem) => {
    config.hotkey = before
    registerHotkey(true)
    return problem
  }
  config.hotkey = text
  if (!registerHotkey(true)) return back(`Another app already uses ${text}. Try another one.`)
  try {
    if (!TEST) saveConfig({ hotkey: text })
  } catch {
    return back("The shortcut could not be saved.")
  }
  showTrayStatus()
  tellInfo()
  return ""
}

// What the main window needs to know about the settings.
const info = () => ({ hotkey: config.hotkey, hasKey: Boolean(config.apiKey), tracking: tracking(), orbAlways: orbAlways() })
function tellInfo() {
  if (win && !win.isDestroyed()) win.webContents.send("info", info())
}

// ---------- starting with Windows ----------
// Windows keeps the list of programs to start at sign-in; when you turn it on in Settings, Devsword adds itself there
// (the entry shows up in Task Manager > Startup apps). It then starts quietly into the tray, with no window.
// The choice is kept in a small file and applied on every start, so the entry repairs itself if this
// folder is ever moved: start Devsword once from the new place.
const autoStartFile = () => path.join(app.getPath("userData"), "autostart.json")

function loginItem(extra = {}) {
  // Run from source there is no Devsword.exe: Windows has to start Electron and hand it this folder.
  // Electron puts the quotes around the folder itself.
  return { name: "Devsword", path: process.execPath, args: app.isPackaged ? [] : [ROOT], ...extra }
}

function wantsAutoStart() {
  try {
    return JSON.parse(fs.readFileSync(autoStartFile(), "utf8")).on !== false
  } catch {
    return false // never asked: off, until you turn it on in Settings
  }
}

function setStartWithWindows(on) {
  try {
    app.setLoginItemSettings(loginItem({ openAtLogin: on, enabled: on }))
    fs.mkdirSync(path.dirname(autoStartFile()), { recursive: true })
    fs.writeFileSync(autoStartFile(), JSON.stringify({ on }))
  } catch {}
}

function applyAutoStart() {
  if (TEST) return
  fs.rmSync(path.join(app.getPath("userData"), "autostart-asked"), { force: true }) // from the first version
  setStartWithWindows(wantsAutoStart())
}

// ---------- choices made in Settings ----------
// Kept in their own small file, apart from config.json (which holds the keys).
const prefsFile = () => path.join(app.getPath("userData"), "prefs.json")
// theme: system | light | dark. orb: always | talking. autoPaste null: whatever config.json says. keep: save prompts.
// place: see boundsFor. window: where Dev'sword's window was left.
let prefs = { theme: "system", orb: "talking", autoPaste: null, keep: true, place: { side: "center", y: null }, window: null }

function loadPrefs() {
  try {
    prefs = { ...prefs, ...JSON.parse(fs.readFileSync(prefsFile(), "utf8")) }
  } catch {}
  if (TEST && process.env.DEVSWORD_THEME) prefs.theme = process.env.DEVSWORD_THEME // the picture helper asks for one
  if (TEST) prefs.orb = "talking" // the helpers start the same way whatever you chose
  if (!["system", "light", "dark"].includes(prefs.theme)) prefs.theme = "system"
  if (!["always", "talking"].includes(prefs.orb)) prefs.orb = "talking"
}

function savePrefs() {
  if (TEST) return
  try {
    fs.mkdirSync(path.dirname(prefsFile()), { recursive: true })
    fs.writeFileSync(prefsFile(), JSON.stringify(prefs))
  } catch {}
}

// Light or dark. Electron tells the window through the usual prefers-color-scheme, and app.css has both sets
// of colours; "system" follows the Windows setting (Settings > Personalisation > Colours > app mode).
function setTheme(theme) {
  prefs.theme = theme
  nativeTheme.themeSource = theme
  savePrefs()
}

const autoPasteOn = () => (prefs.autoPaste ?? config.autoPaste) !== false

// The project changed: bring the tooltip, the card, the menu and the window up to date.
function tellWindow(status) {
  showTrayStatus(status)
  if (win && !win.isDestroyed()) win.webContents.send("focus:status", status)
  tellMenu()
  appWin?.tell()
  return status
}

// The menu, if it is open, redraws itself with the current state.
function tellMenu() {
  if (menuWin && !menuWin.isDestroyed() && menuWin.isVisible()) menuWin.webContents.send("menu:state", menuState())
}

// ---------- Devsword's own menu ----------
// It opens from the tray icon, or with a right-click on the orb, and is drawn by the app itself
// (src/renderer/menu.html), in the app's look, not by Windows. It works like any app's menu: choosing something
// closes it, and so do Escape and a click anywhere else. It has a window of its own, with room for the side menu.
const MENU = 256, SUB = 224, PAD = 24 // widths, and the room for the shadow: must match src/renderer/menu.css
const MENU_WIDTH = PAD + SUB - 4 + MENU + PAD
const MENU_HEIGHT = 420 // tall enough for the side menu with five remembered projects
let menuWin = null
let menuClosedAt = 0

function menuState() {
  const status = focus.get()
  return {
    hotkey: config.hotkey,
    focus: { on: Boolean(status.on), name: status.name, folder: status.folder, brief: status.brief, recents: (status.recents || []).slice(0, 5) },
  }
}

function createMenuWindow() {
  menuWin = new BrowserWindow({
    width: MENU_WIDTH,
    height: MENU_HEIGHT,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: "#00000000",
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: true,
    webPreferences: { preload: path.join(__dirname, "..", "menu-preload.js"), contextIsolation: true, sandbox: true, nodeIntegration: false },
  })
  menuWin.setAlwaysOnTop(true, "screen-saver")
  menuWin.setIgnoreMouseEvents(true, { forward: true }) // clicks pass through everywhere except the menus
  menuWin.loadFile(path.join(ROOT, "src", "renderer", "menu.html"))
  menuWin.on("blur", closeMenu) // a click anywhere else closes it, as with any menu
  menuWin.on("close", (event) => {
    if (!app.isQuitting) {
      event.preventDefault()
      closeMenu()
    }
  })
  menuWin.webContents.on("will-navigate", (event) => event.preventDefault())
  menuWin.webContents.setWindowOpenHandler(() => ({ action: "deny" }))
}

function closeMenu() {
  if (!menuWin || menuWin.isDestroyed() || !menuWin.isVisible()) return
  menuWin.hide()
  menuClosedAt = Date.now()
}

function trayAnchor() {
  const icon = tray.getBounds()
  if (icon && (icon.width || icon.height)) return icon
  const primary = screen.getPrimaryDisplay().workArea // Windows would not say where the icon is
  return { x: primary.x + primary.width - 60, y: primary.y + primary.height, width: 24, height: 24 }
}

// The resting orb as it is on the screen now.
function orbAnchor() {
  const now = win.getBounds()
  const x = now.x + cardLeftIn + discIn(placed.side) - DISC / 2
  const y = placed.top ? now.y + GLOW_BELOW : now.y + HEIGHT - GLOW_BELOW - DISC
  return { x: Math.round(x), y: Math.round(y), width: DISC, height: DISC }
}

// Where the menu goes: centred on what it opened from, above it (under it in the upper half of the screen), and
// never off the screen. The side menu goes to the left, or to the right when there is no room on the left ("flip").
function menuBounds(anchor = trayAnchor()) {
  const area = screen.getDisplayNearestPoint({ x: anchor.x, y: anchor.y }).workArea
  const below = anchor.y + anchor.height / 2 < area.y + area.height / 2
  const wanted = Math.round(anchor.x + anchor.width / 2 - MENU / 2)
  const menuLeft = Math.min(area.x + area.width - 8 - MENU, Math.max(area.x + 8, wanted))
  const flip = menuLeft - SUB < area.x + 8
  const x = flip ? menuLeft - PAD : menuLeft + MENU + PAD - MENU_WIDTH
  const y = below
    ? Math.max(area.y + 8, anchor.y + anchor.height + 8) - PAD
    : Math.min(area.y + area.height - 8, anchor.y - 8) + PAD - MENU_HEIGHT
  return { x, y, width: MENU_WIDTH, height: MENU_HEIGHT, below, flip }
}

function toggleMenu(anchor) {
  if (!menuWin || menuWin.isDestroyed()) return
  if (menuWin.isVisible()) return closeMenu()
  if (Date.now() - menuClosedAt < 250) return // this same click just closed it (the click took the keyboard away first)
  const b = menuBounds(anchor)
  menuWin.setBounds({ x: b.x, y: b.y, width: MENU_WIDTH, height: MENU_HEIGHT })
  // Let the page draw the current state first, then show the window, so it never shows last time's picture.
  let shown = false
  const show = () => {
    if (shown || menuWin.isDestroyed()) return
    shown = true
    ipcMain.removeListener("menu:ready", show)
    menuWin.show()
    menuWin.focus()
  }
  ipcMain.once("menu:ready", show)
  setTimeout(show, 200)
  menuWin.webContents.send("menu:show", { ...menuState(), below: b.below, flip: b.flip })
}

// One of the menu's lines was chosen.
function menuAct(name, arg) {
  closeMenu()
  if (name === "talk") {
    showWindow("talk")
    win.webContents.send("talk")
  } else if (name === "open") appWin.open()
  else if (name === "choose") appWin.open("add")
  else if (name === "focus") tellWindow(focus.set(Boolean(arg)))
  else if (name === "recent") tellWindow(focus.choose(String(arg)))
  else if (name === "settings") appWin.open("settings")
  else if (name === "quit" && !TEST) {
    app.isQuitting = true
    app.quit()
  }
}

// ---------- Dev'sword's own window ----------
// What it shows, and what it may change (see window.js). The two keys are never sent to it.
function appState() {
  const status = focus.get()
  return {
    version: require(path.join(ROOT, "package.json")).version,
    hotkey: config.hotkey,
    orb: prefs.orb,
    autoPaste: autoPasteOn(),
    keep: prefs.keep !== false,
    theme: prefs.theme,
    autoStart: wantsAutoStart(),
    hasKey: Boolean(config.apiKey),
    hasPass: Boolean(config.claudeToken),
    focus: { on: status.on, folder: status.folder, brief: status.brief, briefError: status.briefError },
    projects: projects(status),
    words: words.all(),
  }
}

// Your projects: the ones you focused on, and any other that has saved prompts. In the order of the alphabet, so they
// keep their place in the window.
function projects(status) {
  const all = new Map()
  for (const entry of prompts.all()) if (entry.project && !all.has(entry.project.path)) all.set(entry.project.path, { name: entry.project.name, path: entry.project.path })
  for (const one of status.recents) all.set(one.path, { name: one.name, path: one.path })
  return [...all.values()].sort((one, other) => one.name.localeCompare(other.name, undefined, { sensitivity: "base" }))
}

async function appAct(name, value) {
  if (name === "orb") setOrb(value)
  else if (name === "paste") {
    prefs.autoPaste = Boolean(value)
    savePrefs()
  } else if (name === "keep") {
    prefs.keep = Boolean(value)
    savePrefs()
  } else if (name === "theme") {
    if (["system", "light", "dark"].includes(value)) setTheme(value)
  } else if (name === "autostart") {
    if (!TEST) setStartWithWindows(Boolean(value)) // the helpers in tools/ must not change Windows' start-up list
  } else if (name === "hotkey:pause") {
    if (value) globalShortcut.unregisterAll()
    else registerHotkey(true)
  } else if (name === "hotkey") return { error: changeHotkey(String(value)) }
  else if (name === "key" || name === "pass") return { error: await changeSecret(name, String(value)) }
  // projects and Focus
  else if (name === "folders") return { folders: focus.list(value) }
  else if (name === "project") tellWindow(focus.choose(String(value)))
  else if (name === "focus") tellWindow(value?.on ? focus.choose(String(value.path)) : focus.set(false))
  // prompts
  else if (name === "copy") {
    if (!TEST) await Promise.resolve(clipboard.writeText(String(value))).catch(() => {})
  } else if (name === "prompt:remove") promptsChanged(prompts.remove(value))
  else if (name === "prompt:undo") promptsChanged(prompts.undo())
  else if (name === "prompts:clear") promptsChanged(prompts.clear())
  else if (name === "prompt:again") return { error: await writeAgain(String(value)) }
  // words
  else if (name === "word:add") return { word: words.add(value?.right, value?.heard)?.id }
  else if (name === "word:change") words.change(value?.id, value?.right, value?.heard)
  else if (name === "word:remove") words.remove(value)
  else if (name === "word:fix") fixWord(value || {})
  return {}
}

const promptsChanged = () => {
  appWin?.tellPrompts()
  appWin?.tell() // the projects on the left come from the prompts too
}

// Remember a prompt, or what you said when it could not be written.
function remember(entry) {
  if (prefs.keep === false) return
  const last = prompts.all()[0]
  if (last?.error && last.said === entry.said) prompts.change(last.id, { text: "", error: "", ...entry }) // tried again on the card
  else prompts.add(entry)
  promptsChanged()
}

// The project in focus, as it is kept with a prompt.
const focusedProject = () => {
  const status = focus.get()
  return status.on ? { name: status.name, path: status.folder } : null
}

// Write a saved prompt again from what you said: with the words you have added since, and with the project's names
// when that project is in focus now. Returns what went wrong, or "".
async function writeAgain(id) {
  const entry = prompts.get(id)
  if (!entry) return "This prompt is not there any more."
  if (!config.apiKey) return "No OpenRouter key yet. Add it in Settings."
  try {
    const brief = entry.project && entry.project.path === focusedProject()?.path ? await focus.brief() : null
    const text = await openrouter.rewrite({ apiKey: config.apiKey, model: config.rewriteModel, transcript: entry.said, brief, words: words.all() })
    prompts.change(id, { text, error: "" })
    promptsChanged()
    return ""
  } catch (error) {
    return describe(error)
  }
}

// You selected a misspelt name in a prompt and wrote it right: it goes into Words, and that prompt is put right too.
function fixWord({ id, from, to }) {
  const wrong = String(from || "").trim(), right = String(to || "").trim()
  if (!wrong || !right) return
  words.add(right, [wrong])
  const entry = prompts.get(id)
  if (!entry) return
  const field = entry.text ? "text" : "said"
  const anywhere = new RegExp(`(?<![\\p{L}\\p{N}])${wrong.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "giu")
  prompts.change(id, { [field]: entry[field].replace(anywhere, () => right) })
  promptsChanged()
}

// A new OpenRouter key or Claude pass. Returns what is wrong with it, or "" when it is saved.
async function changeSecret(name, text) {
  const secret = text.replace(/\s+/g, "") // copied from a terminal it can be broken over two lines
  if (name === "key") {
    if (!/^sk-or-[\w-]{20,}$/.test(secret)) return "That is not an OpenRouter key. It starts with sk-or-."
    if (TEST) return ""
    if ((await openrouter.checkKey(secret)) === "refused") return "OpenRouter does not accept this key. Copy it again, all of it."
  } else {
    if (!/^sk-ant-[\w-]{20,}$/.test(secret)) return "That is not a Claude pass. It starts with sk-ant-."
    if (TEST) return ""
  }
  try {
    saveConfig(name === "key" ? { apiKey: secret } : { claudeToken: secret })
  } catch {
    return "It could not be saved: the app's settings file cannot be read."
  }
  config = loadConfig()
  tellInfo()
  if (name === "pass") focus.start() // a project that could not be read before is tried again
  return ""
}

// Reading a project takes around 20 seconds: the tray's tooltip says so while it lasts. A status can arrive
// before the tray exists; createTray() then asks for the current one itself.
function showTrayStatus(status = focus?.get()) {
  if (tray && !tray.isDestroyed()) {
    const reading = status?.on && status.brief === "loading"
    tray.setToolTip(reading ? `Dev'sword: reading ${status.name}…` : `Dev'sword: hold ${config.hotkey} and talk`)
  }
  return status
}

function createTray() {
  tray = new Tray(nativeImage.createFromPath(path.join(ROOT, "assets", "tray.png")))
  showTrayStatus()
  // A click on the tray icon, with either mouse button, opens Devsword's own menu (see toggleMenu); the
  // window is one of the menu's choices. No Windows menu is attached.
  tray.on("click", () => toggleMenu())
  tray.on("right-click", () => toggleMenu())
}

function wireIpc() {
  const fromWindow = (event) => win && event.sender === win.webContents

  ipcMain.handle("info", info)

  ipcMain.handle("transcribe", async (event, audio) => {
    if (!fromWindow(event)) return { error: "Not allowed." }
    config = loadConfig() // pick up a key added while the app is running
    if (!config.apiKey) return { error: "No OpenRouter key yet. Add it in Settings." }
    job?.abort()
    job = new AbortController()
    try {
      const text = await openrouter.transcribe({ apiKey: config.apiKey, model: config.sttModel, audio: Buffer.from(audio), words: words.all(), signal: job.signal })
      return { text }
    } catch (error) {
      return { error: describe(error), cancelled: error.name === "AbortError" }
    }
  })

  ipcMain.handle("rewrite", async (event, transcript) => {
    if (!fromWindow(event)) return { error: "Not allowed." }
    if (!config.apiKey) return { error: "No OpenRouter key yet. Add it in Settings." }
    job?.abort()
    const mine = (job = new AbortController())
    const said = String(transcript).slice(0, 12000)
    const project = focusedProject()
    try {
      const brief = await focus.brief()
      if (mine.signal.aborted) return { error: "Cancelled.", cancelled: true }
      const text = await openrouter.rewrite({
        apiKey: config.apiKey,
        model: config.rewriteModel,
        transcript: said,
        brief,
        words: words.all(),
        signal: mine.signal,
        onText: (piece) => win.webContents.send("rewrite:chunk", piece),
      })
      remember({ said, text, project })
      let pasted = false
      if (!TEST) {
        // The helpers in tools/ leave your clipboard and your apps alone; only the real app does this.
        // The clipboard answers later in this Electron: wait, then look whether the prompt is really on it.
        let onClipboard = false
        try {
          await clipboard.writeText(text)
          await new Promise((r) => setTimeout(r, 60)) // the clipboard needs a moment (Handy waits the same)
          onClipboard = (await clipboard.readText()) === text
        } catch {}
        // Like the Whisper-style apps: the text is on the clipboard, now press paste for whichever app has
        // the typing cursor. Not when Devsword's own window is the active one, and never unless the prompt
        // is what the clipboard holds (pasting would otherwise drop something old into your app). The
        // prompt stays on the clipboard afterwards, so Ctrl+V still works if it landed in the wrong place.
        if (onClipboard && autoPasteOn() && tracking() && !win.isFocused() && !mine.signal.aborted) {
          pasted = (await keys.paste({ own: win.getNativeWindowHandle().readBigUInt64LE(0) })).startsWith("pasted")
        }
      }
      return { text, usedBrief: Boolean(brief), pasted }
    } catch (error) {
      if (error.name !== "AbortError") remember({ said, project, error: describe(error) }) // your words are not lost
      return { error: describe(error), cancelled: error.name === "AbortError" }
    }
  })

  ipcMain.on("cancel", () => job?.abort())
  ipcMain.on("copy", (event, text) => fromWindow(event) && !TEST && Promise.resolve(clipboard.writeText(String(text))).catch(() => {}))
  ipcMain.on("hide", (event) => fromWindow(event) && hideWindow())
  ipcMain.on("rested", (event) => fromWindow(event) && rested())
  ipcMain.on("orb:menu", (event) => fromWindow(event) && toggleMenu(orbAnchor()))
  ipcMain.on("busy", (event, yes) => {
    if (!fromWindow(event)) return
    if (yes) closeMenu() // a click on the orb does not take the keyboard, so it does not close the menu by itself
    claimEscape(Boolean(yes))
  })
  ipcMain.on("linger", (event, yes) => fromWindow(event) && watchNudges(Boolean(yes)))
  // Dragging: the page reports how far the mouse has moved since it took hold; the window follows.
  ipcMain.on("drag:start", (event) => {
    if (!fromWindow(event)) return
    clearInterval(gliding)
    dragFrom = win.getBounds()
  })
  ipcMain.on("drag:move", (event, dx, dy) => {
    if (!fromWindow(event) || !dragFrom) return
    win.setBounds({ x: Math.round(dragFrom.x + (Number(dx) || 0)), y: Math.round(dragFrom.y + (Number(dy) || 0)), width: WIDTH, height: HEIGHT })
  })
  ipcMain.on("drag:end", (event, how) => {
    if (!fromWindow(event) || !dragFrom) return
    dragFrom = null
    settle(how && typeof how === "object" ? how : {})
  })
  ipcMain.on("interactive", (event, yes) => fromWindow(event) && win.setIgnoreMouseEvents(!yes, { forward: true }))

  // Devsword's own menu.
  const fromMenu = (event) => menuWin && event.sender === menuWin.webContents
  ipcMain.on("menu:act", (event, name, arg) => fromMenu(event) && menuAct(String(name), arg))
  ipcMain.on("menu:interactive", (event, yes) => fromMenu(event) && menuWin.setIgnoreMouseEvents(!yes, { forward: true }))
  ipcMain.on("menu:close", (event) => fromMenu(event) && closeMenu())

  ipcMain.handle("focus:get", () => focus.get())
  // These two can end a reading without a status being sent (Focus turned off, or a project chosen that
  // was read before), so the tray's tooltip is brought up to date from their answer.
  ipcMain.handle("focus:set", (_event, on) => showTrayStatus(focus.set(Boolean(on))))
  ipcMain.handle("folders:list", (_event, dir) => focus.list(dir))
  ipcMain.handle("folders:choose", (_event, dir) => showTrayStatus(focus.choose(dir)))
}

function describe(error) {
  if (error.name === "AbortError") return "Cancelled."
  if (error.cause?.code === "ENOTFOUND" || error.cause?.code === "ECONNREFUSED" || error.message === "fetch failed") return "No internet connection, or OpenRouter cannot be reached."
  return error.message
}

app.whenReady().then(() => {
  // The window may use the microphone and nothing else.
  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback, details) => {
    callback(permission === "media" && !(details.mediaTypes || []).includes("video"))
  })
  session.defaultSession.setPermissionCheckHandler((_wc, permission) => permission === "media")

  loadPrefs()
  nativeTheme.themeSource = prefs.theme // before the window exists, so it never shows in the wrong colours first

  focus = createFocus({
    stateFile: path.join(app.getPath("userData"), "focus.json"),
    projectsRoot: config.projectsRoot,
    claudePath: config.claudePath,
    getToken: () => loadConfig().claudeToken || "", // read fresh each time, so a pass added later works without a restart
    onStatus: (status) => tellWindow(status),
  })
  prompts = createPrompts(path.join(app.getPath("userData"), "prompts.json"))
  words = createWords(path.join(app.getPath("userData"), "words.json"), FIRST_WORDS)
  appWin = createAppWindow({
    root: ROOT,
    state: appState,
    prompts: () => prompts.all(),
    act: appAct,
    bounds: () => prefs.window,
    onBounds: (bounds) => {
      prefs.window = bounds
      savePrefs()
    },
  })
  createWindow()
  createMenuWindow()
  applyAutoStart()
  createTray()
  wireIpc()
  registerHotkey()
  focus.start()
  setTimeout(() => findTerms("ready"), 3000) // loads the library now: on a busy computer that takes seconds, and the first dictation would hang
  // A screen was plugged in, unplugged or changed size: put a resting orb back where it belongs on it.
  let moved = 0
  for (const change of ["display-added", "display-removed", "display-metrics-changed"]) {
    screen.on(change, () => {
      clearTimeout(moved)
      moved = setTimeout(() => orbAlways() && win.isVisible() && !dragFrom && placeWindow(), 400)
    })
  }
  // The Desktop shortcut starts it with --show: a double-click opens Dev'sword's window. (Already running, it ends up
  // in "second-instance" below.) Starting with Windows stays quiet. Without a key nothing works yet: the window opens
  // on Settings, where it goes.
  if (!config.apiKey) appWin.open("settings")
  else if (process.argv.includes("--show")) appWin.open()
  if (TEST) global.__devswordMenu = { window: () => menuWin, state: menuState, bounds: menuBounds, open: toggleMenu, act: menuAct } // these three are for the helpers in tools/
  if (TEST) global.__devswordApp = { open: (page) => appWin.open(page), window: () => appWin.window(), state: appState, prompts, words, remember }
  if (TEST) global.__devswordPlace = { boundsFor, placeWindow, get: () => ({ place: prefs.place, placed }), reset: () => (prefs.place = { side: "center", y: null }), setOrb }
})

app.on("second-instance", () => appWin?.open())
app.on("window-all-closed", () => {}) // keep running in the tray
app.on("will-quit", () => globalShortcut.unregisterAll())
