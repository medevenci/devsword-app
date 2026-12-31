// Test helper, not part of the app: does the library of developer words (src/main/terms.json) help? Uses the sentences
// in terms-samples.js. Plain node, touches nothing of the running app.
//   node tools/terms-try.js                      is the right word looked up? (no internet, no cost)
//   node tools/terms-try.js --rewrite [--runs N] the real rewrite as well, without and with the library
const openrouter = require("../src/main/openrouter")
const { findTerms } = require("../src/main/terms")
const { loadConfig } = require("../src/main/config")
const { FIND, LEAVE } = require("./terms-samples")

const args = process.argv.slice(2)
const runs = args.includes("--runs") ? Math.max(1, Number(args[args.indexOf("--runs") + 1]) || 1) : 2
const names = (term) => [term.t, ...(term.a || [])].join(" / ")

const missing = []
let slowest = 0
for (const [kind, said, word] of FIND) {
  const start = performance.now()
  const terms = findTerms(said)
  if (missing.length || kind) slowest = Math.max(slowest, said === FIND[0][1] ? 0 : performance.now() - start) // the first one also reads the file
  if (!terms.some((term) => word.test(names(term)))) missing.push(`[${kind}] ${said}\n    looked up: ${terms.slice(0, 6).map((term) => term.t).join(", ")}`)
}
console.log(`Looked up: the right word is there for ${FIND.length - missing.length} of ${FIND.length} sentences (slowest ${slowest.toFixed(1)} ms).`)
if (missing.length) console.log(`Not there:\n  ${missing.join("\n  ")}`)
if (!args.includes("--rewrite")) process.exit(0)

const config = loadConfig()
const ask = (transcript, terms) => openrouter.rewrite({ apiKey: config.apiKey, model: config.rewriteModel, transcript, brief: null, words: [], terms, signal: AbortSignal.timeout(30000) })

;(async () => {
  const jobs = []
  for (const [at, [kind, said, word]] of [...FIND, ...LEAVE.map(([said, word]) => ["leave", said, word])].entries())
    for (const on of [false, true]) for (let run = 0; run < runs; run++) jobs.push({ at, kind, said, word, on })
  let next = 0
  await Promise.all(
    Array.from({ length: 24 }, async () => {
      while (next < jobs.length) {
        const job = jobs[next++]
        try {
          job.text = await ask(job.said, job.on ? undefined : [])
          job.good = job.kind === "leave" ? !job.word.test(job.text) : job.word.test(job.text)
        } catch (error) {
          job.text = `FAILED: ${error.message}`
        }
      }
    }),
  )
  const score = {}
  for (let at = 0; at < FIND.length + LEAVE.length; at++) {
    const mine = jobs.filter((job) => job.at === at)
    const { kind, said } = mine[0]
    score[kind] ??= { without: 0, with: 0, of: 0 }
    console.log(`\n[${kind}] ${said}`)
    for (const on of [false, true]) {
      const set = mine.filter((job) => job.on === on)
      const good = set.filter((job) => job.good).length
      score[kind][on ? "with" : "without"] += good
      if (on) score[kind].of += set.length
      console.log(`  ${on ? "with   " : "without"} ${good}/${set.length}  ${(set.find((job) => !job.good) || set[0]).text.replace(/\n/g, " / ")}`)
    }
  }
  console.log()
  console.table(score)
  const failed = jobs.filter((job) => job.text.startsWith("FAILED")).length
  if (failed) console.log(`${failed} of ${jobs.length} calls failed and count as wrong.`)
})()
