// A window's page runs in a process of its own, and that can end while Dev'sword goes on: when the computer is out of
// memory, Windows refuses it what it needs. The window is then still there, but empty, and nothing it is told arrives:
// no orb, whatever you press. So the page is opened again, after a moment, and later each time it happens again soon.
const SOON = 60000 // ms: dying again within this time makes the next wait longer
const LONGEST_WAIT = 30000

// Opens the page `file` in a window, and keeps it there.
// clear: puts away what the window was in the middle of. It is called when the page ends and right before it comes back.
function keepPage(win, file, clear = () => {}) {
  const open = () => win.loadFile(file).catch(() => {}) // (not "reload": a page that died while it was opening has nothing to reload)
  let tries = 0
  let last = 0
  win.webContents.on("render-process-gone", () => {
    if (win.isDestroyed()) return
    tries = Date.now() - last < SOON ? tries + 1 : 0
    last = Date.now()
    clear()
    setTimeout(() => {
      if (win.isDestroyed() || !win.webContents.isCrashed()) return
      clear()
      open()
    }, Math.min(LONGEST_WAIT, 500 * 2 ** tries))
  })
  open()
}

module.exports = { keepPage }
