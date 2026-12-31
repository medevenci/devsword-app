// The developer's words for what people describe: games, motion, interface, design, code. The library (terms.json) is
// far too big to send along with every prompt, so the few words that fit what was just said are looked up here, on
// this computer, in a few milliseconds. Which of those really fit is decided after that (pickTerms in openrouter.js).
// Where the words come from: terms-credits.md. How the library is made: tools/terms-build.js.
const MOST = 48 // words looked up for one message
const PER_PART = 16 // at most this many for one part of what was said, so a long message gets words for all its parts

// Words that say nothing about what is meant.
const EMPTY = new Set(
  `a an the this that these those it its is are was were be been am i me my you your he him his she her we us our they them their and or but so if then than as of to in on at by for from with into out up down
  do does did don doesn didn not no yes can could should would will just like want need make made get got go goes going put let have has had there here what which who how why some any all also too very really okay ok um uh well
  thing things stuff something someone people person kind sort bit little one ones way lot please know see look say said tell think mean when while where because about again still only
  le la les l un une des du de d et ou mais donc si que qui quoi ce cet cette ces ça ca c est sont était être suis je j tu il elle on nous vous ils elles mon ma mes ton ta tes son sa ses leur leurs me m te t se s ne n pas plus à a au aux en y dans sur sous par pour avec sans quand comme fait faire faut veux veut vais va aussi très bien bon alors là euh tout tous toute toutes chose truc trucs peu même`.split(/\s+/),
)

// "enemies", "enemy" and "enemy's" have to meet, and "sauter" and "saute" too: a rough cut is enough for that.
const cut = (word) => {
  const bare = word.normalize("NFD").replace(/\p{M}/gu, "")
  if (bare.length < 4) return bare
  const base = bare.replace(/(ies|ied)$/, "y").replace(/(ing|edly|ed|ly|es|s|ement|ent|er|ez|ee|e)$/, "")
  const short = base.length >= 3 ? base : bare
  return short.replace(/([b-df-hj-np-tv-z])\1$/, "$1").replace(/i$/, "y")
}
// The same words come back all through the library, so each is cut only once.
const stems = new Map()
const stem = (word) => {
  if (!stems.has(word)) stems.set(word, cut(word))
  return stems.get(word)
}
const wordsOf = (text) => text.toLowerCase().replace(/[’']/g, " ").match(/[\p{L}\p{N}]+/gu)?.filter((word) => !EMPTY.has(word)).map(stem) || []

// Each way of describing a word is compared on its own: one that matches well counts, however the others read.
function createTerms(list) {
  const lines = [] // { term, size }
  const found = new Map() // stem -> [index of a line, how often]
  list.forEach((entry, term) => {
    for (const line of [`${entry.t} ${(entry.a || []).join(" ")}`, entry.d, ...entry.s]) {
      const words = wordsOf(line)
      if (!words.length) continue
      const at = lines.push({ term, size: words.length }) - 1
      for (const one of new Set(words)) {
        if (!found.has(one)) found.set(one, [])
        found.get(one).push(at)
      }
    }
  })
  const usual = lines.reduce((sum, line) => sum + line.size, 0) / (lines.length || 1)
  const weight = (one) => Math.log(1 + lines.length / (found.get(one)?.length || lines.length))

  // The words that fit one part of what was said, best first.
  function match(part) {
    const scores = new Map() // line -> score
    for (const one of new Set(wordsOf(part))) {
      const worth = weight(one)
      for (const at of found.get(one) || []) scores.set(at, (scores.get(at) || 0) + (worth * 2.2) / (1 + 1.2 * (0.25 + (0.75 * lines[at].size) / usual)))
    }
    // A word's score: its best line, and a little for every other line that agrees.
    const best = new Map()
    for (const [at, score] of [...scores].sort((one, two) => two[1] - one[1])) {
      const { term } = lines[at]
      const known = best.get(term)
      if (!known) best.set(term, { score, share: 0.35 })
      else {
        known.score += score * known.share
        known.share *= 0.5
      }
    }
    return [...best].map(([term, { score }]) => ({ term, score })).sort((one, two) => two.score - one.score)
  }

  // The parts of what was said: its sentences and clauses, and everything together for a short message.
  function partsOf(said) {
    const clauses = said.split(/[.?!;,\n]+|\s(?:and also|and then|and the|also|et aussi|et puis|et le|et la|et les)\s/i).map((part) => part.trim()).filter((part) => wordsOf(part).length)
    const parts = []
    for (const clause of clauses) {
      const last = parts[parts.length - 1]
      if (last && wordsOf(last).length < 5) parts[parts.length - 1] = `${last}, ${clause}` // too short to stand alone
      else parts.push(clause)
    }
    return parts.length > 1 ? [said, ...parts] : [said]
  }

  function find(said) {
    const ranked = partsOf(String(said || "")).map((part) => match(part).slice(0, PER_PART * 3))
    const chosen = new Set()
    // First the best of every part, then the second best of every part, and so on.
    for (let place = 0; place < PER_PART * 3 && chosen.size < MOST; place++)
      for (const [at, part] of ranked.entries()) if (part[place] && chosen.size < MOST && (at === 0 || place < PER_PART)) chosen.add(part[place].term)
    return [...chosen].map((term) => list[term])
  }

  return { size: list.length, find }
}

// The app's own library, read once, when it is first needed. Without it (a broken install) prompts are written as before.
let own = null
function findTerms(said) {
  try {
    own ??= createTerms(require("./terms.json"))
    return own.find(said)
  } catch {
    return []
  }
}

module.exports = { createTerms, findTerms }
