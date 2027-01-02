// npm test: how the models are asked and what is taken from their answers. No internet needed.
const test = require("node:test")
const assert = require("node:assert/strict")
const { onlyPrompt, rewrite, transcribe } = require("../src/main/openrouter")

const { recording } = require("./recording")

const DEEPSEEK = "deepseek/deepseek-v4.1-flash-1214"
const written = (text) => new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\ndata: [DONE]\n`)

// Stands in for OpenRouter; `answers` are given one after the other. Returns what was asked.
const ask = (model, ...answers) => askFor("make the title bigger", model, ...answers)
async function askFor(transcript, model, ...answers) {
  const real = globalThis.fetch
  const asked = []
  globalThis.fetch = async (url, options) => {
    asked.push(JSON.parse(options.body))
    return answers.shift()
  }
  try {
    return { asked, text: await rewrite({ apiKey: "secret", model, transcript, brief: null, words: [], terms: [] }) }
  } finally {
    globalThis.fetch = real
  }
}

test("only what is between the tags is the prompt, however the tags are written", () => {
  assert.equal(onlyPrompt("<prompt>Do it.</prompt>"), "Do it.")
  assert.equal(onlyPrompt("<Prompt>\nDo it.\n</Prompt>"), "Do it.")
  assert.equal(onlyPrompt("İ think it is French.\n<PROMPT>Do it.</prompt> Done."), "Do it.")
  assert.equal(onlyPrompt("<prompt>No.</prompt> Sorry: <prompt>Yes.</prompt>"), "Yes.")
  assert.equal(onlyPrompt("Do it."), "Do it.")
})

test("DeepSeek is asked not to think first, at a cheap company that keeps nothing", async () => {
  const { asked, text } = await ask(DEEPSEEK, written("<Prompt>Make the title bigger.</Prompt>"))
  assert.equal(text, "Make the title bigger.")
  assert.deepEqual(asked[0].reasoning, { enabled: false })
  assert.equal(asked[0].provider.data_collection, "deny")
  assert.ok(asked[0].provider.max_price.prompt > 0)
  assert.ok(!JSON.stringify(asked[0]).includes("secret"))
})

test("when nobody offers DeepSeek at that price, it is asked again without the limit", async () => {
  const { asked, text } = await ask(DEEPSEEK, new Response("{}", { status: 404 }), written("<prompt>Done.</prompt>"))
  assert.equal(text, "Done.")
  assert.equal(asked.length, 2)
  assert.equal(asked[1].provider.max_price, undefined)
  assert.equal(asked[1].provider.data_collection, "deny")
})

test("a long text you typed has room for a long prompt; a dictation is asked as before", async () => {
  const short = await ask(DEEPSEEK, written("<prompt>Done.</prompt>"))
  assert.equal(short.asked[0].max_tokens, 1200)
  const long = await askFor("make it blue ".repeat(900), DEEPSEEK, written("<prompt>Done.</prompt>"))
  assert.ok(long.asked[0].max_tokens >= 5000)
})

test("another model is asked as before", async () => {
  const { asked } = await ask("anthropic/claude-haiku-5.5", written("<prompt>Done.</prompt>"))
  assert.equal(asked[0].provider, undefined)
  assert.equal(asked[0].reasoning, undefined)
})

test("Microsoft's speech model gets Ogg and the names; ElevenLabs gets the recording as it is", async () => {
  const real = globalThis.fetch
  const asked = []
  globalThis.fetch = async (url, options) => {
    asked.push(JSON.parse(options.body))
    return Response.json({ text: " Hello. " })
  }
  try {
    const audio = recording([Buffer.from([0x78, 1, 2, 3])])
    const words = [{ right: "Lumen" }, { right: "Pi" }]
    assert.equal(await transcribe({ model: "microsoft/mai-transcribe-2.5", audio, words }), "Hello.")
    assert.equal(asked[0].input_audio.format, "ogg")
    assert.equal(Buffer.from(asked[0].input_audio.data, "base64").toString("latin1", 0, 4), "OggS")
    assert.deepEqual(asked[0].keyterms, ["Lumen"]) // two letters are too short to listen for
    await transcribe({ model: "elevenlabs/scribe-v2", audio, words })
    assert.deepEqual(asked[1].input_audio, { data: audio.toString("base64"), format: "webm" })
    await transcribe({ model: "microsoft/mai-transcribe-2.5", audio: Buffer.from("something else"), words })
    assert.equal(asked[2].input_audio.format, "webm")
  } finally {
    globalThis.fetch = real
  }
})
