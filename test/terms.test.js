// npm test: the lookup of developer words (src/main/terms.js) and how the rewrite gets them. No internet needed.
const test = require("node:test")
const assert = require("node:assert/strict")
const { createTerms, findTerms } = require("../src/main/terms")
const { buildMessages, pickTerms, rewrite } = require("../src/main/openrouter")

const LIST = [
  { t: "coyote time", a: ["ledge forgiveness"], k: "game", d: "a jump still works just after leaving a ledge", s: ["when he walks off the edge I should still be able to jump", "on peut encore sauter juste après le bord"] },
  { t: "toast", a: ["snackbar"], k: "interface", d: "a short message that goes away by itself", s: ["a small message in the corner that disappears alone", "un petit message en bas qui part tout seul"] },
  { t: "stagger", a: [], k: "motion", d: "items animate one after another with a small delay", s: ["the cards should come one after the other", "les cartes arrivent l'une après l'autre"] },
]
const found = (said) => createTerms(LIST).find(said).map((term) => term.t)

test("finds a word by its description, in English and in French", () => {
  assert.equal(found("the player walks off an edge and I still want to jump")[0], "coyote time")
  assert.equal(found("un petit message qui part tout seul")[0], "toast")
})

test("different forms of a word meet: cards and card, arrive and arrivent", () => {
  assert.equal(found("every card comes after the other card")[0], "stagger")
  assert.equal(found("chaque carte arrive après l'autre")[0], "stagger")
})

test("a message with several wishes gets words for each of them", () => {
  const terms = found("the cards should come one after the other when it opens. and when I save show a small message in the corner that goes away")
  assert.ok(terms.includes("stagger") && terms.includes("toast"), terms.join(", "))
})

test("nothing said, or only filler, gives nothing", () => {
  for (const said of ["", "   ", "um so yeah", null, undefined]) assert.deepEqual(found(said), [])
})

test("the library in the app: every entry is complete and no word is there twice", () => {
  const list = require("../src/main/terms.json")
  assert.ok(list.length > 500, `only ${list.length} words`)
  const seen = new Set()
  for (const entry of list) {
    assert.ok(entry.t && entry.d && Array.isArray(entry.a) && entry.s.length >= 3, `incomplete: ${JSON.stringify(entry).slice(0, 120)}`)
    assert.ok(!seen.has(entry.t.toLowerCase()), `twice: ${entry.t}`)
    seen.add(entry.t.toLowerCase())
  }
})

test("the lookup stays small and quick, also for a very long message", () => {
  const long = "the enemies walk back and forth and the menu should stay on top when I scroll, ".repeat(60)
  findTerms("warm up")
  const start = performance.now()
  const terms = findTerms(long)
  assert.ok(performance.now() - start < 400, `took ${Math.round(performance.now() - start)} ms`)
  assert.ok(terms.length > 0 && terms.length <= 48, `${terms.length} words`)
})

// Stands in for OpenRouter: answers the question about the words, then the rewrite, and keeps what was asked.
async function withAnswers(pick, run) {
  const real = globalThis.fetch
  const asked = []
  globalThis.fetch = async (url, options) => {
    const body = JSON.parse(options.body)
    asked.push(body)
    if (body.stream) return new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: "<prompt>Done.</prompt>" } }] })}\n\ndata: [DONE]\n`)
    return pick(options.signal)
  }
  try {
    return { result: await run(), asked }
  } finally {
    globalThis.fetch = real
  }
}
const answer = (content) => () => Response.json({ choices: [{ message: { content } }] })
const SAID = "the cards should come one after the other with a small delay"
const plain = buildMessages(SAID, null, [])[0].content

test("only words that were looked up are picked, three at most, each once", async () => {
  const [one, two, three, four] = findTerms(SAID).map((term) => term.t)
  const pick = async (content) => (await withAnswers(answer(content), () => pickTerms({ transcript: SAID }))).result
  assert.deepEqual(await pick(`${one.toUpperCase()}; made-up word;${two}; ${one}`), [one, two])
  assert.deepEqual(await pick([one, two, three, four].join("; ")), [one, two, three])
  assert.deepEqual(await pick("none"), [])
})

test("the rewrite hears the picked words without their meaning, and nothing at all when none fits", async () => {
  const term = findTerms(SAID)[0]
  const { asked, result } = await withAnswers(answer(term.t), () => rewrite({ transcript: SAID, brief: null, words: [] }))
  assert.equal(result, "Done.")
  assert.ok(asked[1].messages[0].content.includes(term.t) && !asked[1].messages[0].content.includes(term.d))
  const none = await withAnswers(answer("none"), () => rewrite({ transcript: SAID, brief: null, words: [] }))
  assert.equal(none.asked[1].messages[0].content, plain)
})

test("the prompt is still written when picking the words fails or never answers", async () => {
  const never = (signal) => new Promise((_, stop) => signal.addEventListener("abort", () => stop(signal.reason)))
  for (const pick of [() => { throw new Error("no internet") }, () => new Response("busy", { status: 429 }), answer(null), never]) {
    const { asked, result } = await withAnswers(pick, () => rewrite({ transcript: SAID, brief: null, words: [] }))
    assert.equal(result, "Done.")
    assert.equal(asked[1].messages[0].content, plain)
  }
})
