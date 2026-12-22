const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("cinnabarDesktop", {
  isDesktop: true,
  getInfo: () => ipcRenderer.invoke("app:getInfo"),
  checkForUpdates: () => ipcRenderer.invoke("updater:check"),
  downloadUpdate: () => ipcRenderer.invoke("updater:download"),
  installUpdate: () => ipcRenderer.invoke("updater:install"),
  openUninstaller: () => ipcRenderer.invoke("app:uninstall"),
  openLogsDir: () => ipcRenderer.invoke("app:openLogsDir"),
  onUpdaterEvent: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on("updater:event", listener);
    return () => ipcRenderer.removeListener("updater:event", listener);
  },
});
