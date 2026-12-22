/**
 * CinnabarGate Desktop Shell (Electron)
 * - Launches the local CinnabarGate gateway server in the background on 127.0.0.1:4100
 * - Opens a dedicated native window (no browser chrome) sharing SQLite & API state with the web UI
 * - System tray icon with Open, Copy Base URL, Toggle Gateway, and Quit
 */
const { app, BrowserWindow, Tray, Menu, clipboard, nativeImage } = require("electron");
const { spawn } = require("node:child_process");
const path = require("node:path");
const http = require("node:http");

const HOST = process.env.HOST || "127.0.0.1";
const PORT = process.env.PORT || "4100";
const GATEWAY_URL = `http://${HOST}:${PORT}`;

let mainWindow = null;
let tray = null;
let serverProcess = null;
let isQuitting = false;

function getAssetPath(filename) {
  return path.join(__dirname, "..", "assets", filename);
}

function getServerEntry() {
  return path.join(__dirname, "..", "dist", "server", "index.js");
}

function isGatewayRunning() {
  return Boolean(serverProcess && !serverProcess.killed);
}

function waitForHealth(timeoutMs = 15000) {
  const start = Date.now();
  return new Promise((resolve) => {
    const attempt = () => {
      const req = http.get(`${GATEWAY_URL}/health`, (res) => {
        res.resume();
        if (res.statusCode === 200) return resolve(true);
        if (Date.now() - start >= timeoutMs) return resolve(false);
        setTimeout(attempt, 250);
      });
      req.on("error", () => {
        if (Date.now() - start >= timeoutMs) return resolve(false);
        setTimeout(attempt, 250);
      });
      req.end();
    };
    attempt();
  });
}

function startGatewayServer() {
  if (isGatewayRunning()) return;
  const entry = getServerEntry();
  const dataDir = path.join(app.getPath("userData"), "data");
  serverProcess = spawn(process.execPath, [entry], {
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: "1",
      HOST,
      PORT,
      DATA_DIR: dataDir,
      DATABASE_PATH: path.join(dataDir, "cinnabargate.db"),
    },
    stdio: "ignore",
    windowsHide: true,
  });
  serverProcess.on("exit", () => {
    serverProcess = null;
    updateTrayMenu();
  });
  updateTrayMenu();
}

function stopGatewayServer() {
  if (serverProcess && !serverProcess.killed) {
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
    autoHideMenuBar: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
    },
  });

  mainWindow.on("close", (event) => {
    if (!isQuitting) {
      event.preventDefault();
      mainWindow.hide();
    }
  });

  void waitForHealth().then(() => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      void mainWindow.loadURL(GATEWAY_URL);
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
          void waitForHealth().then(() => {
            if (mainWindow && !mainWindow.isDestroyed()) void mainWindow.loadURL(GATEWAY_URL);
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
