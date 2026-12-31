![Dev'sword. Hold a key and talk. Get the prompt a developer would have written.](docs/cover.webp)

# Dev'sword

You describe what you want in everyday words, in English, in French or in both at once. Dev'sword writes it as a clear prompt for a coding agent such as Claude Code, and pastes it where your cursor is. A small app for Windows.

![Before and after: a long spoken request about a sign-up page, and the short, clear prompt written from it](docs/before-after.webp)

## What it does

![Finds the right word, spells your names right, knows your project, pastes where you type, understands English and French, keeps every prompt](docs/features.webp)

It adds nothing you did not say: the prompt is your request, without the "um" and the repeating.

### The words

It knows 2,656 words for games, animation, interfaces, design and code, and uses one only when it is exactly what you described.

![Lists of professional words by subject: games, animation, interface, design and code](docs/words.webp)

### The orb and the bar

![Holding the shortcut, talking, and the finished prompt appearing](docs/demo.gif)

![The orb: resting, listening and writing](docs/orb.webp)

![The bar: ready, listening, and with a finished prompt](docs/bar.webp)

### Your prompts

Every prompt is kept in the window, by day and by project.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/window-dark.png">
  <img alt="The Dev'sword window with past prompts, by day and by project" src="docs/window-light.png">
</picture>

## What you need

- Windows 10 or 11 (made and tested on Windows 11)
- [Node.js](https://nodejs.org) 22.12 or newer
- An [OpenRouter](https://openrouter.ai) key with a little credit. You pay OpenRouter for what you use: at the prices of December 2026, 1,000 dictations of 15 seconds come to about $0.60.
- Only for *Focus*: [Claude Code](https://code.claude.com)

## Install

Download this repository (**Code** > **Download ZIP**, then unpack it) or clone it. Open a terminal in its folder and run:

```
npm install
npm start
```

The first start downloads Electron, so it takes a little longer. Then the window opens on **Settings**. Paste your OpenRouter key there, and you are ready.

From then on it lives in the tray, at the bottom right of the taskbar. To have it always there, turn on **Start with Windows** in Settings.

## Use

1. Click where the prompt should go: a chat, a terminal, an editor.
2. Hold **Ctrl + Shift + Space** and talk.
3. Let go. The prompt is pasted, and stays on the clipboard.

You can change the shortcut, switch off the pasting, and choose light or dark in Settings.

For *Focus*, choose a project's folder under **Add a project**. If Dev'sword says that Claude Code is not signed in, run `claude setup-token` in a terminal and paste the pass it prints in Settings.

## Where your words go

| What | Where |
|---|---|
| Your recording, and your Words list | to OpenRouter, which passes them to Microsoft's MAI-Transcribe 2.5 |
| The text of what you said, your Words list and, with *Focus* on, a short description of the project | to OpenRouter, which passes them to a company that runs DeepSeek V4.1 Flash. Only companies that say they keep nothing are used |
| With *Focus* on: the project's files | Claude Code reads them on your computer, with your own Claude account |
| Your past prompts, Words and settings | only on your computer, in `%APPDATA%\devsword` |
| Your keys | only on your computer, in `config.json` in this folder, as plain text. Never share that file |

It records only while you hold the shortcut, or from one tap or click to the next.

## Other models

`config.json` in this folder appears once you have saved your key. `sttModel` is the speech model and `rewriteModel` the one that writes. Any model of that kind on OpenRouter can be named there. If Claude Code is not found, put the full path of `claude.exe` in `claudePath`.

## For developers

Electron, plain JavaScript, no build step. `src/main` is the app, `src/renderer` its windows. `npm test` runs the tests, without internet or cost. `npx electron tools/window-test.js <folder>` tries everything in the main window and takes pictures, with an empty profile of its own.

## Licence

The code is under the [MIT licence](LICENSE). The word library, `src/main/terms.json`, is under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/), because it builds on several open glossaries: [where the words come from](src/main/terms-credits.md).
