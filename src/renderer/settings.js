// The Settings page. Every change counts at once, there is no "Save" for the whole page. This file is loaded last, so it
// also starts the window (at the end).
function drawSettings() {
  if ($("settingsView").hidden) return
  segments.orb.set(state.orb)
  segments.theme.set(state.theme)
  $("orbDesc").textContent = state.orb === "always" ? "It stays on your screen. Click it to talk, click it again when you're done." : `It shows up when you press ${state.hotkey}. Click it when you're done talking.`
  for (const [id, on] of [["paste", state.autoPaste], ["autostart", state.autoStart], ["keep", state.keep]]) $(id).setAttribute("aria-checked", String(Boolean(on)))
  if (!recording) showHotkey()
  secrets.key.show(state.hasKey)
  secrets.pass.show(state.hasPass)
  drawClear()
  $("version").textContent = `Dev'sword ${state.version}`
}

// The page is coming up: everything is already in its place, nothing slides into it.
function openSettings() {
  document.body.classList.add("still")
  asking = false
  drawSettings()
  if (!state.hasKey) $("key").scrollIntoView({ block: "center" }) // nothing works without it, and it is far down the page
  void document.body.offsetWidth
  document.body.classList.remove("still")
}

// ---------- one of a few ----------

function segment(id) {
  const box = $(id)
  const thumb = document.createElement("i")
  thumb.className = "thumb"
  box.prepend(thumb)
  const buttons = [...box.querySelectorAll("button")]
  for (const button of buttons) button.addEventListener("click", () => act(id, button.dataset.value))
  // Arrow keys move the choice, as in any group of options.
  box.addEventListener("keydown", (e) => {
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0
    if (!step) return
    e.preventDefault()
    const next = buttons[(buttons.indexOf(document.activeElement) + step + buttons.length) % buttons.length]
    next.focus()
    act(id, next.dataset.value)
  })
  return {
    set(value) {
      for (const button of buttons) {
        const chosen = button.dataset.value === value
        button.setAttribute("aria-checked", String(chosen))
        button.tabIndex = chosen ? 0 : -1
      }
      slide(box)
    },
  }
}
const segments = { orb: segment("orb"), theme: segment("theme") }

$("paste").addEventListener("click", () => act("paste", !state.autoPaste))
$("autostart").addEventListener("click", () => act("autostart", !state.autoStart))
$("keep").addEventListener("click", () => act("keep", !state.keep))

// Clearing cannot be undone, so it asks first, right there in its line.
let asking = false
function drawClear() {
  const many = prompts.length
  $("clearDesc").textContent = asking ? `Delete ${many === 1 ? "your one prompt" : `all ${many} prompts`} for good?` : many ? "Deletes all saved prompts for good." : "There are no saved prompts."
  $("clear").textContent = asking ? "Delete them" : "Clear…"
  $("clear").disabled = !many
  $("clearNo").hidden = !asking
}
$("clear").addEventListener("click", async () => {
  if (asking) await act("prompts:clear")
  asking = !asking
  drawClear()
})
$("clearNo").addEventListener("click", () => {
  asking = false
  drawClear()
})

// ---------- the shortcut ----------
// "Change" listens for the next keys you press. The keys show as you hold them; the shortcut is taken when a
// key that is not Ctrl, Alt, Shift or Windows joins them.

let recording = false
let complaint = 0
const NAMES = { 32: "Space", 13: "Enter", 9: "Tab", 8: "Backspace", 45: "Insert", 46: "Delete", 36: "Home", 35: "End", 33: "PageUp", 34: "PageDown", 38: "Up", 40: "Down", 37: "Left", 39: "Right" }
const MODIFIER_KEYS = new Set(["Control", "Shift", "Alt", "AltGraph", "Meta"])

function caps(parts) {
  const keys = $("keys")
  keys.textContent = ""
  for (const part of parts) {
    const cap = document.createElement("span")
    cap.className = "key"
    cap.textContent = part === "Super" ? "Win" : part
    keys.append(cap)
  }
}

function showHotkey(error = "") {
  clearTimeout(complaint)
  const desc = $("hotkeyDesc")
  desc.classList.toggle("bad", Boolean(error))
  desc.textContent = error || "Hold it while you talk, or tap it to start and tap again to stop."
  if (error) complaint = setTimeout(() => !recording && showHotkey(), 7000)
  if (state) caps(state.hotkey.split("+"))
}

const held = (e) => [e.ctrlKey && "Ctrl", e.altKey && "Alt", e.shiftKey && "Shift", e.metaKey && "Super"].filter(Boolean)

function startRecording() {
  recording = true
  $("hotkeyRow").classList.add("recording")
  $("hotkeyBtn").textContent = "Cancel"
  clearTimeout(complaint)
  $("hotkeyDesc").classList.remove("bad")
  $("hotkeyDesc").textContent = "Hold Ctrl or Alt and press another key."
  $("keys").textContent = "Press the new keys"
  $("hotkeyBtn").blur() // Space would press the button again
  api.act("hotkey:pause", true) // the present shortcut must not start a recording meanwhile
}

function stopRecording(error = "") {
  if (!recording) return
  recording = false
  $("hotkeyRow").classList.remove("recording")
  $("hotkeyBtn").textContent = "Change"
  showHotkey(error)
}

async function cancelRecording() {
  if (!recording) return
  stopRecording()
  await api.act("hotkey:pause", false)
}

$("hotkeyBtn").addEventListener("click", () => (recording ? cancelRecording() : startRecording()))
window.addEventListener("blur", cancelRecording)

window.addEventListener("keydown", async (e) => {
  if (!recording) return
  e.preventDefault()
  e.stopPropagation()
  if (e.repeat) return
  const mods = held(e)
  if (e.key === "Escape" && !mods.length) return cancelRecording()
  if (MODIFIER_KEYS.has(e.key)) return caps(mods)
  // keyCode is what Windows calls the key, whatever the keyboard's layout: the same thing the shortcut is made of.
  const code = e.keyCode
  const letterOrDigit = (code >= 65 && code <= 90) || (code >= 48 && code <= 57)
  const fKey = code >= 112 && code <= 135
  const key = letterOrDigit ? String.fromCharCode(code) : fKey ? "F" + (code - 111) : NAMES[code]
  const say = async (error) => {
    stopRecording(error)
    await api.act("hotkey:pause", false)
  }
  if (!key) return say("That key can't be part of a shortcut. Try another one.")
  const wanted = [...mods, key].join("+")
  if (!fKey && !mods.some((mod) => mod !== "Shift")) return say(`${wanted} is for typing. Hold Ctrl or Alt as well.`)
  if (letterOrDigit && mods.length === 1 && mods[0] === "Ctrl") return say(`${wanted} already does something in most apps. Add Shift or Alt.`)
  if (wanted === "Alt+F4" || wanted === "Alt+Tab") return say(`Windows uses ${wanted} itself. Try another one.`)
  caps(wanted.split("+"))
  const answer = await api.act("hotkey", wanted)
  stopRecording()
  if (answer.state) update(answer.state)
  if (answer.error) showHotkey(answer.error)
}, true)
window.addEventListener("keyup", (e) => recording && (held(e).length ? caps(held(e)) : ($("keys").textContent = "Press the new keys")), true)

// ---------- the two keys ----------

function secret(id) {
  const row = $(id)
  const saved = document.createElement("span")
  const change = document.createElement("button")
  change.type = "button"
  change.className = "btn"
  row.append(saved, change)
  let form = null

  function close() {
    form?.remove()
    form = null
    row.classList.remove("editing")
  }
  function open() {
    form = document.createElement("form")
    const field = document.createElement("input")
    field.type = "password"
    field.className = "field"
    field.placeholder = row.dataset.hint
    field.setAttribute("aria-label", row.dataset.hint)
    field.autocomplete = "off"
    field.spellcheck = false
    const save = document.createElement("button")
    save.className = "btn main"
    save.textContent = "Save"
    save.disabled = true
    const cancel = document.createElement("button")
    cancel.type = "button"
    cancel.className = "btn"
    cancel.textContent = "Cancel"
    const problem = document.createElement("p")
    problem.className = "desc bad"
    problem.hidden = true
    problem.setAttribute("aria-live", "polite")
    form.append(field, save, cancel, problem)
    field.addEventListener("input", () => {
      save.disabled = !field.value.trim()
      problem.hidden = true
    })
    cancel.addEventListener("click", close)
    form.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return
      e.stopPropagation()
      close()
      change.focus()
    })
    form.addEventListener("submit", async (e) => {
      e.preventDefault()
      if (save.disabled) return
      save.disabled = true
      save.textContent = "Checking…"
      const answer = await act(id, field.value)
      if (!answer.error) return close()
      save.textContent = "Save"
      save.disabled = false
      problem.textContent = answer.error
      problem.hidden = false
      field.select()
    })
    row.append(form)
    row.classList.add("editing")
    field.focus()
  }
  change.addEventListener("click", open)

  return {
    show(there) {
      saved.className = there ? "saved" : "saved missing"
      saved.innerHTML = there ? `${ICON.tick}<span>Added</span>` : "<span>Missing</span>"
      change.textContent = there ? "Change" : "Add"
    },
  }
}
const secrets = { key: secret("key"), pass: secret("pass") }

// ---------- start ----------

;(async () => {
  const first = await api.get()
  await document.fonts.ready
  await Promise.all([...document.fonts].map((font) => font.load().catch(() => {}))) // the sliding pills are measured from the text
  prompts = first.prompts
  state = first.state
  writeText.value = state.draft
  drawUpdate()
  go(first.page)
  requestAnimationFrame(() => requestAnimationFrame(() => {
    document.body.classList.remove("still")
    api.ready()
    sayUpdated()
  }))
})()
