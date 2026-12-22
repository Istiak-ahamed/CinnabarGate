/**
 * CinnabarGate Desktop Shell (Electron)
 * Launches the compiled local-first gateway on 127.0.0.1:4100 and opens the dashboard.
 */
const { app, BrowserWindow } = require("electron");
const { spawn } = require("node:child_process");
const path = require("node:path");

const HOST = process.env.HOST || "127.0.0.1";
const PORT = process.env.PORT || "4100";
const GATEWAY_URL = `http://${HOST}:${PORT}`;

let serverProcess = null;

function startGatewayServer() {
  const entry = path.join(__dirname, "..", "dist", "server", "index.js");
  serverProcess = spawn(process.execPath, [entry], {
    env: { ...process.env, HOST, PORT },
    stdio: "inherit",
  });
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    backgroundColor: "#0B0B0D",
    title: "CinnabarGate — Local-First LLM Gateway",
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
    },
  });

  setTimeout(() => {
    void win.loadURL(GATEWAY_URL);
  }, 1200);
}

app.whenReady().then(() => {
  startGatewayServer();
  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (serverProcess && !serverProcess.killed) {
    serverProcess.kill();
  }
  if (process.platform !== "darwin") app.quit();
});
