import { execFile } from "node:child_process";
import fs from "node:fs";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { serve, type ServerType } from "@hono/node-server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AGENT_SPECS } from "../src/core/agents.js";
import { loadConfig } from "../src/core/config.js";
import { ProviderGroupSchema, type ProviderPreset } from "../src/core/providers.js";
import { AgentConfigurator } from "../src/server/agents.js";
import { createApp } from "../src/server/app.js";

const CLI_ENTRY = path.resolve("packages/cli/src/index.ts");

interface CliResult {
  code: number;
  stdout: string;
  stderr: string;
}

// Runs the real entry point, so argument parsing and command registration are covered too.
function runCli(url: string, ...args: string[]): Promise<CliResult> {
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      ["--import", "tsx", CLI_ENTRY, ...args, "--url", url],
      { maxBuffer: 16 * 1024 * 1024 },
      (err, stdout, stderr) => resolve({ code: err ? Number(err.code) : 0, stdout, stderr }),
    );
  });
}

describe("CLI list commands", () => {
  let tmpHome: string;
  let server: ServerType;
  let url: string;
  let offlineUrl: string;

  beforeAll(async () => {
    tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), "cg-cli-"));
    fs.mkdirSync(path.join(tmpHome, ".claude"));
    fs.writeFileSync(path.join(tmpHome, ".claude/settings.json"), "{}");
    fs.writeFileSync(path.join(tmpHome, ".claude/settings.json.bak"), "{}");

    const app = createApp(loadConfig({}), {
      webDistDir: "/nonexistent-dist-web",
      agentConfigurator: new AgentConfigurator(tmpHome),
    });
    await app.request("/api/keys/providers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ providerId: "groq", apiKey: "gsk_unit_test_key", label: "test" }),
    });

    const listen = (fetch: typeof app.fetch) =>
      new Promise<ServerType>((resolve) => {
        const s = serve({ fetch, port: 0, hostname: "127.0.0.1" }, () => resolve(s));
      });
    const urlOf = (s: ServerType) => `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
    server = await listen(app.fetch);
    url = urlOf(server);

    // A port that was free a moment ago stands in for a gateway that is not running.
    const closed = await listen(app.fetch);
    offlineUrl = urlOf(closed);
    await new Promise((resolve) => closed.close(resolve));
  });

  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(tmpHome, { recursive: true, force: true });
  });

  it("providers list prints a table that shows which providers have a key", async () => {
    const r = await runCli(url, "providers", "list");
    expect(r).toMatchObject({ code: 0, stderr: "" });
    expect(r.stdout).toMatch(/^ID +NAME +GROUP +MODELS +KEY$/m);
    expect(r.stdout).toMatch(/^groq .* free +\d+ +key set$/m);
    expect(r.stdout).toMatch(/^openai .* paid +\d+ +needs key$/m);
    expect(r.stdout).toMatch(/^pollinations .* keyless +\d+ +no key needed$/m);
  });

  it("providers list --json matches the API and never prints the stored key", async () => {
    const api = (await (await fetch(`${url}/api/providers`)).json()) as { providers: ProviderPreset[] };
    const r = await runCli(url, "providers", "list", "--json");
    expect(r.code).toBe(0);
    expect(JSON.parse(r.stdout)).toEqual({ providers: api.providers, total: api.providers.length });
    expect(r.stdout).not.toContain("gsk_unit_test_key");
  });

  it("providers list --group accepts every group the gateway knows", async () => {
    const api = (await (await fetch(`${url}/api/providers`)).json()) as { providers: ProviderPreset[] };
    for (const group of ProviderGroupSchema.options) {
      const r = await runCli(url, "providers", "list", "--group", group, "--json");
      expect(r).toMatchObject({ code: 0, stderr: "" });
      const expected = api.providers.filter((p) => p.group === group);
      expect(JSON.parse(r.stdout)).toEqual({ providers: expected, total: expected.length });
    }
  }, 30_000);

  it("providers list rejects an unknown or missing group", async () => {
    const unknown = await runCli(url, "providers", "list", "--json", "--group", "cheap");
    expect(unknown).toMatchObject({ code: 1, stdout: "" });
    expect(unknown.stderr).toContain('Unknown provider group "cheap". Expected: keyless|free|paid|search|custom');

    const missing = await runCli(url, "providers", "list", "--group");
    expect(missing).toMatchObject({ code: 1, stdout: "" });
    expect(missing.stderr).toContain("Missing value for --group");
  });

  it("agents list shows detected configs and backups", async () => {
    const r = await runCli(url, "agents", "list");
    expect(r).toMatchObject({ code: 0, stderr: "" });
    expect(r.stdout).toMatch(/^ID +NAME +DETECTED +BACKUP +CONFIG$/m);
    expect(r.stdout).toMatch(/^claude-code +Claude Code +yes +yes +.*settings\.json$/m);
    expect(r.stdout).toMatch(/^aider +Aider +no +no +/m);
    expect(r.stdout).toContain(`${AGENT_SPECS.length} agents, 1 with a config file`);
  });

  it("agents list --json matches the API", async () => {
    const r = await runCli(url, "agents", "list", "--json");
    expect(r.code).toBe(0);
    expect(JSON.parse(r.stdout)).toEqual(await (await fetch(`${url}/api/agents`)).json());
  });

  it("reports a gateway that is not running the way `status` does", async () => {
    const status = await runCli(offlineUrl, "status");
    expect(status.stderr).toContain(`Gateway unreachable at ${offlineUrl}: `);
    for (const command of ["providers", "agents"]) {
      const r = await runCli(offlineUrl, command, "list", "--json");
      expect(r).toEqual({ code: 1, stdout: "", stderr: status.stderr });
    }
  }, 15_000);

  it("rejects an unknown subcommand", async () => {
    for (const command of ["providers", "agents"]) {
      const r = await runCli(url, command, "remove");
      expect(r.code).toBe(1);
      expect(r.stderr).toContain(`Unknown ${command} subcommand "remove". Expected: list`);
    }
  });

  it.each([
    ["keys", "list"],
    ["keys", "add", "groq", "gsk_test_key"],
    ["models"],
    ["models", "budget"],
    ["setup"],
    ["setup", "opencode"],
  ])("explains that the gateway is not running: %s", async (...args) => {
    const result = await runCli(offlineUrl, ...args.filter((a) => a !== undefined));
    expect(result.code).toBe(1);
    expect(result.stderr.trim()).toBe(`Gateway unreachable at ${offlineUrl}: fetch failed`);
  });
});
