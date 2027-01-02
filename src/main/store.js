// What Devsword remembers on this computer, in small files in the app's own folder: your prompts and your words.
// Nothing here is ever sent anywhere by itself.
const fs = require("node:fs")
const path = require("node:path")
const { randomUUID } = require("node:crypto")

// Written beside the file first and then swapped in, so a crash halfway loses nothing. A file that cannot be read
// is put aside (".broken") instead of being written over.
function open(file, start) {
  let data = start
  try {
    data = JSON.parse(fs.readFileSync(file, "utf8"))
    if (!Array.isArray(data)) throw new Error("not a list")
  } catch (error) {
    data = start
    if (error.code !== "ENOENT") {
      try {
        fs.renameSync(file, `${file}.broken`)
      } catch {}
    }
  }
  return {
    data,
    save() {
      try {
        fs.mkdirSync(path.dirname(file), { recursive: true })
        fs.writeFileSync(file + ".tmp", JSON.stringify(data.filter((one) => !one.loose)))
        fs.renameSync(file + ".tmp", file)
        return true
      } catch {
        return false
      }
    },
  }
}

// ---------- your prompts ----------
// Newest first: { id, at, said, text, project: { name, path } | null, error }. `text` is empty when the prompt
// could not be written (no internet, for example): what you said is kept, so it can be written later.
// typed: you wrote it in the window instead of saying it. loose: saving is off, so it is only there to read: one at a
// time, never on the disk, and gone when the window closes.
const MOST = 5000

function createPrompts(file) {
  const store = open(file, [])
  const list = store.data
  let gone = null // the last one deleted, for "Undo"
  const forget = () => {
    const at = list.findIndex((entry) => entry.loose)
    if (at !== -1) list.splice(at, 1)
    if (gone?.entry.loose) gone = null
  }
  return {
    all: () => list,
    get: (id) => list.find((entry) => entry.id === id) || null,
    forget,
    add({ said, text = "", project = null, error = "", typed = false, loose = false }) {
      const entry = { id: randomUUID(), at: Date.now(), said, text, project, ...(error ? { error } : {}), ...(typed ? { typed } : {}), ...(loose ? { loose } : {}) }
      if (loose) forget()
      list.unshift(entry)
      if (list.length > MOST) list.length = MOST
      store.save()
      return entry
    },
    change(id, patch) {
      const entry = list.find((one) => one.id === id)
      if (!entry) return null
      Object.assign(entry, patch)
      if (!entry.error) delete entry.error
      store.save()
      return entry
    },
    remove(id) {
      const at = list.findIndex((entry) => entry.id === id)
      if (at === -1) return false
      gone = { at, entry: list[at] }
      list.splice(at, 1)
      store.save()
      return true
    },
    undo() {
      if (!gone) return false
      list.splice(Math.min(gone.at, list.length), 0, gone.entry)
      gone = null
      return store.save()
    },
    clear() {
      list.length = 0
      gone = null
      store.save()
    },
  }
}

// ---------- your words ----------
// Names to spell right: { id, right, heard: [ways it gets misheard] }. A name alone is enough; `heard` helps with
// the stubborn ones.
const tidy = (text) => String(text || "").replace(/\s+/g, " ").trim().slice(0, 80)
const same = (a, b) => a.toLowerCase() === b.toLowerCase()

function createWords(file, first = []) {
  const store = open(file, null)
  if (!store.data) return createWords.from(file, first)
  return wrap(store)
}
createWords.from = (file, first) => {
  const store = open(file, [])
  for (const [right, ...heard] of first) store.data.push({ id: randomUUID(), right, heard })
  store.save()
  return wrap(store)
}

function wrap(store) {
  const list = store.data
  const clean = (right, heard) => {
    const ways = []
    for (const way of (heard || []).map(tidy)) if (way && way !== right && !ways.some((one) => same(one, way))) ways.push(way)
    return ways.slice(0, 12)
  }
  return {
    all: () => list,
    // Adding a name that is there already adds the new ways it is misheard.
    add(name, heard = []) {
      const right = tidy(name)
      if (!right) return null
      const known = list.find((word) => same(word.right, right))
      if (known) {
        known.right = right
        known.heard = clean(right, [...known.heard, ...heard])
        store.save()
        return known
      }
      const word = { id: randomUUID(), right, heard: clean(right, heard) }
      list.unshift(word)
      store.save()
      return word
    },
    change(id, name, heard) {
      const word = list.find((one) => one.id === id)
      const right = tidy(name)
      if (!word || !right) return null
      word.right = right
      word.heard = clean(right, heard)
      store.save()
      return word
    },
    remove(id) {
      const at = list.findIndex((word) => word.id === id)
      if (at !== -1) list.splice(at, 1)
      store.save()
    },
  }
}

module.exports = { createPrompts, createWords }
