// The only bridge between Devsword's own menu (src/renderer/menu.html) and the main process.
const { contextBridge, ipcRenderer } = require("electron")

contextBridge.exposeInMainWorld("menu", {
  // The menu is about to be shown: here is everything it displays.
  onShow: (callback) => ipcRenderer.on("menu:show", (_event, state) => callback(state)),
  // Something changed while it is open (a project finished being read, for example).
  onState: (callback) => ipcRenderer.on("menu:state", (_event, state) => callback(state)),
  // It is drawn, this high: the main process may put it on screen now.
  ready: (height) => ipcRenderer.send("menu:ready", height),
  // Do one of the menu's things. The main process closes the menu first (not for the Focus switch).
  act: (name, arg) => ipcRenderer.send("menu:act", name, arg),
  // Whether the mouse is on one of the menus: if not, clicks go through the window.
  setInteractive: (yes) => ipcRenderer.send("menu:interactive", yes),
  close: () => ipcRenderer.send("menu:close"),
})
