import { useCallback, useEffect, useState } from "react";
import { Check, Eye, RotateCcw, ShieldCheck } from "lucide-react";
import type { AgentPatchPreview, AgentStatus } from "../../server/agents";

export function AgentsView() {
  const [agents, setAgents] = useState<AgentStatus[]>([]);
  const [gatewayUrl, setGatewayUrl] = useState("http://127.0.0.1:4100");
  const [apiKey, setApiKey] = useState("");
  const [preview, setPreview] = useState<AgentPatchPreview | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const loadAgents = useCallback(async () => {
    const res = await fetch("/api/agents");
    if (res.ok) setAgents(((await res.json()) as { agents: AgentStatus[] }).agents);
  }, []);

  useEffect(() => {
    void loadAgents();
  }, [loadAgents]);

  async function runPreview(id: string) {
    setMessage(null);
    const res = await fetch(`/api/agents/${encodeURIComponent(id)}/preview`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ gatewayUrl, apiKey }),
    });
    if (res.ok) setPreview((await res.json()) as AgentPatchPreview);
  }

  async function runApply(id: string) {
    setMessage(null);
    const res = await fetch(`/api/agents/${encodeURIComponent(id)}/apply`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ gatewayUrl, apiKey }),
    });
    const data = (await res.json()) as { backupPath?: string | null; error?: { message: string } };
    if (res.ok) {
      setMessage(
        data.backupPath
          ? `Patched ${id} (backup created at ${data.backupPath}).`
          : `Created config for ${id}.`,
      );
      await loadAgents();
    } else {
      setMessage(data.error?.message ?? "Patch failed");
    }
  }

  async function runRestore(id: string) {
    setMessage(null);
    const res = await fetch(`/api/agents/${encodeURIComponent(id)}/restore`, { method: "POST" });
    setMessage(res.ok ? `Restored backup for ${id}.` : `No .bak backup found for ${id}.`);
    await loadAgents();
  }

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <div className="flex flex-wrap items-end gap-3 rounded-lg border border-[#2A2A32] bg-[#141418] p-4">
        <div className="flex-1 min-w-[200px]">
          <label className="block text-[11px] text-[#8C8A87]">Gateway URL</label>
          <input
            value={gatewayUrl}
            onChange={(e) => setGatewayUrl(e.target.value)}
            className="mt-1 w-full rounded border border-[#2A2A32] bg-[#0B0B0D] px-3 py-1.5 font-mono text-xs text-[#F3F1EE]"
          />
        </div>
        <div className="flex-1 min-w-[200px]">
          <label className="block text-[11px] text-[#8C8A87]">Virtual Key (cg-…)</label>
          <input
            type="password"
            placeholder="Optional cg- virtual key"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            className="mt-1 w-full rounded border border-[#2A2A32] bg-[#0B0B0D] px-3 py-1.5 font-mono text-xs text-[#F3F1EE]"
          />
        </div>
        <div className="flex items-center gap-1.5 text-xs text-[#2E9E6B]">
          <ShieldCheck className="h-4 w-4" /> Auto `.bak` backup before patch
        </div>
      </div>

      {message && (
        <div className="rounded border border-[#2A2A32] bg-[#1E1E24] px-4 py-2 text-xs text-[#F3F1EE]">
          {message}
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        {agents.map((a) => (
          <div key={a.id} className="rounded-lg border border-[#2A2A32] bg-[#141418] p-4">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-[#F3F1EE]">{a.name}</span>
                  <span className="rounded bg-[#1E1E24] px-1.5 py-0.5 text-[10px] uppercase text-[#8C8A87]">
                    {a.format}
                  </span>
                </div>
                <div className="mt-1 truncate font-mono text-[11px] text-[#8C8A87]">
                  {a.configPath}
                </div>
                <div className="mt-1 text-[11px] text-[#8C8A87]">{a.notes}</div>
              </div>
              <span
                className={`shrink-0 rounded px-2 py-0.5 text-[10px] ${
                  a.exists ? "bg-[#2E9E6B]/15 text-[#2E9E6B]" : "bg-[#1E1E24] text-[#8C8A87]"
                }`}
              >
                {a.exists ? "Detected" : "New"}
              </span>
            </div>

            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void runPreview(a.id)}
                className="inline-flex items-center gap-1 rounded border border-[#2A2A32] bg-[#1E1E24] px-2.5 py-1 text-xs text-[#F3F1EE] hover:border-[#E34234]"
              >
                <Eye className="h-3.5 w-3.5" /> Diff Preview
              </button>
              <button
                type="button"
                onClick={() => void runApply(a.id)}
                className="inline-flex items-center gap-1 rounded bg-[#E34234] px-2.5 py-1 text-xs font-medium text-[#F3F1EE] hover:bg-[#C83428]"
              >
                <Check className="h-3.5 w-3.5" /> Patch
              </button>
              {a.hasBackup && (
                <button
                  type="button"
                  onClick={() => void runRestore(a.id)}
                  className="inline-flex items-center gap-1 rounded border border-[#2A2A32] bg-[#1E1E24] px-2.5 py-1 text-xs text-[#D99A2B] hover:border-[#D99A2B]"
                >
                  <RotateCcw className="h-3.5 w-3.5" /> Restore .bak
                </button>
              )}
            </div>
          </div>
        ))}
      </div>

      {preview && (
        <section className="rounded-lg border border-[#2A2A32] bg-[#141418] p-4">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold">Diff Preview: {preview.configPath}</h3>
            <button
              type="button"
              onClick={() => setPreview(null)}
              className="text-xs text-[#8C8A87] hover:text-[#F3F1EE]"
            >
              Close
            </button>
          </div>
          <pre className="mt-3 max-h-72 overflow-auto rounded border border-[#2A2A32] bg-[#0B0B0D] p-3 font-mono text-[11px] leading-relaxed">
            {preview.diff.map((line, idx) => (
              <div
                key={idx}
                className={
                  line.type === "add"
                    ? "text-[#2E9E6B]"
                    : line.type === "remove"
                      ? "text-[#E34234]"
                      : "text-[#8C8A87]"
                }
              >
                {line.type === "add" ? "+ " : line.type === "remove" ? "- " : "  "}
                {line.text}
              </div>
            ))}
          </pre>
        </section>
      )}
    </div>
  );
}
