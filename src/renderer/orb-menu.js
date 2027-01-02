// The orb's own menu: what is useful while you work with the orb. Three short lists, by what the orb is doing: at rest,
// listening to you, or thinking. The tray menu is about the app; what belongs there (Settings, Quit) is not repeated here.
// Agreed on in effects/orb-menu-demo.html. Used by menu.js, which has the keyboard, the mouse and the opening.
// act(name, arg): ask the main process to do it (see orbAct in main.js). tick: the picture of a tick.
function createOrbMenu(box, act, tick) {
  const MOST = 4 // projects
  let focus = null // the switch, while it is in the list

  const el = (name, cls, text = "") => {
    const e = document.createElement(name)
    e.className = cls
    e.textContent = text
    return e
  }

  function item(text, run, aside = "") {
    const line = el("button", "item")
    line.type = "button"
    line.setAttribute("role", "menuitem")
    line.append(el("span", "mark-col"), el("span", "what", text))
    if (aside) line.append(el("span", "aside", aside))
    line.addEventListener("click", run)
    return line
  }

  function separator() {
    const line = el("div", "sep")
    line.setAttribute("role", "separator")
    return line
  }

  // Your latest projects, in the order of the alphabet, so that each keeps its place. Over them the same Focus switch as
  // on the card. Off: the tick goes, and comes back with the switch.
  function projects(state) {
    const cap = el("div", "cap with-switch")
    const btn = el("button", "focus-toggle")
    btn.type = "button"
    btn.setAttribute("aria-label", "Focus on a project")
    btn.setAttribute("aria-pressed", "false")
    cap.append(el("span", "", "Project"), btn)
    focus = focusToggle(btn, (on) => act("switch", on))
    const names = state.focus.recents.slice(0, MOST).sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }))
    return [cap, ...names.map((one) => {
      const line = item(one.name, () => act("project", one.path))
      line.setAttribute("role", "menuitemradio")
      line.dataset.path = one.path
      return line
    })]
  }

  function lastPrompt({ quote, written }) {
    const cap = el("div", "cap")
    cap.append(el("span", "", "Last prompt"), el("span", "quote", quote.replace(/\s+/g, " ")))
    return [separator(), cap, ...(written ? [item("Paste it again", () => act("paste"))] : []), item("Write it again", () => act("again"))]
  }

  const LISTS = {
    rest: (state) => [
      ...projects(state),
      item("Choose a project…", () => act("pick")),
      ...(state.last ? lastPrompt(state.last) : []),
      separator(),
      item("Hide until I talk", () => act("hide"), state.hotkey),
      item("Open Dev'sword", () => act("open")),
    ],
    // (With no project yet there is nothing to switch to: the folder list cannot open while you talk.)
    talk: (state) => [...(state.focus.recents.length ? [...projects(state), separator()] : []), item("Start over", () => act("restart")), item("Cancel", () => act("cancel"), "Esc")],
    think: () => [item("Cancel", () => act("cancel"), "Esc")],
  }

  // What can change while it is open: the switch, and with it the ticks.
  function update(state, animate = true) {
    const { on, folder } = state.focus
    focus?.set(on, animate)
    box.classList.toggle("unfocused", !on)
    for (const line of box.querySelectorAll("[data-path]")) {
      const mark = line.querySelector(".mark-col"), here = line.dataset.path === folder
      if (here !== Boolean(mark.firstChild)) mark.innerHTML = here ? tick : ""
      line.setAttribute("aria-checked", String(here && on))
    }
  }

  return {
    show(state) {
      focus = null
      box.replaceChildren(...LISTS[state.kind](state))
      update(state, false)
    },
    update,
  }
}
