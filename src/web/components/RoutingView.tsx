import { useCallback, useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Play, Plus, Trash2 } from "lucide-react";
import type { RoutingConfig, RoutingDecision, RoutingStrategy } from "../../core/routing";

const STRATEGIES: { id: RoutingStrategy; label: string; desc: string }[] = [
  { id: "manual", label: "Manual", desc: "Follow fallback chain order strictly" },
  { id: "balanced", label: "Balanced", desc: "Equal reliability, speed, and cost" },
  { id: "smartest", label: "Smartest", desc: "Frontier/paid tier first" },
  { id: "fastest", label: "Fastest", desc: "Lowest rolling average latency" },
  { id: "most_reliable", label: "Most Reliable", desc: "Highest rolling success rate" },
  { id: "custom", label: "Custom Weights", desc: "User-tuned sliders" },
  { id: "decision", label: "Decision", desc: "Routes by prompt complexity" },
];

export function RoutingView() {
  const [config, setConfig] = useState<RoutingConfig | null>(null);
  const [prompt, setPrompt] = useState("Hello! Summarize this short note.");
  const [decision, setDecision] = useState<RoutingDecision | null>(null);
  const [newProvider, setNewProvider] = useState("openrouter");
  const [newModel, setNewModel] = useState("");
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [showMore, setShowMore] = useState(false);
  const [newChainSlug, setNewChainSlug] = useState("");
  const [startEmpty, setStartEmpty] = useState(false);
  const [circuits, setCircuits] = useState<Array<{ id: string; state: string; failureCount: number; cooldownUntil: number | null; lastError?: string }>>([]);

  const loadCircuits = useCallback(async () => {
    const res = await fetch("/api/resilience");
    if (res.ok) {
      const data = (await res.json()) as { circuits: typeof circuits };
      setCircuits(data.circuits ?? []);
    }
  }, []);

  const loadConfig = useCallback(async () => {
    const res = await fetch("/api/routing");
    if (res.ok) setConfig((await res.json()) as RoutingConfig);
  }, []);

  useEffect(() => {
    void loadConfig();
    void loadCircuits();
  }, [loadConfig, loadCircuits]);

  async function clearCircuit(id: string) {
    await fetch(`/api/resilience/reset/${encodeURIComponent(id)}`, { method: "POST" });
    await loadCircuits();
  }

  async function addNamedChain() {
    if (!config || !newChainSlug.trim()) return;
    const steps = startEmpty ? [] : config.fallbackChain.slice(0, 2);
    const res = await fetch(`/api/routing/chains/${encodeURIComponent(newChainSlug.trim())}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ steps }),
    });
    if (res.ok) {
      setConfig((await res.json()) as RoutingConfig);
      setNewChainSlug("");
      setSavedMsg("Named chain saved.");
    }
  }

  async function deleteNamedChain(slug: string) {
    const res = await fetch(`/api/routing/chains/${encodeURIComponent(slug)}`, { method: "DELETE" });
    if (res.ok) await loadConfig();
  }

  async function saveConfig(next: RoutingConfig) {
    setSavedMsg(null);
    const res = await fetch("/api/routing", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(next),
    });
    if (res.ok) {
      setConfig((await res.json()) as RoutingConfig);
      setSavedMsg("Routing policy saved.");
    }
  }

  async function runSimulate() {
    const res = await fetch("/api/routing/simulate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt }),
    });
    if (res.ok) setDecision((await res.json()) as RoutingDecision);
  }

  function moveStep(index: number, delta: -1 | 1) {
    if (!config) return;
    const target = index + delta;
    if (target < 0 || target >= config.fallbackChain.length) return;
    const chain = [...config.fallbackChain];
    [chain[index], chain[target]] = [chain[target], chain[index]];
    setConfig({ ...config, fallbackChain: chain });
  }

  if (!config) {
    return (
      <div className="rounded-lg border border-[#2A2A32] bg-[#141418] p-6 text-sm text-[#8C8A87]">
        Loading routing configuration...
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      {savedMsg && (
        <div className="rounded border border-[#2E9E6B]/40 bg-[#2E9E6B]/10 px-4 py-2 text-xs text-[#2E9E6B]">
          {savedMsg}
        </div>
      )}

      {/* Strategy selector */}
      <section className="rounded-lg border border-[#2A2A32] bg-[#141418] p-5">
        <h2 className="text-sm font-semibold">Routing Strategy</h2>
        <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {STRATEGIES.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setConfig({ ...config, strategy: s.id })}
              className={`rounded-md border p-3 text-left transition-colors ${
                config.strategy === s.id
                  ? "border-[#E34234] bg-[rgba(227,66,52,0.12)]"
                  : "border-[#2A2A32] bg-[#1E1E24] hover:border-[#3A3A44]"
              }`}
            >
              <div className="text-xs font-semibold text-[#F3F1EE]">{s.label}</div>
              <div className="mt-1 text-[11px] text-[#8C8A87]">{s.desc}</div>
            </button>
          ))}
        </div>

        {config.strategy === "custom" && (
          <div className="mt-4 grid gap-4 border-t border-[#2A2A32] pt-4 sm:grid-cols-3">
            {(["reliability", "speed", "cost"] as const).map((field) => (
              <label key={field} className="block text-xs">
                <div className="flex justify-between capitalize text-[#F3F1EE]">
                  <span>{field}</span>
                  <span>{config.weights[field]}</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={config.weights[field]}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      weights: { ...config.weights, [field]: Number(e.target.value) },
                    })
                  }
                  className="mt-1.5 w-full accent-[#E34234]"
                />
              </label>
            ))}
          </div>
        )}
      </section>

      {/* Fallback chain editor */}
      <section className="rounded-lg border border-[#2A2A32] bg-[#141418] p-5">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold">Fallback Chain</h2>
          <button
            type="button"
            onClick={() => void saveConfig(config)}
            className="rounded bg-[#E34234] px-3 py-1.5 text-xs font-medium text-[#F3F1EE] hover:bg-[#C83428]"
          >
            Save Policy
          </button>
        </div>

        <div className="mt-4 space-y-2">
          {config.fallbackChain.map((step, i) => (
            <div
              key={`${step.providerId}-${step.model}-${i}`}
              className="flex items-center justify-between gap-3 rounded border border-[#2A2A32] bg-[#1E1E24] px-3 py-2 text-xs"
            >
              <div className="flex items-center gap-3">
                <span className="font-mono text-[#8C8A87]">#{i + 1}</span>
                <input
                  type="checkbox"
                  checked={step.enabled}
                  onChange={(e) => {
                    const chain = [...config.fallbackChain];
                    chain[i] = { ...chain[i], enabled: e.target.checked };
                    setConfig({ ...config, fallbackChain: chain });
                  }}
                  className="accent-[#E34234]"
                />
                <span className="font-semibold text-[#F3F1EE]">{step.providerId}</span>
                <span className="font-mono text-[#8C8A87]">{step.model}</span>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => moveStep(i, -1)}
                  className="rounded p-1 text-[#8C8A87] hover:text-[#F3F1EE]"
                >
                  <ArrowUp className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => moveStep(i, 1)}
                  className="rounded p-1 text-[#8C8A87] hover:text-[#F3F1EE]"
                >
                  <ArrowDown className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setConfig({
                      ...config,
                      fallbackChain: config.fallbackChain.filter((_, idx) => idx !== i),
                    })
                  }
                  className="rounded p-1 text-[#8C8A87] hover:text-[#E34234]"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          <input
            placeholder="providerId"
            value={newProvider}
            onChange={(e) => setNewProvider(e.target.value)}
            className="w-40 rounded border border-[#2A2A32] bg-[#0B0B0D] px-3 py-1.5 text-xs text-[#F3F1EE]"
          />
          <input
            placeholder="model id"
            value={newModel}
            onChange={(e) => setNewModel(e.target.value)}
            className="flex-1 rounded border border-[#2A2A32] bg-[#0B0B0D] px-3 py-1.5 text-xs text-[#F3F1EE]"
          />
          <button
            type="button"
            onClick={() => {
              if (!newProvider.trim() || !newModel.trim()) return;
              setConfig({
                ...config,
                fallbackChain: [
                  ...config.fallbackChain,
                  { providerId: newProvider.trim(), model: newModel.trim(), enabled: true },
                ],
              });
              setNewModel("");
            }}
            className="inline-flex items-center gap-1 rounded border border-[#2A2A32] bg-[#1E1E24] px-3 py-1.5 text-xs text-[#F3F1EE] hover:border-[#E34234]"
          >
            <Plus className="h-3.5 w-3.5" /> Add Step
          </button>
        </div>
      </section>

      {/* Named Fallback Chains */}
      <section className="rounded-lg border border-[#2A2A32] bg-[#141418] p-5 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">Named Fallback Chains (`auto:&lt;name&gt;`)</h2>
          <button
            type="button"
            onClick={() => setShowMore((v) => !v)}
            className="text-[#8C8A87] hover:text-[#dc4c2e]"
          >
            {showMore ? "Hide more options" : "More options"}
          </button>
        </div>

        <div className="mt-3 flex flex-wrap gap-2">
          {Object.entries(config.namedChains ?? {}).map(([slug, steps]) => (
            <span
              key={slug}
              className="inline-flex items-center gap-1.5 rounded border border-[#2A2A32] bg-[#1E1E24] px-2.5 py-1 font-mono"
            >
              <span className="text-[#dc4c2e]">auto:{slug}</span>
              <span className="text-[#8C8A87]">({steps.length})</span>
              <button
                type="button"
                onClick={() => void deleteNamedChain(slug)}
                className="text-[#8C8A87] hover:text-[#e8532e]"
              >
                ×
              </button>
            </span>
          ))}
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <input
            placeholder="slug (e.g. vision)"
            maxLength={20}
            value={newChainSlug}
            onChange={(e) => setNewChainSlug(e.target.value)}
            className="w-40 rounded border border-[#2A2A32] bg-[#0B0B0D] px-2.5 py-1.5 font-mono text-[#F3F1EE]"
          />
          <label className="flex items-center gap-1.5 text-[#8C8A87]">
            <input type="checkbox" checked={startEmpty} onChange={(e) => setStartEmpty(e.target.checked)} className="accent-[#dc4c2e]" />
            Start empty
          </label>
          <button
            type="button"
            onClick={() => void addNamedChain()}
            className="rounded bg-[#dc4c2e] px-3 py-1.5 font-medium text-[#F3F1EE] hover:bg-[#e8532e]"
          >
            Create chain
          </button>
        </div>

        {showMore && config.moreOptions && (
          <div className="mt-4 grid gap-3 border-t border-[#2A2A32] pt-4 sm:grid-cols-2 lg:grid-cols-3">
            <label className="block">
              <span className="text-[#8C8A87]">Key selection</span>
              <select
                value={config.moreOptions.keySelection}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    moreOptions: {
                      ...config.moreOptions,
                      keySelection: e.target.value as "auto" | "round_robin" | "fill_first",
                    },
                  })
                }
                className="mt-1 w-full rounded border border-[#2A2A32] bg-[#0B0B0D] px-2.5 py-1.5 text-[#F3F1EE]"
              >
                <option value="auto">Auto</option>
                <option value="round_robin">Round-robin</option>
                <option value="fill_first">Fill-first</option>
              </select>
            </label>
            <label className="block">
              <span className="text-[#8C8A87]">Min reliability floor (%)</span>
              <input
                type="number"
                min={0}
                max={100}
                value={config.moreOptions.minReliabilityFloor}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    moreOptions: {
                      ...config.moreOptions,
                      minReliabilityFloor: Number(e.target.value),
                    },
                  })
                }
                className="mt-1 w-full rounded border border-[#2A2A32] bg-[#0B0B0D] px-2.5 py-1.5 text-[#F3F1EE]"
              />
            </label>
            <label className="block">
              <span className="text-[#8C8A87]">Max cooldown (sec)</span>
              <input
                type="number"
                min={10}
                max={86400}
                value={config.moreOptions.maxCooldownSeconds}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    moreOptions: {
                      ...config.moreOptions,
                      maxCooldownSeconds: Number(e.target.value),
                    },
                  })
                }
                className="mt-1 w-full rounded border border-[#2A2A32] bg-[#0B0B0D] px-2.5 py-1.5 text-[#F3F1EE]"
              />
            </label>
            <label className="flex items-center gap-2 text-[#F3F1EE]">
              <input
                type="checkbox"
                checked={config.moreOptions.exploreUnmeasured}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    moreOptions: { ...config.moreOptions, exploreUnmeasured: e.target.checked },
                  })
                }
                className="accent-[#dc4c2e]"
              />
              Explore unmeasured models
            </label>
            <label className="flex items-center gap-2 text-[#F3F1EE]">
              <input
                type="checkbox"
                checked={config.moreOptions.peakHoursAdjustment}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    moreOptions: { ...config.moreOptions, peakHoursAdjustment: e.target.checked },
                  })
                }
                className="accent-[#dc4c2e]"
              />
              Peak-hours adjustment
            </label>
            <label className="flex items-center gap-2 text-[#F3F1EE]">
              <input
                type="checkbox"
                checked={config.moreOptions.attributeRateLimitToProvider}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    moreOptions: {
                      ...config.moreOptions,
                      attributeRateLimitToProvider: e.target.checked,
                    },
                  })
                }
                className="accent-[#dc4c2e]"
              />
              Attribute 429s to provider
            </label>
          </div>
        )}
      </section>

      {/* Router Pressure & Cooldown Inspector */}
      <section className="rounded-lg border border-[#2A2A32] bg-[#141418] p-5 text-xs">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold">Router Pressure &amp; Cooldowns</h2>
          {circuits.length > 0 && (
            <button
              type="button"
              onClick={() => void Promise.all(circuits.map((c) => clearCircuit(c.id)))}
              className="text-[#e8532e] hover:underline"
            >
              Clear all
            </button>
          )}
        </div>
        {circuits.length === 0 ? (
          <div className="mt-2 text-[#2E9E6B]">Zero active cooldowns or circuit penalties.</div>
        ) : (
          <div className="mt-2 space-y-1.5">
            {circuits.map((c) => (
              <div key={c.id} className="flex items-center justify-between rounded border border-[#2A2A32] bg-[#0B0B0D] px-3 py-1.5">
                <span className="font-mono text-[#F3F1EE]">
                  {c.id} — {c.state} ({c.failureCount} fails)
                </span>
                <button type="button" onClick={() => void clearCircuit(c.id)} className="text-[#dc4c2e] hover:underline">
                  Reset
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Live simulator */}
      <section className="rounded-lg border border-[#2A2A32] bg-[#141418] p-5">
        <h2 className="text-sm font-semibold">Routing Decision Simulator</h2>
        <div className="mt-3 flex gap-2">
          <input
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            className="flex-1 rounded border border-[#2A2A32] bg-[#0B0B0D] px-3 py-2 text-xs text-[#F3F1EE]"
          />
          <button
            type="button"
            onClick={() => void runSimulate()}
            className="inline-flex items-center gap-1.5 rounded bg-[#E34234] px-3 py-2 text-xs font-medium text-[#F3F1EE] hover:bg-[#C83428]"
          >
            <Play className="h-3.5 w-3.5" /> Simulate
          </button>
        </div>
        {decision && (
          <div className="mt-4 space-y-2 text-xs">
            <div className="text-[#8C8A87]">
              Detected complexity: <span className="text-[#F3F1EE]">{decision.complexity}</span> ·
              Selected:{" "}
              <span className="font-mono text-[#E34234]">
                {decision.selected ? `${decision.selected.providerId}/${decision.selected.model}` : "none"}
              </span>
            </div>
            {decision.ranked.map((r, idx) => (
              <div
                key={`${r.providerId}-${r.model}-${idx}`}
                className="flex items-center justify-between rounded border border-[#2A2A32] bg-[#1E1E24] px-3 py-1.5"
              >
                <span className="font-mono text-[#F3F1EE]">
                  {r.providerId}/{r.model}
                </span>
                <span className="text-[#8C8A87]">
                  score {r.score} · {r.reason}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
