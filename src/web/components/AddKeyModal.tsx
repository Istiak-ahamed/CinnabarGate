import { useEffect, useState, type FormEvent } from "react";
import { RefreshCw, Upload, X } from "lucide-react";
import type { ProviderPreset } from "../../core/providers";
import type { DetectedKeyImport } from "../../core/importer";

interface AddKeyModalProps {
  onClose: () => void;
  onAdded: (msg: string) => void;
}

const CATEGORY_ORDER: Array<{ label: string; match: (p: ProviderPreset) => boolean }> = [
  { label: "SEARCH", match: (p) => p.group === "search" },
  { label: "LOCAL", match: (p) => p.group === "keyless" && p.baseUrl.includes("127.0.0.1") },
  { label: "MODELS", match: (p) => p.group === "keyless" && !p.baseUrl.includes("127.0.0.1") },
  { label: "FREE TIER", match: (p) => p.group === "free" },
  { label: "PAID", match: (p) => p.group === "paid" || p.group === "custom" },
];

export function AddKeyModal({ onClose, onAdded }: AddKeyModalProps) {
  const [tab, setTab] = useState<"provider" | "import" | "custom">("provider");
  const [providers, setProviders] = useState<ProviderPreset[]>([]);
  const [addedIds, setAddedIds] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState("");
  const [hideAdded, setHideAdded] = useState(false);

  // Tab 1: Provider key
  const [selectedId, setSelectedId] = useState("groq");
  const [apiKey, setApiKey] = useState("");
  const [bulkMode, setBulkMode] = useState(false);
  const [bulkText, setBulkText] = useState("");
  const [label, setLabel] = useState("");
  const [err, setErr] = useState<string | null>(null);

  // Tab 2: Import file
  const [importFilename, setImportFilename] = useState("keys.env");
  const [importContent, setImportContent] = useState("");
  const [preview, setPreview] = useState<DetectedKeyImport[]>([]);

  // Tab 3: Custom endpoint
  const [customId, setCustomId] = useState("");
  const [customName, setCustomName] = useState("");
  const [customUrl, setCustomUrl] = useState("http://127.0.0.1:11434/v1");
  const [customType, setCustomType] = useState("chat");
  const [customApiKey, setCustomApiKey] = useState("");
  const [fetchedModels, setFetchedModels] = useState<string[]>([]);
  const [fetchingModels, setFetchingModels] = useState(false);
  const [capTools, setCapTools] = useState(true);
  const [capVision, setCapVision] = useState(false);

  useEffect(() => {
    void Promise.all([
      fetch("/api/providers").then((r) => (r.ok ? r.json() : { providers: [] })),
      fetch("/api/keys/providers").then((r) => (r.ok ? r.json() : { keys: [] })),
    ]).then(([pData, kData]: [{ providers: ProviderPreset[] }, { keys: Array<{ providerId: string }> }]) => {
      setProviders(pData.providers ?? []);
      setAddedIds(new Set((kData.keys ?? []).map((k) => k.providerId)));
    });
  }, []);

  async function submitProviderKey(e: FormEvent) {
    e.preventDefault();
    setErr(null);
    if (bulkMode) {
      const keys = bulkText
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean);
      if (keys.length === 0) return setErr("Paste at least one key per line.");
      const res = await fetch("/api/keys/providers/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ providerId: selectedId, label: label || "pool", keys }),
      });
      if (!res.ok) return setErr(`Bulk add failed (HTTP ${res.status})`);
      onAdded(`Added ${keys.length} key(s) for ${selectedId}`);
      onClose();
      return;
    }

    if (!apiKey.trim()) return setErr("API key is required.");
    const res = await fetch("/api/keys/providers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ providerId: selectedId, label: label || "primary", apiKey: apiKey.trim() }),
    });
    if (!res.ok) return setErr(`Failed to add key (HTTP ${res.status})`);
    onAdded(`Added key for ${selectedId}`);
    onClose();
  }

  async function runImportPreview() {
    setErr(null);
    const res = await fetch("/api/keys/import/preview", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: importContent, filename: importFilename }),
    });
    if (!res.ok) return setErr("Preview failed");
    const data = (await res.json()) as { detected: DetectedKeyImport[] };
    setPreview(data.detected);
    if (data.detected.length === 0) setErr("No API keys detected in content.");
  }

  async function commitImport() {
    for (const item of preview) {
      await fetch("/api/keys/providers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          providerId: item.providerId,
          label: item.label,
          apiKey: item.apiKey,
        }),
      });
    }
    onAdded(`Imported ${preview.length} provider key(s) into encrypted vault`);
    onClose();
  }

  async function fetchCustomModels() {
    setFetchingModels(true);
    setErr(null);
    try {
      const target = `${customUrl.replace(/\/+$/, "")}/models`;
      const headers: Record<string, string> = {};
      if (customApiKey.trim()) headers.Authorization = `Bearer ${customApiKey.trim()}`;
      const res = await fetch(target, { headers });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as { data?: Array<{ id?: string }> };
      setFetchedModels((json.data ?? []).map((m) => m.id ?? "").filter(Boolean).slice(0, 40));
    } catch (e) {
      setErr(`Fetch models failed: ${e instanceof Error ? e.message : "CORS or network error"}`);
    } finally {
      setFetchingModels(false);
    }
  }

  async function submitCustomEndpoint(e: FormEvent) {
    e.preventDefault();
    setErr(null);
    const id = (customId.trim() || customName.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-")).slice(0, 40);
    const res = await fetch("/api/providers/custom", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id,
        name: customName.trim() || id,
        protocol: "openai",
        baseUrl: customUrl.trim(),
        requiresKey: Boolean(customApiKey.trim()),
        notes: `type=${customType} tools=${capTools} vision=${capVision}`,
      }),
    });
    if (!res.ok) {
      const d = (await res.json()) as { error?: { message: string } };
      return setErr(d.error?.message ?? `HTTP ${res.status}`);
    }
    if (customApiKey.trim()) {
      await fetch("/api/keys/providers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ providerId: id, label: "custom", apiKey: customApiKey.trim() }),
      });
    }
    onAdded(`Added custom endpoint "${customName.trim() || id}"`);
    onClose();
  }

  const q = search.trim().toLowerCase();

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-[#2A2A32] bg-[#141418] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#2A2A32] px-5 py-3.5">
          <h2 className="text-sm font-semibold text-[#F3F1EE]">Add Key / Endpoint</h2>
          <button type="button" onClick={onClose} className="text-[#8C8A87] hover:text-[#F3F1EE]">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex border-b border-[#2A2A32] px-5">
          {([
            ["provider", "Provider key"],
            ["import", "Import file"],
            ["custom", "Custom endpoint"],
          ] as const).map(([id, labelText]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setTab(id);
                setErr(null);
              }}
              className={`border-b-2 px-3 py-2.5 text-xs font-medium transition-colors ${
                tab === id
                  ? "border-[#dc4c2e] text-[#F3F1EE]"
                  : "border-transparent text-[#8C8A87] hover:text-[#F3F1EE]"
              }`}
            >
              {labelText}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto p-5 text-xs">
          {err && (
            <div className="mb-3 rounded border border-[#e8532e]/50 bg-[#dc4c2e]/10 px-3 py-2 text-[#e8532e]">
              {err}
            </div>
          )}

          {tab === "provider" && (
            <form onSubmit={(e) => void submitProviderKey(e)} className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search providers..."
                  className="flex-1 rounded border border-[#2A2A32] bg-[#0B0B0D] px-3 py-1.5 text-xs text-[#F3F1EE]"
                />
                <label className="flex items-center gap-1.5 text-[#8C8A87]">
                  <input
                    type="checkbox"
                    checked={hideAdded}
                    onChange={(e) => setHideAdded(e.target.checked)}
                    className="accent-[#dc4c2e]"
                  />
                  Hide added providers
                </label>
              </div>

              <div className="max-h-44 overflow-y-auto rounded border border-[#2A2A32] bg-[#0B0B0D]">
                {CATEGORY_ORDER.map((cat) => {
                  const list = providers.filter(
                    (p) =>
                      cat.match(p) &&
                      (!hideAdded || !addedIds.has(p.id)) &&
                      (!q || p.name.toLowerCase().includes(q) || p.id.toLowerCase().includes(q)),
                  );
                  if (list.length === 0) return null;
                  return (
                    <div key={cat.label}>
                      <div className="sticky top-0 border-b border-[#2A2A32] bg-[#1E1E24] px-3 py-1 text-[10px] font-semibold tracking-wider text-[#8C8A87]">
                        {cat.label}
                      </div>
                      {list.map((p) => {
                        const isAdded = addedIds.has(p.id);
                        const active = selectedId === p.id;
                        const monthlySum = (p.models ?? []).reduce(
                          (acc, m) => acc + (m.monthlyTokenLimit ?? 0),
                          0,
                        );
                        const quotaHint =
                          p.quotaLabel ??
                          (monthlySum > 0
                            ? `${(monthlySum / 1_000_000).toFixed(0)}M/mo`
                            : !p.requiresKey
                              ? "no key needed"
                              : "");
                        return (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => setSelectedId(p.id)}
                            className={`flex w-full items-center justify-between px-3 py-1.5 text-left ${
                              active
                                ? "bg-[#dc4c2e]/15 text-[#F3F1EE]"
                                : "text-[#F3F1EE] hover:bg-[#141418]"
                            }`}
                          >
                            <span className="flex items-center gap-2">
                              <span className="font-medium">{p.name}</span>
                              {isAdded && (
                                <span className="rounded bg-[#2E9E6B]/15 px-1.5 py-0.5 text-[9px] text-[#2E9E6B]">
                                  Added
                                </span>
                              )}
                            </span>
                            {quotaHint && <span className="text-[10px] text-[#8C8A87]">{quotaHint}</span>}
                          </button>
                        );
                      })}
                    </div>
                  );
                })}
              </div>

              <div className="flex items-center justify-between">
                <span className="text-[#8C8A87]">
                  Selected: <strong className="font-mono text-[#F3F1EE]">{selectedId}</strong>
                </span>
                <label className="flex items-center gap-1.5 text-[#8C8A87]">
                  <input
                    type="checkbox"
                    checked={bulkMode}
                    onChange={(e) => setBulkMode(e.target.checked)}
                    className="accent-[#dc4c2e]"
                  />
                  Paste several
                </label>
              </div>

              {bulkMode ? (
                <textarea
                  rows={4}
                  placeholder="Paste one API key per line..."
                  value={bulkText}
                  onChange={(e) => setBulkText(e.target.value)}
                  className="w-full rounded border border-[#2A2A32] bg-[#0B0B0D] p-2.5 font-mono text-xs text-[#F3F1EE]"
                />
              ) : (
                <input
                  type="password"
                  placeholder="Paste API key..."
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  className="w-full rounded border border-[#2A2A32] bg-[#0B0B0D] px-3 py-2 font-mono text-xs text-[#F3F1EE]"
                />
              )}

              <div className="flex items-center gap-2">
                <input
                  placeholder="Optional label (e.g. personal)"
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  className="flex-1 rounded border border-[#2A2A32] bg-[#0B0B0D] px-3 py-2 text-xs text-[#F3F1EE]"
                />
                <button
                  type="submit"
                  className="rounded bg-[#dc4c2e] px-4 py-2 font-medium text-[#F3F1EE] hover:bg-[#e8532e]"
                >
                  Add key
                </button>
              </div>
            </form>
          )}

          {tab === "import" && (
            <div className="space-y-3">
              <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-[#2A2A32] bg-[#0B0B0D] p-4 text-[#8C8A87] hover:border-[#dc4c2e]">
                <Upload className="h-4 w-4" />
                <span>Choose `.env`, `.json`, `.jsonc`, `.csv`, `.md`, or `.txt`</span>
                <input
                  type="file"
                  accept=".env,.json,.jsonc,.csv,.md,.txt"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    setImportFilename(file.name);
                    void file.text().then(setImportContent);
                  }}
                />
              </label>
              <textarea
                rows={5}
                placeholder="GROQ_API_KEY=gsk_...\nOPENROUTER_API_KEY=sk-or-..."
                value={importContent}
                onChange={(e) => setImportContent(e.target.value)}
                className="w-full rounded border border-[#2A2A32] bg-[#0B0B0D] p-2.5 font-mono text-xs text-[#F3F1EE]"
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => void runImportPreview()}
                  className="rounded border border-[#2A2A32] bg-[#1E1E24] px-3 py-1.5 text-[#F3F1EE] hover:border-[#dc4c2e]"
                >
                  Preview
                </button>
                {preview.length > 0 && (
                  <button
                    type="button"
                    onClick={() => void commitImport()}
                    className="rounded bg-[#dc4c2e] px-3 py-1.5 font-medium text-[#F3F1EE] hover:bg-[#e8532e]"
                  >
                    Commit {preview.length} key(s)
                  </button>
                )}
              </div>
              {preview.length > 0 && (
                <div className="max-h-40 overflow-y-auto rounded border border-[#2A2A32] bg-[#0B0B0D] p-2 font-mono text-[11px]">
                  {preview.map((item, i) => (
                    <div key={i} className="flex justify-between py-0.5 text-[#F3F1EE]">
                      <span>{item.providerId} ({item.label})</span>
                      <span className="text-[#8C8A87]">{item.maskedKey}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === "custom" && (
            <form onSubmit={(e) => void submitCustomEndpoint(e)} className="space-y-3">
              <div className="grid gap-2 sm:grid-cols-2">
                <input
                  required
                  placeholder="Display name (e.g. Local Ollama)"
                  value={customName}
                  onChange={(e) => setCustomName(e.target.value)}
                  className="rounded border border-[#2A2A32] bg-[#0B0B0D] px-3 py-2 text-[#F3F1EE]"
                />
                <input
                  placeholder="ID slug (optional)"
                  value={customId}
                  onChange={(e) => setCustomId(e.target.value)}
                  className="rounded border border-[#2A2A32] bg-[#0B0B0D] px-3 py-2 font-mono text-[#F3F1EE]"
                />
              </div>
              <div className="flex gap-2">
                <input
                  required
                  value={customUrl}
                  onChange={(e) => setCustomUrl(e.target.value)}
                  placeholder="http://127.0.0.1:11434/v1"
                  className="flex-1 rounded border border-[#2A2A32] bg-[#0B0B0D] px-3 py-2 font-mono text-[#F3F1EE]"
                />
                <button
                  type="button"
                  onClick={() => void fetchCustomModels()}
                  className="inline-flex items-center gap-1 rounded border border-[#2A2A32] bg-[#1E1E24] px-3 py-2 text-[#F3F1EE] hover:border-[#dc4c2e]"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${fetchingModels ? "animate-spin" : ""}`} /> Fetch models
                </button>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <select
                  value={customType}
                  onChange={(e) => setCustomType(e.target.value)}
                  className="rounded border border-[#2A2A32] bg-[#0B0B0D] px-3 py-2 text-[#F3F1EE]"
                >
                  <option value="chat">chat</option>
                  <option value="embedding">embedding</option>
                  <option value="image">image</option>
                  <option value="audio">audio</option>
                </select>
                <input
                  type="password"
                  placeholder="Optional API key"
                  value={customApiKey}
                  onChange={(e) => setCustomApiKey(e.target.value)}
                  className="rounded border border-[#2A2A32] bg-[#0B0B0D] px-3 py-2 font-mono text-[#F3F1EE]"
                />
              </div>
              <div className="flex gap-4 text-[#8C8A87]">
                <label className="flex items-center gap-1.5">
                  <input type="checkbox" checked={capTools} onChange={(e) => setCapTools(e.target.checked)} className="accent-[#dc4c2e]" />
                  Tools
                </label>
                <label className="flex items-center gap-1.5">
                  <input type="checkbox" checked={capVision} onChange={(e) => setCapVision(e.target.checked)} className="accent-[#dc4c2e]" />
                  Vision
                </label>
              </div>
              {fetchedModels.length > 0 && (
                <div className="rounded border border-[#2A2A32] bg-[#0B0B0D] p-2 font-mono text-[10px] text-[#2E9E6B]">
                  Found {fetchedModels.length} model(s): {fetchedModels.slice(0, 8).join(", ")}
                </div>
              )}
              <button
                type="submit"
                className="rounded bg-[#dc4c2e] px-4 py-2 font-medium text-[#F3F1EE] hover:bg-[#e8532e]"
              >
                Save custom endpoint
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
