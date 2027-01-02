// Dev'sword's window: the frame, going from page to page, the projects on the left, and what the pages share.
// The pages themselves are in prompts.js (with write.js), words.js and settings.js (with update.js). Nothing is kept here: the main
// process tells it what to show, and every change is asked of the main process.
const api = window.app
const $ = (id) => document.getElementById(id)

let state = null // settings, words, projects, Focus: everything but the prompts
let where = "" // the page: "all", a project's folder, "words", "add" or "settings"

const ICON = {
  copy: '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><rect x="5.4" y="5.4" width="8" height="8" rx="2" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M10.6 3.2V3a1.4 1.4 0 00-1.4-1.4H4A1.4 1.4 0 002.600 3v5.2A1.4 1.4 0 004 9.600h.2" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
  tick: '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M3.4 8.4l3 3 6.2-6.6" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  into: '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M6 3l5 5-5 5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  x: '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M4.4 4.4l7.2 7.2m0-7.2l-7.2 7.2" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
}

const logo = createBars($("mark"), $("noneMark")) // it thinks while a prompt is being written (write.js)

async function act(name, value) {
  const answer = (await api.act(name, value)) || {}
  if (answer.state) update(answer.state)
  return answer
}

// make("button", { class: "x", text: "Hi" }, child, child)
function make(tag, { text, html, ...rest } = {}, ...children) {
  const el = document.createElement(tag)
  if (tag === "button") el.type = "button"
  for (const [name, value] of Object.entries(rest)) if (value !== undefined && value !== false) el.setAttribute(name, value === true ? "" : value)
  if (html !== undefined) el.innerHTML = html // only ever our own icons
  if (text !== undefined) el.textContent = text
  el.append(...children.filter(Boolean))
  return el
}

// The letter in a coloured square that stands for a project: the same colour everywhere in the app.
function tile(name) {
  let sum = 0
  for (const ch of name) sum += ch.codePointAt(0)
  return make("span", { class: `tile t${sum % 5}`, "aria-hidden": "true", text: [...name][0] || "?" })
}

// Slides the light pill of a segmented control under the chosen button.
function slide(seg) {
  const chosen = seg.querySelector('[aria-checked="true"]'), thumb = seg.querySelector(".thumb")
  if (!chosen || !chosen.offsetWidth) return // not on screen: measured when it is
  thumb.style.width = chosen.offsetWidth + "px"
  thumb.style.transform = `translateX(${chosen.offsetLeft}px)`
}

// A short message at the bottom, with at most one thing to click.
let toastTimer = 0
function toast(text, action, run) {
  clearTimeout(toastTimer)
  const box = $("toast")
  box.textContent = text
  if (action) {
    const button = make("button", { text: action })
    button.addEventListener("click", () => { hideToast(); run() })
    box.append(button)
  }
  box.hidden = false
  box.classList.remove("in"); void box.offsetWidth; box.classList.add("in")
  toastTimer = setTimeout(hideToast, action ? 7000 : 3000)
}
const hideToast = () => ($("toast").hidden = true)

// ---------- the left side ----------

const isProject = (page) => !["all", "words", "add", "settings"].includes(page)

function drawRail() {
  const box = $("projects")
  const names = JSON.stringify([state.projects, state.focus.on && state.focus.folder, state.focus.brief])
  if (box.dataset.drawn !== names) {
    box.dataset.drawn = names
    box.textContent = ""
    for (const project of state.projects) {
      const focused = state.focus.on && project.path === state.focus.folder
      const mark = !focused ? null : state.focus.brief === "loading" ? make("span", { class: "spin on", title: "Claude is reading it" }) : make("span", { class: "on-now", text: "Focus" })
      box.append(make("button", { class: "nav", "data-go": project.path, title: project.path }, tile(project.name), make("span", { class: "what", text: project.name }), mark))
    }
  }
  let at = null
  for (const button of document.querySelectorAll("[data-go]")) {
    const here = button.dataset.go === where
    if (here) at = button
    if (here) button.setAttribute("aria-current", "page")
    else button.removeAttribute("aria-current")
  }
  $("here").hidden = !at
  if (at) $("here").style.transform = `translateY(${at.offsetTop}px)`
}
$("rail").addEventListener("click", (e) => {
  const to = e.target.closest("[data-go]")?.dataset.go
  if (to) go(to)
})

// ---------- from page to page ----------

function go(to) {
  if (to === where || !state) return
  if (isProject(to) && !state.projects.some((project) => project.path === to)) to = "all"
  where = to
  const views = { all: "promptsView", words: "wordsView", add: "addView", settings: "settingsView" }
  const view = $(views[to] || "promptsView")
  for (const id of new Set(Object.values(views))) $(id).hidden = $(id) !== view
  view.scrollTop = 0
  if (view === $("promptsView")) openPrompts()
  if (to === "words") openWords()
  if (to === "add") browse(null)
  if (to === "settings") openSettings()
  drawRail()
  view.classList.remove("in"); void view.offsetWidth; view.classList.add("in")
}

function update(next) {
  state = next
  drawRail()
  drawHead()
  drawWrite()
  drawWords()
  drawUpdate()
  drawSettings()
}
api.onState(update)
api.onGo(go)

// ---------- adding a project: our own folder chooser, not the Windows one ----------

let listing = null
async function browse(dir) {
  listing = (await api.act("folders", dir)).folders
  $("where").textContent = listing.name
  $("where").title = listing.path
  $("up").disabled = !listing.parent
  const box = $("folders")
  box.textContent = ""
  for (const folder of listing.dirs) {
    const use = make("button", { class: "row-main", title: `Use ${folder.name}` }, tile(folder.name), make("span", { text: folder.name }))
    use.addEventListener("click", () => choose(folder.path))
    const into = make("button", { class: "icon-btn", html: ICON.into, title: "Look inside", "aria-label": `Look inside ${folder.name}` })
    into.addEventListener("click", () => browse(folder.path))
    box.append(make("div", { class: "row" }, use, into))
  }
  if (!listing.dirs.length) box.append(make("div", { class: "empty", text: "No folders inside this one." }))
}
async function choose(path) {
  await act("project", path)
  go(path)
}
$("up").addEventListener("click", () => listing?.parent && browse(listing.parent))
$("useHere").addEventListener("click", () => listing && choose(listing.path))

// ---------- the window's own buttons ----------

$("minimize").addEventListener("click", () => api.minimize())
$("maximize").addEventListener("click", () => api.maximize())
$("close").addEventListener("click", () => api.close())
api.onMaximized((yes) => {
  $("maximize").classList.toggle("is", yes)
  $("maximize").setAttribute("aria-label", yes ? "Make smaller" : "Maximise")
})
window.addEventListener("keydown", (e) => {
  if (!e.ctrlKey || e.altKey || e.shiftKey) return
  if (e.key === "f") {
    e.preventDefault()
    if ($("promptsView").hidden) go("all")
    $("search").focus()
    $("search").select()
  }
  if (e.key === ",") go("settings")
})
