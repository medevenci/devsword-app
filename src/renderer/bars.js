/*
 * The Bars, the logo: five bars whose heights are worked out again in every frame.
 *
 * createMarks(marks) draws one set of heights into any number of logos, each at its own size. Used by createBars
 * below and by the orb (orb.js). So two logos driven together show exactly the same shape at every instant, and
 * trading one for the other cannot be seen.
 */
const REST = [0.36, 0.64, 0.92, 0.64, 0.36] // bar heights at rest, as a share of the mark
const W = 0.125, GAP = 0.0745 // a bar's width and the space between two bars, as shares of the mark
const wave = (t, seed) => (Math.sin(t + seed * 12.9) + Math.sin(t * 1.7 + seed * 4.1) * 0.6 + Math.sin(t * 2.9 + seed * 7.7) * 0.35) / 1.95

function createMarks(marks, onResize = () => {}) {
  const items = marks.flat().filter(Boolean).map((mark) => ({ mark, shape: mark.querySelector(".mark-shape"), size: mark.offsetWidth || 44 }))

  // The heights (shares of the mark) as an outline for a mark S pixels wide.
  function path(S, shares) {
    const w = S * W, gap = S * GAP, x0 = (S - (w * 5 + gap * 4)) / 2, r = w / 2
    let d = ""
    for (let i = 0; i < 5; i++) {
      const h = S * shares[i]
      const x = x0 + i * (w + gap), y = (S - h) / 2
      d += `M${x.toFixed(2)} ${(y + r).toFixed(2)}a${r} ${r} 0 0 1 ${w} 0v${(h - w).toFixed(2)}a${r} ${r} 0 0 1 ${-w} 0z`
    }
    return d
  }

  // A mark's size is read here, when its box changes, and not in every frame: asking for it there would make
  // the page work out its layout early, sixty times a second. Being moved or scaled does not change it.
  const sizes = new ResizeObserver(() => {
    for (const item of items) item.size = item.mark.offsetWidth || item.size
    onResize()
  })
  for (const item of items) sizes.observe(item.mark)

  return (shares) => {
    for (const item of items) item.shape.style.clipPath = `path("${path(item.size, shares)}")`
  }
}

/*
 * The logo in Dev'sword's own window: it idles, and it thinks while a prompt is being written. The heights come
 * from a few slow waves added together, so the motion flows and never loops exactly, and one set of values (amp,
 * speed) eases between the two, so the change is a swell, not a jump. From logos/round10/marks.html.
 */
function createBars(...marks) {
  const MODES = { idle: { amp: 0.06, speed: 0.55 }, think: { amp: 0.16, speed: 1.5 } }
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches
  let mode = "idle"
  const now = { ...MODES.idle }
  let clock = still ? 2 : 0
  let last = performance.now()

  const drawMarks = createMarks(marks, () => still && draw())
  const draw = () => drawMarks(REST.map((rest, i) => {
    const n = mode === "think" ? Math.sin(clock * 2.2 - i * 0.9) : wave(clock, i + 1)
    return Math.max(W, Math.min(0.96, rest + n * now.amp * (0.6 + rest * 0.6)))
  }))

  function frame(ts) {
    const dt = Math.min(0.05, (ts - last) / 1000)
    last = ts
    const k = 1 - Math.exp(-dt * 5)
    now.amp += (MODES[mode].amp - now.amp) * k
    now.speed += (MODES[mode].speed - now.speed) * k
    clock += dt * now.speed
    draw()
    requestAnimationFrame(frame)
  }

  if (still) draw()
  else requestAnimationFrame(frame)

  return {
    set(next) { mode = MODES[next] ? next : "idle" },
  }
}
