![Dev'sword. Hold a key and talk. Get the prompt a developer would have written.](docs/cover.webp)

# Dev'sword

[![MIT licence](https://img.shields.io/badge/licence-MIT-blue)](LICENSE) ![Windows](https://img.shields.io/badge/platform-Windows-lightgrey) ![Node.js 22.12+](https://img.shields.io/badge/node-22.12%2B-green)

You describe what you want in everyday words, in English, in French or in both at once. Dev'sword writes it as a clear prompt for your coding agent, and pastes it where your cursor is.

![Before and after: a long spoken request about a sign-up page, and the short, clear prompt written from it](docs/before-after.webp)

## Install

Windows, with [Node.js](https://nodejs.org) 22.12 or newer:

```bash
git clone https://github.com/medevenci/devsword-app
cd devsword-app
npm install
npm run shortcut
```

Dev'sword is on your Desktop now. Open it and paste your [OpenRouter](https://openrouter.ai) key in Settings. You only pay for the AI you use: about $0.60 for 1,000 dictations at the prices of December 2026.

Or let your coding agent do it: *"Install https://github.com/medevenci/devsword-app and put its shortcut on my Desktop."*

**New versions:** Dev'sword tells you in its window when there is one. Press **Update**, and it installs it and starts again. Version 0.1.0 does not have that button yet: run `git pull` and `npm install` in its folder once.

## What it does

![Finds the right word, spells your names right, knows your project, pastes where you type, understands English and French, keeps every prompt](docs/features.webp)

It adds nothing you did not say: the prompt is your request, without the "um" and the repeating.

### The words

It knows 2,656 words for games, animation, interfaces, design and code, and uses one only when it is exactly what you described.

![Lists of professional words by subject: games, animation, interface, design and code](docs/words.webp)

### The orb

![Holding the shortcut, talking, and the finished prompt appearing](docs/demo.webp)

![The orb: resting, under your mouse, listening and writing](docs/orb.webp)

### Focus

With Focus on a project, Dev'sword knows its files and names. You switch with a right-click on the orb.

![The menu of the orb: the Focus switch, your projects and your last prompt; and, while you talk, your projects, Start over and Cancel](docs/menus.webp)

### The bar

![The bar: ready, listening, and with a finished prompt](docs/bar.webp)

### Your prompts

Every prompt is kept in the window, by day and by project. When you can't talk, write there what you want: it becomes a prompt in the same way.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/window-dark.webp">
  <img alt="The Dev'sword window: a box to write in, and past prompts by day and by project" src="docs/window-light.webp">
</picture>

## Use

1. Click where the prompt should go: a chat, a terminal, an editor.
2. Hold **Ctrl + Shift + Space** and talk.
3. Let go. The prompt is pasted, and stays on the clipboard.

Dev'sword lives in the tray, at the bottom right of the taskbar. Turn on **Start with Windows** in Settings to have it always there.

Set the orb to **Always** in Settings and it stays on your screen: click it to talk, right-click it for its menu, drag it where you like. You can also change the shortcut, switch off the pasting, and choose light or dark there.

For *Focus* you also need [Claude Code](https://code.claude.com). Choose a project's folder in the orb's menu, or under **Add a project** in the window. If Dev'sword says that Claude Code is not signed in, run `claude setup-token` in a terminal and paste the pass it prints in Settings.

## Where your words go

| What | Where |
|---|---|
| Your recording, and your Words list | to OpenRouter, which passes them to Microsoft's MAI-Transcribe 2.5 |
| The text of what you said, your Words list and, with *Focus* on, a short description of the project | to OpenRouter, which passes them to a company that runs DeepSeek V4.1 Flash. Only companies that say they keep nothing are used |
| With *Focus* on: the project's files | Claude Code reads them on your computer, with your own Claude account |
| Your past prompts, Words and settings | only on your computer, in `%APPDATA%\devsword` |
| Once a day, the question whether there is a newer version | to GitHub, without anything about you or your prompts |
| Your keys | only on your computer, in `config.json` in this folder, as plain text. Never share that file |

It records only while you hold the shortcut, or from one tap or click to the next.

## Other models

`config.json` in this folder appears once you have saved your key. `sttModel` is the speech model and `rewriteModel` the one that writes. Any model of that kind on OpenRouter can be named there. If Claude Code is not found, put the full path of `claude.exe` in `claudePath`.

## For developers

Electron, plain JavaScript, no build step. `npm start` runs it from the terminal. `src/main` is the app, `src/renderer` its windows. `npm test` runs the tests, without internet or cost. `npx electron tools/window-test.js <folder>` tries everything in the main window and takes pictures, with an empty profile of its own.

## Licence

The code is under the [MIT licence](LICENSE). The word library, `src/main/terms.json`, is under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/), because it builds on several open glossaries: [where the words come from](src/main/terms-credits.md).
