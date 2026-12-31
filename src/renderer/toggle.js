/*
 * Focus toggle, version 3 (from effects/focus-toggle-demo.html). The knob is one shape whose front edge
 * leaves first and whose back edge catches up, so it stretches like liquid and never shrinks.
 * A click only asks: onRequest(wantedState) decides, and calls set() when the change is real.
 */
function focusToggle(btn, onRequest) {
  btn.innerHTML = '<span class="ft-knob"></span><span class="ft-label">Focus</span>'
  const knob = btn.querySelector(".ft-knob"), label = btn.querySelector(".ft-label")
  const FRONT = 260, BACK = 330
  const SETTLE = "cubic-bezier(0.3, 1.3, 0.5, 1)" // fast out, tiny overshoot, soft landing
  const CATCH_UP = "cubic-bezier(0.5, 0, 0.25, 1)" // a beat late to leave, then hurries in
  let running = []

  function move(on) {
    const cs = getComputedStyle(btn)
    const px = (n) => parseFloat(cs.getPropertyValue(n))
    const pad = px("--ft-pad"), travel = px("--ft-w") - px("--ft-knob-w") - pad * 2
    const near = pad + "px", far = pad + travel + "px"
    const both = { fill: "both" }
    const leftKF = on ? [{ left: near }, { left: far }] : [{ left: far }, { left: near }]
    const rightKF = on ? [{ right: far }, { right: near }] : [{ right: near }, { right: far }]
    const [a, b] = on ? [0, travel] : [travel, 0]
    running.forEach((x) => x.cancel())
    running = [
      knob.animate(leftKF, { ...both, duration: on ? BACK : FRONT, easing: on ? CATCH_UP : SETTLE }),
      knob.animate(rightKF, { ...both, duration: on ? FRONT : BACK, easing: on ? SETTLE : CATCH_UP }),
      knob.animate([{ transform: "scaleY(1)" }, { transform: "scaleY(0.92)", offset: 0.4 }, { transform: "scaleY(1)" }], { ...both, duration: BACK, easing: "ease-out" }),
      label.animate([{ transform: `translateX(${a}px)` }, { transform: `translateX(${b}px)` }], { ...both, duration: FRONT, easing: SETTLE }),
    ]
  }

  const api = {
    get: () => btn.getAttribute("aria-pressed") === "true",
    set(on, animate = true) {
      if (on === api.get()) return
      btn.setAttribute("aria-pressed", String(on))
      if (animate && !matchMedia("(prefers-reduced-motion: reduce)").matches) move(on)
    },
  }
  btn.addEventListener("click", () => onRequest(!api.get()))
  return api
}
