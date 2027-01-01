import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Copy, Download, KeyRound, Plus, Shield, Trash2, Upload } from "lucide-react";
import type { ProxyConfig, PublicClientKey, PublicProviderKey } from "../../core/keys";
import type { ProviderPreset } from "../../core/providers";

interface KeysViewProps {
  onOpenAddKey?: () => void;
  onToast?: (msg: string, tone?: "ok" | "warn" | "error") => void;
}

export function KeysView({ onOpenAddKey, onToast }: KeysViewProps) {
  const [providerKeys, setProviderKeys] = useState<PublicProviderKey[]>([]);
  const [providers, setProviders] = useState<ProviderPreset[]>([]);
  const [clientKeys, setClientKeys] = useState<PublicClientKey[]>([]);
  const [proxy, setProxy] = useState<ProxyConfig>({ enabled: false, url: "", providerToggles: {} });
  const [newToken, setNewToken] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [ckName, setCkName] = useState("");

  // Vault export/import
  const [encryptVault, setEncryptVault] = useState(true);
  const [passphrase, setPassphrase] = useState("");
  const [importPayload, setImportPayload] = useState("");

  const loadAll = useCallback(async () => {
    const [pkRes, prRes, ckRes, pxRes] = await Promise.all([
      fetch("/api/keys/providers"),
      fetch("/api/providers"),
      fetch("/api/keys/clients"),
      fetch("/api/keys/proxy"),
    ]);
    if (pkRes.ok) setProviderKeys(((await pkRes.json()) as { keys: PublicProviderKey[] }).keys);
    if (prRes.ok) setProviders(((await prRes.json()) as { providers: ProviderPreset[] }).providers);
    if (ckRes.ok) setClientKeys(((await ckRes.json()) as { keys: PublicClientKey[] }).keys);
    if (pxRes.ok) setProxy((await pxRes.json()) as ProxyConfig);
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function removeProviderKey(id: string) {
    await fetch(`/api/keys/providers/${encodeURIComponent(id)}`, { method: "DELETE" });
    onToast?.("Provider key removed", "ok");
    await loadAll();
  }

  async function createClientKey(e: FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/keys/clients", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: ckName }),
    });
    if (res.ok) {
      const data = (await res.json()) as { token: string };
      setNewToken(data.token);
      setCkName("");
      onToast?.("Minted new cg-… virtual client key", "ok");
      await loadAll();
    }
  }

  async function revokeClientKey(id: string) {
    await fetch(`/api/keys/clients/${encodeURIComponent(id)}`, { method: "DELETE" });
    onToast?.("Virtual client key revoked", "warn");
    await loadAll();
  }

  async function exportVault() {
    setStatusMsg(null);
    const res = await fetch("/api/keys/vault/export", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ encrypt: encryptVault, passphrase }),
    });
    const data = (await res.json()) as { error?: { message: string }; data?: string; encrypted?: boolean; counts?: { unreadableProviderKeys: number } };
    if (!res.ok) {
      setStatusMsg(data.error?.message ?? "Export failed");
      return;
    }
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = data.encrypted ? "cinnabargate-vault.encrypted.json" : "cinnabargate-vault.plain.json";
    a.click();
    URL.revokeObjectURL(url);
    const unreadable = data.counts?.unreadableProviderKeys ?? 0;
    if (unreadable > 0) {
      setStatusMsg(`${unreadable} provider key(s) could not be decrypted and are not in this backup.`);
    }
    onToast?.("Vault backup exported", unreadable > 0 ? "warn" : "ok");
  }

  async function importVault() {
    setStatusMsg(null);
    const res = await fetch("/api/keys/vault/import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ payload: importPayload, passphrase }),
    });
    const data = (await res.json()) as { ok?: boolean; error?: { message: string }; counts?: { providerKeys: number; clientKeys: number; skippedProviderKeys: number; skippedClientKeys: number } };
    if (!res.ok) {
      setStatusMsg(data.error?.message ?? "Import failed");
      return;
    }
    const skipped = (data.counts?.skippedProviderKeys ?? 0) + (data.counts?.skippedClientKeys ?? 0);
    setStatusMsg(
      `Restored ${data.counts?.providerKeys ?? 0} provider keys and ${data.counts?.clientKeys ?? 0} client keys.` +
        (skipped > 0 ? ` Skipped ${skipped} already stored or without key material.` : ""),
    );
    setImportPayload("");
    onToast?.("Vault backup imported", "ok");
    await loadAll();
  }

  async function saveProxy(e: FormEvent) {
    e.preventDefault();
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
    onToast?.("Outbound proxy settings saved", "ok");
    await loadAll();
  }

  async function testProxy() {
    const res = await fetch("/api/keys/proxy/test", { method: "POST" });
    const data = (await res.json()) as { ok: boolean; error?: string; note?: string };
    setStatusMsg(data.ok ? (data.note ?? "Proxy URL valid") : (data.error ?? "Invalid proxy"));
  }

  async function toggleProviderProxy(providerId: string, enabled: boolean) {
    await fetch(`/api/keys/proxy/providers/${encodeURIComponent(providerId)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled }),
    });
    await loadAll();
  }

  async function bulkToggleProxy(enabled: boolean) {
    await fetch("/api/keys/proxy/providers-bulk", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ providerIds: providers.map((p) => p.id), enabled }),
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
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-[#dc4c2e]" />
            <h2 className="text-sm font-semibold">Provider API Keys (AES-256-GCM Encrypted)</h2>
          </div>
          {onOpenAddKey && (
            <button
              type="button"
              onClick={onOpenAddKey}
              className="inline-flex items-center gap-1.5 rounded bg-[#dc4c2e] px-3 py-1.5 text-xs font-medium text-[#F3F1EE] hover:bg-[#e8532e]"
            >
              <Plus className="h-3.5 w-3.5" /> Add Key (3-Tab Modal)
            </button>
          )}
        </div>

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
                  className="text-[#8C8A87] hover:text-[#e8532e]"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      </section>

      {/* Vault Export / Import */}
      <section className="rounded-lg border border-[#2A2A32] bg-[#141418] p-5 text-xs">
        <h2 className="text-sm font-semibold">Vault Export / Import</h2>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-[#F3F1EE]">
            <input
              type="checkbox"
              checked={encryptVault}
              onChange={(e) => setEncryptVault(e.target.checked)}
              className="accent-[#dc4c2e]"
            />
            AES-256-GCM Password Encryption (Recommended)
          </label>
          <input
            type="password"
            placeholder="Passphrase (12+ chars)"
            value={passphrase}
            onChange={(e) => setPassphrase(e.target.value)}
            className="rounded border border-[#2A2A32] bg-[#0B0B0D] px-3 py-1.5 text-[#F3F1EE]"
          />
          <button
            type="button"
            onClick={() => void exportVault()}
            className="inline-flex items-center gap-1.5 rounded bg-[#dc4c2e] px-3 py-1.5 font-medium text-[#F3F1EE] hover:bg-[#e8532e]"
          >
            <Download className="h-3.5 w-3.5" /> Export Vault
          </button>
        </div>
        {!encryptVault && (
          <div className="mt-2 rounded border border-[#D99A2B]/50 bg-[#D99A2B]/10 px-3 py-1.5 text-[#D99A2B]">
            Warning: Unencrypted export contains masked keys only and cannot be used to restore them.
          </div>
        )}
        <div className="mt-3 flex gap-2">
          <input
            placeholder="Paste exported JSON / encrypted payload to import..."
            value={importPayload}
            onChange={(e) => setImportPayload(e.target.value)}
            className="flex-1 rounded border border-[#2A2A32] bg-[#0B0B0D] px-3 py-1.5 font-mono text-[#F3F1EE]"
          />
          <button
            type="button"
            onClick={() => void importVault()}
            className="inline-flex items-center gap-1.5 rounded border border-[#2A2A32] bg-[#1E1E24] px-3 py-1.5 text-[#F3F1EE] hover:border-[#dc4c2e]"
          >
            <Upload className="h-3.5 w-3.5" /> Import Vault
          </button>
        </div>
      </section>

      {/* Virtual Client Keys */}
      <section className="rounded-lg border border-[#2A2A32] bg-[#141418] p-5">
        <div className="flex items-center gap-2">
          <Shield className="h-4 w-4 text-[#dc4c2e]" />
          <h2 className="text-sm font-semibold">Per-Client Virtual API Keys (cg-…)</h2>
        </div>

        <form onSubmit={(e) => void createClientKey(e)} className="mt-4 flex gap-2">
          <input
            required
            placeholder="Client name (e.g. OpenCode, Cline, Personal Script)"
            value={ckName}
            onChange={(e) => setCkName(e.target.value)}
            className="flex-1 rounded border border-[#2A2A32] bg-[#0B0B0D] px-3 py-2 text-xs text-[#F3F1EE]"
          />
          <button
            type="submit"
            className="rounded bg-[#dc4c2e] px-3 py-2 text-xs font-medium text-[#F3F1EE] hover:bg-[#e8532e]"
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
          {clientKeys.map((k) => (
            <div
              key={k.id}
              className="flex items-center justify-between rounded border border-[#2A2A32] bg-[#1E1E24] px-3 py-2 text-xs"
            >
              <div className="flex items-center gap-3">
                <span className="font-semibold text-[#F3F1EE]">{k.name}</span>
                <span className="font-mono text-[#8C8A87]">{k.prefix}</span>
                <span className={k.revoked ? "text-[#e8532e]" : "text-[#2E9E6B]"}>
                  {k.revoked ? "Revoked" : "Active"}
                </span>
              </div>
              {!k.revoked && (
                <button
                  type="button"
                  onClick={() => void revokeClientKey(k.id)}
                  className="text-xs text-[#8C8A87] hover:text-[#e8532e]"
                >
                  Revoke
                </button>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* Outbound Proxy Matrix */}
      <section className="rounded-lg border border-[#2A2A32] bg-[#141418] p-5">
        <h2 className="text-sm font-semibold">Outbound Proxy Matrix (HTTP / HTTPS / SOCKS5)</h2>
        <form onSubmit={(e) => void saveProxy(e)} className="mt-4 flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-xs text-[#F3F1EE]">
            <input
              type="checkbox"
              checked={proxy.enabled}
              onChange={(e) => setProxy((p) => ({ ...p, enabled: e.target.checked }))}
              className="accent-[#dc4c2e]"
            />
            Enabled
          </label>
          <span className="rounded border border-[#2A2A32] bg-[#0B0B0D] px-2 py-1 text-[11px] text-[#8C8A87]">
            Mode: forward
          </span>
          <input
            placeholder="socks5://127.0.0.1:1080 or http://127.0.0.1:8080"
            value={proxy.url}
            onChange={(e) => setProxy((p) => ({ ...p, url: e.target.value }))}
            className="min-w-[240px] flex-1 rounded border border-[#2A2A32] bg-[#0B0B0D] px-3 py-1.5 font-mono text-xs text-[#F3F1EE]"
          />
          <button
            type="button"
            onClick={() => void testProxy()}
            className="rounded border border-[#2A2A32] bg-[#1E1E24] px-3 py-1.5 text-xs text-[#F3F1EE] hover:border-[#dc4c2e]"
          >
            Test
          </button>
          <button
            type="submit"
            className="rounded bg-[#dc4c2e] px-3 py-1.5 text-xs font-medium text-[#F3F1EE] hover:bg-[#e8532e]"
          >
            Save
          </button>
        </form>

        <div className="mt-4 flex items-center justify-between text-xs">
          <span className="text-[#8C8A87]">Per-provider toggle (Route via proxy)</span>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void bulkToggleProxy(true)}
              className="text-[#2E9E6B] hover:underline"
            >
              Enable all
            </button>
            <button
              type="button"
              onClick={() => void bulkToggleProxy(false)}
              className="text-[#8C8A87] hover:underline"
            >
              Disable all
            </button>
          </div>
        </div>

        <div className="mt-2 grid max-h-56 gap-1.5 overflow-y-auto sm:grid-cols-2">
          {providers.map((p) => {
            const on = proxy.providerToggles[p.id] ?? true;
            return (
              <label
                key={p.id}
                className="flex cursor-pointer items-center justify-between rounded border border-[#2A2A32] bg-[#0B0B0D] px-3 py-1.5 text-xs"
              >
                <span className="truncate text-[#F3F1EE]">{p.name}</span>
                <input
                  type="checkbox"
                  checked={on}
                  onChange={(e) => void toggleProviderProxy(p.id, e.target.checked)}
                  className="accent-[#dc4c2e]"
                />
              </label>
            );
          })}
        </div>
      </section>
    </div>
  );
}
