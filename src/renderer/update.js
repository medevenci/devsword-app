// A newer version: the line on the left that is only there when there is one, and "Updates" in Settings. The looking and
// the updating are done by the main process (src/main/update.js). Where this copy cannot be updated at all (the folder the
// public version is made from), nothing of it shows.
function drawUpdate() {
  const { way, version, now, looked, error } = state.update
  const line = $("newVersion"), button = $("updateBtn"), desc = $("updateDesc")
  const updating = now === "updating"
  line.hidden = !version
  line.classList.toggle("busy", updating)
  line.disabled = updating
  line.querySelector(".what").textContent = updating ? "Updating…" : `Update to ${version}`

  $("updateRow").hidden = !way
  button.textContent = version ? (way === "git" ? "Update" : "Open GitHub") : "Check now"
  button.classList.toggle("main", Boolean(version))
  button.disabled = Boolean(now)
  desc.classList.toggle("bad", Boolean(error))
  desc.textContent = error
    || (updating ? "Dev'sword closes now and comes back by itself. That can take a minute."
      : now ? "Looking for a newer version…"
      : version ? (way === "git" ? `Version ${version} is here. Dev'sword closes for a moment to update.` : `Version ${version} is here. Download it from GitHub, like the first time.`)
      : looked ? "You have the newest version."
      : "Dev'sword looks for a newer version once a day.")
}

async function pressUpdate() {
  if (!state.update.version) return act("update:look")
  if (state.update.way === "page") return act("update:page")
  const answer = await act("update")
  if (answer.state?.update.error) go("settings") // where it says what went wrong
}
for (const id of ["updateBtn", "newVersion"]) $(id).addEventListener("click", pressUpdate)

// The first time the window opens after an update.
function sayUpdated() {
  if (!state.update.updated) return
  act("update:told")
  toast(`Dev'sword is now version ${state.version}.`, "What's new", () => act("update:page"))
}
