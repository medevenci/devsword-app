![Dev'sword. Hold a key and talk. Get the prompt a developer would have written.](docs/cover.webp)

# Dev'sword

You describe what you want in everyday words, in English, in French or in both at once. Dev'sword writes it as a clear prompt for a coding agent such as Claude Code, and pastes it where your cursor is.

**[Install it](#install)** · for Windows · free and open source, you only pay for the AI you use, about $0.60 for 1,000 dictations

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

## Install

You need three things:

- **Windows 10 or 11** (made and tested on Windows 11)
- **[Node.js](https://nodejs.org)** 22.12 or newer
- **An [OpenRouter](https://openrouter.ai) key** with a little credit. That is what you pay for the AI: at the prices of December 2026, 1,000 dictations of 15 seconds come to about $0.60.

Then choose the way you like.

### Download and double-click

1. Click **Code** > **Download ZIP** at the top of this page, and unpack it in a folder where it can stay.
2. Double-click **Start Devsword.cmd**. The first time, it installs what the app needs, which takes a minute or two. Windows may warn you, because it does not know who made the file: choose **More info** > **Run anyway**.
3. The window opens on **Settings**. Paste your OpenRouter key there, and you are ready.

### Let your AI agent do it

Paste this into Claude Code, or another agent that can run commands on your computer:

```text
Install Dev'sword on this Windows PC from https://github.com/medevenci/devsword-app
1. Check that Node.js 22.12 or newer and Git are installed. If one is missing, tell me and help me install it.
2. Ask me which folder to put it in, and clone the repository there.
3. Run "npm install" in it.
4. Put a shortcut to "Start Devsword.cmd" on my Desktop, with assets\icon.ico as its icon.
5. Start the app with that shortcut.
Do not ask me for my OpenRouter key and do not write it anywhere: I will paste it in the app's Settings myself.
```

### With commands

```
git clone https://github.com/medevenci/devsword-app
cd devsword-app
npm install
npm start
```

Started this way, the app belongs to that terminal. **Start Devsword.cmd** starts it on its own.

### After that

Dev'sword lives in the tray, at the bottom right of the taskbar. Turn on **Start with Windows** in Settings to have it always there.

## Use

1. Click where the prompt should go: a chat, a terminal, an editor.
2. Hold **Ctrl + Shift + Space** and talk.
3. Let go. The prompt is pasted, and stays on the clipboard.

You can change the shortcut, switch off the pasting, and choose light or dark in Settings.

For *Focus* you also need [Claude Code](https://code.claude.com). Choose a project's folder under **Add a project**. If Dev'sword says that Claude Code is not signed in, run `claude setup-token` in a terminal and paste the pass it prints in Settings.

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
