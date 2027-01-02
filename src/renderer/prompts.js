// The list of your prompts: by day, newest first. Click one to open it where it is: all of it, or what you said, and
// copy it, have it written again, or delete it. Select a misspelt name in it to put the name right for good.
let prompts = []
let opened = null // the id of the open one
let showSaid = false // it shows what you said instead of the prompt
let writing = null // the id of the one being written again
let sending = false // the one you typed is being written (write.js)
let limit = 60 // how many are drawn; more come when you scroll down

const focusSwitch = focusToggle($("focus"), (on) => act("focus", { path: where, on }))
const listView = $("promptsView")

// ---------- the top ----------

function drawHead() {
  if (!isProject(where) && where !== "all") return
  const project = state.projects.find((one) => one.path === where)
  $("promptsTitle").textContent = project ? project.name : "All prompts"
  $("projectTile").hidden = !project
  $("focus").hidden = !project
  const tip = $("tip")
  tip.classList.remove("bad")
  if (!project) {
    $("projectTile").textContent = ""
    tip.textContent = ""
    tip.append("Write it here, or hold ", ...state.hotkey.split("+").map((key) => make("span", { class: "key", text: key === "Super" ? "Win" : key })), state.keep ? " anywhere and talk." : " anywhere and talk. New prompts are not being saved (see Settings).")
    return
  }
  $("projectTile").replaceChildren(tile(project.name))
  const on = state.focus.on && state.focus.folder === project.path
  focusSwitch.set(on, !document.body.classList.contains("still"))
  tip.textContent = !on
    ? "Turn Focus on, and Dev'sword uses this project's names and files when you talk or write."
    : state.focus.brief === "loading"
      ? "Claude is reading this project. About 20 seconds, once."
      : state.focus.brief === "failed"
        ? state.focus.briefError
        : "Dev'sword knows this project's names and files when you talk or write."
  tip.classList.toggle("bad", on && state.focus.brief === "failed")
}

function openPrompts() {
  opened = null
  limit = 60
  $("search").value = ""
  document.body.classList.add("still") // another project: its switch is simply there, it does not slide
  drawHead()
  drawWrite()
  void document.body.offsetWidth
  document.body.classList.remove("still")
  drawList()
  writeText.focus({ preventScroll: true })
}

// ---------- the list ----------

const DAY = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long" })
const DAY_YEAR = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric" })
const TIME = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" })

function dayName(at) {
  const day = new Date(at), today = new Date(), yesterday = new Date()
  yesterday.setDate(today.getDate() - 1)
  if (day.toDateString() === today.toDateString()) return "Today"
  if (day.toDateString() === yesterday.toDateString()) return "Yesterday"
  return (day.getFullYear() === today.getFullYear() ? DAY : DAY_YEAR).format(day)
}

function found() {
  const words = $("search").value.toLowerCase().split(/\s+/).filter(Boolean)
  return prompts.filter((entry) => {
    if (where !== "all" && entry.project?.path !== where) return false
    if (!words.length) return true
    const text = `${entry.text}\n${entry.said}\n${entry.project?.name || ""}`.toLowerCase()
    return words.every((word) => text.includes(word))
  })
}

function drawList() {
  if ($("promptsView").hidden) return
  const items = found()
  const box = $("list")
  if (opened && !items.some((entry) => entry.id === opened)) opened = null
  box.classList.toggle("reading", Boolean(opened))
  box.textContent = ""
  let day = ""
  for (const entry of items.slice(0, limit)) {
    const name = dayName(entry.at)
    if (name !== day) box.append(make("div", { class: "day", text: (day = name) }))
    box.append(drawOne(entry))
  }
  for (const seg of box.querySelectorAll(".seg")) slide(seg)

  const none = $("none")
  none.hidden = items.length > 0
  if (items.length) return
  const searching = $("search").value.trim()
  $("noneTitle").textContent = searching ? "Nothing found" : "No prompts yet"
  $("noneText").textContent = searching ? "Try another word. It also looks in what you said." : where === "all" ? "Write what you want above, or hold the shortcut and say it." : "Write what you want above, or turn Focus on for this project and talk."
}

// A prompt that could not be written shows what you said, and offers to write it now.
function drawOne(entry) {
  const open = entry.id === opened
  const [goal, ...rest] = (entry.text || entry.said).split("\n").filter((line) => line.trim())
  const copy = make("button", { class: "icon-btn copy", html: ICON.copy, "aria-label": "Copy", title: "Copy" })
  copy.addEventListener("click", () => {
    act("copy", entry.text || entry.said)
    copy.innerHTML = ICON.tick
    copy.classList.add("done")
    setTimeout(() => { copy.innerHTML = ICON.copy; copy.classList.remove("done") }, 1400)
  })
  const chip = !entry.text ? make("span", { class: "chip bad", text: "Not written yet" }) : entry.project && where === "all" ? make("span", { class: "chip" }, tile(entry.project.name), entry.project.name) : null
  const line = make("div", { class: "line1", role: "button", tabindex: "0", "aria-expanded": String(open) },
    make("span", { class: "time", text: TIME.format(entry.at) }),
    make("span", { class: "words1" },
      make("div", { class: "goal", text: rest.length ? goal.replace(/:$/, "") : goal }),
      !open && rest.length ? make("div", { class: "rest", text: rest.map((one) => one.replace(/^\s*- /, "")).join(" ") }) : null),
    make("span", { class: "side" }, chip, open ? null : copy))
  line.addEventListener("click", (e) => {
    if (e.target.closest(".copy")) return
    if (open && String(getSelection())) return // you were selecting text
    flip(entry.id)
  })
  line.addEventListener("keydown", (e) => {
    if (e.target !== line || (e.key !== "Enter" && e.key !== " ")) return
    e.preventDefault()
    flip(entry.id)
  })
  const one = make("article", { class: open ? "p open" : "p", "data-id": entry.id }, line)
  if (open) one.append(drawBody(entry), drawActions(entry))
  return one
}

function drawBody(entry) {
  const said = showSaid || !entry.text
  const body = make("div", { class: said ? "body said" : "body" })
  if (said) {
    if (entry.text) body.append(make("div", { text: entry.said })) // with no prompt, what you said is the line above already
    else body.append(make("div", { class: "why", text: entry.error || "This prompt was not written." }))
  } else {
    const lines = entry.text.split("\n").filter((line) => line.trim())
    for (const line of lines.slice(1)) body.append(/^\s*- /.test(line) ? make("div", { class: "point", text: line.replace(/^\s*- /, "") }) : make("div", { text: line }))
  }
  if (writing === entry.id) body.classList.add("writing")
  return body
}

function drawActions(entry) {
  const box = make("div", { class: "acts" })
  if (entry.text) {
    const seg = make("div", { class: "seg", role: "radiogroup", "aria-label": "Show" }, make("i", { class: "thumb" }))
    for (const [value, text] of [[false, "Prompt"], [true, entry.typed ? "What I wrote" : "What I said"]]) {
      const button = make("button", { role: "radio", "aria-checked": String(showSaid === value), text })
      button.addEventListener("click", () => {
        if (showSaid === value) return
        showSaid = value
        for (const other of seg.querySelectorAll("button")) other.setAttribute("aria-checked", String(other === button))
        slide(seg)
        swapBody(entry)
      })
      seg.append(button)
    }
    box.append(seg)
  } else box.append(make("span", { class: "grow" }))
  const busy = writing === entry.id
  const remove = make("button", { class: "btn danger", text: "Delete" })
  remove.addEventListener("click", () => removeOne(entry))
  const again = make("button", { class: "btn", disabled: busy, text: busy ? "Writing…" : entry.text ? "Write it again" : "Write it now" })
  again.addEventListener("click", () => writeAgain(entry))
  const copy = make("button", { class: "btn main", text: "Copy" })
  copy.addEventListener("click", () => {
    act("copy", showSaid || !entry.text ? entry.said : entry.text)
    copy.textContent = "Copied"
    setTimeout(() => (copy.textContent = "Copy"), 1400)
  })
  box.append(remove, again, copy)
  return box
}

// Every line that gets taller or shorter moves there smoothly, so nothing below it jumps.
function redraw(change) {
  const was = new Map([...document.querySelectorAll(".p")].map((el) => [el.dataset.id, el.offsetHeight]))
  change()
  for (const el of document.querySelectorAll(".p")) glide(el, was.get(el.dataset.id))
}
// From the height it had to the one it has now.
function glide(el, from) {
  const to = el.offsetHeight
  if (from === undefined || from === to || matchMedia("(prefers-reduced-motion: reduce)").matches) return
  el.classList.add("moving")
  el.animate([{ height: from + "px" }, { height: to + "px" }], { duration: 280, easing: "cubic-bezier(0.22, 1, 0.36, 1)" }).onfinish = () => el.classList.remove("moving")
}

function flip(id) {
  opened = opened === id ? null : id
  showSaid = false
  redraw(drawList)
  const one = document.querySelector(".p.open")
  if (one) one.querySelector(".line1").focus({ preventScroll: true })
}

function swapBody(entry) {
  const old = document.querySelector(".p.open .body")
  if (!old) return
  redraw(() => old.replaceWith(drawBody(entry)))
  document.querySelector(".p.open .body").animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180, easing: "ease-out" })
}

async function removeOne(entry) {
  opened = null
  await act("prompt:remove", entry.id)
  toast("Prompt deleted.", "Undo", () => act("prompt:undo"))
}

async function writeAgain(entry) {
  if (writing) return
  writing = entry.id
  drawList()
  const answer = await act("prompt:again", entry.id)
  writing = null
  showSaid = false
  if (answer.error) toast(answer.error)
  redraw(drawList)
}

$("search").addEventListener("input", () => {
  opened = null
  limit = 60
  listView.scrollTop = 0
  drawList()
})
$("search").addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || !e.target.value) return
  e.target.value = ""
  drawList()
})
listView.addEventListener("scroll", () => {
  hideFix()
  if (listView.scrollTop + listView.clientHeight < listView.scrollHeight - 500 || limit >= prompts.length) return
  limit += 60
  drawList()
})

// A new prompt was just written, or one changed: draw again, and let a new one come in softly.
api.onPrompts((next) => {
  const known = new Set(prompts.map((entry) => entry.id))
  prompts = next
  drawSettings() // it counts them
  if (writing || sending) return // drawn when the answer is here
  redraw(drawList)
  const first = document.querySelector(".p")
  if (known.size && first && !known.has(first.dataset.id)) first.classList.add("fresh")
})

// ---------- fixing a name where you see it ----------

let wrong = "" // what is selected
const hideFix = () => {
  $("fix").hidden = true
  $("fixForm").hidden = true
}
// Below the selection, or above it when there is no room.
function placeFix(el) {
  const range = getSelection().rangeCount ? getSelection().getRangeAt(0).getBoundingClientRect() : null
  if (range?.width) placeFix.at = range
  const at = placeFix.at
  el.hidden = false
  const left = Math.min(innerWidth - el.offsetWidth - 16, Math.max(12, at.left + at.width / 2 - el.offsetWidth / 2))
  const below = at.bottom + 8 + el.offsetHeight < innerHeight - 12
  el.style.left = left + "px"
  el.style.top = (below ? at.bottom + 8 : at.top - 8 - el.offsetHeight) + "px"
}
document.addEventListener("mouseup", () => setTimeout(() => {
  if (!$("fixForm").hidden) return
  const selection = getSelection()
  const text = String(selection).trim()
  const inside = selection.anchorNode?.parentElement?.closest(".p.open .body, .p.open .goal")
  if (!inside || !text || text.length > 40 || text.includes("\n")) return void ($("fix").hidden = true)
  wrong = text
  placeFix($("fix"))
}))
document.addEventListener("mousedown", (e) => !e.target.closest(".fix") && hideFix())
$("fix").addEventListener("click", () => {
  $("fix").hidden = true
  $("fixTo").value = wrong
  placeFix($("fixForm"))
  $("fixTo").focus()
  $("fixTo").select()
})
$("fixForm").addEventListener("keydown", (e) => e.key === "Escape" && hideFix())
$("fixForm").addEventListener("submit", async (e) => {
  e.preventDefault()
  const right = $("fixTo").value.trim()
  hideFix()
  if (!right || right === wrong) return
  await act("word:fix", { id: opened, from: wrong, to: right })
  toast(`Got it: ${right}. It's in Words now.`)
})
