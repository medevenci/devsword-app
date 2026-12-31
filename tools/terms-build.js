// Makes src/main/terms.json: the library of developer words that Dev'sword looks things up in (see src/main/terms.js).
// Not part of the app; run it only to grow or redo the library. A build from nothing costs about 2 dollars of
// OpenRouter credit.
//   node tools/terms-build.js <folder with the sources> <folder for the work in between> [--look] [--most <dollars>]
// --look only reads the sources and shows what is in them: no model, no cost, nothing written. --most stops asking
// when that much is spent (3 dollars when not given; 0 asks nothing and only uses the answers that are there).
// The sources are the repos and pages named in src/main/terms-credits.md, each in its own folder (see `read` below).
// Every answer of the model is kept in the work folder, so a second run only asks for what is new.
// The author keeps both folders (src and work) as they were for the library in the app in tools/terms-work.zip, which is
// not in the public copy. To add words: unpack it somewhere outside the project, add the words to terms-keep.txt, and
// run this with those two folders.
const fs = require("node:fs")
const path = require("node:path")
const { createHash } = require("node:crypto")
const { loadConfig } = require("../src/main/config")

const look = process.argv.includes("--look")
const [sources, work] = process.argv.slice(2)
if (!sources || !work) {
  console.error("node tools/terms-build.js <sources folder> <work folder>")
  process.exit(1)
}
const config = loadConfig()
const MOST = process.argv.includes("--most") ? Number(process.argv[process.argv.indexOf("--most") + 1]) : 3
const OUT = path.join(__dirname, "..", "src", "main", "terms.json")
// The model that made the library. The kept answers belong to it: with another one, all of them are asked and paid again.
const MODEL = "anthropic/claude-haiku-5.5"
const KINDS = ["game", "motion", "interface", "design", "code"]
const AT_ONCE = 40 // only waiting on the network

const files = (dir, wanted) =>
  !fs.existsSync(path.join(sources, dir)) ? [] : fs.readdirSync(path.join(sources, dir), { recursive: true }).map((name) => path.join(sources, dir, name)).filter((file) => wanted.test(file.replace(/\\/g, "/")))
const text = (file) => fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n")
const flat = (value) => value.replace(/\s+/g, " ").trim()

// ---------- 1. what each source says: { t: the word, a: its other names, d: what it means } ----------
const plainWiki = (value) =>
  flat(
    value
      .replace(/<ref[^>]*\/>|<ref[\s\S]*?<\/ref>|<!--[\s\S]*?-->/g, "")
      .replace(/\{\{(?:gli|glossary link|ghat)\|([^{}|]*)(?:\|([^{}]*))?\}\}/gi, (_, a, b) => b || a)
      .replace(/\{\{[^{}]*\}\}/g, "")
      .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1")
      .replace(/'{2,}|<[^>]+>|[{}]/g, ""),
  )
const read = {
  vocabDesign: () =>
    files("vocab-design/src/content/terms", /\.mdx$/).map((file) => {
      const head = text(file).split("\n---")[0]
      const definition = head.match(/^definition: (?:>-?\n((?: {2}.*\n?)+)|(.*))/m)
      return { t: head.match(/^name: (.*)$/m)[1].replace(/^"|"$/g, ""), a: [...head.matchAll(/^ {2}- name: (.*)$/gm)].map((m) => m[1].replace(/^"|"$/g, "")), d: flat(definition?.[1] || definition?.[2] || "") }
    }),
  animation: () => [...text(path.join(sources, "emil/skills/animation-vocabulary/SKILL.md")).split("## Glossary")[1].matchAll(/^- \*\*(.+?)\*\* — (.+)$/gm)].map(([, t, d]) => ({ t, a: [], d })),
  uiVocabulary: () => files("ui-vocab/src/data", /\.mjs$/).flatMap((file) => [...text(file).matchAll(/t: "(.+?)",\n\s+d: "(.+?)",\n/g)].map(([, t, d]) => ({ t, a: [], d }))),
  webGlossary: () =>
    files("mdn/files/en-us/glossary", /index\.md$/).map((file) => {
      const [, head, body] = text(file).split(/^---$/m)
      const first = body.split("\n\n").map(flat).find((part) => part && !/^(#|\{\{|>|```|!)/.test(part)) || ""
      return { t: head.match(/^title: (.*)$/m)[1].replace(/^"|"$/g, ""), a: [], d: first.replace(/\{\{[^("]*\("([^"]*)"(?:, *"([^"]*)")?[^}]*\}\}/g, (_, a, b) => b || a).replace(/\[([^\]]*)\]\([^)]*\)/g, "$1") }
    }),
  anchors: () =>
    files("anchors/docs/anchors", /\/[^_][^/]*(?<!\.[a-z]{2})\.adoc$/)
      .map((file) => [text(file), file])
      .filter(([body]) => /^:categories:.*(software|testing|development|ux-visual|design-principles)/m.test(body))
      .map(([body]) => ({ t: body.match(/^= (.*)$/m)?.[1] || "", a: [], d: body.match(/^:definition: (.*)$/m)?.[1] || "" })),
  wiki: () =>
    files(".", /\/wiki-(games|cs)\.txt$/).flatMap((file) =>
      [...text(file).matchAll(/\{\{term\|(.+)\}\}\s*\n+\{\{defn\|([\s\S]*?)(?=\n\{\{term\||\n\{\{glossary end|\n==)/gi)].map(([, t, d]) => ({ t: plainWiki(t.split(/\|(?=content=|id=|term=|multi=)/)[0]), a: [], d: plainWiki(d.replace(/^(no=)?\d+=?\|/, "")) })),
    ),
}

// ---------- 2. the model: words hidden in the skills, and a plain description for every word ----------
const spent = { calls: 0, cost: 0 }
async function ask(system, user, most) {
  const kept = path.join(work, `${createHash("sha1").update(MODEL + system + user).digest("hex")}.txt`)
  if (fs.existsSync(kept)) return fs.readFileSync(kept, "utf8")
  if (spent.cost >= MOST) return "" // what is not asked counts as lost, and is named at the end
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: { Authorization: `Bearer ${config.apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ model: MODEL, messages: [{ role: "system", content: system }, { role: "user", content: user }], temperature: 0.4, max_tokens: most, reasoning: { enabled: false } }), // silent thinking used up the room for the answer
        signal: AbortSignal.timeout(120000),
      })
      const body = await response.json()
      const answer = body.choices?.[0]?.message?.content
      if (!answer) throw new Error(body.error?.message || `error ${response.status}`)
      spent.calls++
      spent.cost += body.usage?.cost || 0
      fs.writeFileSync(kept, answer)
      return answer
    } catch (error) {
      if (attempt === 3) throw error
      await new Promise((done) => setTimeout(done, 1500 * attempt))
    }
  }
}
async function pool(list, work) {
  const results = new Array(list.length)
  let next = 0
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    while (next < list.length) {
      const at = next++
      results[at] = await work(list[at], at).catch((error) => (console.error(`  skipped one: ${error.message}`), null))
    }
  }))
  return results.filter(Boolean)
}
const jsonLines = (answer) => answer.split("\n").flatMap((line) => {
  try {
    return line.trim().startsWith("{") ? [JSON.parse(line.trim().replace(/,$/, ""))] : []
  } catch {
    return []
  }
})

const MINE = `You read a guide written for developers and collect its vocabulary: the names of effects, mechanics, behaviours, techniques, interface parts and problems that developers have a set word for ("coyote time", "hit stop", "ambient occlusion", "object pooling", "z-fighting").
Leave out names of functions, classes, files, settings, products and engines, and everything that is only an ordinary phrase.
Answer with one JSON object per line and nothing else: {"t":"the word","d":"what it means, at most 20 words"}`

const DESCRIBE = `You prepare a dictionary for people who are building an app, a website or a game by talking to an AI, and who do not know developer words. They describe what they see or want; the dictionary finds the word.

For each numbered entry decide whether it belongs. It belongs when someone without training could describe the thing out loud while asking for something to be built, changed or fixed, and the exact word tells a developer more than the description does. It does not belong when it is a product, company, person, file format, standard, law, piece of history, player slang, a kind of job, a theory, something everybody already calls by its name (button, photo, menu, level, enemy), or too abstract for anyone to describe.

Answer with one JSON object per line, one line per entry, nothing else:
- does not belong: {"i":3,"keep":false}
- belongs: {"i":4,"keep":true,"t":"...","a":["..."],"k":"...","d":"...","s":["..."]}
t: the word developers use most, lower case unless it is a name or abbreviation, no brackets.
a: other words developers use for exactly the same thing (0 to 4). Not merely related ones.
k: game, motion, interface, design or code.
d: what it is, in plain words, at most 14 words.
s: eight ways an ordinary person would describe it out loud without knowing the word, each 5 to 16 words, as spoken: loose, concrete, about what they see, want or are annoyed by. Use different everyday words in each, so that together they cover how people might say it. Six in English, then two in French. Never use the word itself or its other names in them.`

// For the words chosen by hand (terms-keep.txt) there is nothing left to decide.
const DESCRIBE_KEPT = DESCRIBE.replace(/For each numbered entry decide[\s\S]*?describe\.\n/, "Every numbered entry belongs in it, also the ones that look simple.\n").replace(/- does not belong:.*\n/, "").replace("- belongs: ", "")

const key = (word) => word.toLowerCase().replace(/\(.*?\)/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim().replace(/(?<=[a-z]{3})s$/, "")

;(async () => {
  fs.mkdirSync(work, { recursive: true })
  const raw = []
  for (const [name, get] of Object.entries(read)) {
    const found = get().filter((entry) => entry.t && entry.d)
    console.log(`${name}: ${found.length}${look ? `  ${JSON.stringify(found[found.length >> 1])}` : ""}`)
    raw.push(...found)
  }
  const guides = files(".", /\/(godot|three|juice|emil)\/skills\/.*\.md$/).filter((file) => !/animation-vocabulary|CHANGELOG|LEARNINGS|MAINTENANCE|TESTS|sources\.md/i.test(file))
  const pieces = guides.flatMap((file) => text(file).match(/[\s\S]{1,14000}(?:\n|$)/g) || [])
  if (look) return console.log(`skills: ${guides.length} guides, ${pieces.length} pieces`)
  const mined = (await pool(pieces, async (piece) => jsonLines(await ask(MINE, piece, 4000)))).flat().filter((entry) => entry.t && entry.d)
  console.log(`skills: ${mined.length} from ${guides.length} guides`)

  const byName = new Map()
  for (const entry of [...raw, ...mined]) {
    const known = byName.get(key(entry.t))
    if (known) known.a.push(...(entry.a || []))
    else byName.set(key(entry.t), { t: entry.t, a: [...(entry.a || [])], d: entry.d.slice(0, 260) })
  }
  const all = [...byName.values()]
  console.log(`${raw.length + mined.length} entries, ${all.length} different ones`)

  // Describes a list of words, so many at a time. An answer can stop halfway, so what comes back is held against what
  // was asked: { good: the descriptions, lost: the words without an answer }. (Hundreds were once lost without a word.)
  const describe = async (list, system, size) => {
    const answers = await pool(Array.from({ length: Math.ceil(list.length / size) }, (_, at) => list.slice(at * size, at * size + size)), (batch) => describeSome(batch, system))
    return { good: answers.flatMap(({ good }) => good), lost: answers.flatMap(({ lost }) => lost) }
  }
  const describeSome = async (batch, system) => {
    const asked = batch.map((entry, at) => `${at + 1}. ${entry.t}${entry.a.length ? ` (also: ${[...new Set(entry.a)].slice(0, 6).join(", ")})` : ""}: ${entry.d}`).join("\n")
    const answers = jsonLines(await ask(system, asked, 7000)).filter((entry) => batch[entry.i - 1])
    const good = answers.filter((entry) => entry.keep && entry.t && entry.d && Array.isArray(entry.s) && entry.s.length)
    const refused = answers.filter((entry) => entry.keep === false)
    for (const { i } of refused) left.push(batch[i - 1].t)
    const back = new Set([...good, ...refused].map(({ i }) => batch[i - 1]))
    return { good, lost: batch.filter((entry) => !back.has(entry)) }
  }
  const left = [] // what the model did not want
  const first = await describe(all, DESCRIBE, 12)
  const kept = first.good

  // The words chosen by hand that are not there yet.
  const there = new Set(kept.flatMap((entry) => [entry.t, ...(entry.a || [])]).map(key))
  const chosen = text(path.join(__dirname, "terms-keep.txt")).split("\n").filter((line) => line && !line.startsWith("#")).flatMap((line) => line.split(";")).map((one) => one.split(" = ").map((part) => part.trim())).filter(([t]) => t && !there.has(key(t)))
  const unknown = chosen.filter(([t, d]) => !d && !byName.has(key(t)))
  if (unknown.length) console.log(`terms-keep.txt names words no source has: ${unknown.map(([t]) => t).join(", ")}`)
  const byHand = [...new Map(chosen.map(([t, d]) => [key(t), byName.get(key(t)) || { t, a: [], d }])).values()].filter((entry) => entry.d)
  const hand = await describe(byHand, DESCRIBE_KEPT, 12)
  kept.unshift(...hand.good)
  console.log(`${byHand.length} more chosen by hand`)

  // What got lost is asked again, in small groups, until everything has an answer.
  let lostByHand = hand.lost
  let lost = first.lost.filter((entry) => !byHand.includes(entry))
  for (let again = 0; again < 3 && lost.length + lostByHand.length; again++) {
    console.log(`no answer for ${lost.length} words and ${lostByHand.length} chosen by hand: asking again`)
    const moreByHand = await describe(lostByHand, DESCRIBE_KEPT, 6)
    const more = await describe(lost, DESCRIBE, 6)
    kept.push(...moreByHand.good, ...more.good)
    lost = more.lost
    lostByHand = moreByHand.lost
  }
  if (lost.length + lostByHand.length) {
    console.log(`STILL NO ANSWER for ${lost.length + lostByHand.length}: ${[...lostByHand, ...lost].map((entry) => entry.t).join(", ").slice(0, 600)}`)
    process.exitCode = 1
  }
  fs.writeFileSync(path.join(work, "left-out.txt"), left.join("\n")) // worth a look by hand

  // The same thing often comes from two sources under two names: put those together.
  const library = new Map()
  const at = new Map()
  for (const { t, a = [], k, d, s } of kept) {
    const home = at.get(key(t))
    if (home) {
      const known = library.get(home)
      known.a = [...new Set([...known.a, ...a])].filter((name) => key(name) !== key(known.t)).slice(0, 6)
      known.s = [...new Set([...known.s, ...s])].slice(0, 16)
    } else {
      library.set(key(t), { t, a: a.filter((name) => key(name) !== key(t)), k: KINDS.includes(k) ? k : "design", d, s })
      for (const name of [t, ...a]) if (!at.has(key(name))) at.set(key(name), key(t))
    }
  }
  const list = [...library.values()].sort((one, two) => one.t.localeCompare(two.t, "en"))
  fs.writeFileSync(OUT, `[\n${list.map((entry) => JSON.stringify(entry)).join(",\n")}\n]\n`)
  const kinds = {}
  for (const entry of list) kinds[entry.k] = (kinds[entry.k] || 0) + 1
  console.log(`${list.length} words in the library ${JSON.stringify(kinds)}, ${Math.round(fs.statSync(OUT).size / 1024)} KB; ${spent.calls} calls, $${spent.cost.toFixed(2)}`)
})()
