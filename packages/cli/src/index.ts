import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fetchJson } from "./http.js";
import { registerListCommands } from "./lists.js";
import { CommandRegistry, parseArgs, type CliContext } from "./registry.js";

function findRepoRoot(): string {
  let dir = process.cwd();
  for (let i = 0; i < 4; i += 1) {
    if (fs.existsSync(path.join(dir, "dist", "server", "index.js"))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "../../..");
}

function registerCoreCommands(registry: CommandRegistry): void {
  registry.register({
    name: "start",
    summary: "Start the CinnabarGate gateway daemon on 127.0.0.1:4100",
    tier: "core",
    async run(ctx) {
      const serverEntry = path.join(ctx.repoRoot, "dist", "server", "index.js");
      if (!fs.existsSync(serverEntry)) {
        console.error(`Server bundle not found at ${serverEntry}. Run \`npm run build\` first.`);
        return 1;
      }
      fs.mkdirSync(path.dirname(ctx.pidFile), { recursive: true });
      const child = spawn(process.execPath, [serverEntry], {
        detached: true,
        stdio: "ignore",
        cwd: ctx.repoRoot,
      });
      child.unref();
      fs.writeFileSync(ctx.pidFile, String(child.pid ?? ""), "utf-8");
      console.log(`CinnabarGate started (PID ${child.pid}) -> ${ctx.gatewayUrl}`);
      return 0;
    },
  });

  registry.register({
    name: "stop",
    summary: "Stop the background CinnabarGate gateway daemon",
    tier: "core",
    async run(ctx) {
      if (!fs.existsSync(ctx.pidFile)) {
        console.log("No PID file found; gateway does not appear to be running.");
        return 0;
      }
      const pid = Number(fs.readFileSync(ctx.pidFile, "utf-8").trim());
      if (Number.isFinite(pid) && pid > 0) {
        try {
          process.kill(pid);
          console.log(`Stopped CinnabarGate (PID ${pid}).`);
        } catch {
          console.log(`Process ${pid} was not running.`);
        }
      }
      fs.unlinkSync(ctx.pidFile);
      return 0;
    },
  });

  registry.register({
    name: "status",
    summary: "Show live gateway health, phase, and monthly token budget",
    tier: "core",
    async run(ctx) {
      try {
        const [h, s] = await Promise.all([
          fetchJson(`${ctx.gatewayUrl}/health`),
          fetchJson(`${ctx.gatewayUrl}/api/status`),
        ]);
        if (!h.ok || !s.ok) {
          console.error(`Gateway returned HTTP ${h.status}/${s.status}`);
          return 1;
        }
        console.log(JSON.stringify({ health: h.data, status: s.data }, null, 2));
        return 0;
      } catch (err) {
        console.error(`Gateway unreachable at ${ctx.gatewayUrl}: ${err instanceof Error ? err.message : String(err)}`);
        return 1;
      }
    },
  });

  registry.register({
    name: "keys",
    summary: "Manage provider keys (list|add|remove|test)",
    tier: "core",
    async run(ctx) {
      const sub = ctx.args[0] ?? "list";
      if (sub === "list") {
        const r = await fetchJson(`${ctx.gatewayUrl}/api/keys/providers`);
        console.log(JSON.stringify(r.data, null, 2));
        return r.ok ? 0 : 1;
      }
      if (sub === "add") {
        const providerId = ctx.args[1];
        const apiKey = ctx.args[2];
        const label = typeof ctx.flags.label === "string" ? ctx.flags.label : "cli";
        if (!providerId || !apiKey) {
          console.error("Usage: cinnabargate keys add <providerId> <apiKey> [--label name]");
          return 1;
        }
        const r = await fetchJson(`${ctx.gatewayUrl}/api/keys/providers`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ providerId, apiKey, label }),
        });
        console.log(JSON.stringify(r.data, null, 2));
        return r.ok ? 0 : 1;
      }
      if (sub === "remove") {
        const id = ctx.args[1];
        if (!id) {
          console.error("Usage: cinnabargate keys remove <keyId>");
          return 1;
        }
        const r = await fetchJson(`${ctx.gatewayUrl}/api/keys/providers/${encodeURIComponent(id)}`, {
          method: "DELETE",
        });
        console.log(JSON.stringify(r.data, null, 2));
        return r.ok ? 0 : 1;
      }
      if (sub === "test") {
        const providerId = ctx.args[1];
        const apiKey = ctx.args[2];
        if (!providerId) {
          console.error("Usage: cinnabargate keys test <providerId> [apiKey]");
          return 1;
        }
        const r = await fetchJson(`${ctx.gatewayUrl}/api/providers/${encodeURIComponent(providerId)}/validate`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(apiKey ? { apiKey } : {}),
        });
        console.log(JSON.stringify(r.data, null, 2));
        return r.ok ? 0 : 1;
      }
      console.error(`Unknown keys subcommand "${sub}". Expected: list|add|remove|test`);
      return 1;
    },
  });

  registry.register({
    name: "models",
    summary: "List gateway models or show enabled monthly token budget (list|budget)",
    tier: "core",
    async run(ctx) {
      const sub = ctx.args[0] ?? "list";
      if (sub === "budget") {
        const r = await fetchJson(`${ctx.gatewayUrl}/api/providers/budget`);
        console.log(JSON.stringify(r.data, null, 2));
        return r.ok ? 0 : 1;
      }
      const r = await fetchJson(`${ctx.gatewayUrl}/v1/models`);
      console.log(JSON.stringify(r.data, null, 2));
      return r.ok ? 0 : 1;
    },
  });

  registry.register({
    name: "setup",
    summary: "Safely preview or apply config patch for a coding agent (with .bak backup)",
    tier: "core",
    async run(ctx) {
      const agentId = ctx.args[0];
      if (!agentId) {
        const list = await fetchJson(`${ctx.gatewayUrl}/api/agents`);
        console.log(JSON.stringify(list.data, null, 2));
        return list.ok ? 0 : 1;
      }
      const apply = Boolean(ctx.flags.apply);
      const apiKey = typeof ctx.flags.key === "string" ? ctx.flags.key : "";
      const endpoint = apply ? "apply" : "preview";
      const r = await fetchJson(`${ctx.gatewayUrl}/api/agents/${encodeURIComponent(agentId)}/${endpoint}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ gatewayUrl: ctx.gatewayUrl, apiKey }),
      });
      console.log(JSON.stringify(r.data, null, 2));
      if (!apply && r.ok) {
        console.log(`\nPreview only. Re-run with --apply to create .bak backup and write config.`);
      }
      return r.ok ? 0 : 1;
    },
  });

  registry.register({
    name: "doctor",
    summary: "Check Node runtime, SQLite DB, gateway port, and provider health",
    tier: "core",
    async run(ctx) {
      console.log(`CinnabarGate Doctor`);
      console.log(`- Node.js: ${process.version}`);
      console.log(`- Gateway URL: ${ctx.gatewayUrl}`);
      const dbPath = path.join(ctx.repoRoot, "data", "cinnabargate.db");
      console.log(`- SQLite DB: ${fs.existsSync(dbPath) ? `found (${dbPath})` : `not yet created (${dbPath})`}`);
      try {
        const h = await fetchJson(`${ctx.gatewayUrl}/health`);
        console.log(`- Live /health: ${h.ok ? "ONLINE (HTTP 200)" : `HTTP ${h.status}`}`);
        const b = await fetchJson(`${ctx.gatewayUrl}/api/providers/budget`);
        if (b.ok) {
          const budget = b.data as { enabledProviderCount: number; totalMonthlyTokens: number };
          console.log(
            `- Connected providers: ${budget.enabledProviderCount} | Monthly token budget: ${budget.totalMonthlyTokens.toLocaleString()}`,
          );
        }
        return h.ok ? 0 : 1;
      } catch {
        console.log(`- Live /health: OFFLINE (run \`cinnabargate start\`)`);
        return 1;
      }
    },
  });
}

async function main(): Promise<void> {
  const registry = new CommandRegistry();
  registerCoreCommands(registry);
  registerListCommands(registry);

  const { positional, flags } = parseArgs(process.argv.slice(2));
  const cmdName = positional[0];
  const repoRoot = findRepoRoot();
  const gatewayUrl = (
    typeof flags.url === "string"
      ? flags.url
      : process.env.CINNABARGATE_URL ?? "http://127.0.0.1:4100"
  ).replace(/\/+$/, "");

  const ctx: CliContext = {
    gatewayUrl,
    repoRoot,
    pidFile: path.join(repoRoot, "data", "cinnabargate.pid"),
    args: positional.slice(1),
    flags,
  };

  if (!cmdName || cmdName === "help" || cmdName === "--help") {
    console.log("CinnabarGate CLI\n\nCommands:");
    for (const cmd of registry.list()) {
      console.log(`  ${cmd.name.padEnd(12)} ${cmd.summary}`);
    }
    console.log("\nFlags:\n  --url <url>  Override gateway URL (default http://127.0.0.1:4100)");
    console.log("  --apply      Apply config patch in `setup <agent>` (creates .bak backup)");
    console.log("  --group <g>  Filter `providers list` (keyless|free|paid|search|custom)");
    console.log("  --json       Print `providers list` or `agents list` as JSON");
    process.exit(0);
  }

  const command = registry.get(cmdName);
  if (!command) {
    console.error(`Unknown command "${cmdName}". Run \`cinnabargate help\`.`);
    process.exit(1);
  }

  const code = await command.run(ctx).catch((err: unknown) => {
    const reason = err instanceof Error ? err.message : String(err);
    // fetch() reports every connection problem as a TypeError with a cause.
    const offline = err instanceof TypeError && err.cause !== undefined;
    console.error(offline ? `Gateway unreachable at ${ctx.gatewayUrl}: ${reason}` : `Error: ${reason}`);
    return 1;
  });
  // process.exit() can drop output still queued for a pipe (`providers list --json | jq`).
  await new Promise<void>((resolve) => process.stdout.write("", () => resolve()));
  process.exit(code);
}

void main();
