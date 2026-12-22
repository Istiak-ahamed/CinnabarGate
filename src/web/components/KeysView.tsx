import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Copy, KeyRound, Plus, Shield, Trash2 } from "lucide-react";
import type { ProxyConfig, PublicClientKey, PublicProviderKey } from "../../core/keys";

export function KeysView() {
  const [providerKeys, setProviderKeys] = useState<PublicProviderKey[]>([]);
  const [clientKeys, setClientKeys] = useState<PublicClientKey[]>([]);
  const [proxy, setProxy] = useState<ProxyConfig>({ enabled: false, url: "", providerToggles: {} });
  const [newToken, setNewToken] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const [pkForm, setPkForm] = useState({ providerId: "openrouter", label: "primary", apiKey: "" });
  const [ckName, setCkName] = useState("");
  const [toggleProviderId, setToggleProviderId] = useState("openrouter");

  const loadAll = useCallback(async () => {
    const [pkRes, ckRes, pxRes] = await Promise.all([
      fetch("/api/keys/providers"),
      fetch("/api/keys/clients"),
      fetch("/api/keys/proxy"),
    ]);
    if (pkRes.ok) setProviderKeys(((await pkRes.json()) as { keys: PublicProviderKey[] }).keys);
    if (ckRes.ok) setClientKeys(((await ckRes.json()) as { keys: PublicClientKey[] }).keys);
    if (pxRes.ok) setProxy((await pxRes.json()) as ProxyConfig);
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function addProviderKey(e: FormEvent) {
    e.preventDefault();
    setStatusMsg(null);
    const res = await fetch("/api/keys/providers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(pkForm),
    });
    if (!res.ok) {
      setStatusMsg(`Failed to add provider key (HTTP ${res.status})`);
      return;
    }
    setPkForm((s) => ({ ...s, apiKey: "" }));
    await loadAll();
  }

  async function removeProviderKey(id: string) {
    await fetch(`/api/keys/providers/${encodeURIComponent(id)}`, { method: "DELETE" });
    await loadAll();
  }

  async function createClientKey(e: FormEvent) {
    e.preventDefault();
    setStatusMsg(null);
    const res = await fetch("/api/keys/clients", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: ckName }),
    });
    if (!res.ok) {
      setStatusMsg(`Failed to create client key (HTTP ${res.status})`);
      return;
    }
    const data = (await res.json()) as { token: string };
    setNewToken(data.token);
    setCkName("");
    await loadAll();
  }

  async function revokeClientKey(id: string) {
    await fetch(`/api/keys/clients/${encodeURIComponent(id)}`, { method: "DELETE" });
    await loadAll();
  }

  async function saveProxy(e: FormEvent) {
    e.preventDefault();
    setStatusMsg(null);
    const res = await fetch("/api/keys/proxy", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: proxy.enabled, url: proxy.url }),
    });
    if (!res.ok) {
      const err = (await res.json()) as { error?: { message: string } };
      setStatusMsg(err.error?.message ?? `HTTP ${res.status}`);
      return;
    }
    setStatusMsg("Outbound proxy settings saved.");
    await loadAll();
  }

  async function toggleProviderProxy(providerId: string, enabled: boolean) {
    await fetch(`/api/keys/proxy/providers/${encodeURIComponent(providerId)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled }),
    });
    await loadAll();
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      {statusMsg && (
        <div className="rounded-md border border-[#2A2A32] bg-[#1E1E24] px-4 py-2.5 text-xs text-[#F3F1EE]">
          {statusMsg}
        </div>
      )}

      {/* Provider Keys Vault */}
      <section className="rounded-lg border border-[#2A2A32] bg-[#141418] p-5">
        <div className="flex items-center gap-2">
          <KeyRound className="h-4 w-4 text-[#E34234]" />
          <h2 className="text-sm font-semibold">Provider API Keys (AES-256-GCM Encrypted)</h2>
        </div>

        <form onSubmit={(e) => void addProviderKey(e)} className="mt-4 grid gap-2 sm:grid-cols-4">
          <input
            required
            placeholder="providerId (e.g. groq)"
            value={pkForm.providerId}
            onChange={(e) => setPkForm((s) => ({ ...s, providerId: e.target.value }))}
            className="rounded border border-[#2A2A32] bg-[#0B0B0D] px-3 py-2 text-xs text-[#F3F1EE] focus:border-[#E34234] focus:outline-none"
          />
          <input
            required
            placeholder="Label"
            value={pkForm.label}
            onChange={(e) => setPkForm((s) => ({ ...s, label: e.target.value }))}
            className="rounded border border-[#2A2A32] bg-[#0B0B0D] px-3 py-2 text-xs text-[#F3F1EE] focus:border-[#E34234] focus:outline-none"
          />
          <input
            required
            type="password"
            placeholder="API Key"
            value={pkForm.apiKey}
            onChange={(e) => setPkForm((s) => ({ ...s, apiKey: e.target.value }))}
            className="rounded border border-[#2A2A32] bg-[#0B0B0D] px-3 py-2 text-xs text-[#F3F1EE] focus:border-[#E34234] focus:outline-none"
          />
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-1.5 rounded bg-[#E34234] px-3 py-2 text-xs font-medium text-[#F3F1EE] hover:bg-[#C83428]"
          >
            <Plus className="h-3.5 w-3.5" /> Add Key
          </button>
        </form>

        <div className="mt-4 space-y-2">
          {providerKeys.length === 0 ? (
            <div className="text-xs text-[#8C8A87]">No upstream provider keys stored yet.</div>
          ) : (
            providerKeys.map((k) => (
              <div
                key={k.id}
                className="flex items-center justify-between rounded border border-[#2A2A32] bg-[#1E1E24] px-3 py-2 text-xs"
              >
                <div className="flex items-center gap-3">
                  <span className="font-semibold text-[#F3F1EE]">{k.providerId}</span>
                  <span className="text-[#8C8A87]">{k.label}</span>
                  <span className="font-mono text-[#8C8A87]">{k.maskedKey}</span>
                </div>
                <button
                  type="button"
                  onClick={() => void removeProviderKey(k.id)}
                  className="text-[#8C8A87] hover:text-[#E34234]"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      </section>

      {/* Virtual Client Keys */}
      <section className="rounded-lg border border-[#2A2A32] bg-[#141418] p-5">
        <div className="flex items-center gap-2">
          <Shield className="h-4 w-4 text-[#E34234]" />
          <h2 className="text-sm font-semibold">Per-Client Virtual API Keys (cg-…)</h2>
        </div>

        <form onSubmit={(e) => void createClientKey(e)} className="mt-4 flex gap-2">
          <input
            required
            placeholder="Client name (e.g. OpenCode, Cline, Personal Script)"
            value={ckName}
            onChange={(e) => setCkName(e.target.value)}
            className="flex-1 rounded border border-[#2A2A32] bg-[#0B0B0D] px-3 py-2 text-xs text-[#F3F1EE] focus:border-[#E34234] focus:outline-none"
          />
          <button
            type="submit"
            className="rounded bg-[#E34234] px-3 py-2 text-xs font-medium text-[#F3F1EE] hover:bg-[#C83428]"
          >
            Mint Key
          </button>
        </form>

        {newToken && (
          <div className="mt-3 flex items-center justify-between rounded border border-[#D99A2B]/50 bg-[#D99A2B]/10 px-3 py-2 text-xs">
            <span className="truncate font-mono text-[#F3F1EE]">Copy once: {newToken}</span>
            <button
              type="button"
              onClick={() => void navigator.clipboard.writeText(newToken)}
              className="ml-2 inline-flex items-center gap-1 text-[#D99A2B] hover:underline"
            >
              <Copy className="h-3.5 w-3.5" /> Copy
            </button>
          </div>
        )}

        <div className="mt-4 space-y-2">
          {clientKeys.length === 0 ? (
            <div className="text-xs text-[#8C8A87]">No client keys minted yet.</div>
          ) : (
            clientKeys.map((k) => (
              <div
                key={k.id}
                className="flex items-center justify-between rounded border border-[#2A2A32] bg-[#1E1E24] px-3 py-2 text-xs"
              >
                <div className="flex items-center gap-3">
                  <span className="font-semibold text-[#F3F1EE]">{k.name}</span>
                  <span className="font-mono text-[#8C8A87]">{k.prefix}</span>
                  <span className={k.revoked ? "text-[#E34234]" : "text-[#2E9E6B]"}>
                    {k.revoked ? "Revoked" : "Active"}
                  </span>
                </div>
                {!k.revoked && (
                  <button
                    type="button"
                    onClick={() => void revokeClientKey(k.id)}
                    className="text-xs text-[#8C8A87] hover:text-[#E34234]"
                  >
                    Revoke
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      </section>

      {/* Outbound Proxy */}
      <section className="rounded-lg border border-[#2A2A32] bg-[#141418] p-5">
        <h2 className="text-sm font-semibold">Outbound Proxy (HTTP / HTTPS / SOCKS5)</h2>
        <form onSubmit={(e) => void saveProxy(e)} className="mt-4 flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-xs text-[#F3F1EE]">
            <input
              type="checkbox"
              checked={proxy.enabled}
              onChange={(e) => setProxy((p) => ({ ...p, enabled: e.target.checked }))}
              className="accent-[#E34234]"
            />
            Enable Outbound Proxy
          </label>
          <input
            placeholder="socks5://127.0.0.1:1080 or http://127.0.0.1:8080"
            value={proxy.url}
            onChange={(e) => setProxy((p) => ({ ...p, url: e.target.value }))}
            className="min-w-[260px] flex-1 rounded border border-[#2A2A32] bg-[#0B0B0D] px-3 py-2 font-mono text-xs text-[#F3F1EE] focus:border-[#E34234] focus:outline-none"
          />
          <button
            type="submit"
            className="rounded bg-[#E34234] px-3 py-2 text-xs font-medium text-[#F3F1EE] hover:bg-[#C83428]"
          >
            Save Proxy
          </button>
        </form>

        <div className="mt-4 flex flex-wrap items-center gap-2 text-xs">
          <input
            placeholder="providerId"
            value={toggleProviderId}
            onChange={(e) => setToggleProviderId(e.target.value)}
            className="w-36 rounded border border-[#2A2A32] bg-[#0B0B0D] px-2.5 py-1.5 text-xs text-[#F3F1EE]"
          />
          <button
            type="button"
            onClick={() => void toggleProviderProxy(toggleProviderId, true)}
            className="rounded border border-[#2A2A32] bg-[#1E1E24] px-2.5 py-1.5 text-[#2E9E6B]"
          >
            Force ON
          </button>
          <button
            type="button"
            onClick={() => void toggleProviderProxy(toggleProviderId, false)}
            className="rounded border border-[#2A2A32] bg-[#1E1E24] px-2.5 py-1.5 text-[#8C8A87]"
          >
            Force OFF
          </button>
        </div>

        {Object.keys(proxy.providerToggles).length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2">
            {Object.entries(proxy.providerToggles).map(([pid, enabled]) => (
              <span
                key={pid}
                className="rounded border border-[#2A2A32] bg-[#1E1E24] px-2 py-1 text-[11px]"
              >
                {pid}:{" "}
                <span className={enabled ? "text-[#2E9E6B]" : "text-[#8C8A87]"}>
                  {enabled ? "ON" : "OFF"}
                </span>
              </span>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
