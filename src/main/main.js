// Devsword main process: the tray icon, the global hotkey, the floating window, and every call that
// needs the API key or the file system.
const { app, BrowserWindow, Tray, globalShortcut, ipcMain, clipboard, screen, session, shell, nativeImage, nativeTheme } = require("electron")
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
const { keepPage } = require("./alive")
const { createUpdater } = require("./update")

const ROOT = path.join(__dirname, "..", "..")
const VERSION = require(path.join(ROOT, "package.json")).version
const APP_ID = "medevenci.devsword" // who this is to Windows: without it the taskbar says "Electron", with Electron's icon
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
const LONGEST = 12000 // letters of what you say or write for one prompt

let config = loadConfig()
let win = null
let tray = null
let focus = null
let appWin = null // Dev'sword's own window: your prompts, your words, Settings (see window.js)
let prompts = null, words = null // what is remembered on this computer (see store.js)
let updater = null // looks for a newer version (see update.js)
let unsaved = null // your last prompt when saving is off: only kept here, for the orb's menu, until the next one
let draft = "" // what you were writing in the window: still there when you close it and open it again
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
app.setAppUserModelId(APP_ID)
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
// back: the app that gets the keyboard when the window has it and may not any more.
function setKeyboard(on, back = 0n) {
  if (win.isFocusable() === on) return
  const had = win.isFocused()
  const front = had ? back : keys.available ? keys.foreground().handle : 0n
  // First let go of it. Once it may not have the keyboard, Electron no longer tells the page that it has lost it, and a card
  // that believes you are in it never leaves by itself.
  if (!on && had && !keys.toFront(back)) win.blur()
  win.setFocusable(on)
  win.setSkipTaskbar(true) // allowing the keyboard would also put the window in the taskbar
  // With either change Electron brings the next window on the screen in front, whatever that is (a small video window, or
  // the taskbar), even when this one did not have the keyboard. So say which one it is, and change it only when needed.
  if (!on) keys.toFront(front)
}
const ownHandle = () => win.getNativeWindowHandle().readBigUInt64LE(0)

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
  setKeyboard(false, menuFrom)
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
    focusable: false, // from the start: see setKeyboard for what changing it does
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
  win.on("blur", () => win.webContents.send("blur"))
  win.on("close", (event) => {
    if (!app.isQuitting) {
      event.preventDefault()
      if (orbAlways()) win.webContents.send("rest")
      else hideWindow()
    }
  })
  win.webContents.on("did-finish-load", () => orbAlways() && showResting())
  keepPage(win, path.join(ROOT, "src", "renderer", "index.html"), () => {
    dragFrom = null
    hideWindow()
    win.setIgnoreMouseEvents(true, { forward: true }) // the new page starts out letting clicks through
  })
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
    if (on) globalShortcut.register("Escape", onEscape)
    else globalShortcut.unregister("Escape")
  } catch {}
  if (on) escapeTimer = setTimeout(() => claimEscape(false), 5 * 60000) // never keep Escape by accident
}

// With the orb's menu open, Escape only closes that.
function onEscape() {
  if (menuWin?.isVisible()) closeMenu()
  else if (win && !win.isDestroyed()) win.webContents.send("cancel:key")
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
  // Told by the tray icon, not with Electron's Notification: that one writes an "Electron" entry with this app's id in the
  // Start menu, and the taskbar then takes its name and icon from there.
  if (!ok && !quiet && !TEST) {
    tray.displayBalloon({ title: "Dev'sword", content: `Another app already uses ${config.hotkey}. Click here to choose a different shortcut.`, icon: nativeImage.createFromPath(path.join(ROOT, "assets", "icon.ico")), iconType: "custom" })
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
  if (prefs.draft) { // what you were writing when it closed for an update
    draft = String(prefs.draft)
    delete prefs.draft
    savePrefs()
  }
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
// Two menus share one window, drawn by the app itself (src/renderer/menu.html), in the app's look, not by Windows.
// "tray": from the tray icon, about the app. The orb's own, with a right-click on it, is about what you are doing
// there: "rest", "talk" or "think", as the page says with "orb:kind". Both work like any app's menu: choosing something
// closes it, and so do Escape and a click anywhere else. The window has room for the tray menu's side menu.
const MENU = 256, SUB = 224, PAD = 24 // widths, and the room for the shadow: must match src/renderer/menu.css
const MENU_WIDTH = PAD + SUB - 4 + MENU + PAD
const MENU_HEIGHT = 460 // tall enough for the orb's menu with four projects
let menuWin = null
let menuClosedAt = 0
let menuKind = "tray" // which menu it shows
let orbKind = "rest" // which one the orb would open now
let menuFrom = 0n // the app you were in when the menu opened: it gets the keyboard back, and is where "Paste it again" goes

function menuState() {
  const status = focus.get()
  const last = lastPrompt()
  return {
    kind: menuKind,
    hotkey: config.hotkey,
    last: last && { quote: (last.text || last.said).slice(0, 120), written: Boolean(last.text) },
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
  keepPage(menuWin, path.join(ROOT, "src", "renderer", "menu.html"), () => {
    closeMenu()
    menuWin.setIgnoreMouseEvents(true, { forward: true })
  })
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

// back: give the keyboard back to the app you were in. (Not when that is where you just clicked: it has it then.)
function closeMenu({ back = true } = {}) {
  const open = () => menuWin && !menuWin.isDestroyed() && menuWin.isVisible()
  if (!open()) return
  if (back && menuFrom && menuWin.isFocused()) keys.toFront(menuFrom) // while Devsword still has the keyboard, or Windows refuses
  if (!open()) return // losing the keyboard has closed it
  menuWin.hide()
  menuClosedAt = Date.now()
  if (menuKind !== "tray") tellOrb("menu", false)
}

const tellOrb = (channel, value) => win && !win.isDestroyed() && win.webContents.send(channel, value)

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
// height: the menu's own, once it is drawn. On a low screen it may have to cover a bit of the orb.
// at: where the middle of what it opened from is, in px from the menu's left edge.
function menuBounds(anchor = trayAnchor(), height = 0) {
  const area = screen.getDisplayNearestPoint({ x: anchor.x, y: anchor.y }).workArea
  const below = anchor.y + anchor.height / 2 < area.y + area.height / 2
  const wanted = Math.round(anchor.x + anchor.width / 2 - MENU / 2)
  const menuLeft = Math.min(area.x + area.width - 8 - MENU, Math.max(area.x + 8, wanted))
  const flip = menuLeft - SUB < area.x + 8
  const x = flip ? menuLeft - PAD : menuLeft + MENU + PAD - MENU_WIDTH
  const lowest = area.y + area.height - 8
  const y = below
    ? Math.max(area.y + 8, Math.min(lowest - height, anchor.y + anchor.height + 8)) - PAD
    : Math.min(lowest, Math.max(area.y + 8 + height, anchor.y - 8)) + PAD - MENU_HEIGHT
  return { x, y, width: MENU_WIDTH, height: MENU_HEIGHT, below, flip, at: Math.round(anchor.x + anchor.width / 2) - menuLeft }
}

function toggleMenu(anchor, kind = "tray") {
  if (!menuWin || menuWin.isDestroyed()) return
  if (menuWin.isVisible()) return closeMenu()
  if (Date.now() - menuClosedAt < 250) { // this same click just closed it (the click took the keyboard away first)
    if (kind === "tray") keys.toFront(menuFrom) // to the taskbar, where you have nothing to type
    return
  }
  menuKind = kind
  // The orb never takes the keyboard, so your app is still in front. The taskbar does.
  menuFrom = !keys.available ? 0n : kind === "tray" ? keys.lastApp() : keys.foreground().handle
  const b = menuBounds(anchor)
  // Let the page draw the current state first, then show the window, so it never shows last time's picture.
  let shown = false
  const show = (_event, height) => {
    if (shown || menuWin.isDestroyed()) return
    shown = true
    ipcMain.removeListener("menu:ready", show)
    if (kind !== "tray" && kind !== orbKind) return // the orb has moved on meanwhile
    const { x, y } = menuBounds(anchor, Number(height) || 0)
    menuWin.setBounds({ x, y, width: MENU_WIDTH, height: MENU_HEIGHT })
    menuWin.show()
    menuWin.focus()
    if (kind !== "tray") tellOrb("menu", true)
  }
  ipcMain.once("menu:ready", show)
  setTimeout(show, 200)
  menuWin.webContents.send("menu:show", { ...menuState(), below: b.below, flip: b.flip, at: b.at })
}

// One of the menu's lines was chosen.
function menuAct(name, arg) {
  if (menuKind !== "tray" && orbAct(name, arg)) return
  closeMenu({ back: !["open", "choose", "settings"].includes(name) }) // these open Dev'sword's window, which takes the keyboard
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

// One of the lines of the orb's own menu. What happens to the orb itself is done by its page ("do").
// Returns whether it was one of them; "open" is the same in both menus.
function orbAct(name, arg) {
  const doIt = (what, extra) => tellOrb("do", { what, ...extra })
  if (name === "switch" && (!arg || focus.get().folder)) {
    tellWindow(focus.set(Boolean(arg))) // the menu stays open: you see the switch slide
    return true
  }
  if (name === "pick" || name === "switch") {
    // The folder list opens out of the orb. It needs only the mouse, so your app keeps the keyboard; a click elsewhere or
    // Escape is noticed as with a finished prompt (watchNudges). Without that, it has to be an ordinary window.
    closeMenu()
    if (!keys.available) {
      setKeyboard(true)
      win.show()
      win.focus()
    }
    doIt("pick")
    return true
  }
  if (!["project", "paste", "again", "hide", "restart", "cancel"].includes(name)) return false
  closeMenu()
  if (name === "project") {
    tellWindow(focus.choose(String(arg)))
    doIt("focused")
  } else if (name === "paste") pasteAgain()
  else if (name === "again") lastPrompt() && doIt("again", { said: lastPrompt().said })
  else doIt(name)
  return true
}

// Your last prompt: the newest saved one, or the one that is only kept here because saving is off.
const lastPrompt = () => unsaved || prompts.all()[0] || null

async function pasteAgain() {
  const text = lastPrompt()?.text
  if (text) tellOrb("do", { what: "pasted", ok: await deliver(text, { to: menuFrom }) })
}

// Put a prompt on the clipboard and press paste for whichever app has the typing cursor, like the Whisper-style apps.
// to: only into this window (the one you were in before the menu); without it, the one in front.
// may: asked at the last moment whether to paste at all. Returns whether it was pasted.
async function deliver(text, { to = null, may = () => true } = {}) {
  closeMenu() // or it would be pasted into the menu
  if (TEST) return Boolean(may() && global.__devswordPaste?.(text, to)) // the helpers in tools/ leave your clipboard and your apps alone
  // The clipboard answers later in this Electron: wait, then look whether the prompt is really on it.
  let onClipboard = false
  try {
    await clipboard.writeText(text)
    await new Promise((r) => setTimeout(r, 60)) // the clipboard needs a moment (Handy waits the same)
    onClipboard = (await clipboard.readText()) === text
  } catch {}
  // Never unless the prompt is what the clipboard holds (pasting would otherwise drop something old into your app). The
  // prompt stays on the clipboard afterwards, so Ctrl+V still works if it landed in the wrong place.
  if (!onClipboard || !may()) return false
  for (let i = 0; to && i < 15 && keys.foreground().handle !== to; i++) await new Promise((r) => setTimeout(r, 20)) // it is still coming back in front
  return (await keys.paste({ own: ownHandle(), only: to })).startsWith("pasted")
}

// ---------- Dev'sword's own window ----------
// What it shows, and what it may change (see window.js). The two keys are never sent to it.
function appState() {
  const status = focus.get()
  return {
    version: VERSION,
    update: updater.get(),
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
    draft,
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
  else if (name === "prompt:write") return writeTyped(value || {})
  else if (name === "draft") draft = String(value)
  else if (name === "closed") prompts.forget()
  else if (name === "copy") await copy(String(value))
  else if (name === "prompt:remove") promptsChanged(prompts.remove(value))
  else if (name === "prompt:undo") promptsChanged(prompts.undo())
  else if (name === "prompts:clear") {
    unsaved = null
    promptsChanged(prompts.clear())
  }
  else if (name === "prompt:again") return { error: await writeAgain(String(value)) }
  // words
  else if (name === "word:add") return { word: words.add(value?.right, value?.heard)?.id }
  else if (name === "word:change") words.change(value?.id, value?.right, value?.heard)
  else if (name === "word:remove") words.remove(value)
  else if (name === "word:fix") fixWord(value || {})
  // a newer version
  else if (name === "update:look") await updater.look(true)
  else if (name === "update") await updater.update()
  else if (name === "update:told") updater.told()
  else if (name === "update:page" && !TEST) shell.openExternal(updater.page())
  return {}
}

const promptsChanged = () => {
  appWin?.tellPrompts()
  appWin?.tell() // the projects on the left come from the prompts too
}

// The helpers in tools/ leave your clipboard alone.
const copy = (text) => (TEST ? null : Promise.resolve(clipboard.writeText(text)).catch(() => {}))

// Remember a prompt, or what you said when it could not be written. With saving off, one you typed is still shown.
function remember(entry) {
  const loose = prefs.keep === false
  unsaved = loose ? { text: "", ...entry } : null
  if (loose && !entry.typed) return null
  const last = prompts.all()[0]
  const kept = last?.error && last.said === entry.said
    ? prompts.change(last.id, { text: "", error: "", ...entry }) // tried again on the card
    : prompts.add({ ...entry, loose })
  promptsChanged()
  return kept
}

// The project in focus, as it is kept with a prompt.
const focusedProject = () => {
  const status = focus.get()
  return status.on ? { name: status.name, path: status.folder } : null
}

// The prompt for what you said or wrote, with the project's names when that project is in focus now.
async function rewritten(said, project) {
  const brief = project && project.path === focusedProject()?.path ? await focus.brief() : null
  return openrouter.rewrite({ apiKey: config.apiKey, model: config.rewriteModel, transcript: said, brief, words: words.all() })
}

// You wrote it in the window instead of saying it. The prompt is copied but not pasted: the window itself is in front.
// page: the project whose page you are on. On "All prompts" it is the project in focus, as when you talk.
// Returns { id } of the prompt, or { error }; then what you wrote is still in the box.
async function writeTyped({ text, page }) {
  const said = String(text || "").trim()
  if (!said) return {}
  draft = said
  if (said.length > LONGEST) return { error: `That is too long for one prompt: ${said.length.toLocaleString("en")} letters. The most is ${LONGEST.toLocaleString("en")}.` }
  if (!config.apiKey) return { error: "No OpenRouter key yet. Add it in Settings." }
  const project = projects(focus.get()).find((one) => one.path === page) || focusedProject()
  try {
    const prompt = await rewritten(said, project)
    draft = ""
    await copy(prompt)
    return { id: remember({ said, text: prompt, project, typed: true }).id }
  } catch (error) {
    return { error: describe(error) }
  }
}

// Write a saved prompt again from what you said: also with the words you have added since. Returns what went wrong, or "".
async function writeAgain(id) {
  const entry = prompts.get(id)
  if (!entry) return "This prompt is not there any more."
  if (!config.apiKey) return "No OpenRouter key yet. Add it in Settings."
  try {
    const text = await rewritten(entry.said, entry.project)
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
  tray.on("balloon-click", () => appWin?.open("settings")) // its only message: the shortcut is taken (see registerHotkey)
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

  // again: "Write it again" in the orb's menu. Your last prompt is written anew from what you said then, for the project in
  // focus now. It takes the old one's place, and is copied but not pasted: the old one is in your app already.
  ipcMain.handle("rewrite", async (event, transcript, again) => {
    if (!fromWindow(event)) return { error: "Not allowed." }
    if (!config.apiKey) return { error: "No OpenRouter key yet. Add it in Settings." }
    job?.abort()
    const mine = (job = new AbortController())
    const said = String(transcript).slice(0, LONGEST)
    const project = focusedProject()
    const old = again ? lastPrompt() : null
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
      if (!old) remember({ said, text, project })
      else {
        if (old === unsaved) Object.assign(old, { text, project })
        else prompts.change(old.id, { text, project, error: "" })
        promptsChanged()
      }
      // Not when one of Devsword's own windows is the active one.
      const may = () => !old && autoPasteOn() && tracking() && !win.isFocused() && !appWin.window()?.isFocused() && !mine.signal.aborted
      return { text, usedBrief: Boolean(brief), pasted: await deliver(text, { may }) }
    } catch (error) {
      if (error.name !== "AbortError" && !old) remember({ said, project, error: describe(error) }) // your words are not lost
      return { error: describe(error), cancelled: error.name === "AbortError" }
    }
  })

  ipcMain.on("cancel", () => job?.abort())
  ipcMain.on("copy", (event, text) => fromWindow(event) && copy(String(text)))
  ipcMain.on("hide", (event) => fromWindow(event) && hideWindow())
  ipcMain.on("rested", (event) => fromWindow(event) && rested())
  ipcMain.on("orb:menu", (event) => fromWindow(event) && toggleMenu(orbAnchor(), orbKind))
  ipcMain.on("orb:kind", (event, kind) => {
    if (!fromWindow(event) || !["rest", "talk", "think"].includes(kind) || kind === orbKind) return
    orbKind = kind
    if (menuKind !== "tray") closeMenu() // its lines are about what the orb was doing before
  })
  ipcMain.on("busy", (event, yes) => {
    if (!fromWindow(event)) return
    if (yes) closeMenu() // a click on the orb does not take the keyboard, so it does not close the menu by itself
    claimEscape(Boolean(yes))
  })
  ipcMain.on("linger", (event, yes) => fromWindow(event) && watchNudges(Boolean(yes)))
  // Dragging: the page reports how far the mouse has moved since it took hold; the window follows.
  ipcMain.on("drag:start", (event) => {
    if (!fromWindow(event)) return
    closeMenu()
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
  updater = createUpdater({
    root: ROOT,
    version: VERSION,
    changed: () => appWin?.tell(),
    quit: () => {
      prefs.draft = draft
      savePrefs()
      app.isQuitting = true
      app.quit()
    },
  })
  appWin = createAppWindow({
    root: ROOT,
    appId: APP_ID,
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
  else if (process.argv.includes("--show")) appWin.open(process.argv.includes("--not-updated") ? "settings" : "") // (there it says why)
  if (!TEST) updater.start() // the helpers in tools/ send nothing
  if (TEST) global.__devswordMenu = { window: () => menuWin, state: menuState, bounds: menuBounds, open: toggleMenu, close: closeMenu, escape: onEscape, act: menuAct } // these three are for the helpers in tools/
  if (TEST) global.__devswordApp = { open: (page) => appWin.open(page), window: () => appWin.window(), state: appState, act: appAct, prompts, words, remember, updater }
  if (TEST) global.__devswordPlace = { boundsFor, placeWindow, get: () => ({ place: prefs.place, placed }), reset: () => (prefs.place = { side: "center", y: null }), setOrb }
})

app.on("second-instance", () => appWin?.open())
app.on("window-all-closed", () => {}) // keep running in the tray
app.on("will-quit", () => globalShortcut.unregisterAll())
