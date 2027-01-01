import { fetchJson } from "./http.js";
import type { CliContext, CommandRegistry } from "./registry.js";

// The CLI ships as its own package, so it cannot import ProviderGroupSchema from the
// gateway. tests/cli.test.ts checks that the two lists match.
const PROVIDER_GROUPS = ["keyless", "free", "paid", "search", "custom"];

interface ProviderRow {
  id: string;
  name: string;
  group: string;
  requiresKey: boolean;
  models?: unknown[];
}

interface ProvidersResponse {
  providers: ProviderRow[];
  monthlyTokenBudget?: { byProvider?: Array<{ providerId: string; reason: string }> };
}

interface AgentRow {
  id: string;
  name: string;
  configPath: string;
  exists: boolean;
  hasBackup: boolean;
}

interface AgentsResponse {
  agents: AgentRow[];
  total: number;
}

function printTable(header: string[], rows: string[][]): void {
  const widths = header.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
  for (const row of [header, ...rows]) {
    console.log(row.map((cell, i) => cell.padEnd(widths[i])).join("  ").trimEnd());
  }
}

/** Reads a gateway list endpoint. Prints the reason and returns null when it cannot. */
async function readList<T>(ctx: CliContext, apiPath: string, listField: string): Promise<T | null> {
  try {
    const r = await fetchJson(`${ctx.gatewayUrl}${apiPath}`);
    if (!r.ok) {
      console.error(`Gateway returned HTTP ${r.status}`);
      return null;
    }
    const data = r.data as Record<string, unknown> | null;
    if (!Array.isArray(data?.[listField])) {
      console.error(`Unexpected response from ${ctx.gatewayUrl}${apiPath}`);
      return null;
    }
    return data as T;
  } catch (err) {
    console.error(`Gateway unreachable at ${ctx.gatewayUrl}: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
}

function keyStatus(provider: ProviderRow, connected: Map<string, string>): string {
  if (connected.get(provider.id) === "key_configured") return "key set";
  return provider.requiresKey ? "needs key" : "no key needed";
}

async function listProviders(ctx: CliContext): Promise<number> {
  const group = ctx.flags.group;
  if (group !== undefined && !PROVIDER_GROUPS.includes(String(group))) {
    const problem = typeof group === "string" ? `Unknown provider group "${group}"` : "Missing value for --group";
    console.error(`${problem}. Expected: ${PROVIDER_GROUPS.join("|")}`);
    return 1;
  }

  const data = await readList<ProvidersResponse>(ctx, "/api/providers", "providers");
  if (!data) return 1;
  const providers = group === undefined ? data.providers : data.providers.filter((p) => p.group === group);

  if (ctx.flags.json) {
    console.log(JSON.stringify({ providers, total: providers.length }, null, 2));
    return 0;
  }
  if (providers.length === 0) {
    console.log(group === undefined ? "No providers found." : `No providers in group "${group}".`);
    return 0;
  }
  const connected = new Map((data.monthlyTokenBudget?.byProvider ?? []).map((p) => [p.providerId, p.reason]));
  printTable(
    ["ID", "NAME", "GROUP", "MODELS", "KEY"],
    providers.map((p) => [p.id, p.name, p.group, String(p.models?.length ?? 0), keyStatus(p, connected)]),
  );
  console.log(`\n${providers.length} provider${providers.length === 1 ? "" : "s"}`);
  return 0;
}

async function listAgents(ctx: CliContext): Promise<number> {
  const data = await readList<AgentsResponse>(ctx, "/api/agents", "agents");
  if (!data) return 1;
  if (ctx.flags.json) {
    console.log(JSON.stringify(data, null, 2));
    return 0;
  }
  printTable(
    ["ID", "NAME", "DETECTED", "BACKUP", "CONFIG"],
    data.agents.map((a) => [a.id, a.name, a.exists ? "yes" : "no", a.hasBackup ? "yes" : "no", a.configPath]),
  );
  const detected = data.agents.filter((a) => a.exists).length;
  console.log(`\n${data.agents.length} agents, ${detected} with a config file on this machine`);
  return 0;
}

export function registerListCommands(registry: CommandRegistry): void {
  registry.register({
    name: "providers",
    summary: "List providers and whether each has a key (list [--group name] [--json])",
    tier: "core",
    async run(ctx) {
      const sub = ctx.args[0] ?? "list";
      if (sub === "list") return listProviders(ctx);
      console.error(`Unknown providers subcommand "${sub}". Expected: list`);
      return 1;
    },
  });

  registry.register({
    name: "agents",
    summary: "List coding agents, detected configs and .bak backups (list [--json])",
    tier: "core",
    async run(ctx) {
      const sub = ctx.args[0] ?? "list";
      if (sub === "list") return listAgents(ctx);
      console.error(`Unknown agents subcommand "${sub}". Expected: list`);
      return 1;
    },
  });
}
