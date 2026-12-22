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

  const loadConfig = useCallback(async () => {
    const res = await fetch("/api/routing");
    if (res.ok) setConfig((await res.json()) as RoutingConfig);
  }, []);

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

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
