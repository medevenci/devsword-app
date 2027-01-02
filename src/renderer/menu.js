// Devsword's own menus: the tray's, and the orb's (its lines are in orb-menu.js). They only show what the main process
// tells them and ask the main process to do things; they keep no settings themselves. A click on a line does it, and the
// main process closes the menu.
const api = window.menu
const $ = (id) => document.getElementById(id)
const stage = $("stage"), menuEl = $("menu"), orbEl = $("orbMenu"), sub = $("sub"), focusItem = $("focus")
const TICK = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M3.4 8.4l3 3 6.2-6.6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>'
const EDGE = 24 // room for the shadow around the menus: must match menu.css
const SHOW_AFTER = 110, HIDE_AFTER = 260 // ms: the side menu waits a little, so passing over the line does not flash it

const orbMenu = createOrbMenu(orbEl, api.act, TICK)
let state = null
let subTimer = 0

// The tray's menu.
function render(next) {
  state = next
  const focus = next.focus
  const reading = focus.on && focus.brief === "loading"
  $("hotkey").textContent = next.hotkey
  $("reading").classList.toggle("on", reading)
  $("project").textContent = !focus.on ? "Off" : reading ? `Reading ${focus.name}` : focus.name

  const at = [...sub.children].indexOf(document.activeElement)
  sub.textContent = ""
  sub.append(line("Off", !focus.on, () => api.act("focus", false)))
  for (const recent of focus.recents || []) sub.append(line(recent.name, focus.on && recent.path === focus.folder, () => api.act("recent", recent.path)))
  const sep = document.createElement("div")
  sep.className = "sep"
  sep.setAttribute("role", "separator")
  sub.append(sep, line("Choose a project…", null, () => api.act("choose")))
  if (at >= 0) sub.children[Math.min(at, sub.children.length - 1)].focus?.() // redrawn while you were in it
  if (!sub.hidden) placeSub()
}

// One line of the side menu. ticked null: it is not one of the choices.
function line(text, ticked, run) {
  const item = document.createElement("button")
  item.type = "button"
  item.className = "item"
  item.setAttribute("role", ticked === null ? "menuitem" : "menuitemradio")
  if (ticked !== null) item.setAttribute("aria-checked", String(Boolean(ticked)))
  const mark = document.createElement("span")
  mark.className = "mark-col"
  if (ticked) mark.innerHTML = TICK
  const what = document.createElement("span")
  what.className = "what"
  what.textContent = text
  item.append(mark, what)
  item.addEventListener("click", run)
  return item
}

// ---------- the side menu ----------

// Its first line level with "Focus", moved up as far as needed to stay in the window.
function placeSub() {
  const row = focusItem.getBoundingClientRect()
  const top = Math.min(row.top - 5, innerHeight - EDGE - sub.offsetHeight)
  sub.style.top = Math.max(EDGE, Math.round(top)) + "px"
}

function openSub(withKeyboard = false) {
  clearTimeout(subTimer)
  if (sub.hidden) {
    sub.hidden = false
    placeSub()
    sub.classList.remove("enter")
    void sub.offsetWidth
    sub.classList.add("enter")
    focusItem.classList.add("open")
    focusItem.setAttribute("aria-expanded", "true")
  }
  if (withKeyboard) sub.querySelector("button").focus()
}

function closeSub() {
  clearTimeout(subTimer)
  if (sub.hidden) return
  if (sub.contains(document.activeElement)) focusItem.focus()
  sub.hidden = true
  focusItem.classList.remove("open")
  focusItem.setAttribute("aria-expanded", "false")
}

// The highlight follows the mouse. Leaving "Focus" for another line closes the side menu after a moment, so
// there is time to move across to it at an angle.
document.addEventListener("mouseover", (e) => {
  const item = e.target.closest?.(".item")
  if (!item) {
    if (orbEl.contains(e.target) && orbEl.contains(document.activeElement)) document.activeElement.blur() // on the switch or a heading no line is lit
    return
  }
  item.focus()
  clearTimeout(subTimer)
  if (item === focusItem) subTimer = setTimeout(openSub, SHOW_AFTER)
  else if (menuEl.contains(item) && !sub.hidden) subTimer = setTimeout(closeSub, HIDE_AFTER)
})
for (const box of [menuEl, sub, orbEl]) {
  box.addEventListener("mouseleave", () => {
    if (document.activeElement?.closest?.(".item")) document.activeElement.blur()
    if (box === menuEl) clearTimeout(subTimer) // on the way to the side menu, or away: it stays until another line is touched
  })
}

// Clicks beside the menus go to whatever is underneath, which also closes the menu.
let interactive = false
function setInteractive(yes) {
  if (yes === interactive) return
  interactive = yes
  api.setInteractive(yes)
}
window.addEventListener("mousemove", (e) => setInteractive(Boolean(e.target.closest?.(".menu"))))
document.addEventListener("mouseleave", () => setInteractive(false))

// ---------- the lines ----------

focusItem.addEventListener("click", () => openSub())
for (const name of ["talk", "open", "settings", "quit"]) $(name).addEventListener("click", () => api.act(name))

window.addEventListener("keydown", (e) => {
  const inSub = !sub.hidden && sub.contains(document.activeElement)
  const into = stage.classList.contains("flip") ? "ArrowRight" : "ArrowLeft" // towards the side menu
  const back = into === "ArrowRight" ? "ArrowLeft" : "ArrowRight"
  if (e.key === "Escape") return inSub ? closeSub() : api.close()
  if (e.key === "Enter" || e.key === " ") {
    if (document.activeElement !== focusItem) return // the line is a button: it is pressed by itself
    e.preventDefault()
    return openSub(true)
  }
  // Both arrows open it: people press the right one out of habit, whichever side it is on.
  if (!inSub && document.activeElement === focusItem && (e.key === into || e.key === "ArrowRight")) {
    e.preventDefault()
    return openSub(true)
  }
  if (inSub && (e.key === back || e.key === "ArrowLeft")) {
    e.preventDefault()
    return closeSub()
  }
  if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return
  e.preventDefault()
  const lines = [...(inSub ? sub : orbEl.hidden ? menuEl : orbEl).querySelectorAll("button")]
  const at = lines.indexOf(document.activeElement)
  const next = e.key === "Home" ? 0 : e.key === "End" ? lines.length - 1 : e.key === "ArrowDown" ? (at + 1) % lines.length : (at <= 0 ? lines.length : at) - 1
  if (!inSub) closeSub()
  lines[next].focus()
})

api.onShow((next) => {
  stage.classList.toggle("below", Boolean(next.below))
  stage.classList.toggle("flip", Boolean(next.flip))
  closeSub()
  setInteractive(false)
  const tray = next.kind === "tray", shown = tray ? menuEl : orbEl
  menuEl.hidden = !tray
  orbEl.hidden = tray
  if (tray) render(next)
  else {
    orbMenu.show(next)
    orbEl.style.transformOrigin = `${next.at}px ${next.below ? 0 : 100}%` // it comes out of the orb
  }
  document.activeElement?.blur()
  shown.classList.remove("enter")
  void shown.offsetWidth
  shown.classList.add("enter")
  // Tell the main process once this picture is really drawn, so the window never shows the previous one.
  requestAnimationFrame(() => requestAnimationFrame(() => api.ready(shown.offsetHeight)))
})
api.onState((next) => (orbEl.hidden ? render(next) : orbMenu.update(next)))
