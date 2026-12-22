const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("cinnabarDesktop", {
  isDesktop: true,
  getInfo: () => ipcRenderer.invoke("app:getInfo"),
  checkForUpdates: () => ipcRenderer.invoke("updater:check"),
  downloadUpdate: () => ipcRenderer.invoke("updater:download"),
  installUpdate: () => ipcRenderer.invoke("updater:install"),
  openUninstaller: () => ipcRenderer.invoke("app:uninstall"),
  openLogsDir: () => ipcRenderer.invoke("app:openLogsDir"),
  windowMinimize: () => ipcRenderer.invoke("window:minimize"),
  windowMaximizeToggle: () => ipcRenderer.invoke("window:maximizeToggle"),
  windowClose: () => ipcRenderer.invoke("window:close"),
  windowIsMaximized: () => ipcRenderer.invoke("window:isMaximized"),
  onMaximizeChanged: (callback) => {
    const listener = (_event, isMax) => callback(isMax);
    ipcRenderer.on("window:maximizeChanged", listener);
    return () => ipcRenderer.removeListener("window:maximizeChanged", listener);
  },
  onUpdaterEvent: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on("updater:event", listener);
    return () => ipcRenderer.removeListener("updater:event", listener);
  },
});
