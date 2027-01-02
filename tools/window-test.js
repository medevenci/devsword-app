// Test helper, not part of the app: opens Dev'sword's own window with made-up prompts, tries everything in it, and
// takes pictures. The window is kept off the screen. Test mode has an empty profile of its own, so none of your
// prompts, words or settings are seen or changed; the clipboard is left alone; the keys typed in are made up; and the
// rewriting service is replaced by a ready answer, so nothing is sent.
// Run with:  npx electron tools/window-test.js <output folder>      (set DEVSWORD_THEME=dark or light to choose)
process.env.DEVSWORD_TEST = "1"
process.env.OPENROUTER_API_KEY ||= "none" // without any key the app opens on Settings; nothing is sent here, so this one will do
process.env.DEVSWORD_HOTKEY ??= process.env.DEVSWORD_THEME === "light" ? "Ctrl+Shift+F11" : "Ctrl+Shift+F12" // so that it can run next to the others
const { app, screen, globalShortcut } = require("electron")
const fs = require("node:fs")
const path = require("node:path")
app.commandLine.appendSwitch("disable-features", "CalculateNativeWinOcclusion")
app.commandLine.appendSwitch("disable-renderer-backgrounding")
app.commandLine.appendSwitch("disable-background-timer-throttling")
app.commandLine.appendSwitch("disable-backgrounding-occluded-windows")
const openrouter = require("../src/main/openrouter")
const asked = []
openrouter.rewrite = async (request) => {
  asked.push(request)
  await new Promise((r) => setTimeout(r, 350))
  if (/fail/.test(request.transcript)) throw new Error("fetch failed")
  return "Written again:\n- The first point.\n- The second point."
}
require("../src/main/main.js")

const out = path.resolve(process.argv[2] || "window")
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const until = async (test, ms = 4000) => {
  for (const start = Date.now(); Date.now() - start < ms; await wait(25)) if (await test()) return true
  return false
}
const HOUR = 3600000
const lighthouse = { name: "lighthouse", path: "C:\\x\\lighthouse" }, shop = { name: "photo-shop", path: "C:\\x\\photo-shop" }, phrasebook = { name: "phrasebook", path: "C:\\x\\phrasebook" }
const MADE_UP = [
  [0.3, shop, "okay so the page with the photos um when I open it, it takes like five seconds and it's just white so put something there so I know it's loading, and also when I click on a photo I want it to open big and close it with the escape key", "Improve the photos page:\n- While it loads, which takes about five seconds, show a loading indicator instead of a blank white page.\n- When I click a photo, open it in a large view.\n- Pressing the Escape key should close that large view."],
  [0.9, lighthouse, "so the part where we wrote about the two servers make that a small table and the list of sizes mark it final now", "Two changes to NOTES.md:\n- Turn the section on the two servers into a small table.\n- Mark the list of sizes as final."],
  [1.4, null, "why is it still showing the old icon in the tray I restarted it twice", "Why is the tray still showing the old icon? I restarted the app twice."],
  [26, phrasebook, "the text is too small everywhere and the buttons too", "Make the text a bit bigger everywhere, and make the buttons bigger too. They are too small on my screen."],
  [27, lighthouse, "add to the research what we found about the key, if it works for the other models too", "Add to RESEARCH.md what we found about the key: whether it works for other models too, through Open Router."],
  [76, phrasebook, "when I paste a long text it cuts the end so fix that", "Long pasted texts lose their end. Fix it so the whole text is kept."],
]

app.whenReady().then(async () => {
  fs.mkdirSync(out, { recursive: true })
  const report = { checks: {} }
  const checks = report.checks
  const errors = []
  try {
    await wait(900)
    const the = global.__devswordApp
    const left = Math.min(...screen.getAllDisplays().map((d) => d.bounds.x)) - 3000
    let box = null
    const open = async (page) => {
      the.open(page)
      await until(() => the.window())
      if (the.window() !== box) {
        box = the.window()
        box.setPosition(left, 100)
        box.webContents.on("console-message", (e) => e.level === "error" && errors.push(e.message))
      }
      return until(() => box.isVisible())
    }
    const js = (code) => box.webContents.executeJavaScript(code)
    const click = (selector) => js(`document.querySelector(${JSON.stringify(selector)}).click(); 0`)
    const button = (text, within = "body") => js(`(() => { const b = [...document.querySelectorAll(${JSON.stringify(within + " button")})].find((one) => one.textContent.trim() === ${JSON.stringify(text)}); b?.click(); return Boolean(b) })()`)
    const shot = async (name, settle = 450) => {
      await wait(settle)
      fs.writeFileSync(path.join(out, name + ".png"), (await box.webContents.capturePage()).toPNG())
    }
    const press = (keyCode, modifiers = []) => {
      box.webContents.sendInputEvent({ type: "keyDown", keyCode, modifiers })
      box.webContents.sendInputEvent({ type: "keyUp", keyCode, modifiers })
    }
    const type = (selector, value) => js(`{ const f = document.querySelector(${JSON.stringify(selector)}); f.focus(); f.value = ${JSON.stringify(value)}; f.dispatchEvent(new Event("input", { bubbles: true })) } 0`)
    const lines = () => js(`[...document.querySelectorAll(".p .goal")].map((g) => g.textContent)`)

    // ---------- empty, the first time ----------
    checks.opens = await open()
    await shot("0-empty", 700)
    checks.saysThereIsNothing = await js(`!document.getElementById("none").hidden && document.getElementById("noneTitle").textContent === "No prompts yet"`)
    checks.youCanWriteAtOnce = await js(`document.activeElement.id === "writeText" && document.getElementById("writeBtn").disabled`)

    // ---------- with prompts ----------
    for (const [hours, project, said, text] of [...MADE_UP].reverse()) the.prompts.add({ said, text, project }).at = Date.now() - hours * HOUR
    box.close()
    await until(() => !the.window())
    checks.opensAgain = await open()
    await shot("1-all", 500)
    checks.showsAll = (await lines()).length === 6
    report.days = await js(`[...document.querySelectorAll(".day")].map((d) => d.textContent)`)
    checks.byDay = report.days.length >= 2 && /Today|Yesterday/.test(report.days[0])
    checks.projectsOnTheLeft = JSON.stringify(await js(`[...document.querySelectorAll("#projects .what")].map((p) => p.textContent)`)) === '["lighthouse","photo-shop","phrasebook"]'

    await click(".p .line1")
    const film = []
    for (const start = Date.now(); Date.now() - start < 360; ) film.push(await js(`[...document.querySelectorAll(".p")].slice(0, 2).map((p) => Math.round(p.getBoundingClientRect().height))`))
    report.unfolding = film.map((f) => f[0]).filter((h, i, all) => h !== all[i - 1])
    checks.unfoldsWithoutJumping = report.unfolding.length > 4 && report.unfolding.every((h, i, all) => !i || h >= all[i - 1])
    await shot("2-open")
    checks.showsAllOfIt = await js(`document.querySelectorAll(".p.open .point").length === 3`)
    await button("What I said")
    await shot("3-what-I-said")
    checks.showsWhatISaid = await js(`document.querySelector(".p.open .body").textContent.startsWith("okay so the page")`)

    await button("Write it again")
    await wait(120)
    checks.saysItIsWriting = await js(`[...document.querySelectorAll(".p.open button")].some((b) => b.textContent === "Writing…" && b.disabled)`)
    checks.writesAgain = await until(() => js(`document.querySelector(".p.open .goal").textContent === "Written again" && document.querySelectorAll(".p.open .point").length === 2`))
    checks.sendsMyWords = asked[0].words.some((word) => word.right === "Dev'sword") && asked[0].transcript.startsWith("okay so")

    await button("Delete")
    checks.deletes = await until(async () => (await lines()).length === 5)
    await shot("4-deleted", 250)
    await button("Undo", "#toast")
    checks.undoBringsItBack = await until(async () => (await lines())[0] === "Written again" && (await lines()).length === 6)

    await type("#search", "photo escape")
    checks.searchesWhatISaid = (await lines()).length === 1
    await type("#search", "zzz")
    checks.saysNothingFound = await js(`document.getElementById("noneTitle").textContent === "Nothing found"`)
    await type("#search", "")

    // ---------- a new one arrives while it is open; one that failed ----------
    the.remember({ said: "make the title red", text: "Make the title red.", project: null })
    checks.newOneArrives = await until(async () => (await lines())[0] === "Make the title red.")
    checks.comesInSoftly = await js(`document.querySelector(".p").classList.contains("fresh")`)
    the.remember({ said: "please fail this", project: null, error: "No internet connection, or OpenRouter cannot be reached." })
    await until(async () => (await lines())[0] === "please fail this")
    await click(".p .line1")
    await shot("5-not-written")
    await button("Write it now")
    checks.tellsWhenItFailsAgain = await until(() => js(`!document.getElementById("toast").hidden && /internet/.test(document.getElementById("toast").textContent)`))
    the.remember({ said: "please fail this", text: "It worked now.", project: null })
    checks.tryingAgainIsNotSavedTwice = (await until(async () => (await lines())[0] === "It worked now.")) && (await lines()).length === 8

    // ---------- fixing a name where you see it ----------
    await type("#search", "RESEARCH.md")
    await click(".p .line1")
    await wait(350)
    await js(`{ const text = document.querySelector(".p.open .goal").firstChild; const at = text.data.indexOf("Open Router"); const r = document.createRange(); r.setStart(text, at); r.setEnd(text, at + 11); getSelection().removeAllRanges(); getSelection().addRange(r); document.dispatchEvent(new MouseEvent("mouseup")) } 0`)
    checks.offersToFix = await until(() => js(`!document.getElementById("fix").hidden`))
    await shot("6-fix-spelling", 200)
    await click("#fix")
    await type("#fixTo", "OpenRouter")
    await shot("7-fix-spelling", 200)
    await js(`document.getElementById("fixForm").requestSubmit(); 0`)
    checks.fixesThePrompt = await until(async () => (await lines())[0]?.endsWith("through OpenRouter."))
    checks.remembersTheWord = the.words.all().find((word) => word.right === "OpenRouter")?.heard.join() === "open router" // it was known already, only written differently

    // ---------- one project ----------
    await js(`go("C:\\\\x\\\\lighthouse"); 0`)
    await shot("8-project", 500)
    checks.onlyThatProject = (await lines()).length === 2 && (await js(`document.getElementById("promptsTitle").textContent`)) === "lighthouse"

    // ---------- Words ----------
    await click('[data-go="words"]')
    await shot("9-words", 500)
    checks.startsWithSomeNames = await js(`document.querySelectorAll(".word").length === 4`)
    await type("#newWord", "Lumen")
    await js(`document.getElementById("addWord").requestSubmit(); 0`)
    checks.addsAName = await until(() => js(`document.querySelector(".word b").textContent === "Lumen"`))
    await click(".word-main")
    await wait(100)
    await type(".word.edit .field:nth-child(2)", "lumin, loo men")
    await shot("10-word-open", 150)
    await js(`document.querySelector(".word.edit").requestSubmit(); 0`)
    checks.addsWhatItHears = await until(() => JSON.stringify(the.words.all()[0].heard) === '["lumin","loo men"]')
    await click(".word .icon-btn")
    checks.removesAName = await until(() => the.words.all()[0].right !== "Lumen")
    await button("Undo", "#toast")
    checks.undoBringsTheNameBack = await until(() => the.words.all()[0].right === "Lumen" && the.words.all()[0].heard.length === 2)

    // ---------- adding a project ----------
    await click('[data-go="add"]')
    checks.listsFolders = await until(() => js(`document.querySelectorAll("#folders .row").length > 0`))
    await shot("11-add-project")

    // ---------- Settings ----------
    await click('[data-go="settings"]')
    await shot("12-settings", 500)
    const before = the.state()
    await click("#paste")
    checks.pasteSwitch = await until(() => the.state().autoPaste === !before.autoPaste)
    const other = before.theme === "light" ? "dark" : "light"
    await click(`#theme [data-value="${other}"]`)
    checks.appearance = await until(async () => the.state().theme === other && (await js(`matchMedia("(prefers-color-scheme: dark)").matches`)) === (other === "dark"))
    await click(`#theme [data-value="${before.theme}"]`)
    // A line that says "Missing" is as high as the others.
    checks.missingFitsInItsLine = await js(`(() => { const saved = document.querySelector("#pass .saved"), was = saved.className; saved.className = "saved missing"; const high = $("pass").offsetHeight; saved.className = was; return high === $("key").offsetHeight })()`)
    // A newer version. What GitHub would say is filled in here; a real update is tried in test/update.test.js.
    const version = async (update) => js(`{ const was = state.update; state.update = { way: "git", version: "", now: "", looked: false, error: "", ...${JSON.stringify(update)} }; drawUpdate(); const seen = [newVersion.hidden ? "" : newVersion.textContent.trim(), $("updateRow").hidden, $("updateBtn").textContent, $("updateBtn").disabled, $("updateDesc").textContent]; state.update = was; seen }`)
    checks.noNewVersion = JSON.stringify((await version({ looked: true }))) === '["",false,"Check now",false,"You have the newest version."]'
    const there = await version({ version: "9.0.0" })
    checks.newVersion = there[0] === "Update to 9.0.0" && there[2] === "Update"
    await js(`$("updateRow").scrollIntoView({ block: "center" }); 0`)
    await shot("12-update", 200)
    const busy = await version({ version: "9.0.0", now: "updating" })
    checks.saysItIsUpdating = busy[0] === "Updating…" && busy[3] && /comes back by itself/.test(busy[4])
    checks.saysWhyItFailed = (await version({ version: "9.0.0", error: "It did not work." }))[4] === "It did not work."
    await js(`drawUpdate(); 0`)
    // A new shortcut. The keys go to this window only, not to Windows.
    const record = async (key, modifiers) => {
      await click("#hotkeyBtn")
      await wait(100)
      const paused = !globalShortcut.isRegistered(the.state().hotkey)
      press(key, modifiers)
      await wait(250)
      return { paused, says: await js(`document.getElementById("hotkeyDesc").textContent`), recording: await js(`recording`) }
    }
    box.focus()
    const was = the.state().hotkey
    const typing = await record("a", ["shift"])
    checks.refusesTypingKeys = /typing/.test(typing.says) && typing.paused && globalShortcut.isRegistered(was)
    checks.refusesCtrlC = /already does something/.test((await record("c", ["control"])).says) && globalShortcut.isRegistered(was)
    const wanted = before.theme === "light" ? ["F7", "Ctrl+Alt+F7"] : ["F6", "Ctrl+Alt+F6"]
    const good = await record(wanted[0], ["control", "alt"])
    checks.newShortcutWorks = the.state().hotkey === wanted[1] && globalShortcut.isRegistered(wanted[1]) && !globalShortcut.isRegistered(was) && !good.recording
    // A key: something that is not one, then a made-up one of the right shape (in test mode it goes nowhere).
    await click("#key .btn")
    await type("#key .field", "hello")
    await js(`document.querySelector("#key form").requestSubmit(); 0`)
    checks.refusesWhatIsNotAKey = await until(() => js(`/not an OpenRouter key/.test(document.querySelector("#key .bad")?.textContent)`))
    await type("#key .field", "sk-or-v1-0000000000000000000000000000")
    await js(`document.querySelector("#key form").requestSubmit(); 0`)
    checks.takesAKey = await until(() => js(`!document.querySelector("#key form")`))
    checks.keysNeverReachThePage = !/sk-/.test(await js(`JSON.stringify(state)`))
    // Not saving, and clearing.
    await click("#keep")
    await until(() => the.state().keep === false)
    the.remember({ said: "secret", text: "Secret." })
    checks.savesNothingWhenOff = !the.prompts.all().some((entry) => entry.said === "secret")
    await click("#clear")
    await shot("13-clear-asks", 150)
    checks.clearAsksFirst = the.prompts.all().length === 8 && (await js(`document.getElementById("clearDesc").textContent`)) === "Delete all 8 prompts for good?"
    await click("#clear")
    checks.clears = await until(() => the.prompts.all().length === 0)

    // ---------- writing one instead of talking ----------
    const onDisk = () => JSON.parse(fs.readFileSync(path.join(app.getPath("userData"), "prompts.json"), "utf8"))
    const inBox = () => js(`document.getElementById("writeText").value`)
    const hint = () => js(`document.getElementById("writeHint").textContent`)
    const write = async (text) => {
      await type("#writeText", text)
      box.focus()
      press("Enter")
    }
    const reopen = async () => {
      box.close()
      await until(() => !the.window())
      await open()
    }
    // Saving is off here: you still get your prompt, but it is not written to the disk and is gone with the window.
    await js(`go("all"); 0`)
    await write("just once")
    checks.showsWhatIsNotSaved = (await until(async () => (await lines())[0] === "Written again")) && onDisk().length === 0
    await reopen()
    checks.forgetsWhatIsNotSaved = (await lines()).length === 0 && the.prompts.all().length === 0
    await js(`act("keep", true); 0`)
    await until(() => the.state().keep === true)

    the.remember({ said: "an older one", text: "An older one.", project: lighthouse })
    await until(async () => (await lines()).length === 1)
    await type("#writeText", "the menu is too slow\nmake it quicker\nand the button under it should be green")
    await shot("14-typed", 200)
    const count = asked.length
    box.focus()
    press("Enter", ["shift"])
    await wait(100)
    checks.shiftEnterDoesNotSend = asked.length === count && !(await js(`sending`))
    press("Enter")
    checks.saysItIsWritingIt = await until(() => js(`document.getElementById("writeBtn").textContent === "Writing…" && document.getElementById("writeBtn").disabled && document.getElementById("writeText").readOnly`), 300)
    await shot("15-writing", 200)
    checks.opensTheResult = await until(() => js(`document.querySelector(".p.open .goal")?.textContent === "Written again" && document.querySelectorAll(".p.open .point").length === 2`))
    await shot("16-written", 500)
    checks.sendsWhatIWrote = asked.length === count + 1 && asked[count].transcript === "the menu is too slow\nmake it quicker\nand the button under it should be green"
    checks.savesIt = onDisk()[0].said.startsWith("the menu is too slow") && onDisk()[0].typed === true
    checks.boxIsReadyAgain = (await inBox()) === "" && (await js(`document.activeElement.id === "writeText" && !document.getElementById("writeText").readOnly`))
    checks.saysIWroteIt = await button("What I wrote", ".p.open")

    await write("please fail this one")
    checks.keepsMyTextWhenItFails = (await until(async () => /internet/.test(await hint()))) && (await inBox()) === "please fail this one" && the.prompts.all().length === 2
    await shot("17-failed", 200)
    await write("x".repeat(12001))
    checks.refusesWhatIsTooLong = (await until(async () => /too long/.test(await hint()))) && (await inBox()).length === 12001 && asked.length === count + 2
    await type("#writeText", "not finished yet")
    await wait(600)
    await reopen()
    checks.keepsADraft = (await inBox()) === "not finished yet"

    await js(`go("C:\\\\x\\\\lighthouse"); 0`)
    await write("for this project")
    checks.goesWithTheProjectYouAreOn = (await until(async () => (await lines())[0] === "Written again")) && the.prompts.all()[0].project?.name === "lighthouse" && (await lines()).length === 2
    await js(`go("all"); 0`)
    checks.draftIsGoneOnceWritten = (await inBox()) === "" && the.state().draft === ""

    // ---------- small and large; opened again where it was ----------
    for (let i = 0; i < 150; i++) the.prompts.add({ said: `prompt number ${i}`, text: `Prompt number ${i}.`, project: null })
    box.setBounds({ x: left, y: 100, width: 720, height: 460 })
    await js(`go("all"); 0`)
    box.close()
    await until(() => !the.window())
    await open()
    await shot("18-small", 500)
    checks.keepsItsSize = box.getSize().join() === "720,460"
    checks.nothingSticksOut = await js(`document.documentElement.scrollWidth <= innerWidth && document.getElementById("promptsView").scrollWidth <= document.getElementById("promptsView").clientWidth`)
    const drawn = (await lines()).length
    await js(`document.getElementById("promptsView").scrollTop = 99999; 0`)
    checks.drawsMoreWhenYouScroll = drawn === 60 && (await until(async () => (await lines()).length === 120))
  } catch (error) {
    report.crash = String(error && error.stack ? error.stack : error)
  }
  report.consoleErrors = errors
  report.failed = Object.keys(checks).filter((name) => !checks[name])
  report.allPass = !report.crash && !errors.length && !report.failed.length
  fs.writeFileSync(path.join(out, "report.json"), JSON.stringify(report, null, 1))
  console.log(JSON.stringify({ allPass: report.allPass, passed: Object.values(checks).filter(Boolean).length, failed: report.failed, crash: report.crash, errors, unfolding: report.unfolding, days: report.days }))
  app.isQuitting = true
  app.quit()
})
