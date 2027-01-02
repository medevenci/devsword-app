// Things Electron cannot do by itself on Windows, done by asking Windows directly (user32.dll):
//   1. know whether the shortcut's keys are still held down, so "let go" can end the recording even
//      though Devsword's window never takes the keyboard away from the app you are typing in;
//   2. press Ctrl+V for you, so the finished prompt lands where your typing cursor is, and bring the app you were in
//      back in front when one of Devsword's menus has had the keyboard.
// This is how the Whisper-style apps do it: the text goes on the clipboard and one paste keystroke is
// sent to whichever window is in front (Wispr Flow's help pages; Handy's clipboard.rs; OpenWhispr's
// windows-fast-paste.c, from which the terminal list and the "let go of held modifiers first" rule come).
// Nothing here listens to your typing: it only asks, while you are dictating or a finished result is still
// on screen, "is this key down?".
let user32 = null
let GetAsyncKeyState, keybd_event, MapVirtualKeyW, GetForegroundWindow, SetForegroundWindow, GetClassNameA
let GetTopWindow, GetWindow, IsWindowVisible, IsIconic, GetWindowLongPtrW, DwmGetWindowAttribute
try {
  const koffi = require("koffi")
  user32 = koffi.load("user32.dll")
  GetAsyncKeyState = user32.func("short __stdcall GetAsyncKeyState(int vKey)")
  keybd_event = user32.func("void __stdcall keybd_event(uint8_t bVk, uint8_t bScan, uint32_t dwFlags, uintptr_t dwExtraInfo)")
  MapVirtualKeyW = user32.func("unsigned int __stdcall MapVirtualKeyW(unsigned int uCode, unsigned int uMapType)")
  GetForegroundWindow = user32.func("uintptr_t __stdcall GetForegroundWindow()")
  SetForegroundWindow = user32.func("int __stdcall SetForegroundWindow(uintptr_t hWnd)")
  GetClassNameA = user32.func("int __stdcall GetClassNameA(uintptr_t hWnd, _Out_ uint8_t *lpClassName, int nMaxCount)")
  GetTopWindow = user32.func("uintptr_t __stdcall GetTopWindow(uintptr_t hWnd)")
  GetWindow = user32.func("uintptr_t __stdcall GetWindow(uintptr_t hWnd, unsigned int uCmd)")
  IsWindowVisible = user32.func("int __stdcall IsWindowVisible(uintptr_t hWnd)")
  IsIconic = user32.func("int __stdcall IsIconic(uintptr_t hWnd)")
  GetWindowLongPtrW = user32.func("intptr_t __stdcall GetWindowLongPtrW(uintptr_t hWnd, int nIndex)")
  DwmGetWindowAttribute = koffi.load("dwmapi.dll").func("int __stdcall DwmGetWindowAttribute(uintptr_t hwnd, uint32_t dwAttribute, _Out_ uint32_t *pvAttribute, uint32_t cbAttribute)")
} catch {
  user32 = null
}

const VK = { ctrl: 0x11, shift: 0x10, alt: 0x12, win: 0x5b, winRight: 0x5c, v: 0x56 }
const MODIFIERS = { ctrl: VK.ctrl, control: VK.ctrl, cmdorctrl: VK.ctrl, commandorcontrol: VK.ctrl, shift: VK.shift, alt: VK.alt, option: VK.alt, super: VK.win, meta: VK.win, win: VK.win }
const NAMED = { space: 0x20, enter: 0x0d, return: 0x0d, tab: 0x09, backspace: 0x08, insert: 0x2d, delete: 0x2e, home: 0x24, end: 0x23, pageup: 0x21, pagedown: 0x22, up: 0x26, down: 0x28, left: 0x25, right: 0x27, "`": 0xc0 }
const SIDED = [0xa2, 0xa3, 0xa0, 0xa1, 0xa4, 0xa5, VK.win, VK.winRight] // left and right Ctrl, Shift, Alt, Win
// Terminals paste with Ctrl+Shift+V. Window class names, from OpenWhispr's list.
const TERMINALS = new Set(["ConsoleWindowClass", "CASCADIA_HOSTING_WINDOW_CLASS", "mintty", "VirtualConsoleClass", "PuTTY", "Alacritty", "org.wezfurlong.wezterm", "Hyper", "TMobaXterm", "kitty"])

const KEYUP = 2
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const isDown = (vk) => (GetAsyncKeyState(vk) & 0x8000) !== 0
const press = (vk, flags = 0) => keybd_event(vk, MapVirtualKeyW(vk, 0), flags, 0)

// "Ctrl+Shift+Space" -> the Windows key codes to watch, and the pieces needed to build related shortcuts.
function parseHotkey(text) {
  const parts = String(text).split("+").map((p) => p.trim()).filter(Boolean)
  const mods = []
  const vks = []
  let key = null
  for (const part of parts) {
    const low = part.toLowerCase()
    if (MODIFIERS[low]) {
      mods.push(part)
      vks.push(MODIFIERS[low])
    } else key = part
  }
  let keyVk = null
  if (key) {
    const low = key.toLowerCase()
    if (NAMED[low]) keyVk = NAMED[low]
    else if (/^[a-z0-9]$/.test(low)) keyVk = low.toUpperCase().charCodeAt(0)
    else if (/^f([1-9]|1[0-9]|2[0-4])$/.test(low)) keyVk = 0x6f + Number(low.slice(1))
  }
  if (keyVk) vks.push(keyVk)
  return { mods, key, vks, known: Boolean(key && keyVk) }
}

// Every way of holding the shortcut's main key with only some of its modifiers ("Space", "Ctrl+Space", ...).
// While you dictate these are claimed too, so letting go of Ctrl a moment before Space does not type spaces
// into the app underneath.
function partialShortcuts({ mods, key }) {
  if (!key) return []
  const out = []
  for (let mask = 0; mask < (1 << mods.length) - 1; mask++) {
    const some = mods.filter((_, i) => mask & (1 << i))
    out.push([...some, key].join("+"))
  }
  return out
}

function foreground() {
  const handle = GetForegroundWindow()
  if (!handle) return { handle: 0n, className: "" }
  const buffer = Buffer.alloc(256)
  const length = GetClassNameA(handle, buffer, 256)
  return { handle: BigInt(handle), className: buffer.toString("latin1", 0, Math.max(0, length)) }
}

// The app you were in before you went to the taskbar. A click there puts the taskbar itself in front, so ask for the
// window under it: Windows keeps them in the order you used them. Left out is what you cannot be typing in: hidden and
// minimised windows, those of Windows itself, and the ones that always float on top (the taskbar, the orb, a small video).
const TOPMOST = 0x8, TOOL = 0x80, NO_ACTIVATE = 0x08000000
function lastApp() {
  if (!user32) return 0n
  for (let handle = GetTopWindow(0), i = 0; handle && i < 2000; handle = GetWindow(handle, 2), i++) {
    if (!IsWindowVisible(handle) || IsIconic(handle)) continue
    if (Number(GetWindowLongPtrW(handle, -20)) & (TOPMOST | TOOL | NO_ACTIVATE)) continue
    const cloaked = [0] // on another desktop, or an app that Windows keeps asleep
    if (DwmGetWindowAttribute(handle, 14, cloaked, 4) === 0 && cloaked[0]) continue
    return BigInt(handle)
  }
  return 0n
}

// Bring a window back in front. Windows allows it only while one of Devsword's own windows has the keyboard.
const toFront = (handle) => Boolean(user32 && handle && SetForegroundWindow(handle))

// Press the paste keys for the window in front. `own` is Devsword's own window handle: never paste into it.
// `only`, when given, is the one window the paste may go to (used by the test helper).
// Returns what happened, as a short word.
async function paste({ own = 0n, only = null } = {}) {
  if (!user32) return "unavailable"
  // The keys of the shortcut are normally long released by now; give a slow finger a moment.
  for (let i = 0; i < 60 && SIDED.some(isDown); i++) await wait(25)
  const front = foreground()
  if (!front.handle) return "nowhere"
  if (front.handle === own) return "own"
  if (only !== null && front.handle !== only) return "moved"
  // Still held? Let go of them for the system, or the paste would turn into another shortcut.
  for (const vk of SIDED) if (isDown(vk)) press(vk, KEYUP)
  const terminal = TERMINALS.has(front.className)
  press(VK.ctrl)
  if (terminal) press(VK.shift)
  press(VK.v)
  press(VK.v, KEYUP)
  if (terminal) press(VK.shift, KEYUP)
  await wait(40) // Handy keeps the modifier down a little so slow apps see one clean chord
  press(VK.ctrl, KEYUP)
  return terminal ? "pasted-terminal" : "pasted"
}

module.exports = {
  available: Boolean(user32),
  parseHotkey,
  partialShortcuts,
  allDown: (vks) => vks.every(isDown),
  anyDown: (vks) => vks.some(isDown),
  down: (vk) => Boolean(user32) && isDown(vk), // one key or mouse button, asked about right now
  foreground,
  lastApp,
  toFront,
  paste,
}
