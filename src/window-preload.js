// The only bridge between Dev'sword's window (src/renderer/window.html) and the main process.
const { contextBridge, ipcRenderer } = require("electron")

const on = (channel) => (callback) => ipcRenderer.on(channel, (_event, value) => callback(value))

contextBridge.exposeInMainWorld("app", {
  // Everything it shows: { state, prompts, page }. The two keys never come here, only whether they are there.
  get: () => ipcRenderer.invoke("app:get"),
  onState: on("app:state"),
  onPrompts: on("app:prompts"),
  onGo: on("app:go"),
  onMaximized: on("app:maximized"),
  // Change one thing; answers with { state, error?, ... }.
  act: (name, value) => ipcRenderer.invoke("app:act", name, value),
  // The page is drawn: the window may appear.
  ready: () => ipcRenderer.send("app:ready"),
  minimize: () => ipcRenderer.send("app:minimize"),
  maximize: () => ipcRenderer.send("app:maximize"),
  close: () => ipcRenderer.send("app:close"),
})
