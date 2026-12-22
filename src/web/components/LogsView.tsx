import { useCallback, useEffect, useState } from "react";
import { Download, RefreshCw, Trash2 } from "lucide-react";
import type { LogMetrics, RequestLogEntry } from "../../server/logger";

export function LogsView() {
  const [logs, setLogs] = useState<RequestLogEntry[]>([]);
  const [metrics, setMetrics] = useState<LogMetrics | null>(null);
  const [loading, setLoading] = useState(true);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [lRes, mRes] = await Promise.all([fetch("/api/logs?limit=100"), fetch("/api/logs/metrics")]);
      if (lRes.ok) setLogs(((await lRes.json()) as { logs: RequestLogEntry[] }).logs);
      if (mRes.ok) setMetrics((await mRes.json()) as LogMetrics);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function clearLogs() {
    await fetch("/api/logs", { method: "DELETE" });
    await loadAll();
  }

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs text-[#8C8A87]">
          Live SQLite storage (`request_logs`) — zero fabricated counts.
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadAll()}
            className="inline-flex items-center gap-1.5 rounded border border-[#2A2A32] bg-[#1E1E24] px-3 py-1.5 text-xs text-[#F3F1EE] hover:border-[#E34234]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
          </button>
          <a
            href="/api/logs/export"
            className="inline-flex items-center gap-1.5 rounded border border-[#2A2A32] bg-[#1E1E24] px-3 py-1.5 text-xs text-[#F3F1EE] hover:border-[#E34234]"
          >
            <Download className="h-3.5 w-3.5" /> Export JSON
          </a>
          <button
            type="button"
            onClick={() => void clearLogs()}
            className="inline-flex items-center gap-1.5 rounded border border-[#2A2A32] bg-[#1E1E24] px-3 py-1.5 text-xs text-[#E34234] hover:border-[#E34234]"
          >
            <Trash2 className="h-3.5 w-3.5" /> Clear
          </button>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-4">
        <div className="rounded-lg border border-[#2A2A32] bg-[#141418] p-4">
          <div className="text-xs uppercase text-[#8C8A87]">Requests</div>
          <div className="mt-1 text-xl font-semibold">{metrics?.totalRequests ?? 0}</div>
        </div>
        <div className="rounded-lg border border-[#2A2A32] bg-[#141418] p-4">
          <div className="text-xs uppercase text-[#8C8A87]">Error Rate</div>
          <div className="mt-1 text-xl font-semibold">
            {metrics ? `${Math.round(metrics.errorRate * 100)}%` : "0%"}
          </div>
        </div>
        <div className="rounded-lg border border-[#2A2A32] bg-[#141418] p-4">
          <div className="text-xs uppercase text-[#8C8A87]">Avg Latency</div>
          <div className="mt-1 text-xl font-semibold">{metrics?.avgLatencyMs ?? 0}ms</div>
        </div>
        <div className="rounded-lg border border-[#2A2A32] bg-[#141418] p-4">
          <div className="text-xs uppercase text-[#8C8A87]">Total Tokens</div>
          <div className="mt-1 text-xl font-semibold">
            {(metrics?.totalInputTokens ?? 0) + (metrics?.totalOutputTokens ?? 0)}
          </div>
        </div>
      </div>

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
                  No requests logged yet. Send a call to `/v1/*` to populate live analytics.
                </td>
              </tr>
            ) : (
              logs.map((entry) => (
                <tr key={entry.id} className="border-b border-[#2A2A32]/60 last:border-0">
                  <td className="px-3 py-2 font-mono text-[#8C8A87]">
                    {new Date(entry.timestamp).toLocaleTimeString()}
                  </td>
                  <td className="px-3 py-2 font-mono text-[#F3F1EE]">{entry.path}</td>
                  <td className="px-3 py-2 text-[#F3F1EE]">{entry.providerId}</td>
                  <td className="px-3 py-2 font-mono text-[#8C8A87]">{entry.model}</td>
                  <td
                    className={`px-3 py-2 font-semibold ${
                      entry.statusCode >= 400 ? "text-[#E34234]" : "text-[#2E9E6B]"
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
    </div>
  );
}
