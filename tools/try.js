// Test helper, not part of the app: sends one recording through the real pipeline (speech to text, then
// the rewrite) and prints what came back and how the text arrived. Run with:  node tools/try.js <file.webm>
const fs = require("node:fs")
const path = require("node:path")
const openrouter = require("../src/main/openrouter")

const config = { sttModel: "microsoft/mai-transcribe-2.5", rewriteModel: "deepseek/deepseek-v4.1-flash-1214", ...JSON.parse(fs.readFileSync(path.join(__dirname, "..", "config.json"), "utf8")) }

;(async () => {
  const file = process.argv[2]
  let transcript = process.argv[3]
  if (file && file !== "-") {
    const t0 = Date.now()
    transcript = await openrouter.transcribe({ apiKey: config.apiKey, model: config.sttModel, audio: fs.readFileSync(file) })
    console.log(`HEARD (${Date.now() - t0} ms): ${transcript}`)
  }
  const t1 = Date.now()
  const pieces = []
  const text = await openrouter.rewrite({
    apiKey: config.apiKey,
    model: config.rewriteModel,
    transcript,
    brief: null,
    onText: (piece) => pieces.push([Date.now() - t1, piece.length]),
  })
  console.log(`\nPROMPT (${Date.now() - t1} ms, first text after ${pieces[0]?.[0]} ms, ${pieces.length} pieces):\n${text}`)
  console.log("\nARRIVAL (ms:letters) " + pieces.map(([ms, n]) => `${ms}:${n}`).join(" "))
})().catch((error) => {
  console.error("FAILED:", error.message)
  process.exit(1)
})
