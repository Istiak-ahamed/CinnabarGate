import { useCallback, useEffect, useState, type FormEvent } from "react";
import { CheckCircle2, Plus, RefreshCw, Trash2, AlertTriangle, XCircle } from "lucide-react";
import type {
  MonthlyTokenBudget,
  ProviderGroup,
  ProviderPreset,
  ValidationResult,
} from "../../core/providers";

const GROUP_TABS: { id: "all" | ProviderGroup; label: string }[] = [
  { id: "all", label: "All" },
  { id: "keyless", label: "Keyless" },
  { id: "free", label: "Free-Tier" },
  { id: "paid", label: "Paid" },
  { id: "custom", label: "Custom" },
];

export function ProvidersView() {
  const [providers, setProviders] = useState<ProviderPreset[]>([]);
  const [budget, setBudget] = useState<MonthlyTokenBudget | null>(null);
  const [groupFilter, setGroupFilter] = useState<"all" | ProviderGroup>("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [validatingId, setValidatingId] = useState<string | null>(null);
  const [results, setResults] = useState<Record<string, ValidationResult>>({});
  const [keyInputs, setKeyInputs] = useState<Record<string, string>>({});
  const [showAddForm, setShowAddForm] = useState(false);
  const [formState, setFormState] = useState({
    id: "",
    name: "",
    protocol: "openai" as "openai" | "anthropic",
    baseUrl: "",
    requiresKey: true,
  });
  const [formError, setFormError] = useState<string | null>(null);

  const loadProviders = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/providers");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as {
        providers: ProviderPreset[];
        monthlyTokenBudget?: MonthlyTokenBudget;
      };
      setProviders(data.providers);
      if (data.monthlyTokenBudget) setBudget(data.monthlyTokenBudget);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load providers");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadProviders();
  }, [loadProviders]);

  async function handleValidate(id: string) {
    setValidatingId(id);
    try {
      const apiKey = keyInputs[id]?.trim();
      const res = await fetch(`/api/providers/${encodeURIComponent(id)}/validate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(apiKey ? { apiKey } : {}),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const result = (await res.json()) as ValidationResult;
      setResults((prev) => ({ ...prev, [id]: result }));
    } catch (err) {
      setResults((prev) => ({
        ...prev,
        [id]: {
          providerId: id,
          ok: false,
          status: "error",
          statusCode: null,
          latencyMs: 0,
          modelCount: 0,
          models: [],
          checkedUrl: "",
          checkedAt: new Date().toISOString(),
          error: err instanceof Error ? err.message : "Validation failed",
        },
      }));
    } finally {
      setValidatingId(null);
    }
  }

  async function handleAddCustom(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    try {
      const res = await fetch("/api/providers/custom", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(formState),
      });
      const data = (await res.json()) as { error?: { message: string } };
      if (!res.ok) {
        setFormError(data.error?.message ?? `HTTP ${res.status}`);
        return;
      }
      setFormState({ id: "", name: "", protocol: "openai", baseUrl: "", requiresKey: true });
      setShowAddForm(false);
      await loadProviders();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Failed to save custom provider");
    }
  }

  async function handleRemoveCustom(id: string) {
    await fetch(`/api/providers/custom/${encodeURIComponent(id)}`, { method: "DELETE" });
    await loadProviders();
  }

  const filtered =
    groupFilter === "all" ? providers : providers.filter((p) => p.group === groupFilter);

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      {budget && (
        <section className="rounded-lg border border-[#2A2A32] bg-[#141418] p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-[11px] uppercase tracking-wider text-[#8C8A87]">
                Monthly Token Budget (Enabled / Connected Providers Only)
              </div>
              <div className="mt-1 text-2xl font-semibold text-[#F3F1EE]">
                {budget.totalMonthlyTokens > 0
                  ? `${(budget.totalMonthlyTokens / 1_000_000).toFixed(1)}M tokens / mo`
                  : "0 published tokens / mo"}
              </div>
              <div className="mt-1 text-xs text-[#8C8A87]">
                {budget.enabledProviderCount} connected provider(s) · {budget.publishedQuotaModels}{" "}
                model(s) with published monthly limits · Unconfigured providers excluded
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {budget.byProvider.map((bp) => (
                <span
                  key={bp.providerId}
                  className="rounded border border-[#2A2A32] bg-[#1E1E24] px-2 py-1 text-[11px] text-[#F3F1EE]"
                >
                  {bp.name}:{" "}
                  <span className="text-[#2E9E6B]">
                    {bp.monthlyTokens > 0
                      ? `${(bp.monthlyTokens / 1_000_000).toFixed(1)}M`
                      : bp.reason === "keyless"
                        ? "keyless"
                        : "rate-limited"}
                  </span>
                </span>
              ))}
            </div>
          </div>
        </section>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {GROUP_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setGroupFilter(tab.id)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                groupFilter === tab.id
                  ? "bg-[#E34234] text-[#F3F1EE]"
                  : "border border-[#2A2A32] bg-[#141418] text-[#8C8A87] hover:bg-[#1E1E24] hover:text-[#F3F1EE]"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => setShowAddForm((prev) => !prev)}
          className="inline-flex items-center gap-1.5 rounded-md bg-[#E34234] px-3 py-1.5 text-xs font-medium text-[#F3F1EE] transition-colors hover:bg-[#C83428]"
        >
          <Plus className="h-3.5 w-3.5" />
          Add Custom URL
        </button>
      </div>

      {showAddForm && (
        <form
          onSubmit={(e) => void handleAddCustom(e)}
          className="grid gap-3 rounded-lg border border-[#2A2A32] bg-[#141418] p-4 sm:grid-cols-2"
        >
          <input
            required
            placeholder="id (e.g. my-vllm)"
            value={formState.id}
            onChange={(e) => setFormState((s) => ({ ...s, id: e.target.value }))}
            className="rounded border border-[#2A2A32] bg-[#0B0B0D] px-3 py-2 text-sm text-[#F3F1EE] placeholder:text-[#8C8A87] focus:border-[#E34234] focus:outline-none"
          />
          <input
            required
            placeholder="Display name"
            value={formState.name}
            onChange={(e) => setFormState((s) => ({ ...s, name: e.target.value }))}
            className="rounded border border-[#2A2A32] bg-[#0B0B0D] px-3 py-2 text-sm text-[#F3F1EE] placeholder:text-[#8C8A87] focus:border-[#E34234] focus:outline-none"
          />
          <input
            required
            type="url"
            placeholder="https://example.com/v1"
            value={formState.baseUrl}
            onChange={(e) => setFormState((s) => ({ ...s, baseUrl: e.target.value }))}
            className="rounded border border-[#2A2A32] bg-[#0B0B0D] px-3 py-2 text-sm text-[#F3F1EE] placeholder:text-[#8C8A87] focus:border-[#E34234] focus:outline-none sm:col-span-2"
          />
          <select
            value={formState.protocol}
            onChange={(e) =>
              setFormState((s) => ({ ...s, protocol: e.target.value as "openai" | "anthropic" }))
            }
            className="rounded border border-[#2A2A32] bg-[#0B0B0D] px-3 py-2 text-sm text-[#F3F1EE] focus:border-[#E34234] focus:outline-none"
          >
            <option value="openai">OpenAI Compatible</option>
            <option value="anthropic">Anthropic Compatible</option>
          </select>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="rounded border border-[#2A2A32] px-3 py-2 text-xs text-[#8C8A87] hover:text-[#F3F1EE]"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded bg-[#E34234] px-3 py-2 text-xs font-medium text-[#F3F1EE] hover:bg-[#C83428]"
            >
              Save Provider
            </button>
          </div>
          {formError && <p className="text-xs text-[#E34234] sm:col-span-2">{formError}</p>}
        </form>
      )}

      {error && (
        <div className="rounded-lg border border-[#E34234]/40 bg-[rgba(227,66,52,0.12)] p-4 text-sm text-[#F3F1EE]">
          {error}
        </div>
      )}

      {loading ? (
        <div className="rounded-lg border border-[#2A2A32] bg-[#141418] p-6 text-sm text-[#8C8A87]">
          Loading providers...
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((p) => {
            const res = results[p.id];
            return (
              <div
                key={p.id}
                className="rounded-lg border border-[#2A2A32] bg-[#141418] p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-[#F3F1EE]">{p.name}</span>
                      <span className="rounded bg-[#1E1E24] px-2 py-0.5 text-[10px] uppercase tracking-wide text-[#8C8A87]">
                        {p.group}
                      </span>
                      <span className="rounded bg-[#1E1E24] px-2 py-0.5 text-[10px] uppercase tracking-wide text-[#8C8A87]">
                        {p.protocol}
                      </span>
                      <span
                        className={`rounded px-2 py-0.5 text-[10px] font-medium ${
                          p.verification === "verified_open"
                            ? "bg-[#2E9E6B]/15 text-[#2E9E6B]"
                            : p.verification === "verified_auth_gated"
                              ? "bg-[#D99A2B]/15 text-[#D99A2B]"
                              : "bg-[#1E1E24] text-[#8C8A87]"
                        }`}
                      >
                        {p.verification.replace("_", " ")}
                        {p.lastHttpCode ? ` (${p.lastHttpCode})` : ""}
                      </span>
                    </div>
                    <div className="mt-1 truncate font-mono text-xs text-[#8C8A87]">{p.baseUrl}</div>
                    {p.notes && <div className="mt-1 text-xs text-[#8C8A87]">{p.notes}</div>}
                    {p.models && p.models.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {p.models.map((m) => (
                          <span
                            key={m.id}
                            title={m.quotaSource}
                            className="rounded border border-[#2A2A32] bg-[#0B0B0D] px-2 py-0.5 font-mono text-[10px] text-[#8C8A87]"
                          >
                            {m.id}
                            {m.monthlyTokenLimit
                              ? ` · ${(m.monthlyTokenLimit / 1_000_000).toFixed(0)}M/mo`
                              : m.rpd
                                ? ` · ${m.rpd} rpd`
                                : ""}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    {p.requiresKey && (
                      <input
                        type="password"
                        placeholder="Optional key to test"
                        value={keyInputs[p.id] ?? ""}
                        onChange={(e) =>
                          setKeyInputs((prev) => ({ ...prev, [p.id]: e.target.value }))
                        }
                        className="w-40 rounded border border-[#2A2A32] bg-[#0B0B0D] px-2.5 py-1.5 text-xs text-[#F3F1EE] placeholder:text-[#8C8A87] focus:border-[#E34234] focus:outline-none"
                      />
                    )}
                    <button
                      type="button"
                      disabled={validatingId === p.id}
                      onClick={() => void handleValidate(p.id)}
                      className="inline-flex items-center gap-1.5 rounded border border-[#2A2A32] bg-[#1E1E24] px-3 py-1.5 text-xs text-[#F3F1EE] hover:border-[#E34234] disabled:opacity-50"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${validatingId === p.id ? "animate-spin" : ""}`}
                      />
                      Validate
                    </button>
                    {p.isCustom && (
                      <button
                        type="button"
                        onClick={() => void handleRemoveCustom(p.id)}
                        className="rounded border border-[#2A2A32] p-1.5 text-[#8C8A87] hover:border-[#E34234] hover:text-[#E34234]"
                        title="Remove custom provider"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {res && (
                  <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[#2A2A32] pt-2.5 text-xs">
                    {res.ok ? (
                      <CheckCircle2 className="h-4 w-4 text-[#2E9E6B]" />
                    ) : res.status === "auth_required" ? (
                      <AlertTriangle className="h-4 w-4 text-[#D99A2B]" />
                    ) : (
                      <XCircle className="h-4 w-4 text-[#E34234]" />
                    )}
                    <span className="font-medium text-[#F3F1EE]">{res.status}</span>
                    {res.statusCode !== null && (
                      <span className="text-[#8C8A87]">HTTP {res.statusCode}</span>
                    )}
                    <span className="text-[#8C8A87]">{res.latencyMs}ms</span>
                    {res.modelCount > 0 && (
                      <span className="text-[#2E9E6B]">{res.modelCount} models discovered</span>
                    )}
                    {res.error && <span className="text-[#E34234]">{res.error}</span>}
                  </div>
                )}
              </div>
            );
          })}

          {filtered.length === 0 && (
            <div className="rounded-lg border border-[#2A2A32] bg-[#141418] p-6 text-center text-sm text-[#8C8A87]">
              No providers in this group yet.
            </div>
          )}
        </div>
      )}
    </div>
  );
}
