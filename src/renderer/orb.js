/*
 * The orb: a round disc with living light around it, and the bars that answer your voice and your mouse. Agreed on
 * as version A of effects/orb-motion-demo.html.
 *
 * Three small canvases are drawn by the graphics card: the light (.halo, behind the card), the disc (.disc, on top
 * of it, in the card's own colour) and the colours that slide through the bars (.mark-ink, inside the orb's logo).
 * The bars are the two logos of the page, the orb's and the card's: both get the same heights from here in every
 * frame, so one can take the other's place without anyone seeing it (see setMode in app.js).
 *
 * Everything that moves is a spring, so a change is never a cut: each part carries on from where it is and how
 * fast it was going. With nothing left to move it stops drawing altogether, because the orb can be on the screen
 * all day; the next thing that happens wakes it.
 */
class Spring {
  constructor(x, stiffness, damping) {
    this.x = this.to = x
    this.v = 0
    this.k = stiffness
    this.c = damping
  }
  step(dt) {
    this.v += ((this.to - this.x) * this.k - this.v * this.c) * dt
    this.x += this.v * dt
  }
  get still() {
    return Math.abs(this.v) < 0.004 && Math.abs(this.to - this.x) < 0.002
  }
}

// ---------- the picture ----------

const CORNERS = `attribute vec2 corner; void main() { gl_Position = vec4(corner, 0., 1.); }`

// What the pictures share. All distances are in orb radii from its middle, y up.
const SHARED = `
precision highp float;
uniform vec2 uRes, uOff, uLean;    // the canvas in pixels; how far the orb is shifted; where the light leans to
uniform float uR, uS, uT;          // the orb's radius in pixels; its size right now; the clock of the flow
uniform float uGlow, uReach;       // how strong the light is, and how far it gets
uniform float uRun, uHead;         // thinking: how much of the light is the one that runs round, and where it is
uniform float uDark;               // 1 in dark mode
uniform vec2 uLobe[4];             // the four tongues of light: angle, strength

// Whole numbers only: the usual sin() version rounds differently from one cell to the next, and that shows as thin lines.
float mixup(float x) { return mod((34. * x + 1.) * x, 289.); }
vec3 hash3(vec3 p) {
  p = mod(floor(p + .5), 289.);
  float h = mixup(mixup(mixup(p.x) + p.y) + p.z);
  return -1. + 2. * fract(h * vec3(.0243902, .1379310, .3719008) + vec3(.13, .47, .81));
}
float noise(vec3 p) {
  vec3 i = floor(p), f = fract(p), u = f * f * f * (f * (f * 6. - 15.) + 10.);
  return mix(mix(mix(dot(hash3(i), f), dot(hash3(i + vec3(1,0,0)), f - vec3(1,0,0)), u.x),
                 mix(dot(hash3(i + vec3(0,1,0)), f - vec3(0,1,0)), dot(hash3(i + vec3(1,1,0)), f - vec3(1,1,0)), u.x), u.y),
             mix(mix(dot(hash3(i + vec3(0,0,1)), f - vec3(0,0,1)), dot(hash3(i + vec3(1,0,1)), f - vec3(1,0,1)), u.x),
                 mix(dot(hash3(i + vec3(0,1,1)), f - vec3(0,1,1)), dot(hash3(i + vec3(1,1,1)), f - vec3(1,1,1)), u.x), u.y), u.z);
}
// A trace of noise, or the soft parts would show stripes.
float grain() { return (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5) / 255.; }

const vec3 PEACH = vec3(1., .64, .38), PINK = vec3(1., .34, .66), VIOLET = vec3(.60, .42, 1.), BLUE = vec3(.31, .55, 1.), SKY = vec3(.49, .88, 1.);
vec3 vivid(vec3 c, float k) { return max(mix(vec3(dot(c, vec3(.3, .55, .15))), c, k), 0.); }

// The light around the orb: four soft tongues of colour that go round at their own pace, some one way and some
// the other, and mix where they cross. rgb: the colour. a: how much of it there is.
vec4 around(vec2 p) {
  float r = length(p);
  vec2 dir = p / max(r, .001);
  float a = atan(p.y, p.x) + .6 * noise(vec3(p * .8 + 2.63, uT * .5));
  float d = max(r * (1. + .2 * noise(vec3(p * 1.1 + 9.41, uT * .6))) - .9, 0.);
  float lean = max(0., 1. + 1.1 * dot(dir, uLean));
  // Thinking: one bright head runs round the edge and drags a tail behind it. Both sides of the head must come to
  // the same height, or the light cracks there.
  float behind = mod(a - uHead, 6.28318);
  float tail = exp(-behind * .62) + exp(-(6.28318 - behind) * 2.1);
  float run = mix(1., .10 + 2.5 * tail, uRun);
  vec3 sum = vec3(0.);
  float total = 0., shares = 0.;
  for (int i = 0; i < 4; i++) {
    vec3 c = i == 0 ? vec3(1., .57, .43) : i == 1 ? PINK : i == 2 ? VIOLET : mix(PINK, BLUE, .7);
    float w = exp(1.5 * (cos(a - uLobe[i].x) - 1.)) * uLobe[i].y;
    float reach = uReach * (.35 + .8 * w) * (.45 + .55 * lean) * mix(1., .55 + .75 * tail, uRun);
    float e = w * (exp(-1.7 * d / max(reach, .02)) + .5 * exp(-11. * d)) * lean * run; // bright at the edge, thin far out: light, not paint
    float share = e * e + 1e-7 * w * w; // (the second part: far out, where there is no light yet, it still has a colour for the ring)
    sum += c * share; total += e; shares += share;
  }
  return vec4(vivid(sum / max(shares, 1e-20), 1.25), total);
}
float amountOf(vec4 light) { return 1. - exp(-light.a * uGlow * .78); }

// The logo's own colours in a row, sliding through the bars. They go there and back again, so sky never meets peach
// (that makes grey).
vec3 inkAt(vec2 p) {
  float x = abs(fract(p.x * .35 + p.y * .10 + .16 * noise(vec3(p * 1.3 + 4.37, uT * .6)) - uT * .09 + .52) * 2. - 1.) * 4.;
  vec3 c = mix(PEACH, PINK, smoothstep(0., 1., x));
  c = mix(c, VIOLET, smoothstep(1., 2., x));
  c = mix(c, BLUE, smoothstep(2., 3., x));
  return mix(c, SKY, smoothstep(3., 4., x));
}
`

const HALO = SHARED + `
uniform float uRing, uRingOn;      // the ring of light a click or an answer sends out: how far it is, how strong
void main() {
  vec2 full = (gl_FragCoord.xy - .5 * uRes) / uR - uOff;
  vec4 light = around(full / uS);
  float r = length(full), amount = amountOf(light);
  float ring = uRingOn * exp(-pow((r - uRing) / (.10 + .10 * (uRing - .8)), 2.));
  amount = 1. - (1. - amount) * (1. - ring * .8);
  amount *= smoothstep(3.1, 1.5, r);          // gone before the canvas ends
  amount *= smoothstep(.45, .9, r);           // and nothing behind the disc, where it would shine through the opening card
  vec3 c = min(light.rgb + .10 * amount * amount * uDark, 1.);
  gl_FragColor = vec4(c * amount + grain() * amount, amount);
}`

const DISC = SHARED + `
uniform float uLive;               // 0 resting, 1 awake
uniform float uBars[5];

// How far a point is from the nearest bar. The bars themselves are the page's logo; this is for the light they give.
float fromBars(vec2 p) {
  float d = 9.;
  for (int i = 0; i < 5; i++) d = min(d, length(vec2(p.x - (float(i) - 2.) * .2369, max(abs(p.y) - max(uBars[i] * .59375 - .0742, 0.), 0.))) - .0742);
  return max(d, 0.);
}
void main() {
  vec2 p = ((gl_FragCoord.xy - .5 * uRes) / uR - uOff) / uS, b = p - uLean * .07;
  float r = length(p), px = 1. / (uR * uS);
  vec4 light = around(p);
  vec3 c = mix(vec3(.961, .961, .969), vec3(.110, .110, .129), uDark);             // --surface in app.css
  c = mix(c, light.rgb, clamp(amountOf(light) * .55 * pow(min(r, 1.), 6.), 0., 1.)); // the light, caught on its rim
  c = mix(c, inkAt(b), .30 * (.35 + .65 * uLive) * exp(-fromBars(b) * 7.));         // and what the bars give off
  c += (uDark > .5 ? .07 : .5) * smoothstep(2.2 * px, 0., abs(r - 1. + 1.6 * px)) * smoothstep(-.1, 1., p.y); // the thin light on top
  float a = smoothstep(.75 * px, -.75 * px, r - 1.) * .97;
  gl_FragColor = vec4(clamp(c + grain(), 0., 1.) * a, a);
}`

// The colours of the bars. The logo cuts them to its shape.
const INK = SHARED + `
void main() {
  vec2 p = (gl_FragCoord.xy - .5 * uRes) / uR;
  gl_FragColor = vec4(mix(inkAt(p), vec3(1.), .10 * smoothstep(-.2, .6, p.y)), 1.);
}`

// A canvas that one of these is drawn on. Without a graphics card (or while Windows has taken it away) ok is false.
// width: in px, as in app.css. It is not asked of the page: that would make it work out its layout in every frame.
function createPicture(canvas, width, code, onChange) {
  let gl = null, places = {}, ok = false
  function open() {
    ok = false
    gl ??= canvas.getContext("webgl", { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false })
    if (!gl || gl.isContextLost()) return
    const program = gl.createProgram()
    for (const [type, text] of [[gl.VERTEX_SHADER, CORNERS], [gl.FRAGMENT_SHADER, code]]) {
      const shader = gl.createShader(type)
      gl.shaderSource(shader, text)
      gl.compileShader(shader)
      gl.attachShader(program, shader)
    }
    gl.bindAttribLocation(program, 0, "corner")
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return
    gl.useProgram(program)
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    places = {}
    ok = true
  }
  canvas.addEventListener("webglcontextlost", (e) => {
    e.preventDefault() // asks for it back
    ok = false
    onChange()
  })
  canvas.addEventListener("webglcontextrestored", () => {
    open()
    onChange()
  })
  open()
  return {
    get ok() { return ok },
    draw(values) {
      if (!ok) return
      const size = Math.round(width * devicePixelRatio) // (another screen can have another density)
      if (canvas.width !== size) canvas.width = canvas.height = size
      gl.viewport(0, 0, canvas.width, canvas.height)
      values.uRes = [canvas.width, canvas.height]
      for (const name in values) {
        const place = (places[name] ??= { at: gl.getUniformLocation(gl.getParameter(gl.CURRENT_PROGRAM), name) }).at
        if (!place) continue
        const v = values[name]
        if (typeof v === "number") gl.uniform1f(place, v)
        else if (name === "uBars") gl.uniform1fv(place, v)
        else gl.uniform2fv(place, v)
      }
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    },
  }
}

// ---------- the motion ----------

// halo, disc, ink: the canvases. marks: every logo that shows the bars. mark: the one inside the orb, which moves with it.
// onPicture(ok): told when the orb can, or can no longer, be drawn; the page then shows a plain disc.
function createOrb({ halo, disc, ink, marks, mark, onPicture }) {
  const RADIUS = 32 // px, as in app.css
  const STEP = 1 / 240 // s: the springs are worked out this finely, whatever the screen's rate
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
  const calm = matchMedia("(prefers-reduced-motion: reduce)")
  const dark = matchMedia("(prefers-color-scheme: dark)")

  const bars = REST.map((h) => new Spring(h, 300, 19))
  const size = new Spring(1, 330, 21)
  const leanX = new Spring(0, 120, 17), leanY = new Spring(0, 120, 17) // the light is heavier than the bars, so it comes later
  const glow = new Spring(0.34, 90, 17), reach = new Spring(0.3, 110, 16)
  const run = new Spring(0, 60, 15), live = new Spring(0, 70, 16)
  const springs = [...bars, size, leanX, leanY, glow, reach, run, live]

  let state = "idle" // rest | idle | listen | think
  let moment = null // something short that plays over it: { name: "done" | "nothing", from }
  let shape = "card", shapedAt = -9 // what the window is: "orb" or "card", and since when
  let clock = 0, flow = 3, pace = 0, stir = 0, head = 1.9
  let pointer = null, over = false, down = false
  let raw = 0, loud = [0, 0, 0], swell = 0 // the voice now and a moment ago: it runs from the middle bar outwards; the light swells slower
  let ring = null, kicks = []
  let running = false, last = 0

  const onChange = () => {
    onPicture(pictures.every((p) => p.ok))
    wake()
  }
  const pictures = [createPicture(halo, 208, HALO, onChange), createPicture(disc, 80, DISC, onChange), createPicture(ink, 38, INK, onChange)]
  const drawBars = createMarks(marks, () => wake())
  const kick = (i, after, v) => kicks.push({ i, at: clock + after, v })

  // Where everything wants to be right now.
  function aim(dt) {
    const now = moment ? moment.name : state, t = moment ? clock - moment.from : 0
    const near = pointer ? clamp((3 - Math.hypot(pointer.x, pointer.y)) / 1.6, 0, 1) : 0 // it notices the mouse just before it arrives
    let speed = 0
    for (const b of bars) { b.k = 300; b.c = 19 }
    size.to = 1
    if (now === "rest") {
      glow.to = over ? 1.25 : 0.34 + near * 0.3
      reach.to = over ? 0.82 : 0.3 + near * 0.14
      live.to = over ? 1 : near * 0.5
      speed = over ? 1.5 : near * 0.6
      if (over) stir += dt * 6.2
      const under = pointer ? clamp(pointer.x, -1, 1) * 2.4 : 0
      // The bar under the mouse stands up, its neighbours a bit less; a slow wave keeps them going when the mouse stops.
      bars.forEach((b, i) => { b.to = over ? 0.27 + REST[i] * 0.2 + 0.4 * Math.exp(-((i - 2 - under) ** 2) / 1.4) + Math.sin(stir - i * 0.95) * 0.12 : REST[i] })
    } else if (now === "listen") {
      size.to = 1 + loud[0] * 0.07
      glow.to = 1.15 + swell * 0.6; reach.to = 0.72 + swell * 0.75; live.to = 1
      speed = 1.1 + swell * 4.5
      stir += dt * (2.2 + loud[0] * 13)
      bars.forEach((b, i) => {
        b.k = 620; b.c = 31
        const out = Math.abs(i - 2)
        const heard = loud[out] ** 0.7 // so that a normal voice already moves them well
        b.to = [0.34, 0.27, 0.2][out] + 0.07 * Math.sin(clock * 2.4 - out * 0.7) + heard * [0.72, 0.64, 0.46][out] * (0.74 + 0.36 * wave(stir, i + 1))
      })
    } else if (now === "think") {
      size.to = 0.98; glow.to = 1.3; reach.to = 0.78; live.to = 1
      speed = 1.3
      head -= dt * (3.9 - 1.1 * Math.sin(head)) // round and round, a little faster on the way down
      const at = 2 + 2.3 * Math.cos(head) // the bars rise as the light passes them
      bars.forEach((b, i) => { b.k = 420; b.c = 32; b.to = 0.2 + 0.6 * Math.exp(-((i - at) ** 2) / 2.6) })
    } else if (now === "done") {
      size.to = 1.06; glow.to = 1.5; reach.to = 0.85; live.to = 1
      speed = 3
      bars.forEach((b, i) => { b.to = [0.96, 0.8, 0.56][Math.abs(i - 2)] })
      if (t > 0.42) moment = null
    } else if (now === "nothing") {
      size.to = 0.94; glow.to = 0.2; reach.to = 0.26; live.to = 0.25
      speed = 0.2
      bars.forEach((b, i) => { b.k = 380; b.c = 30; b.to = t > i * 0.03 ? W : REST[i] })
      if (t > 0.95) moment = null
    } else { // the card is open and has nothing to do: a small slow wave
      glow.to = 0.6; reach.to = 0.5; live.to = 0.6
      speed = 0.5
      stir += dt * 0.55
      bars.forEach((b, i) => { b.to = REST[i] + wave(stir, i + 1) * 0.06 * (0.6 + REST[i] * 0.6) })
    }
    if (down) bars.forEach((b) => { b.to *= 0.82 })
    if (shape === "card") size.to = 1 // the logo lands in the card at exactly its own size
    const pull = shape === "card" ? 0 : now === "rest" ? near : now === "listen" ? near * 0.35 : 0
    leanX.to = pull && clamp(pointer.x, -1, 1) * pull
    leanY.to = pull && clamp(pointer.y, -1, 1) * pull
    run.to = now === "think" ? 1 : 0
    pace += (speed - pace) * (1 - Math.exp(-dt * 6))
  }

  function step(dt) {
    clock += dt
    loud[0] += (raw - loud[0]) * (1 - Math.exp(-dt * (raw > loud[0] ? 30 : 9))) // up fast with the voice, down a little slower
    loud[1] += (loud[0] - loud[1]) * (1 - Math.exp(-dt * 24))
    loud[2] += (loud[1] - loud[2]) * (1 - Math.exp(-dt * 24))
    swell += (raw - swell) * (1 - Math.exp(-dt * (raw > swell ? 9 : 3.5)))
    aim(dt)
    kicks = kicks.filter((k) => {
      if (clock < k.at) return true
      bars[k.i].v += k.v
    })
    for (const s of springs) s.step(dt)
    flow += dt * pace
  }

  function draw() {
    const shares = bars.map((b) => clamp(b.x, W, 1))
    drawBars(shares)
    const t = moment ? clock - moment.from : 0
    const shake = moment?.name === "nothing" ? 0.13 * Math.sin(t * 24) * Math.exp(-t * 5.5) : 0
    const off = [leanX.x * 0.035 + shake, leanY.x * 0.035]
    mark.style.translate = `${((off[0] + leanX.x * 0.07) * RADIUS).toFixed(2)}px ${(-(off[1] + leanY.x * 0.07) * RADIUS).toFixed(2)}px`
    mark.style.scale = size.x.toFixed(4)
    if (shape === "card" && clock - shapedAt > 0.8) return // the card is open: the disc and its light are not seen
    const since = ring === null ? 1 : Math.min(1, (clock - ring) / 0.75)
    const turn = [flow * 0.85, -flow * 0.62 + 2.2, flow * 0.5 + 4.1, -flow * 1.05 + 5.5]
    const values = {
      uOff: off, uLean: [leanX.x, leanY.x], uR: RADIUS * devicePixelRatio, uS: size.x, uT: flow,
      uGlow: Math.max(0, glow.x), uReach: Math.max(0.05, reach.x), uRun: clamp(run.x, 0, 1), uHead: ((head % 6.28318) + 6.28318) % 6.28318,
      uDark: dark.matches ? 1 : 0, uLive: clamp(live.x, 0, 1), uBars: shares,
      uRing: 0.8 + 1.7 * (1 - (1 - since) ** 2.6), uRingOn: (1 - since) ** 1.6,
      uLobe: turn.flatMap((a, i) => [a, [0.9, 1, 1, 0.7][i] * (0.8 + 0.45 * wave(flow * 0.9, i + 3)) * (1 + swell * (0.3 + 0.55 * wave(flow * 1.4, i + 8)))]),
    }
    for (const picture of pictures) picture.draw(values)
  }

  // At rest, with nothing left to move.
  const settled = () => state === "rest" && !moment && !pointer && !over && !down && !kicks.length && pace < 0.01 && (ring === null || clock - ring > 0.75) && springs.every((s) => s.still)

  function frame(ts) {
    for (let left = clamp((ts - last) / 1000, 0, 0.05); left > 1e-6; left -= STEP) step(Math.min(left, STEP))
    last = ts
    draw()
    running = !settled()
    if (running) requestAnimationFrame(frame)
  }

  function wake() {
    if (running) return
    running = true
    if (calm.matches) return void requestAnimationFrame(still)
    last = performance.now()
    requestAnimationFrame(frame)
  }

  // Windows is set to show no animations: every change is one new picture, and nothing moves in between.
  function still() {
    running = false
    moment = null; ring = null; kicks = []
    aim(0)
    for (const s of springs) { s.x = s.to; s.v = 0 }
    if (state !== "rest" || !over) bars.forEach((b, i) => { b.x = REST[i] })
    draw()
  }

  dark.addEventListener("change", wake)
  document.addEventListener("visibilitychange", wake) // the window was away: its picture may be gone
  onPicture(pictures.every((p) => p.ok))
  wake()

  return {
    // rest: small and still. idle: the card is open. listen, think: what they say.
    set(next) {
      if (next === state) return
      state = next
      if (next !== "listen") raw = 0
      if (next === "listen" || next === "think") moment = null
      if (next === "listen") REST.forEach((_, i) => kick(i, Math.abs(i - 2) * 0.03, 5))
      if (next === "think") head = 1.9
      wake()
    },
    // done: the bars jump up and a ring of light goes out. nothing: it closes to dots and shakes its head.
    play(name) {
      moment = name ? { name, from: clock } : null
      if (name === "done") {
        ring = clock
        REST.forEach((_, i) => kick(i, Math.abs(i - 2) * 0.045, 9))
      }
      wake()
    },
    level(v) { raw = clamp(v, 0, 1) },
    // Where the mouse is, in orb radii from its middle (y up), and whether it is on the orb.
    point(p, on) {
      const close = p && Math.hypot(p.x, p.y) < 3 ? p : null
      if (!close && !pointer && on === over) return // far away: nothing to wake up for
      if (on && !over && state === "rest" && close) {
        // A ripple runs through the bars from the side the mouse came in.
        const from = close.x < 0 ? 0 : 4
        REST.forEach((_, i) => kick(i, Math.abs(i - from) * 0.038, 7.5))
      }
      pointer = close
      over = Boolean(on)
      wake()
    },
    press(yes, clicked = false) {
      down = yes
      if (clicked) ring = clock
      wake()
    },
    shape(next) {
      if (next === shape) return
      shape = next
      shapedAt = clock
      wake()
    },
    get asleep() { return !running },
  }
}
