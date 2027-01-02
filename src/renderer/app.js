// Devsword window: records the voice, shows what is happening, and shows the rewritten prompt.
// States: idle -> listening -> transcribing -> rewriting -> result, with error reachable from the middle three.
// The window shows one thing at a time above the bottom row: a line of status, the prompt, or the folder chooser.
// Two shapes: "orb" (only the logo: while you dictate with the shortcut, and while it thinks) and "card"
// (everything else). The card opens out of the logo once, when there is something to read, and the logo
// travels to its place in the bottom row. With "always show the orb" (Settings) the window never goes away: the
// card closes into the orb, which then rests on the screen, small and still, until you click it or talk.
const api = window.devsword
const $ = (id) => document.getElementById(id)
const shell = $("shell"), orb = document.querySelector(".orb"), orbMark = $("orbMark"), cardMark = $("mark")
const card = $("card"), content = $("content"), inner = $("inner"), line = $("line")
const result = $("result"), promptEl = $("prompt"), note = $("note"), heardBtn = $("heardBtn"), heard = $("heard")
const label = $("label"), action = $("action")
const folderBtn = $("folder"), folderName = $("folderName")
const tag = $("tag")
const chooser = $("chooser"), chooserList = $("chooserList"), chooserWhere = $("chooserWhere"), upBtn = $("up"), useHere = $("useHere")

const TAP = 350 // ms: letting go sooner than this means "tap to start, tap again to stop"
const TOO_SHORT = 400 // ms: a recording shorter than this is a slip, not speech
const SHAKE = 650 // ms: the orb shaking its head, because it heard nothing
const MAX_RECORDING = 120_000
const MAX_CONTENT = 260 // px: a longer prompt scrolls inside the card

// The living part of the orb, and the bars of both logos: one clock, so they always show the identical shape.
const ball = createOrb({ halo: $("halo"), disc: $("disc"), ink: $("ink"), marks: [cardMark, orbMark], mark: orbMark, onPicture: (ok) => shell.classList.toggle("plain", !ok) })
const reveal = createReveal(promptEl, follow)
let state = "idle"
let stateMessage = ""
let hotkey = "Ctrl+Shift+Space"
let hasKey = true
let orbAlways = false // Settings: the orb stays on the screen between dictations
let atRest = false // it is resting there now
let tracking = false // the main process can tell when the shortcut is let go, so this window never needs the keyboard
let rec = null // the recording in progress
let run = 0 // goes up with every new recording, so late answers from an old one are ignored
let transcript = ""
let promptText = ""
let streamed = "" // the answer as far as it has arrived: kept off the page until all of it is here
let hasPrompt = false // the prompt area has text to show
let noteText = "" // a small remark under the prompt
let sweeping = false // the whole prompt has arrived and is copied, but is still being revealed
let pasted = false // the last prompt was also pasted into the app in front
let autoLeave = true // the helpers in tools/ switch this off to keep the window still
let leaveTimer = 0
let stayFor = 0 // ms the current outcome stays when you are in another app (0: it is not on a timer)
let busyTold = false
let retryStep = null
let clock = 0
let chooserOpen = false
let focusState = { on: false, folder: null, name: null, brief: "none", recents: [] }
let focusNote = "" // a passing remark about the project, on the idle line: it is ready, or why it could not be read
let focusNoteTimer = 0
let listing = null

const BUSY = new Set(["listening", "transcribing", "rewriting"])
const ACTION_NAMES = { mic: "Start listening", stop: "Stop listening", x: "Cancel", copy: "Copy again", check: "Copied", retry: "Try again" }

function setState(next, message = "") {
  api.setLinger(false) // nothing is lingering any more; leaveAfter asks again where it applies
  state = next
  stateMessage = message
  if (next !== "result") sweeping = false
  clearInterval(clock)
  if (next === "listening") clock = setInterval(render, 250)
  stay()
  stayFor = 0
  const away = !document.hasFocus() // you are in another app: this window only shows, it has no keyboard
  if (next === "idle" && !message && away && autoLeave) {
    // Cancelled, or nothing to say: the logo just goes away, without opening the card first.
    if (!inOrb()) render()
    return leave()
  }
  render()
  if (next === "idle" && message) leaveAfter(3500)
  if (next === "error") leaveAfter(8000)
}

// ---------- the two shapes, and leaving ----------

const OPENING = 460, CLOSING = 380 // ms: how long the surface takes between logo and card (app.css)
const MORPH = "cubic-bezier(0.22, 1, 0.36, 1)" // and how it eases: the logo must travel exactly with it
const RESTING = 440, SETTLE = "cubic-bezier(0.5, 0, 0.15, 1)" // the card closing by itself: nobody asked for it, so it sets off gently
let travel = null // the logo's journey between its two places, while it lasts

const inOrb = () => shell.dataset.mode === "orb"

// The logo is drawn twice: in the round disc (#orbMark) and in the card's bottom row (#mark). When the
// shape changes, the disc's logo flies to where the other one sits (or back from there) while the surface
// opens, and the two swap when it lands. Both are drawn from one clock, so the swap cannot be seen.
function setMode(next, instant = false) {
  const quick = instant || matchMedia("(prefers-reduced-motion: reduce)").matches
  ball.shape(next)
  if (shell.dataset.mode === next) return void (quick && settleLogo())
  tagFollows(next)
  if (quick) {
    shell.classList.add("no-anim")
    shell.dataset.mode = next
    settleLogo()
    void shell.offsetWidth
    shell.classList.remove("no-anim")
    return
  }
  // Turned around in mid-flight: go on from where the logo is, not from one of its two places.
  const midFlight = travel ? getComputedStyle(orbMark).transform : ""
  travel?.cancel()
  // The arrival is over by now, and its class must be off before the shape changes: app.css picks the
  // arrival by shape, so with the class still on, the window would arrive a second time.
  shell.classList.remove("enter")
  // Measured before the shape changes. The card's logo is in its true place even while its row cannot be seen.
  // (From the disc's middle, not from the logo itself: the orb moves that one a little, and has stopped when it lands.)
  const from = orb.getBoundingClientRect(), to = cardMark.getBoundingClientRect()
  // (A resting orb is drawn smaller, the whole window with it: distances are turned back into its own pixels.)
  const size = shell.getBoundingClientRect().width / shell.offsetWidth || 1
  const dx = (to.left + to.width / 2 - from.left - from.width / 2) / size
  const dy = (to.top + to.height / 2 - from.top - from.height / 2) / size
  const journey = `translate(${dx}px, ${dy}px) scale(${cardMark.offsetWidth / orbMark.offsetWidth || 1})`
  const opening = next === "card"
  shell.dataset.mode = next
  shell.classList.add("orb-on", "travelling") // only the flying logo shows; the card's own waits for it
  const flight = orbMark.animate(
    { transform: opening ? [midFlight || "none", journey] : [midFlight || journey, "none"] },
    { duration: opening ? OPENING : atRest ? RESTING : CLOSING, easing: !opening && atRest ? SETTLE : MORPH, fill: "both" },
  )
  travel = flight
  flight.onfinish = () => travel === flight && settleLogo()
}

// The logo has landed, or is not to fly at all: the one that belongs to this shape shows, the other does not.
function settleLogo() {
  travel?.cancel()
  travel = null
  shell.classList.remove("travelling")
  shell.classList.toggle("orb-on", inOrb())
  syncInteractive()
}

// Nobody sees the card while it is only the logo, so there it takes its height at once, without the usual
// animation. Then it opens in one move, already at its final size.
function snapHeight() {
  content.style.transition = "none"
  syncHeight()
  void content.offsetHeight
  content.style.transition = ""
}

// The card opens out of the logo. The letters wait until the surface is nearly open, so the two do not move at once.
function openCard() {
  openedAt = performance.now()
  if (!travel) snapHeight() // (a card that is still closing can be seen: leave its height alone)
  if (state === "result") ball.play("done")
  setMode("card")
  reveal.hold(380)
}

// The microphone level drives the bars of both logos and the light around the orb.
const voice = (level) => ball.level(level)

function leave(after = 0) {
  clearTimeout(leaveTimer)
  if (!autoLeave || (atRest && orbAlways)) return
  leaveTimer = setTimeout(() => {
    if (orbAlways) return goToRest()
    shell.classList.add("leave")
    leaveTimer = setTimeout(() => api.hide(), 200) // the exit in app.css takes this long
  }, after)
}
function stay() {
  tucked = false
  clearTimeout(leaveTimer)
  shell.classList.remove("leave")
}

// ---------- the orb at rest ----------

// The card closes into the orb, and the orb stays: small and still, so it does not draw the eye (or use the
// computer) while you work. What was in the card is tidied up once it cannot be seen any more.
function goToRest() {
  const wasCard = !inOrb()
  atRest = true
  stayFor = 0
  sweeping = false
  api.setLinger(false)
  render()
  setMode("orb")
  api.rested() // the main process gives the keyboard back to the app you were in
  setTimeout(() => {
    if (!atRest) return
    chooserOpen = fromOrb = false
    if (state !== "result") { state = "idle"; stateMessage = "" } // the last prompt can still be opened from the menu
    render()
  }, wasCard ? RESTING : 0)
}

let overOrb = false
function showRest() {
  shell.classList.toggle("rest", atRest)
  const look = card.dataset.state
  ball.set(atRest ? "rest" : look === "listening" ? "listen" : look === "transcribing" || look === "rewriting" ? "think" : "idle")
}
// It stirs when the mouse comes near: the light leans to it, and the bar under it stands up.
function feelMouse() {
  if (menuOpen && inOrb()) return ball.point({ x: 0, y: 0.6 }, true) // the mouse is on its menu: that counts
  if (!inOrb() || Number.isNaN(mouse.x)) return ball.point(null, false)
  const r = orb.getBoundingClientRect(), radius = r.width / 2
  ball.point({ x: (mouse.x - r.left - radius) / radius, y: (r.top + radius - mouse.y) / radius }, overOrb)
}
orb.addEventListener("mouseenter", () => { overOrb = true; feelMouse() })
orb.addEventListener("mouseleave", () => { overOrb = false; feelMouse() })

// A click on the orb does what the shortcut does: talk, and click again when you are done. While it is
// thinking there is nothing to click for (Escape cancels).
function clickOrb() {
  if (state === "listening") return void (rec && performance.now() - rec.startedAt > TAP && stopListening()) // the second half of a double-click is not "done"
  if (!BUSY.has(state)) startListening(true, "orb")
}
orb.addEventListener("contextmenu", (e) => {
  e.preventDefault()
  api.orbMenu()
})

// ---------- the orb's own menu ----------
// The menu is a window of its own (orb-menu.js). The main process opens it, does what it can do itself (pasting, the
// project), and passes on what the orb has to do.
let menuOpen = false
let kindTold = "" // what the orb is doing, as the menu was told: "rest" | "talk" | "think"
let fromOrb = false // the folder list was opened from the menu, not from the card
let tucked = false // "Hide until I talk"

api.onMenu((open) => {
  menuOpen = open
  shell.classList.toggle("menu-open", open)
  feelMouse()
  if (open) tagger.hush()
  else if (reading()) sayFocus() // the label had made room for the menu
})
api.onDo(({ what, said, ok }) => {
  if (what === "focused") {
    watched = focusState.folder
    sayFocus()
  } else if (what === "pick") pickProject()
  else if (what === "pasted") ok ? ball.play("done") : say("Copied")
  else if (what === "again") writeAgain(said)
  else if (what === "hide") tuckAway()
  else if (what === "restart") startOver()
  else if (what === "cancel" && BUSY.has(state)) cancelRun()
})

// Your last prompt once more, from what you said then. The orb thinks, and the card shows the new one.
function writeAgain(said) {
  if (BUSY.has(state)) return
  stay()
  atRest = false
  retryStep = null
  transcript = said
  ball.play(null)
  setMode("orb")
  rewrite(++run, true)
}

// What you said so far is thrown away and a new recording begins at once. The ring of light says so.
function startOver() {
  const old = rec
  if (!old) return
  old.cancelled = true
  startListening(old.latched, "orb")
  if (old.recorder && old.recorder.state !== "inactive") old.recorder.stop()
  ball.press(false, true)
}

// The folder list opens out of the orb, and closes back into it once you have chosen. It starts with all the folders: the
// recent projects were in the menu a moment ago.
async function pickProject() {
  if (BUSY.has(state)) return
  await browse(null, false)
  stay()
  atRest = false
  state = "idle" // the last prompt is over: no "Pasted" under the folders
  stateMessage = ""
  chooserOpen = fromOrb = true
  content.scrollTop = 0
  render()
  api.setLinger(true) // a click elsewhere or Escape closes it: see onNudge
}

// The orb leaves the screen until you talk again; then it stays as before.
function tuckAway() {
  tagger.hush()
  stay()
  tucked = true
  shell.classList.add("leave")
  leaveTimer = setTimeout(() => api.hide(), 200)
}

// ---------- the small label above the orb ----------
// It speaks for the orb while the orb is alone. The open card has its own place for the project (the folder beside the
// switch) and the menu has its ticks, so then the label is silent: the same thing is never said twice at once. And it
// only speaks of a project you chose here: in the tray menu and the window you see your choice, and when Dev'sword
// starts it reads your project without a word.
const tagger = createTag(tag, orb)
let watched = null // the folder of the project you chose at the orb or on its card
let news = false // just chosen in the folder list: said once the card has closed
let tagTimer = 0
const reading = () => focusState.on && focusState.brief === "loading" && focusState.folder === watched

function say(text, how = {}) {
  if (inOrb() && !menuOpen && !tucked) tagger.say(text, { ...how, below: stage.classList.contains("top") })
}
function sayFocus() {
  if (!focusState.on) say("Focus is off")
  else if (focusState.brief === "loading") say(`Reading ${focusState.name}`, { busy: true })
  else say(focusState.name)
}
// The orb opens into the card: silent. The card has closed: whatever is still going on is said again.
function tagFollows(mode) {
  clearTimeout(tagTimer)
  if (mode === "card") return tagger.hush()
  tagTimer = setTimeout(() => {
    if (news || reading()) sayFocus()
    news = false
  }, RESTING + 20)
}

// An outcome you did not have to click for: show it for a while, then get out of the way.
// Not while the mouse is on the card, and not when you clicked into it (then it leaves when you click away).
function leaveAfter(ms) {
  stayFor = ms
  api.setLinger(true) // and sooner if you move on: see onNudge below
  if (!document.hasFocus() && !minding()) leave(ms)
}
// The mouse is on the card because you put it there. When you click the orb, the card opens under a mouse that
// is simply still there; that alone must not keep the card on screen.
let mouse = { x: NaN, y: NaN, sx: NaN, sy: NaN, at: 0 }
let openedAt = 0
const minding = () => card.matches(":hover") && mouse.at > openedAt
card.addEventListener("mousemove", () => stayFor && minding() && stay())
card.addEventListener("mouseleave", () => stayFor && !document.hasFocus() && !BUSY.has(state) && leave(2500))

// The card sits low on the screen, often right over the box the prompt was just pasted into. So an outcome
// that is only lingering leaves the moment you move on: you press Enter or Escape, or click somewhere else.
api.onNudge((what) => {
  if (fromOrb) return void (what === "enter" || (what === "click" && card.matches(":hover")) || leave()) // the folder list
  const lingering = stayFor || (state === "result" && sweeping) // also while the text is still appearing: it is already pasted
  if (!lingering || BUSY.has(state) || document.hasFocus()) return
  if (what === "click" && card.matches(":hover")) return // you clicked the card itself
  leave()
})

function hint() {
  line.textContent = ""
  line.append("Hold ")
  for (const key of hotkey.split("+")) {
    const cap = document.createElement("span")
    cap.className = "key"
    cap.textContent = key
    line.append(cap)
  }
  line.append(" and talk")
}

function elapsed() {
  const s = rec?.recordingSince ? Math.floor((performance.now() - rec.recordingSince) / 1000) : 0
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`
}

// Decide what is on screen from the current state. Safe to call at any time.
function render() {
  // While the finished prompt is still being revealed the window keeps its "writing" look, so the text
  // is the only thing moving; "Copied" lands when the last letter has.
  const look = state === "result" && sweeping ? "rewriting" : state
  if (card.dataset.state !== look) {
    card.dataset.state = look
    if (look !== "listening") voice(0)
  }
  showRest()
  // Escape cancels from anywhere while a dictation is running; the main process holds the key for that long.
  const busyNow = BUSY.has(state)
  if (busyNow !== busyTold) {
    busyTold = busyNow
    api.setBusy(busyNow)
  }
  const kind = state === "listening" ? "talk" : busyNow ? "think" : "rest"
  if (kind !== kindTold) api.orbKind((kindTold = kind))
  const showResult = !chooserOpen && hasPrompt && (state === "result" || state === "error")
  chooser.hidden = !chooserOpen
  result.hidden = !showResult
  line.hidden = chooserOpen || showResult

  const name = focusState.name
  const words = {
    idle: stateMessage || (hasKey ? "" : "Add your OpenRouter key in Settings first."),
    listening: rec?.latched ? "Listening. Press Enter when you're done." : "Listening. Let go when you're done.",
    transcribing: "Turning your voice into text",
    rewriting: focusState.on && focusState.brief === "loading" ? `Reading ${name} first` : focusState.on ? `Writing your prompt for ${name}` : "Writing your prompt",
    result: "",
    error: stateMessage || "Something went wrong.",
  }[state]
  // With nothing else to say, the idle line tells about the project. Claude needs about 20 seconds to read a
  // newly chosen one, and without a sign that looks like nothing is happening.
  const reading = state === "idle" && !words && focusState.on && focusState.brief === "loading"
  const said = reading ? `Reading ${name}. About 20 seconds, once.` : words || (state === "idle" ? focusNote : "")
  line.classList.toggle("busy", reading)
  line.classList.toggle("shimmer", reading || state === "transcribing" || state === "rewriting")
  if (state === "idle" && !said) hint()
  else if (line.textContent !== said) line.textContent = said

  // The remark and "What I heard" come in after the text, never during. They hold their place from the
  // start, unseen, so nothing moves when the text has landed.
  const settled = look === "result"
  note.hidden = !noteText
  note.classList.toggle("ghost", look === "rewriting")
  note.textContent = noteText
  heardBtn.hidden = state === "error" // there the prompt area already shows the spoken words
  heardBtn.classList.toggle("ghost", !settled)
  if (heardBtn.hidden || !settled) heard.hidden = true

  label.textContent = { idle: "Ready", listening: elapsed(), transcribing: "Thinking", rewriting: "Writing", result: pasted ? "Pasted" : "Copied", error: "Didn't work" }[look]
  const icon = { idle: "mic", listening: "stop", transcribing: "x", rewriting: "x", result: "copy", error: retryStep ? "retry" : "mic" }[look]
  if (action.dataset.icon !== icon && !(icon === "copy" && action.dataset.icon === "check")) action.dataset.icon = icon
  action.setAttribute("aria-label", ACTION_NAMES[action.dataset.icon])

  // Only the logo shows while you talk and while it thinks; the card opens when there is something to read.
  // This comes last: what the card is going to show is in it by now, so it can open at its final size.
  if (inOrb() && !atRest && (chooserOpen || !busyNow)) openCard()
}

// The card's height follows what is inside it, smoothly (CSS animates the height).
function syncHeight() {
  const h = inner.offsetHeight
  content.classList.toggle("scroll", h > MAX_CONTENT)
  content.style.height = Math.min(h, MAX_CONTENT) + "px"
}
new ResizeObserver(syncHeight).observe(inner)

// A prompt longer than the card: keep the letter being revealed in view.
function follow(letter) {
  if (!content.classList.contains("scroll")) return
  const edge = content.getBoundingClientRect().bottom - 10
  const bottom = letter.getBoundingClientRect().bottom
  if (bottom > edge) content.scrollTo({ top: content.scrollTop + (bottom - edge) + 52, behavior: "smooth" })
}

// ---------- recording ----------

// latched: it goes on until you say so, not until a key is let go. shape: "orb" shows nothing but the logo.
async function startListening(latched = false, shape = "card") {
  atRest = false
  ball.play(null) // if it was still shaking its head about the last time
  closeChooser()
  document.activeElement?.blur() // no button keeps the keyboard, so the keys only control the recording
  const mine = ++run
  retryStep = null
  hasPrompt = false
  noteText = ""
  rec = { startedAt: performance.now(), latched, stopRequested: false, cancelled: false }
  const session = rec
  setMode(shape)
  setState("listening")
  let stream
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
  } catch {
    if (mine !== run) return
    rec = null
    return setState("error", "I can't reach the microphone. Check Windows Settings > Privacy > Microphone > desktop apps.")
  }
  if (mine !== run || session.cancelled) return stream.getTracks().forEach((t) => t.stop())

  session.stream = stream
  session.chunks = []
  session.recorder = new MediaRecorder(stream, { mimeType: "audio/webm;codecs=opus", audioBitsPerSecond: 48000 })
  session.recorder.ondataavailable = (e) => e.data.size && session.chunks.push(e.data)
  session.recorder.onstop = () => finishRecording(session, mine)
  session.recordingSince = performance.now()
  session.recorder.start()

  // The Bars follow the real voice.
  session.ctx = new AudioContext()
  const analyser = session.ctx.createAnalyser()
  analyser.fftSize = 512
  session.ctx.createMediaStreamSource(stream).connect(analyser)
  const samples = new Uint8Array(analyser.fftSize)
  const meter = () => {
    if (rec !== session) return
    analyser.getByteTimeDomainData(samples)
    let sum = 0
    for (const v of samples) sum += ((v - 128) / 128) ** 2
    voice(Math.sqrt(sum / samples.length) * 5)
    requestAnimationFrame(meter)
  }
  meter()
  session.timer = setTimeout(() => rec === session && stopListening(), MAX_RECORDING)
  if (session.stopRequested) stopListening()
}

function stopListening(cancel = false) {
  const session = rec
  if (!session) return
  session.cancelled = cancel
  if (!session.recorder) {
    // The microphone has not answered yet.
    if (cancel) { rec = null; setState("idle") } else session.stopRequested = true
    return
  }
  if (session.recorder.state !== "inactive") session.recorder.stop()
}

async function finishRecording(session, mine) {
  clearTimeout(session.timer)
  session.stream.getTracks().forEach((t) => t.stop())
  session.ctx?.close()
  const length = performance.now() - session.recordingSince
  if (rec === session) rec = null
  if (mine !== run) return
  if (session.cancelled) return setState("idle")
  if (length < TOO_SHORT) {
    const asOrb = inOrb()
    setState("idle", asOrb ? "" : "That was too short. Hold the keys while you talk.")
    if (!asOrb || !inOrb()) return
    ball.play("nothing")
    return leave(SHAKE)
  }
  const audio = await new Blob(session.chunks, { type: "audio/webm" }).arrayBuffer()
  transcribe(audio, mine)
}

function cancelRun() {
  if (state === "listening") return stopListening(true)
  if (state === "result") return reveal.skip() // only the reveal is left: show the rest at once
  run++
  api.cancel()
  setState("idle")
}

// ---------- the two steps ----------

async function transcribe(audio, mine) {
  setState("transcribing")
  const answer = await api.transcribe(audio)
  if (mine !== run) return
  if (answer.cancelled) return setState("idle")
  if (answer.error) {
    retryStep = () => transcribe(audio, mine)
    return setState("error", answer.error)
  }
  if (!answer.text) {
    if (inOrb()) {
      ball.play("nothing") // first the orb says so, then the card
      await new Promise((done) => setTimeout(done, SHAKE))
      if (mine !== run) return
    }
    return setState("idle", "I didn't hear any words. Try again.")
  }
  transcript = answer.text
  rewrite(mine)
}

// The prompt arrives in three moves: begin, pieces of text as the model writes them, end. The pieces are only
// collected. The text goes on the page when all of it is here, so the card opens once, at its final size:
// it grows upward, and a card growing line by line would push the text around.
function beginPrompt() {
  reveal.reset()
  content.scrollTop = 0
  promptText = ""
  streamed = ""
  hasPrompt = false
  noteText = ""
  heard.textContent = transcript
  heard.hidden = true
  heardBtn.textContent = "What I heard"
  heardBtn.setAttribute("aria-expanded", "false")
  setState("rewriting")
}

function showPiece(piece) {
  if (state === "rewriting") streamed += piece
}

function endPrompt(text, remark = "", wasPasted = false) {
  const full = text || streamed
  const wasOrb = inOrb()
  reveal.reset()
  content.scrollTop = 0
  reveal.add(full)
  reveal.finish()
  promptText = full
  hasPrompt = true
  noteText = remark
  pasted = Boolean(wasPasted)
  sweeping = true
  setState("result") // from the logo, this opens the card (see render)
  api.setLinger(true) // the prompt is already pasted: if you press Enter or click elsewhere now, the card leaves
  if (!wasOrb) reveal.hold(320) // the card was open already: let it finish growing before the letters start
  const mine = run
  const land = () => {
    if (mine !== run || state !== "result" || !sweeping) return
    sweeping = false
    showTick()
    leaveAfter(6000)
  }
  reveal.whenLanded(land)
  setTimeout(land, 8000) // whatever happens to the animation, the window does not stay on "Writing"
}

// The round button shows a tick for a moment, then offers to copy again.
function showTick() {
  action.dataset.icon = "check"
  render()
  setTimeout(() => {
    if (action.dataset.icon !== "check") return
    action.dataset.icon = ""
    render()
  }, 1400)
}

async function rewrite(mine, again = false) {
  beginPrompt()
  const answer = await api.rewrite(transcript, again)
  if (mine !== run) return
  if (answer.cancelled) return setState("idle")
  if (answer.error) {
    // The spoken words are not lost: show them and put them on the clipboard.
    api.copy(transcript)
    reveal.reset()
    promptEl.textContent = transcript
    promptText = transcript
    hasPrompt = true
    noteText = `${answer.error} Your own words were copied instead.`
    retryStep = () => rewrite(mine, again)
    return setState("error")
  }
  endPrompt(answer.text, focusState.on && !answer.usedBrief ? `Written without ${focusState.name}. Hover the folder to see why.` : "", answer.pasted)
}

api.onChunk(showPiece)

// ---------- keys, hotkey, window ----------

api.onHotkey(() => {
  if (state === "listening") return stopListening()
  if (state === "transcribing" || state === "rewriting") return
  startListening(false, tracking ? "orb" : "card") // dictating with the shortcut: nothing but the logo
})
api.onTalk(() => !BUSY.has(state) && startListening(true, "orb")) // "Start talking" in the menu

// The main process watches the shortcut's keys and says when you let go, and how long you held them.
api.onHotkeyUp((held) => {
  if (state !== "listening" || !rec || rec.latched) return
  if (held < TAP) {
    rec.latched = true // a quick tap: keep listening until the shortcut is pressed again
    render()
  } else stopListening()
})
api.onCancelKey(() => BUSY.has(state) && cancelRun())

// Only used when the main process cannot watch the keys: then this window has the keyboard while you talk.
window.addEventListener("keyup", (e) => {
  if (tracking || state !== "listening" || !rec || rec.latched) return
  if (e.key !== " " && e.key !== "Control" && e.key !== "Shift" && e.key !== "Alt") return
  if (performance.now() - rec.startedAt < TAP) {
    rec.latched = true
    render()
  } else stopListening()
})

window.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    e.preventDefault()
    if (chooserOpen && !fromOrb) return closeChooser()
    if (BUSY.has(state)) return cancelRun()
    return leave()
  }
  if (e.key === "Enter" && state === "listening" && rec?.latched) {
    e.preventDefault() // otherwise Enter would also press whichever button was clicked last
    stopListening()
  }
})

api.onBlur(() => !BUSY.has(state) && leave())
const forgetOldNews = () => {
  if (state !== "error" && state !== "idle") return
  state = "idle"
  stateMessage = ""
}
api.onShown((reason) => {
  stay()
  forgetOldNews()
  atRest = reason === "rest"
  showRest()
  const dictating = reason === "talk" || (reason === "hotkey" && tracking)
  setMode(dictating || atRest ? "orb" : "card", true)
  if (!dictating) render() // with the shortcut, the recording that starts right now draws the first picture
  shell.classList.remove("enter")
  void shell.offsetWidth
  shell.classList.add("enter")
  if (inOrb()) tagFollows("orb")
})
// The orb was resting on the screen and you opened Dev'sword: the card opens out of it.
api.onWake(() => {
  stay()
  if (!atRest) return
  atRest = false
  forgetOldNews()
  render()
})
api.onRest(() => orbAlways && !atRest && !BUSY.has(state) && goToRest())
// Something was changed in Settings.
api.onInfo((next) => {
  const stayed = orbAlways
  useInfo(next)
  if (stayed && !orbAlways && atRest) leave() // "only when I talk": the resting orb goes away
  else if (!atRest) render()
})
function useInfo(next) {
  hotkey = next.hotkey
  hasKey = next.hasKey
  tracking = Boolean(next.tracking)
  orbAlways = Boolean(next.orbAlways)
}

// The round button does the one thing that makes sense right now.
action.addEventListener("click", () => {
  const icon = action.dataset.icon
  if (icon === "mic") return startListening(true)
  if (icon === "stop") return stopListening()
  if (icon === "x") return cancelRun()
  if (icon === "retry") return retryStep && retryStep()
  api.copy(promptText)
  showTick()
})

heardBtn.addEventListener("click", () => {
  heard.hidden = !heard.hidden
  heardBtn.textContent = heard.hidden ? "What I heard" : "Hide what I heard"
  heardBtn.setAttribute("aria-expanded", String(!heard.hidden))
})

// Clicks pass through the transparent part of the window; only the card catches them.
let interactive = false
const setInteractive = (yes) => {
  if (yes === interactive) return
  interactive = yes
  api.setInteractive(yes)
}
const catches = (target) => Boolean(drag || target?.closest?.("#card, .orb"))
window.addEventListener("mousemove", (e) => {
  // The browser also reports a "move" when something changes under a mouse that is standing still.
  const really = e.screenX !== mouse.sx || e.screenY !== mouse.sy
  mouse = { x: e.clientX, y: e.clientY, sx: e.screenX, sy: e.screenY, at: really ? performance.now() : mouse.at }
  setInteractive(catches(e.target))
  if (inOrb()) feelMouse()
}, true)
document.addEventListener("mouseleave", () => {
  mouse.x = NaN
  feelMouse()
  setInteractive(false)
})
// The shape changed: look again at what is under the mouse, which may not have moved.
function syncInteractive() {
  setInteractive(Number.isNaN(mouse.x) ? false : catches(document.elementFromPoint(mouse.x, mouse.y)))
}

// ---------- putting it where you want it ----------
// Take the logo (or the card, by any part of it that is not a button or text) and drag. The main process moves
// the window with the mouse; when you let go it rests at the left, the middle or the right of the screen, at
// the height you left it, and remembers that. The main process then says where the disc now sits in the card.
const stage = document.querySelector(".stage")
let drag = null // { x, y, moving } while the mouse button is down on something that can be dragged

function applyPlace(place) {
  shell.classList.add("no-anim")
  shell.dataset.side = place.side
  stage.classList.toggle("top", Boolean(place.top))
  void shell.offsetWidth
  shell.classList.remove("no-anim")
}
api.onPlace(applyPlace)

const canGrab = (target) => Boolean(target.closest && (target.closest(".orb") || (target.closest("#card") && !target.closest("button, #prompt, #heard, .chooser-list"))))
document.addEventListener("pointerdown", (e) => {
  if (e.button !== 0 || !canGrab(e.target)) return
  drag = { x: e.screenX, y: e.screenY, moving: false, orb: Boolean(e.target.closest(".orb")) }
  if (drag.orb) ball.press(true)
  try {
    e.target.setPointerCapture(e.pointerId) // keep getting the mouse even if it outruns the window
  } catch {}
})
document.addEventListener("pointermove", (e) => {
  if (!drag) return
  const dx = e.screenX - drag.x, dy = e.screenY - drag.y
  if (!drag.moving) {
    if (Math.hypot(dx, dy) < 5) return // a click that wobbled is still a click
    drag.moving = true
    stay()
    shell.classList.add("dragging")
    tagger.hush()
    api.dragStart()
  }
  api.dragMove(dx, dy)
})
function drop(e) {
  const clicked = drag && drag.orb && !drag.moving && e.type === "pointerup"
  if (drag && drag.moving) {
    shell.classList.remove("dragging")
    api.dragEnd({ mode: shell.dataset.mode, height: card.offsetHeight })
    if (stayFor && !BUSY.has(state)) leaveAfter(stayFor) // an outcome on a timer starts its time again
    if (inOrb()) tagFollows("orb")
  }
  if (drag?.orb) ball.press(false, clicked && state !== "transcribing" && state !== "rewriting")
  drag = null
  if (clicked) clickOrb()
}
document.addEventListener("pointerup", drop)
document.addEventListener("pointercancel", drop)

// ---------- Focus: the toggle, the folder chip, the chooser ----------

const toggle = focusToggle($("focus"), async (wanted) => {
  if (wanted && !focusState.folder) return openChooser()
  if (!wanted) closeChooser()
  applyFocus(await api.focusSet(wanted))
  watched = focusState.folder
})

// A remark about the project that stays on the idle line for a while.
function tellFocus(text, ms = 0) {
  clearTimeout(focusNoteTimer)
  focusNote = text || ""
  if (!focusNote) return
  focusNoteTimer = setTimeout(() => {
    focusNote = ""
    render()
  }, ms)
}

function applyFocus(next, animate = true) {
  const sameProject = next.on && next.folder === focusState.folder
  const wasReading = sameProject && focusState.brief === "loading"
  focusState = next
  // The wait for Claude's description of the project ends here: say how it went.
  if (!sameProject) tellFocus("") // what was said about another project is old news
  else if (wasReading && next.brief === "ready") tellFocus(`${next.name} is ready.`, 2500)
  else if (wasReading && next.brief === "failed") tellFocus(next.briefError, 8000)
  toggle.set(next.on, animate)
  folderBtn.hidden = !next.on
  folderBtn.classList.toggle("loading", next.brief === "loading")
  folderBtn.classList.toggle("failed", next.brief === "failed")
  folderName.textContent = next.brief === "loading" ? `Reading ${next.name}…` : next.name || ""
  folderBtn.title = next.brief === "failed" ? `${next.briefError} Until then, prompts are written without the project.` : next.folder || ""
  render()
  if (menuOpen) watched = next.folder // the switch in the orb's menu
  if (!next.on) tagger.hush()
  else if (wasReading && next.folder === watched) {
    if (next.brief === "ready") say(`${next.name} is ready`)
    else if (next.brief === "failed") say(`${next.name} could not be read`, { ms: 5000 })
  }
}
api.onFocusStatus((next) => applyFocus(next))
folderBtn.addEventListener("click", () => (chooserOpen ? closeChooser() : openChooser()))

const INTO_ICON = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M6 3l5 5-5 5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>'
const TICK_ICON = '<svg class="tick" viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path d="M3.4 8.4l3 3 6.2-6.6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>'

function row(item, canEnter) {
  const el = document.createElement("div")
  el.className = "row"
  const main = document.createElement("button")
  main.type = "button"
  main.className = "row-main"
  const tile = document.createElement("span")
  let sum = 0
  for (const ch of item.name) sum += ch.codePointAt(0)
  tile.className = "tile t" + (sum % 5)
  tile.textContent = [...item.name][0] || "?"
  const name = document.createElement("span")
  name.textContent = item.name
  main.append(tile, name)
  if (item.path === focusState.folder) main.insertAdjacentHTML("beforeend", TICK_ICON)
  main.title = `Use ${item.name}`
  main.addEventListener("click", () => choose(item.path))
  el.appendChild(main)
  if (canEnter) {
    const into = document.createElement("button")
    into.type = "button"
    into.className = "icon-btn"
    into.innerHTML = INTO_ICON
    into.setAttribute("aria-label", `Look inside ${item.name}`)
    into.title = "Look inside"
    into.addEventListener("click", () => browse(item.path))
    el.appendChild(into)
  }
  return el
}

function group(text) {
  const el = document.createElement("div")
  el.className = "group"
  el.textContent = text
  return el
}

async function browse(dir, recents = !dir) {
  listing = await api.foldersList(dir)
  chooserWhere.textContent = `in ${listing.name}`
  chooserWhere.title = listing.path
  upBtn.disabled = !listing.parent
  chooserList.textContent = ""
  if (recents && focusState.recents.length) {
    chooserList.appendChild(group("Recent"))
    for (const item of focusState.recents.slice(0, 5)) chooserList.appendChild(row(item, false))
    chooserList.appendChild(group("All"))
  }
  for (const item of listing.dirs) chooserList.appendChild(row(item, true))
  if (!listing.dirs.length) {
    const empty = document.createElement("div")
    empty.className = "empty"
    empty.textContent = "No folders inside this one."
    chooserList.appendChild(empty)
  }
  chooserList.scrollTop = 0
}

async function openChooser() {
  if (BUSY.has(state)) return
  await browse(null)
  chooserOpen = true
  content.scrollTop = 0
  render()
}
function closeChooser() {
  if (!chooserOpen) return
  const alone = fromOrb // there is nothing else in the card
  chooserOpen = fromOrb = false
  render()
  if (alone) leave()
}
async function choose(dir) {
  applyFocus(await api.foldersChoose(dir))
  watched = focusState.folder
  if (!fromOrb) return closeChooser() // you were on the card: it stays, and its folder says what happens
  news = true
  leave()
}
upBtn.addEventListener("click", () => listing?.parent && browse(listing.parent))
useHere.addEventListener("click", () => listing && choose(listing.path))

// ---------- start ----------

;(async () => {
  useInfo(await api.info())
  applyFocus(await api.focusGet(), false)
  render()
  syncHeight()
})()
