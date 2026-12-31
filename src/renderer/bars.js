/*
 * The Bars mark. Five bars whose heights are computed every frame from a few slow waves added together,
 * so the motion flows and never loops exactly. One set of values (amp, speed) eases between modes, so
 * changing mode is a swell, not a jump. While listening, the real microphone level drives the height.
 * From logos/round10/marks.html.
 *
 * createBars(...marks) drives any number of marks from ONE clock, one mode and one level: the heights are
 * worked out once per frame as shares of a mark, then drawn into each mark at its own size. So the logo in
 * the card and the logo in the disc show exactly the same shape at every instant, and trading one for the
 * other cannot be seen.
 */
function createBars(...marks) {
  const items = marks.flat().filter(Boolean).map((mark) => ({ mark, shape: mark.querySelector(".mark-shape"), size: mark.offsetWidth || 44 }))
  const REST = [0.36, 0.64, 0.92, 0.64, 0.36] // bar heights at rest, as a share of the mark
  const W = 0.125, GAP = 0.0745 // a bar's width and the space between two bars, as shares of the mark
  const MODES = { idle: { amp: 0.06, speed: 0.55 }, listen: { amp: 0.1, speed: 3.4 }, think: { amp: 0.16, speed: 1.5 } }
  const wave = (t, seed) => (Math.sin(t + seed * 12.9) + Math.sin(t * 1.7 + seed * 4.1) * 0.6 + Math.sin(t * 2.9 + seed * 7.7) * 0.35) / 1.95
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches
  let mode = "idle"
  let level = 0 // smoothed microphone level, 0..1
  let rawLevel = 0
  const now = { ...MODES.idle }
  let clock = still ? 2 : 0
  let last = performance.now()
  let resting = false // settling down to the plain shape, to stay there
  let asleep = false // it has: nothing is drawn any more until it is woken

  // The five heights right now, as shares of the mark: the same numbers for every mark.
  function heights(t) {
    const amp = now.amp + (mode === "listen" ? level * 0.5 : 0)
    return REST.map((rest, i) => {
      const n = mode === "think" ? Math.sin(t * 2.2 - i * 0.9) : wave(t, i + 1)
      // While listening the bars only grow with the voice: a quiet room rests, a loud word jumps.
      const push = mode === "listen" ? Math.abs(n) * 0.75 + 0.25 : n
      return Math.max(W, Math.min(0.96, rest * (mode === "listen" ? 0.72 : 1) + push * amp * (0.6 + rest * 0.6)))
    })
  }

  // Those heights as an outline for a mark S pixels wide.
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

  function draw() {
    const shares = heights(clock)
    for (const item of items) item.shape.style.clipPath = `path("${path(item.size, shares)}")`
  }

  function frame(ts) {
    const dt = Math.min(0.05, (ts - last) / 1000)
    last = ts
    const k = 1 - Math.exp(-dt * 5)
    const target = resting ? { amp: 0, speed: MODES.idle.speed } : MODES[mode]
    now.amp += (target.amp - now.amp) * k
    now.speed += (target.speed - now.speed) * k
    // Rise fast with the voice, fall back a little slower.
    level += (rawLevel - level) * (1 - Math.exp(-dt * (rawLevel > level ? 30 : 9)))
    clock += dt * now.speed
    if (resting && now.amp < 0.002 && level < 0.01) {
      now.amp = 0
      asleep = true
    }
    draw()
    if (!asleep) requestAnimationFrame(frame)
  }

  // A mark's size is read here, when its box changes, and not in every frame: asking for it there would make
  // the page work out its layout early, sixty times a second. Being moved or scaled does not change it.
  const sizes = new ResizeObserver(() => {
    for (const item of items) item.size = item.mark.offsetWidth || item.size
    if (still) draw()
  })
  for (const item of items) sizes.observe(item.mark)

  if (still) draw()
  else requestAnimationFrame(frame)

  return {
    set(next) {
      mode = MODES[next] ? next : "idle"
      if (mode !== "listen") rawLevel = 0
    },
    level(v) {
      rawLevel = Math.max(0, Math.min(1, v))
    },
    // An orb that is on the screen all day must not cost anything: at rest the bars settle and then stand still.
    rest(yes) {
      resting = Boolean(yes)
      if (resting || !asleep) return
      asleep = false
      last = performance.now()
      requestAnimationFrame(frame)
    },
  }
}
