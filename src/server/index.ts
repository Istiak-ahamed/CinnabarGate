import "dotenv/config";
import { serve } from "@hono/node-server";
import { APP_NAME, APP_VERSION, loadConfig } from "../core/config.js";
import { createApp } from "./app.js";

const config = loadConfig();
const app = createApp(config);

const server = serve(
  {
    fetch: app.fetch,
    hostname: config.host,
    port: config.port,
  },
  (info) => {
    console.log(`[${APP_NAME}] v${APP_VERSION} listening on http://${info.address}:${info.port}`);
  },
);

function shutdown(signal: string): void {
  console.log(`[${APP_NAME}] Received ${signal}, shutting down...`);
  server.close(() => {
    process.exit(0);
  });
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
