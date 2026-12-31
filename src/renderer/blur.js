/*
 * Blur-in text as ONE steady sweep. Every letter goes from invisible and blurred to sharp, strictly in
 * reading order, at a pace that does not follow the network.
 *
 * Why: the model's answer arrives in bursts (several pieces in the same instant). The first version
 * started a new reveal for every piece, so words popped in all over the paragraph at once.
 *
 * How: text is put on the page the moment it arrives, but invisible, so the card takes its size once and
 * the words never move afterwards. A single front then walks through the letters and switches them on.
 * Pace: 12 ms a letter. When a lot is waiting the front moves faster, and it slows back to 12 ms for
 * the last stretch, so it settles into the end instead of stopping dead.
 */
function createReveal(el, onFront) {
  const BASE = 12 // ms between letters at rest
  const FASTEST = 3.5
  const WINDOW = 1000 // ms: more waiting text than fits in this at the current pace speeds the front up
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches
  let waiting = [] // letters not switched on yet, in reading order (null = a gap between words: one beat)
  let at = 0
  let tail = "" // the end of the text received so far: a word that may not be complete yet
  let pace = BASE
  let credit = 0
  let last = 0
  let raf = 0
  let holdUntil = 0 // do not start before this moment
  let landed = null // called once when every letter on the page has been switched on and has settled

  el.addEventListener("animationend", (e) => e.target.classList.replace("on", "in")) // landed letters cost nothing

  function tick(now) {
    raf = 0
    if (now < holdUntil) {
      raf = requestAnimationFrame(tick)
      return
    }
    const dt = last ? Math.min(50, now - last) : 16
    last = now
    const target = Math.max(FASTEST, Math.min(BASE, WINDOW / (waiting.length - at)))
    pace += (target - pace) * (1 - Math.exp(-dt / 140)) // the pace itself eases, so the front never lurches
    credit += dt / pace
    let front = null
    while (credit >= 1 && at < waiting.length) {
      const letter = waiting[at++]
      if (letter) {
        letter.classList.add("on")
        front = letter
      }
      credit -= 1
    }
    if (front && onFront) onFront(front)
    if (at < waiting.length) raf = requestAnimationFrame(tick)
    else rest()
  }

  function rest() {
    waiting = []
    at = 0
    credit = 0
    last = 0
    pace = BASE
    if (landed) {
      const done = landed
      landed = null
      setTimeout(done, 220) // the last letters are still sharpening
    }
  }

  function place(text) {
    const piece = document.createDocumentFragment()
    for (const [, word, gap] of text.matchAll(/(\S*)(\s*)/g)) {
      if (!word && !gap) continue
      if (word) {
        const w = document.createElement("span")
        w.className = "w"
        for (const ch of word) {
          const letter = document.createElement("span")
          letter.className = still ? "l in" : "l"
          letter.textContent = ch
          w.appendChild(letter)
          if (!still) waiting.push(letter)
        }
        piece.appendChild(w)
      }
      if (gap) {
        piece.appendChild(document.createTextNode(gap))
        if (!still) waiting.push(null)
      }
    }
    el.appendChild(piece)
    if (!raf && at < waiting.length) raf = requestAnimationFrame(tick)
  }

  return {
    // Add text as it arrives. Only complete words go on the page; an unfinished end waits for the rest.
    add(text) {
      tail += text
      if (!el.hasChildNodes()) tail = tail.trimStart()
      const cut = tail.search(/\S*$/)
      if (cut > 0) {
        place(tail.slice(0, cut))
        tail = tail.slice(cut)
      }
    },
    // No more text is coming: put the rest on the page.
    finish() {
      const end = tail.trimEnd()
      tail = ""
      if (end) place(end)
    },
    // Call fn once everything put on the page so far is visible (at once if it already is).
    whenLanded(fn) {
      if (at < waiting.length) landed = fn
      else setTimeout(fn, 0)
    },
    // Let something else move first: no letter appears for the next ms milliseconds.
    hold(ms) {
      holdUntil = performance.now() + ms
    },
    // Show the rest at once.
    skip() {
      cancelAnimationFrame(raf)
      raf = 0
      for (let i = at; i < waiting.length; i++) waiting[i]?.classList.add("in")
      rest()
    },
    reset() {
      cancelAnimationFrame(raf)
      raf = 0
      landed = null
      holdUntil = 0
      tail = ""
      rest()
      el.textContent = ""
    },
    get empty() {
      return !el.hasChildNodes()
    },
  }
}
