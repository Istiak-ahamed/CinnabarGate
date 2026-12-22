import { useCallback, useEffect, useState } from "react";
import { Download, RefreshCw, Trash2, X } from "lucide-react";
import type { LogMetrics, RequestLogEntry } from "../../server/logger";

const WINDOWS = ["24h", "7d", "30d", "90d", "all"] as const;
const FILTERS = ["all", "success", "errors", "canceled"] as const;

export function LogsView() {
  const [windowRange, setWindowRange] = useState<(typeof WINDOWS)[number]>("24h");
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("all");
  const [providerFilter, setProviderFilter] = useState("");
  const [logs, setLogs] = useState<RequestLogEntry[]>([]);
  const [metrics, setMetrics] = useState<LogMetrics | null>(null);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<RequestLogEntry | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ limit: "100", filter });
      if (providerFilter) qs.set("providerId", providerFilter);
      const [lRes, mRes] = await Promise.all([
        fetch(`/api/logs?${qs.toString()}`),
        fetch(`/api/logs/metrics?window=${encodeURIComponent(windowRange)}`),
      ]);
      if (lRes.ok) setLogs(((await lRes.json()) as { logs: RequestLogEntry[] }).logs);
      if (mRes.ok) setMetrics((await mRes.json()) as LogMetrics);
    } finally {
      setLoading(false);
    }
  }, [windowRange, filter, providerFilter]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function clearLogs() {
    await fetch("/api/logs", { method: "DELETE" });
    setSelected(null);
    await loadAll();
  }

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {WINDOWS.map((w) => (
            <button
              key={w}
              type="button"
              onClick={() => setWindowRange(w)}
              className={`rounded px-2.5 py-1 text-xs ${
                windowRange === w
                  ? "bg-[#dc4c2e] font-medium text-[#F3F1EE]"
                  : "border border-[#2A2A32] bg-[#141418] text-[#8C8A87] hover:text-[#F3F1EE]"
              }`}
            >
              {w === "all" ? "All time" : w}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadAll()}
            className="inline-flex items-center gap-1.5 rounded border border-[#2A2A32] bg-[#1E1E24] px-3 py-1.5 text-xs text-[#F3F1EE] hover:border-[#dc4c2e]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
          </button>
          <a
            href="/api/logs/export"
            className="inline-flex items-center gap-1.5 rounded border border-[#2A2A32] bg-[#1E1E24] px-3 py-1.5 text-xs text-[#F3F1EE] hover:border-[#dc4c2e]"
          >
            <Download className="h-3.5 w-3.5" /> Export JSON
          </a>
          <button
            type="button"
            onClick={() => void clearLogs()}
            className="inline-flex items-center gap-1.5 rounded border border-[#2A2A32] bg-[#1E1E24] px-3 py-1.5 text-xs text-[#e8532e] hover:border-[#e8532e]"
          >
            <Trash2 className="h-3.5 w-3.5" /> Clear
          </button>
        </div>
      </div>

      {/* 8 KPI Cards */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { label: "Requests", value: metrics?.totalRequests ?? 0 },
          { label: "Success Rate", value: `${Math.round((metrics?.successRate ?? 0) * 100)}%` },
          { label: "Input Tokens", value: (metrics?.totalInputTokens ?? 0).toLocaleString() },
          { label: "Output Tokens", value: (metrics?.totalOutputTokens ?? 0).toLocaleString() },
          { label: "Avg Latency", value: `${metrics?.avgLatencyMs ?? 0}ms` },
          { label: "P95 Latency", value: `${metrics?.p95LatencyMs ?? 0}ms` },
          { label: "Avg TTFT", value: `${metrics?.avgTtftMs ?? 0}ms` },
          { label: "Est. Savings ($)", value: `$${(metrics?.estSavingsUsd ?? 0).toFixed(4)}` },
        ].map((kpi) => (
          <div key={kpi.label} className="rounded-lg border border-[#2A2A32] bg-[#141418] p-3.5">
            <div className="text-[10px] uppercase tracking-wider text-[#8C8A87]">{kpi.label}</div>
            <div className="mt-1 text-xl font-semibold text-[#F3F1EE]">{kpi.value}</div>
          </div>
        ))}
      </div>

      {/* Breakdown Bars */}
      <div className="grid gap-4 lg:grid-cols-3">
        <section className="rounded-lg border border-[#2A2A32] bg-[#141418] p-4 text-xs">
          <h3 className="font-semibold text-[#F3F1EE]">Requests by Provider</h3>
          <div className="mt-3 space-y-2">
            {(metrics?.byProvider ?? []).length === 0 ? (
              <div className="text-[#8C8A87]">No data yet.</div>
            ) : (
              (metrics?.byProvider ?? []).map((p) => {
                const pct = metrics?.totalRequests ? Math.round((p.requests / metrics.totalRequests) * 100) : 0;
                return (
                  <div key={p.providerId}>
                    <div className="flex justify-between text-[#F3F1EE]">
                      <span>{p.providerId}</span>
                      <span className="text-[#8C8A87]">{p.requests} ({pct}%) · p95 {p.p95LatencyMs}ms</span>
                    </div>
                    <div className="mt-1 h-1.5 rounded bg-[#0B0B0D]">
                      <div className="h-1.5 rounded bg-[#dc4c2e]" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>

        <section className="rounded-lg border border-[#2A2A32] bg-[#141418] p-4 text-xs">
          <h3 className="font-semibold text-[#F3F1EE]">Requests by Agent</h3>
          <div className="mt-3 space-y-1.5">
            {(metrics?.byAgent ?? []).length === 0 ? (
              <div className="text-[#8C8A87]">No data yet.</div>
            ) : (
              (metrics?.byAgent ?? []).map((a) => (
                <div key={a.agent} className="flex justify-between">
                  <span className="font-mono text-[#F3F1EE]">{a.agent}</span>
                  <span className="text-[#8C8A87]">{a.requests}</span>
                </div>
              ))
            )}
          </div>
        </section>

        <section className="rounded-lg border border-[#2A2A32] bg-[#141418] p-4 text-xs">
          <h3 className="font-semibold text-[#F3F1EE]">Errors by Type</h3>
          <div className="mt-3 space-y-1.5">
            {(metrics?.errorsByType ?? []).length === 0 ? (
              <div className="text-[#2E9E6B]">Zero errors recorded.</div>
            ) : (
              (metrics?.errorsByType ?? []).map((e) => (
                <div key={e.type} className="flex justify-between">
                  <span className="text-[#e8532e]">{e.type}</span>
                  <span className="text-[#F3F1EE]">{e.count}</span>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-1.5">
          {FILTERS.map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setFilter(f)}
              className={`rounded px-2.5 py-1 text-xs capitalize ${
                filter === f
                  ? "bg-[#1E1E24] font-medium text-[#dc4c2e] border border-[#dc4c2e]/40"
                  : "border border-[#2A2A32] bg-[#141418] text-[#8C8A87]"
              }`}
            >
              {f}
            </button>
          ))}
        </div>
        <input
          placeholder="Filter provider..."
          value={providerFilter}
          onChange={(e) => setProviderFilter(e.target.value)}
          className="rounded border border-[#2A2A32] bg-[#0B0B0D] px-2.5 py-1 text-xs text-[#F3F1EE]"
        />
      </div>

      {/* Recent calls table */}
      <div className="overflow-x-auto rounded-lg border border-[#2A2A32] bg-[#141418]">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-[#2A2A32] bg-[#1E1E24] text-[#8C8A87]">
            <tr>
              <th className="px-3 py-2">Time</th>
              <th className="px-3 py-2">Path</th>
              <th className="px-3 py-2">Provider</th>
              <th className="px-3 py-2">Model</th>
              <th className="px-3 py-2">Status</th>
              <th className="px-3 py-2">Latency</th>
            </tr>
          </thead>
          <tbody>
            {logs.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-3 py-6 text-center text-[#8C8A87]">
                  No requests matching filters.
                </td>
              </tr>
            ) : (
              logs.map((entry) => (
                <tr
                  key={entry.id}
                  onClick={() => setSelected(entry)}
                  className="cursor-pointer border-b border-[#2A2A32]/60 last:border-0 hover:bg-[#1E1E24]"
                >
                  <td className="px-3 py-2 font-mono text-[#8C8A87]">
                    {new Date(entry.timestamp).toLocaleTimeString()}
                  </td>
                  <td className="px-3 py-2 font-mono text-[#F3F1EE]">{entry.path}</td>
                  <td className="px-3 py-2 text-[#F3F1EE]">{entry.providerId}</td>
                  <td className="px-3 py-2 font-mono text-[#8C8A87]">{entry.model}</td>
                  <td
                    className={`px-3 py-2 font-semibold ${
                      entry.statusCode >= 400 ? "text-[#e8532e]" : "text-[#2E9E6B]"
                    }`}
                  >
                    {entry.statusCode}
                  </td>
                  <td className="px-3 py-2 text-[#8C8A87]">{entry.latencyMs}ms</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Inspector drawer */}
      {selected && (
        <div className="rounded-lg border border-[#dc4c2e]/40 bg-[#141418] p-4 text-xs">
          <div className="flex items-center justify-between">
            <h3 className="font-semibold text-[#F3F1EE]">Request Inspector #{selected.id}</h3>
            <button type="button" onClick={() => setSelected(null)} className="text-[#8C8A87] hover:text-[#F3F1EE]">
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="mt-3 grid gap-2 font-mono sm:grid-cols-3">
            <div><span className="text-[#8C8A87]">Provider:</span> {selected.providerId}</div>
            <div><span className="text-[#8C8A87]">Model:</span> {selected.model}</div>
            <div><span className="text-[#8C8A87]">Status:</span> {selected.statusCode}</div>
            <div><span className="text-[#8C8A87]">Latency:</span> {selected.latencyMs}ms</div>
            <div><span className="text-[#8C8A87]">TTFT:</span> {selected.ttftMs ?? selected.latencyMs}ms</div>
            <div><span className="text-[#8C8A87]">Tokens:</span> {selected.inputTokens} in / {selected.outputTokens} out</div>
            <div><span className="text-[#8C8A87]">Agent:</span> {selected.agent ?? "unknown"}</div>
            <div><span className="text-[#8C8A87]">Client IP:</span> {selected.clientIp ?? "127.0.0.1"}</div>
            <div><span className="text-[#8C8A87]">Attempts:</span> {selected.attempts ?? 1}</div>
          </div>
          {selected.errorMessage && (
            <div className="mt-2 rounded border border-[#e8532e]/40 bg-[#dc4c2e]/10 p-2 font-mono text-[#e8532e]">
              {selected.errorMessage}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
