// The small label above the orb (under it in the upper half of the screen). It is there for a choice that would
// otherwise show nothing: the project you switched to, or that it is being read. When it may speak is decided in app.js.
// el: the label, with a turning ring and a text in it. orb: what it belongs to.
function createTag(el, orb) {
  const ORB = 32, GAP = 12, HEIGHT = 30 // px: the orb's radius, the room between the two, the label's height (app.css)
  const REACH = 540 / 2 + GAP // how far it may stick out from the window's middle: the card's width, which is always on the screen
  const text = el.querySelector("span:last-child")
  let timer = 0

  function hush() {
    clearTimeout(timer)
    el.classList.remove("on")
  }
  return {
    hush,
    // busy: it has a turning ring and stays until hush(). below: under the orb. ms: how long it stays otherwise.
    say(what, { busy = false, below = false, ms = 1700 } = {}) {
      clearTimeout(timer)
      text.textContent = what
      el.classList.toggle("busy", busy)
      const r = orb.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2 // its middle, whatever size it is drawn at
      const width = el.offsetWidth, middle = innerWidth / 2
      el.style.left = Math.round(Math.max(middle - REACH, Math.min(middle + REACH - width, x - width / 2))) + "px"
      el.style.top = Math.round(below ? y + ORB + GAP : y - ORB - GAP - HEIGHT) + "px"
      el.classList.add("on")
      if (!busy) timer = setTimeout(hush, ms)
    },
  }
}
