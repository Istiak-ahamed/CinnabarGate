import { useEffect, useState } from "react";
import {
  Activity,
  Bot,
  Check,
  Code2,
  Copy,
  KeyRound,
  MessageSquare,
  Sparkles,
} from "lucide-react";
import type { HealthResponse, NavSection, ServiceStatus } from "../../core/types";

interface HomeViewProps {
  health: HealthResponse | null;
  status: ServiceStatus | null;
  error: string | null;
  onNavigate: (section: NavSection) => void;
  onReplayTutorial: () => void;
}

export function HomeView({
  health,
  status,
  error,
  onNavigate,
  onReplayTutorial,
}: HomeViewProps) {
  const [recentRequests, setRecentRequests] = useState<number>(0);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [showSnippet, setShowSnippet] = useState(false);
  const [mintedKey, setMintedKey] = useState<string | null>(null);

  const baseUrl = health ? `http://${health.host}:${health.port}` : "http://127.0.0.1:4100";
  const budget = status?.monthlyTokenBudget;

  useEffect(() => {
    void fetch("/api/logs/metrics")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { totalRequests?: number } | null) => {
        if (d && typeof d.totalRequests === "number") setRecentRequests(d.totalRequests);
      })
      .catch(() => undefined);
  }, [health?.timestamp]);

  async function copyText(label: string, value: string) {
    await navigator.clipboard.writeText(value);
    setCopiedKey(label);
    window.setTimeout(() => setCopiedKey(null), 1800);
  }

  async function mintQuickKey() {
    const res = await fetch("/api/keys/clients", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "QuickStart Client" }),
    });
    if (res.ok) {
      const data = (await res.json()) as { token: string };
      setMintedKey(data.token);
      await copyText("key", data.token);
    }
  }

  const badgeText = error ? "OFFLINE" : health ? "ONLINE" : "STARTING";
  const badgeColor = error ? "#E34234" : health ? "#2E9E6B" : "#D99A2B";

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      {/* Hero Banner */}
      <section className="rounded-xl border border-[#2A2A32] bg-[#141418] p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5">
              <span
                className="inline-flex items-center gap-1.5 rounded-full border border-[#2A2A32] bg-[#0B0B0D] px-2.5 py-0.5 text-[11px] font-semibold tracking-wide"
                style={{ color: badgeColor }}
              >
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: badgeColor }} />
                {badgeText}
              </span>
              <span className="text-xs text-[#8C8A87]">v{health?.version ?? "1.0.0"} · Local-First</span>
            </div>
            <h2 className="mt-3 text-2xl font-semibold tracking-tight text-[#F3F1EE]">
              CinnabarGate Command Deck
            </h2>
            <p className="mt-1 max-w-xl text-sm text-[#8C8A87]">
              Unified OpenAI &amp; Anthropic local gateway. One endpoint, encrypted multi-key vault,
              automatic failover, and live SQLite telemetry on your machine.
            </p>
          </div>
          <button
            type="button"
            onClick={onReplayTutorial}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#2A2A32] bg-[#1E1E24] px-3 py-1.5 text-xs text-[#F3F1EE] hover:border-[#E34234]"
          >
            <Sparkles className="h-3.5 w-3.5 text-[#E34234]" />
            Replay Tutorial
          </button>
        </div>

        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          <div className="flex items-center justify-between rounded-md border border-[#2A2A32] bg-[#0B0B0D] px-3.5 py-2.5">
            <div className="min-w-0">
              <div className="text-[10px] uppercase tracking-wider text-[#8C8A87]">Base URL</div>
              <div className="truncate font-mono text-xs text-[#F3F1EE]">{baseUrl}/v1</div>
            </div>
            <button
              type="button"
              onClick={() => void copyText("url", `${baseUrl}/v1`)}
              className="ml-2 inline-flex shrink-0 items-center gap-1 rounded border border-[#2A2A32] bg-[#1E1E24] px-2.5 py-1 text-[11px] text-[#F3F1EE] hover:border-[#E34234]"
            >
              {copiedKey === "url" ? <Check className="h-3 w-3 text-[#2E9E6B]" /> : <Copy className="h-3 w-3" />}
              {copiedKey === "url" ? "Copied" : "Copy"}
            </button>
          </div>

          <div className="flex items-center justify-between rounded-md border border-[#2A2A32] bg-[#0B0B0D] px-3.5 py-2.5">
            <div className="min-w-0">
              <div className="text-[10px] uppercase tracking-wider text-[#8C8A87]">Unified Client Key</div>
              <div className="truncate font-mono text-xs text-[#F3F1EE]">
                {mintedKey ?? "Mint a scoped cg-… virtual key"}
              </div>
            </div>
            <button
              type="button"
              onClick={() => (mintedKey ? void copyText("key", mintedKey) : void mintQuickKey())}
              className="ml-2 inline-flex shrink-0 items-center gap-1 rounded bg-[#E34234] px-2.5 py-1 text-[11px] font-medium text-[#F3F1EE] hover:bg-[#C83428]"
            >
              {copiedKey === "key" ? <Check className="h-3 w-3" /> : <KeyRound className="h-3 w-3" />}
              {mintedKey ? (copiedKey === "key" ? "Copied" : "Copy") : "Mint & Copy"}
            </button>
          </div>
        </div>
      </section>

      {/* Live Metric Cards */}
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-lg border border-[#2A2A32] bg-[#141418] p-4">
          <div className="text-[11px] uppercase tracking-wider text-[#8C8A87]">Connected Providers</div>
          <div className="mt-2 text-2xl font-semibold text-[#F3F1EE]">
            {budget?.enabledProviderCount ?? 0}
            <span className="ml-1.5 text-xs font-normal text-[#8C8A87]">
              / {status?.providerCount ?? 99} presets
            </span>
          </div>
          <div className="mt-1 text-xs text-[#8C8A87]">Keyless + keys configured</div>
        </div>

        <div className="rounded-lg border border-[#2A2A32] bg-[#141418] p-4">
          <div className="text-[11px] uppercase tracking-wider text-[#8C8A87]">Catalog Models</div>
          <div className="mt-2 text-2xl font-semibold text-[#F3F1EE]">{status?.modelCount ?? 118}</div>
          <div className="mt-1 text-xs text-[#8C8A87]">Documented preset specs</div>
        </div>

        <div className="rounded-lg border border-[#2A2A32] bg-[#141418] p-4">
          <div className="text-[11px] uppercase tracking-wider text-[#8C8A87]">Monthly Token Budget</div>
          <div className="mt-2 text-2xl font-semibold text-[#F3F1EE]">
            {budget && budget.totalMonthlyTokens > 0
              ? `${(budget.totalMonthlyTokens / 1_000_000).toFixed(1)}M`
              : "0"}
          </div>
          <div className="mt-1 text-xs text-[#8C8A87]">Published quotas (enabled only)</div>
        </div>

        <div className="rounded-lg border border-[#2A2A32] bg-[#141418] p-4">
          <div className="text-[11px] uppercase tracking-wider text-[#8C8A87]">Recent Requests</div>
          <div className="mt-2 text-2xl font-semibold text-[#F3F1EE]">{recentRequests}</div>
          <div className="mt-1 text-xs text-[#8C8A87]">Live SQLite telemetry</div>
        </div>
      </section>

      {/* Quick Actions */}
      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <button
          type="button"
          onClick={() => onNavigate("keys")}
          className="flex items-center gap-3 rounded-lg border border-[#2A2A32] bg-[#141418] p-4 text-left transition-colors hover:border-[#E34234]"
        >
          <KeyRound className="h-5 w-5 shrink-0 text-[#E34234]" />
          <div>
            <div className="text-sm font-medium text-[#F3F1EE]">Add Provider Key</div>
            <div className="text-[11px] text-[#8C8A87]">AES-256-GCM vault</div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate("playground")}
          className="flex items-center gap-3 rounded-lg border border-[#2A2A32] bg-[#141418] p-4 text-left transition-colors hover:border-[#E34234]"
        >
          <MessageSquare className="h-5 w-5 shrink-0 text-[#E34234]" />
          <div>
            <div className="text-sm font-medium text-[#F3F1EE]">Open Playground</div>
            <div className="text-[11px] text-[#8C8A87]">Live SSE streaming</div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate("agents")}
          className="flex items-center gap-3 rounded-lg border border-[#2A2A32] bg-[#141418] p-4 text-left transition-colors hover:border-[#E34234]"
        >
          <Bot className="h-5 w-5 shrink-0 text-[#E34234]" />
          <div>
            <div className="text-sm font-medium text-[#F3F1EE]">Setup Coding Agent</div>
            <div className="text-[11px] text-[#8C8A87]">21 agents + .bak backup</div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setShowSnippet((v) => !v)}
          className="flex items-center gap-3 rounded-lg border border-[#2A2A32] bg-[#141418] p-4 text-left transition-colors hover:border-[#E34234]"
        >
          <Code2 className="h-5 w-5 shrink-0 text-[#E34234]" />
          <div>
            <div className="text-sm font-medium text-[#F3F1EE]">SDK / CLI Snippet</div>
            <div className="text-[11px] text-[#8C8A87]">Copy-paste quickstart</div>
          </div>
        </button>
      </section>

      {showSnippet && (
        <section className="rounded-lg border border-[#2A2A32] bg-[#141418] p-5">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[#F3F1EE]">@cinnabargate/sdk &amp; CLI Quickstart</h3>
            <Activity className="h-4 w-4 text-[#E34234]" />
          </div>
          <pre className="mt-3 overflow-x-auto rounded border border-[#2A2A32] bg-[#0B0B0D] p-3.5 font-mono text-xs leading-relaxed text-[#F3F1EE]">{`// TypeScript / Node SDK (@cinnabargate/sdk)
import { CinnabarGate } from "@cinnabargate/sdk";
const client = new CinnabarGate({ baseUrl: "${baseUrl}" });
const res = await client.chat.completions.create({
  model: "pollinations/openai-fast",
  messages: [{ role: "user", content: "Hello!" }],
});

# CLI
cinnabargate doctor
cinnabargate models budget
cinnabargate setup opencode`}</pre>
        </section>
      )}
    </div>
  );
}
