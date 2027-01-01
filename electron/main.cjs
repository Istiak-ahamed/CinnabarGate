/**
 * CinnabarGate Desktop Shell (Electron) — v1.0.0
 *
 * Fixes packaged black-screen bug:
 * 1. Spawns self-contained server bundle from resources/server/index.cjs (OUTSIDE app.asar).
 * 2. Passes explicit WEB_DIST_DIR (resources/web), DATA_DIR & DATABASE_PATH inside app.getPath("userData").
 * 3. Renders an immediate Obsidian + Cinnabar splash screen while polling /health.
 * 4. Persists main + gateway stdout/stderr to %APPDATA%/CinnabarGate/logs/startup.log.
 * 5. Displays exact error details inside the window if the server fails to start.
 * 6. Wires electron-updater (GitHub Releases: Istiak-ahamed/CinnabarGate) and NSIS uninstaller trigger.
 */
const { app, BrowserWindow, Tray, Menu, clipboard, nativeImage, ipcMain, shell } = require("electron");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { guardNavigation } = require("./navigation.cjs");

const HOST = process.env.HOST || "127.0.0.1";
const PORT = process.env.PORT || "4100";
const GATEWAY_URL = `http://${HOST}:${PORT}`;

let mainWindow = null;
let tray = null;
let serverProcess = null;
let isQuitting = false;
let logFilePath = null;
let lastServerError = "";
let autoUpdater = null;

function initLogging() {
  const logsDir = path.join(app.getPath("userData"), "logs");
  fs.mkdirSync(logsDir, { recursive: true });
  logFilePath = path.join(logsDir, "startup.log");
  logLine(`=== CinnabarGate Desktop v${app.getVersion()} starting (packaged=${app.isPackaged}) ===`);
  logLine(`userData=${app.getPath("userData")}`);
  logLine(`resourcesPath=${process.resourcesPath}`);
  logLine(`execPath=${process.execPath}`);
}

function logLine(message) {
  const line = `[${new Date().toISOString()}] ${message}\n`;
  try {
    if (logFilePath) fs.appendFileSync(logFilePath, line, "utf-8");
  } catch {
    // Ignore logging errors
  }
}

function getAssetPath(filename) {
  return path.join(__dirname, "..", "assets", filename);
}

function getServerEntry() {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, "server", "index.cjs");
  }
  const bundled = path.join(__dirname, "..", "dist", "server-bundle", "index.cjs");
  if (fs.existsSync(bundled)) return bundled;
  return path.join(__dirname, "..", "dist", "server", "index.js");
}

function getWebDistDir() {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, "web");
  }
  return path.join(__dirname, "..", "dist", "web");
}

function buildSplashHtml(subtitle = "Starting local gateway on 127.0.0.1:4100...") {
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<title>CinnabarGate</title>
<style>
  html, body {
    margin: 0; padding: 0; height: 100%;
    background: #0B0B0D; color: #F3F1EE;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, sans-serif;
    display: flex; align-items: center; justify-content: center;
  }
  .card {
    text-align: center; padding: 40px 48px;
    background: #141418; border: 1px solid #2A2A32; border-radius: 12px;
    max-width: 440px;
  }
  .logo {
    width: 52px; height: 52px; margin: 0 auto 16px;
    border-radius: 10px; background: #E34234;
    display: flex; align-items: center; justify-content: center;
    font-weight: 800; font-size: 20px; letter-spacing: -0.5px;
  }
  h1 { margin: 0 0 8px; font-size: 20px; font-weight: 600; }
  p { margin: 0; font-size: 13px; color: #8C8A87; line-height: 1.5; }
  .bar {
    margin: 22px auto 0; width: 160px; height: 3px;
    background: #2A2A32; border-radius: 2px; overflow: hidden;
  }
  .bar::after {
    content: ""; display: block; width: 45%; height: 100%;
    background: #E34234; border-radius: 2px;
    animation: slide 1.1s ease-in-out infinite alternate;
  }
  @keyframes slide { from { transform: translateX(0); } to { transform: translateX(125%); } }
</style>
</head>
<body>
  <div class="card">
    <div class="logo">CG</div>
    <h1>CinnabarGate</h1>
    <p>${subtitle}</p>
    <div class="bar"></div>
  </div>
</body>
</html>`;
}

function buildErrorHtml(message) {
  const escaped = String(message || "Unknown startup error")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  const escapedLog = String(logFilePath || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<title>CinnabarGate — Startup Error</title>
<style>
  html, body {
    margin: 0; padding: 32px; background: #0B0B0D; color: #F3F1EE;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, sans-serif;
  }
  .card {
    max-width: 760px; margin: 40px auto; padding: 28px;
    background: #141418; border: 1px solid #E34234; border-radius: 12px;
  }
  h1 { margin: 0 0 8px; font-size: 18px; color: #E34234; }
  p { font-size: 13px; color: #8C8A87; }
  pre {
    background: #0B0B0D; border: 1px solid #2A2A32; border-radius: 8px;
    padding: 14px; overflow: auto; font-size: 12px; color: #F3F1EE;
    max-height: 280px; white-space: pre-wrap;
  }
</style>
</head>
<body>
  <div class="card">
    <h1>CinnabarGate failed to start</h1>
    <p>Log file: <code>${escapedLog}</code></p>
    <pre>${escaped}</pre>
  </div>
</body>
</html>`;
}

function isGatewayRunning() {
  return Boolean(serverProcess && !serverProcess.killed);
}

function checkHealthOnce() {
  return new Promise((resolve) => {
    const req = http.get(`${GATEWAY_URL}/health`, (res) => {
      res.resume();
      resolve(res.statusCode === 200);
    });
    req.setTimeout(1500, () => {
      req.destroy();
      resolve(false);
    });
    req.on("error", () => resolve(false));
    req.end();
  });
}

function waitForHealth(timeoutMs = 20000) {
  const start = Date.now();
  return new Promise((resolve) => {
    const attempt = async () => {
      if (await checkHealthOnce()) return resolve(true);
      if (!isGatewayRunning() && lastServerError) return resolve(false);
      if (Date.now() - start >= timeoutMs) return resolve(false);
      setTimeout(attempt, 250);
    };
    void attempt();
  });
}

function startGatewayServer() {
  if (isGatewayRunning()) return;
  lastServerError = "";

  const entry = getServerEntry();
  const webDistDir = getWebDistDir();
  const dataDir = path.join(app.getPath("userData"), "data");
  fs.mkdirSync(dataDir, { recursive: true });

  logLine(`Spawning gateway server: ${entry}`);
  logLine(`WEB_DIST_DIR=${webDistDir}`);
  logLine(`DATA_DIR=${dataDir}`);

  if (!fs.existsSync(entry)) {
    lastServerError = `Gateway bundle missing at:\n${entry}`;
    logLine(`ERROR: ${lastServerError}`);
    return;
  }

  serverProcess = spawn(process.execPath, [entry], {
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: "1",
      HOST,
      PORT,
      DATA_DIR: dataDir,
      DATABASE_PATH: path.join(dataDir, "cinnabargate.db"),
      WEB_DIST_DIR: webDistDir,
    },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
    cwd: dataDir,
  });

  serverProcess.stdout.on("data", (chunk) => {
    const text = chunk.toString("utf-8").trim();
    if (text) logLine(`[server:out] ${text}`);
  });

  serverProcess.stderr.on("data", (chunk) => {
    const text = chunk.toString("utf-8").trim();
    if (text) {
      lastServerError = text;
      logLine(`[server:err] ${text}`);
    }
  });

  serverProcess.on("error", (err) => {
    lastServerError = err.message;
    logLine(`[server:spawn-error] ${err.message}`);
  });

  serverProcess.on("exit", (code, signal) => {
    logLine(`[server:exit] code=${code} signal=${signal}`);
    if (code !== 0 && !isQuitting && !lastServerError) {
      lastServerError = `Gateway exited unexpectedly (code=${code}, signal=${signal})`;
    }
    serverProcess = null;
    updateTrayMenu();
  });

  updateTrayMenu();
}

function stopGatewayServer() {
  if (serverProcess && !serverProcess.killed) {
    logLine("Stopping gateway server...");
    serverProcess.kill();
    serverProcess = null;
  }
  updateTrayMenu();
}

function createWindow() {
  const iconPath = getAssetPath(process.platform === "win32" ? "icon.ico" : "icon.png");
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 640,
    backgroundColor: "#0B0B0D",
    title: "CinnabarGate — Local-First LLM Gateway",
    icon: iconPath,
    frame: false,
    titleBarStyle: "hidden",
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, "preload.cjs"),
    },
  });

  guardNavigation(mainWindow.webContents, GATEWAY_URL, (url) => shell.openExternal(url));

  mainWindow.on("maximize", () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("window:maximizeChanged", true);
    }
  });
  mainWindow.on("unmaximize", () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("window:maximizeChanged", false);
    }
  });

  // Immediately render splash screen so the user never sees a blank black window
  void mainWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(buildSplashHtml())}`);

  mainWindow.webContents.on("did-fail-load", (_event, errorCode, errorDesc, validatedURL) => {
    logLine(`[renderer:did-fail-load] code=${errorCode} desc=${errorDesc} url=${validatedURL}`);
  });

  mainWindow.on("close", (event) => {
    if (!isQuitting) {
      event.preventDefault();
      mainWindow.hide();
    }
  });

  void waitForHealth().then((healthy) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (healthy) {
      logLine(`Gateway healthy -> loading ${GATEWAY_URL}`);
      void mainWindow.loadURL(GATEWAY_URL);
    } else {
      const msg = lastServerError || `Timed out waiting for ${GATEWAY_URL}/health.`;
      logLine(`Showing startup error screen: ${msg}`);
      void mainWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(buildErrorHtml(msg))}`);
    }
  });
}

function updateTrayMenu() {
  if (!tray) return;
  const running = isGatewayRunning();
  const menu = Menu.buildFromTemplate([
    {
      label: running ? `Gateway Online (${HOST}:${PORT})` : "Gateway Stopped",
      enabled: false,
    },
    { type: "separator" },
    {
      label: "Open CinnabarGate",
      click: () => {
        if (!mainWindow || mainWindow.isDestroyed()) createWindow();
        else {
          mainWindow.show();
          mainWindow.focus();
        }
      },
    },
    {
      label: `Copy Base URL (${GATEWAY_URL}/v1)`,
      click: () => clipboard.writeText(`${GATEWAY_URL}/v1`),
    },
    {
      label: running ? "Stop Gateway" : "Start Gateway",
      click: () => {
        if (running) stopGatewayServer();
        else {
          startGatewayServer();
          void waitForHealth().then((ok) => {
            if (ok && mainWindow && !mainWindow.isDestroyed()) void mainWindow.loadURL(GATEWAY_URL);
          });
        }
      },
    },
    { type: "separator" },
    {
      label: "Quit CinnabarGate",
      click: () => {
        isQuitting = true;
        stopGatewayServer();
        app.quit();
      },
    },
  ]);
  tray.setContextMenu(menu);
}

function createTray() {
  const trayIconPath = getAssetPath(process.platform === "win32" ? "icon.ico" : "tray.png");
  const icon = nativeImage.createFromPath(trayIconPath);
  tray = new Tray(icon);
  tray.setToolTip("CinnabarGate — Local-First LLM Gateway");
  tray.on("double-click", () => {
    if (!mainWindow || mainWindow.isDestroyed()) createWindow();
    else {
      mainWindow.show();
      mainWindow.focus();
    }
  });
  updateTrayMenu();
}

function sendUpdaterEvent(payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("updater:event", payload);
  }
}

function initAutoUpdater() {
  try {
    ({ autoUpdater } = require("electron-updater"));
    autoUpdater.autoDownload = false;
    autoUpdater.on("checking-for-update", () => sendUpdaterEvent({ state: "checking" }));
    autoUpdater.on("update-available", (info) =>
      sendUpdaterEvent({ state: "available", version: info.version }),
    );
    autoUpdater.on("update-not-available", (info) =>
      sendUpdaterEvent({ state: "up-to-date", version: info.version }),
    );
    autoUpdater.on("download-progress", (p) =>
      sendUpdaterEvent({ state: "downloading", percent: Math.round(p.percent) }),
    );
    autoUpdater.on("update-downloaded", (info) =>
      sendUpdaterEvent({ state: "downloaded", version: info.version }),
    );
    autoUpdater.on("error", (err) =>
      sendUpdaterEvent({ state: "error", message: err?.message || String(err) }),
    );
  } catch (err) {
    logLine(`electron-updater init skipped: ${err?.message || String(err)}`);
  }
}

function registerIpc() {
  ipcMain.handle("app:getInfo", () => {
    const installDir = path.dirname(process.execPath);
    const uninstallerPath = path.join(installDir, "Uninstall CinnabarGate.exe");
    return {
      version: app.getVersion(),
      isPackaged: app.isPackaged,
      userDataPath: app.getPath("userData"),
      logFilePath,
      installDir,
      hasUninstaller: fs.existsSync(uninstallerPath),
      uninstallerPath: fs.existsSync(uninstallerPath) ? uninstallerPath : null,
      gatewayUrl: GATEWAY_URL,
    };
  });

  ipcMain.handle("app:openLogsDir", async () => {
    if (logFilePath) {
      await shell.openPath(path.dirname(logFilePath));
      return true;
    }
    return false;
  });

  ipcMain.handle("app:uninstall", async () => {
    const installDir = path.dirname(process.execPath);
    const uninstallerPath = path.join(installDir, "Uninstall CinnabarGate.exe");
    if (!fs.existsSync(uninstallerPath)) {
      return { ok: false, reason: "portable" };
    }
    logLine(`Launching uninstaller: ${uninstallerPath}`);
    isQuitting = true;
    stopGatewayServer();
    spawn(uninstallerPath, [], { detached: true, stdio: "ignore" }).unref();
    app.quit();
    return { ok: true };
  });

  ipcMain.handle("updater:check", async () => {
    if (!autoUpdater || !app.isPackaged) {
      return { state: "dev", message: "Auto-update checks require a packaged release build." };
    }
    try {
      const res = await autoUpdater.checkForUpdates();
      return { state: "checked", version: res?.updateInfo?.version };
    } catch (err) {
      return { state: "error", message: err?.message || String(err) };
    }
  });

  ipcMain.handle("updater:download", async () => {
    if (!autoUpdater || !app.isPackaged) return { ok: false };
    await autoUpdater.downloadUpdate();
    return { ok: true };
  });

  ipcMain.handle("updater:install", () => {
    if (!autoUpdater || !app.isPackaged) return { ok: false };
    isQuitting = true;
    stopGatewayServer();
    autoUpdater.quitAndInstall();
    return { ok: true };
  });

  ipcMain.handle("window:minimize", () => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.minimize();
  });

  ipcMain.handle("window:maximizeToggle", () => {
    if (!mainWindow || mainWindow.isDestroyed()) return false;
    if (mainWindow.isMaximized()) {
      mainWindow.unmaximize();
      return false;
    }
    mainWindow.maximize();
    return true;
  });

  ipcMain.handle("window:close", () => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.close();
  });

  ipcMain.handle("window:isMaximized", () => {
    return Boolean(mainWindow && !mainWindow.isDestroyed() && mainWindow.isMaximized());
  });
}

const singleInstance = app.requestSingleInstanceLock();
if (!singleInstance) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    initLogging();
    registerIpc();
    initAutoUpdater();
    startGatewayServer();
    createTray();
    createWindow();
  });

  app.on("before-quit", () => {
    isQuitting = true;
    stopGatewayServer();
  });

  app.on("window-all-closed", () => {
    // Keep alive in system tray until Quit is clicked
  });
}
