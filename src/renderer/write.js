// The box above your prompts: write what you want instead of saying it. Enter has it rewritten; the prompt opens right
// below, already copied. When that fails, your text is still in the box.
const writeText = $("writeText")
let problem = "" // why the last one was not written
let draftTimer = 0

function drawWrite() {
  const project = state.projects.find((one) => one.path === where) || (state.focus.on && state.projects.find((one) => one.path === state.focus.folder))
  const reading = sending && project && state.focus.on && project.path === state.focus.folder && state.focus.brief === "loading"
  $("write").classList.toggle("sending", sending)
  writeText.readOnly = sending
  $("writeBtn").disabled = sending || !writeText.value.trim()
  $("writeBtn").textContent = sending ? "Writing…" : "Rewrite"
  logo.set(sending ? "think" : "idle")
  // On "All prompts" nothing else says that the project in focus counts here too.
  const chip = $("writeFor")
  chip.hidden = !project || where !== "all"
  if (!chip.hidden) chip.replaceChildren(tile(project.name), project.name)
  const hint = $("writeHint")
  hint.textContent = problem || (reading ? `Reading ${project.name} first. About 20 seconds, once.` : writeText.value && !sending ? "Shift + Enter for a new line" : "")
  hint.classList.toggle("bad", Boolean(problem))
}

async function send() {
  const text = writeText.value.trim()
  if (sending || !text) return
  clearTimeout(draftTimer)
  sending = true
  problem = ""
  drawWrite()
  const answer = await act("prompt:write", { text, page: where })
  sending = false
  problem = answer.error || ""
  const tall = $("write").offsetHeight
  if (answer.id) {
    writeText.value = ""
    $("search").value = "" // or the new one could stay hidden
    opened = answer.id
    showSaid = false
  }
  drawWrite()
  redraw(drawList) // also what arrived while this one was being written
  if (!answer.id) return
  // The box gets small again while the prompt opens under it: one movement.
  glide($("write"), tall)
  const one = document.querySelector(`.p[data-id="${answer.id}"]`)
  if (one) {
    one.classList.add("fresh")
    glide(one, 0)
  }
  toast("Copied. Paste it where you need it.")
}

$("write").addEventListener("submit", (e) => {
  e.preventDefault()
  send()
})
writeText.addEventListener("keydown", (e) => {
  if (e.key !== "Enter" || e.shiftKey || e.isComposing) return
  e.preventDefault()
  send()
})
// Closing the window does not lose what you were writing: the main process holds on to it.
const saveDraft = () => {
  clearTimeout(draftTimer)
  if (!sending) api.act("draft", writeText.value)
}
writeText.addEventListener("input", () => {
  problem = ""
  drawWrite()
  clearTimeout(draftTimer)
  draftTimer = setTimeout(saveDraft, 400)
})
writeText.addEventListener("blur", saveDraft)
$("write").addEventListener("mousedown", (e) => {
  if (e.target.closest("button, textarea")) return
  e.preventDefault() // a click anywhere in the box is a click in the text
  writeText.focus()
})
