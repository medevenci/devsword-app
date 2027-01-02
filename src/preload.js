// The only bridge between the window and the main process. The window gets these functions and nothing else.
const { contextBridge, ipcRenderer } = require("electron")

const on = (channel) => (callback) => ipcRenderer.on(channel, (_event, payload) => callback(payload))

contextBridge.exposeInMainWorld("devsword", {
  onHotkey: on("hotkey"),
  onHotkeyUp: on("hotkey:up"),
  onCancelKey: on("cancel:key"),
  onShown: on("shown"),
  onBlur: on("blur"),
  onChunk: on("rewrite:chunk"),
  onFocusStatus: on("focus:status"),
  onNudge: on("nudge"),
  onPlace: on("place"),
  onTalk: on("talk"),
  onWake: on("wake"),
  onRest: on("rest"),
  onInfo: on("info"),
  onMenu: on("menu"), // the orb's menu opened (true) or closed
  onDo: on("do"), // one of its lines was chosen: { what }
  info: () => ipcRenderer.invoke("info"),
  transcribe: (audio) => ipcRenderer.invoke("transcribe", audio),
  rewrite: (transcript, again) => ipcRenderer.invoke("rewrite", transcript, again),
  cancel: () => ipcRenderer.send("cancel"),
  copy: (text) => ipcRenderer.send("copy", text),
  hide: () => ipcRenderer.send("hide"),
  rested: () => ipcRenderer.send("rested"),
  orbMenu: () => ipcRenderer.send("orb:menu"),
  orbKind: (kind) => ipcRenderer.send("orb:kind", kind), // "rest" | "talk" | "think": which menu it would open now
  setBusy: (yes) => ipcRenderer.send("busy", yes),
  setLinger: (yes) => ipcRenderer.send("linger", yes),
  dragStart: () => ipcRenderer.send("drag:start"),
  dragMove: (dx, dy) => ipcRenderer.send("drag:move", dx, dy),
  dragEnd: (how) => ipcRenderer.send("drag:end", how),
  setInteractive: (yes) => ipcRenderer.send("interactive", yes),
  focusGet: () => ipcRenderer.invoke("focus:get"),
  focusSet: (onOff) => ipcRenderer.invoke("focus:set", onOff),
  foldersList: (path) => ipcRenderer.invoke("folders:list", path),
  foldersChoose: (path) => ipcRenderer.invoke("folders:choose", path),
})
