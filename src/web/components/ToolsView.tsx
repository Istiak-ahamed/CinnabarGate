import { useEffect, useState } from "react";
import { FileJson, Shield, Trash2 } from "lucide-react";
import type { CacheStats } from "../../server/cache";
import type { TokenizeResult } from "../../core/tokenizer";

export function ToolsView() {
  const [tokInput, setTokInput] = useState("CinnabarGate local-first OpenAI and Anthropic gateway.");
  const [tokResult, setTokResult] = useState<TokenizeResult | null>(null);

  const [piiEnabled, setPiiEnabled] = useState(true);
  const [piiInput, setPiiInput] = useState("Contact dev@example.com with sk-1234567890abcdef1234");
  const [piiOutput, setPiiOutput] = useState<string>("");
  const [cacheStats, setCacheStats] = useState<CacheStats | null>(null);

  useEffect(() => {
    void fetch("/api/tools/pii")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { enabled: boolean } | null) => d && setPiiEnabled(d.enabled));
    void fetch("/api/tools/cache")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: CacheStats | null) => d && setCacheStats(d));
  }, []);

  async function runTokenize() {
    const res = await fetch("/api/tools/tokenize", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: tokInput }),
    });
    if (res.ok) setTokResult((await res.json()) as TokenizeResult);
  }

  async function togglePii(enabled: boolean) {
    setPiiEnabled(enabled);
    await fetch("/api/tools/pii", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled }),
    });
  }

  async function runRedact() {
    const res = await fetch("/api/tools/redact", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: piiInput }),
    });
    if (res.ok) {
      const data = (await res.json()) as { redacted: string };
      setPiiOutput(data.redacted);
    }
  }

  async function clearCache() {
    await fetch("/api/tools/cache", { method: "DELETE" });
    const res = await fetch("/api/tools/cache");
    if (res.ok) setCacheStats((await res.json()) as CacheStats);
  }

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      {/* Offline tokenizer */}
      <section className="rounded-lg border border-[#2A2A32] bg-[#141418] p-5">
        <h2 className="text-sm font-semibold">Offline BPE-Style Tokenizer</h2>
        <textarea
          rows={3}
          value={tokInput}
          onChange={(e) => setTokInput(e.target.value)}
          className="mt-3 w-full rounded border border-[#2A2A32] bg-[#0B0B0D] p-2.5 text-xs text-[#F3F1EE]"
        />
        <div className="mt-2 flex items-center justify-between">
          <button
            type="button"
            onClick={() => void runTokenize()}
            className="rounded bg-[#E34234] px-3 py-1.5 text-xs font-medium text-[#F3F1EE] hover:bg-[#C83428]"
          >
            Estimate Tokens
          </button>
          {tokResult && (
            <div className="text-xs text-[#8C8A87]">
              Est. tokens: <span className="font-semibold text-[#F3F1EE]">{tokResult.estimatedTokens}</span>{" "}
              · Words: {tokResult.wordCount} · Chars: {tokResult.textLength}
            </div>
          )}
        </div>
      </section>

      {/* PII Redaction */}
      <section className="rounded-lg border border-[#2A2A32] bg-[#141418] p-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Shield className="h-4 w-4 text-[#E34234]" />
            <h2 className="text-sm font-semibold">PII & Secret Redaction</h2>
          </div>
          <label className="flex items-center gap-2 text-xs text-[#F3F1EE]">
            <input
              type="checkbox"
              checked={piiEnabled}
              onChange={(e) => void togglePii(e.target.checked)}
              className="accent-[#E34234]"
            />
            Enabled
          </label>
        </div>
        <textarea
          rows={2}
          value={piiInput}
          onChange={(e) => setPiiInput(e.target.value)}
          className="mt-3 w-full rounded border border-[#2A2A32] bg-[#0B0B0D] p-2.5 font-mono text-xs text-[#F3F1EE]"
        />
        <button
          type="button"
          onClick={() => void runRedact()}
          className="mt-2 rounded border border-[#2A2A32] bg-[#1E1E24] px-3 py-1.5 text-xs text-[#F3F1EE] hover:border-[#E34234]"
        >
          Test Redaction
        </button>
        {piiOutput && (
          <div className="mt-3 rounded border border-[#2A2A32] bg-[#0B0B0D] p-2.5 font-mono text-xs text-[#2E9E6B]">
            {piiOutput}
          </div>
        )}
      </section>

      {/* Cache & OpenAPI */}
      <div className="grid gap-4 sm:grid-cols-2">
        <section className="rounded-lg border border-[#2A2A32] bg-[#141418] p-5 text-xs">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">Response Cache</h2>
            <button
              type="button"
              onClick={() => void clearCache()}
              className="inline-flex items-center gap-1 text-[#8C8A87] hover:text-[#E34234]"
            >
              <Trash2 className="h-3.5 w-3.5" /> Clear
            </button>
          </div>
          <div className="mt-3 space-y-1 text-[#8C8A87]">
            <div>Type: {cacheStats?.type ?? "exact-hash"}</div>
            <div>Entries: {cacheStats?.entries ?? 0}</div>
            <div>
              Hits / Misses: {cacheStats?.hits ?? 0} / {cacheStats?.misses ?? 0}
            </div>
          </div>
        </section>

        <section className="rounded-lg border border-[#2A2A32] bg-[#141418] p-5 text-xs">
          <div className="flex items-center gap-2">
            <FileJson className="h-4 w-4 text-[#E34234]" />
            <h2 className="text-sm font-semibold">Offline OpenAPI 3.1 Spec</h2>
          </div>
          <p className="mt-2 text-[#8C8A87]">
            Generated locally with zero external CDNs or network fetches.
          </p>
          <a
            href="/openapi.json"
            target="_blank"
            rel="noreferrer"
            className="mt-3 inline-block rounded bg-[#E34234] px-3 py-1.5 text-xs font-medium text-[#F3F1EE] hover:bg-[#C83428]"
          >
            Open /openapi.json
          </a>
        </section>
      </div>
    </div>
  );
}
