// Words: names Dev'sword should always spell right. A name alone is enough: the voice service listens for it, and the
// prompt spells it that way. For a stubborn one, click it and add what it gets heard as.
let editing = null // the id of the word being changed
let freshWord = null // the one just added

const openWords = () => {
  editing = null
  freshWord = null
  drawWords(true)
  $("newWord").value = ""
  $("addWordBtn").disabled = true
  $("newWord").focus({ preventScroll: true })
}

function drawWords(always = false) {
  if ($("wordsView").hidden) return
  const box = $("words")
  const drawn = JSON.stringify([state.words, editing])
  if (!always && box.dataset.drawn === drawn) return
  box.dataset.drawn = drawn
  box.textContent = ""
  for (const word of state.words) box.append(word.id === editing ? drawEditor(word) : drawWord(word))
  if (!state.words.length) box.append(make("p", { class: "tip", text: "No names yet." }))
}

function drawWord(word) {
  const remove = make("button", { class: "icon-btn", html: ICON.x, "aria-label": `Remove ${word.right}`, title: "Remove" })
  remove.addEventListener("click", async (e) => {
    e.stopPropagation()
    await act("word:remove", word.id)
    toast(`${word.right} removed.`, "Undo", () => act("word:add", { right: word.right, heard: word.heard }))
  })
  const heard = word.heard.length
    ? make("span", { class: "heard-as" }, "not ", ...word.heard.flatMap((way, i) => (i ? [", ", make("i", { text: way })] : [make("i", { text: way })])))
    : make("span", { class: "heard-as hint", text: "Heard wrong? Click to add how" })
  const change = make("button", { class: "word-main" }, make("b", { text: word.right }), heard)
  change.addEventListener("click", () => {
    editing = word.id
    drawWords()
  })
  return make("div", { class: word.id === freshWord ? "word fresh" : "word" }, change, remove)
}

function drawEditor(word) {
  const right = make("input", { class: "field", maxlength: "80", "aria-label": "The right spelling", autocomplete: "off", spellcheck: "false" })
  const heard = make("input", { class: "field", "aria-label": "What it gets heard as", placeholder: "What it hears, like: dev's word, dev sword", autocomplete: "off", spellcheck: "false" })
  right.value = word.right
  heard.value = word.heard.join(", ")
  const save = make("button", { class: "btn main", text: "Save" })
  save.type = "submit"
  const cancel = make("button", { class: "btn", text: "Cancel" })
  const done = () => {
    editing = null
    drawWords(true)
  }
  cancel.addEventListener("click", done)
  const form = make("form", { class: "word edit" }, right, heard, cancel, save)
  form.addEventListener("keydown", (e) => e.key === "Escape" && done())
  form.addEventListener("submit", async (e) => {
    e.preventDefault()
    if (!right.value.trim()) return
    editing = null
    await act("word:change", { id: word.id, right: right.value, heard: heard.value.split(",") })
    drawWords(true)
  })
  requestAnimationFrame(() => heard.focus())
  return form
}

$("newWord").addEventListener("input", () => ($("addWordBtn").disabled = !$("newWord").value.trim()))
$("addWord").addEventListener("submit", async (e) => {
  e.preventDefault()
  const right = $("newWord").value.trim()
  if (!right) return
  $("newWord").value = ""
  $("addWordBtn").disabled = true
  const answer = await api.act("word:add", { right })
  freshWord = answer.word
  update(answer.state)
  freshWord = null
  $("newWord").focus()
})
