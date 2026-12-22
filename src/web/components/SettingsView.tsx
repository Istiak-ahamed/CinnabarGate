import { useEffect, useState } from "react";
import { Bell, Download, FolderOpen, Network, RefreshCw, Sparkles, Trash2 } from "lucide-react";
import type { DesktopInfo, UpdaterEvent } from "../desktop";

interface SettingsViewProps {
  onReplayTutorial: () => void;
  onToast?: (msg: string, tone?: "ok" | "warn" | "error") => void;
}

export function SettingsView({ onReplayTutorial, onToast }: SettingsViewProps) {
  const [info, setInfo] = useState<DesktopInfo | null>(null);
  const [updater, setUpdater] = useState<UpdaterEvent | null>(null);
  const [channel, setChannel] = useState<"stable" | "beta">("stable");
  const [uninstallMsg, setUninstallMsg] = useState<string | null>(null);

  // Alerts
  const [alertUrl, setAlertUrl] = useState("");
  const [alertType, setAlertType] = useState<"http" | "discord" | "telegram">("http");
  const [onKeyRevoked, setOnKeyRevoked] = useState(true);
  const [onQuota90, setOnQuota90] = useState(true);
  const [onErrorSpike, setOnErrorSpike] = useState(true);

  // Network / LAN mode
  const [lanMode, setLanMode] = useState(false);
  const [localIps, setLocalIps] = useState<string[]>([]);

  const desktop = typeof window !== "undefined" ? window.cinnabarDesktop : undefined;

  useEffect(() => {
    if (desktop) {
      void desktop.getInfo().then(setInfo);
      return desktop.onUpdaterEvent((evt) => {
        setUpdater(evt);
        if (evt.state === "downloaded") {
          onToast?.(`Update v${evt.version} downloaded — ready to install`, "ok");
        }
      });
    }
    return undefined;
  }, [desktop, onToast]);

  useEffect(() => {
    void fetch("/api/settings/alerts")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { url: string; type: "http" | "discord" | "telegram"; onKeyRevoked: boolean; onQuota90: boolean; onErrorSpike: boolean } | null) => {
        if (d) {
          setAlertUrl(d.url);
          setAlertType(d.type);
          setOnKeyRevoked(d.onKeyRevoked);
          setOnQuota90(d.onQuota90);
          setOnErrorSpike(d.onErrorSpike);
        }
      });
    void fetch("/api/settings/network")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { lanMode: boolean; localIps: string[] } | null) => {
        if (d) {
          setLanMode(d.lanMode);
          setLocalIps(d.localIps ?? []);
        }
      });
  }, []);

  async function handleCheckUpdates() {
    if (!desktop) return;
    setUpdater({ state: "checking" });
    setUpdater(await desktop.checkForUpdates());
  }

  async function saveAlerts() {
    await fetch("/api/settings/alerts", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: Boolean(alertUrl), type: alertType, url: alertUrl, onKeyRevoked, onQuota90, onErrorSpike }),
    });
    onToast?.("Alert webhook settings saved", "ok");
  }

  async function testAlert() {
    const res = await fetch("/api/settings/alerts/test", { method: "POST" });
    onToast?.(res.ok ? "Test alert delivered" : "Test alert failed", res.ok ? "ok" : "error");
  }

  async function toggleLanMode(next: boolean) {
    setLanMode(next);
    await fetch("/api/settings/network", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ lanMode: next, requireVirtualKeyInLan: true }),
    });
    onToast?.(next ? "LAN mode saved (restart gateway to bind 0.0.0.0)" : "Switched to local-only (127.0.0.1)", "ok");
  }

  async function handleUninstall() {
    if (!desktop) return;
    const res = await desktop.openUninstaller();
    if (!res.ok) {
      setUninstallMsg(
        "Portable build detected — quit CinnabarGate and delete the executable (and optionally %APPDATA%\\CinnabarGate).",
      );
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      {/* General */}
      <section className="rounded-lg border border-[#2A2A32] bg-[#141418] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-[#F3F1EE]">Onboarding &amp; Diagnostics</h2>
            <p className="mt-1 text-xs text-[#8C8A87]">
              Version {info?.version ?? "1.1.0"} · {desktop ? (info?.isPackaged ? "Desktop App" : "Desktop Dev") : "Browser Dashboard"}
            </p>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onReplayTutorial}
              className="inline-flex items-center gap-1.5 rounded border border-[#2A2A32] bg-[#1E1E24] px-3 py-1.5 text-xs text-[#F3F1EE] hover:border-[#dc4c2e]"
            >
              <Sparkles className="h-3.5 w-3.5 text-[#dc4c2e]" /> Replay Tutorial
            </button>
            {desktop && (
              <button
                type="button"
                onClick={() => void desktop.openLogsDir()}
                className="inline-flex items-center gap-1.5 rounded border border-[#2A2A32] bg-[#1E1E24] px-3 py-1.5 text-xs text-[#F3F1EE] hover:border-[#dc4c2e]"
              >
                <FolderOpen className="h-3.5 w-3.5" /> Open Logs Folder
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Auto-Updater + Release Channel */}
      <section className="rounded-lg border border-[#2A2A32] bg-[#141418] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-[#F3F1EE]">Updates &amp; Release Channel</h2>
            <p className="mt-1 text-xs text-[#8C8A87]">
              GitHub Releases: <span className="font-mono text-[#F3F1EE]">Istiak-ahamed/CinnabarGate</span> · v{info?.version ?? "1.1.0"}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <select
              value={channel}
              onChange={(e) => setChannel(e.target.value as "stable" | "beta")}
              className="rounded border border-[#2A2A32] bg-[#0B0B0D] px-2.5 py-1.5 text-xs text-[#F3F1EE]"
            >
              <option value="stable">Stable</option>
              <option value="beta">Beta</option>
            </select>
            {desktop ? (
              <>
                <button
                  type="button"
                  onClick={() => void handleCheckUpdates()}
                  className="inline-flex items-center gap-1.5 rounded bg-[#dc4c2e] px-3 py-1.5 text-xs font-medium text-[#F3F1EE] hover:bg-[#e8532e]"
                >
                  <RefreshCw className="h-3.5 w-3.5" /> Check for Updates
                </button>
                {updater?.state === "available" && (
                  <button
                    type="button"
                    onClick={() => void desktop.downloadUpdate()}
                    className="inline-flex items-center gap-1.5 rounded border border-[#2E9E6B] px-3 py-1.5 text-xs text-[#2E9E6B]"
                  >
                    <Download className="h-3.5 w-3.5" /> Download v{updater.version}
                  </button>
                )}
                {updater?.state === "downloaded" && (
                  <button
                    type="button"
                    onClick={() => void desktop.installUpdate()}
                    className="rounded bg-[#2E9E6B] px-3 py-1.5 text-xs font-medium text-[#F3F1EE]"
                  >
                    Install &amp; Restart
                  </button>
                )}
              </>
            ) : (
              <span className="rounded border border-[#2A2A32] bg-[#1E1E24] px-2.5 py-1 text-xs text-[#8C8A87]">
                Desktop app only
              </span>
            )}
          </div>
        </div>
        {updater?.state === "downloading" && updater.percent !== undefined && (
          <div className="mt-3 h-1.5 w-full rounded bg-[#0B0B0D]">
            <div className="h-1.5 rounded bg-[#dc4c2e]" style={{ width: `${updater.percent}%` }} />
          </div>
        )}
        {updater && (
          <div className="mt-2 text-xs text-[#8C8A87]">
            Status: <span className="text-[#F3F1EE]">{updater.state}</span>
            {updater.message ? ` — ${updater.message}` : ""}
          </div>
        )}
      </section>

      {/* Network / LAN Headless Mode */}
      <section className="rounded-lg border border-[#2A2A32] bg-[#141418] p-5 text-xs">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Network className="h-4 w-4 text-[#dc4c2e]" />
            <h2 className="text-sm font-semibold text-[#F3F1EE]">Network &amp; Headless LAN Mode</h2>
          </div>
          <label className="flex items-center gap-2 text-[#F3F1EE]">
            <input
              type="checkbox"
              checked={lanMode}
              onChange={(e) => void toggleLanMode(e.target.checked)}
              className="accent-[#dc4c2e]"
            />
            Bind 0.0.0.0:4100 (LAN Mode)
          </label>
        </div>
        <p className="mt-2 text-[#8C8A87]">
          {lanMode
            ? `LAN mode requires scoped cg-… virtual keys. Local IPs: ${localIps.join(", ") || "none detected"}`
            : "Default local-only mode (127.0.0.1:4100)."}
        </p>
      </section>

      {/* Alert Hooks */}
      <section className="rounded-lg border border-[#2A2A32] bg-[#141418] p-5 text-xs">
        <div className="flex items-center gap-2">
          <Bell className="h-4 w-4 text-[#dc4c2e]" />
          <h2 className="text-sm font-semibold text-[#F3F1EE]">Webhook / Alert Hooks</h2>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <select
            value={alertType}
            onChange={(e) => setAlertType(e.target.value as "http" | "discord" | "telegram")}
            className="rounded border border-[#2A2A32] bg-[#0B0B0D] px-2.5 py-1.5 text-[#F3F1EE]"
          >
            <option value="http">HTTP Webhook</option>
            <option value="discord">Discord</option>
            <option value="telegram">Telegram</option>
          </select>
          <input
            placeholder="https://hooks.example.com/..."
            value={alertUrl}
            onChange={(e) => setAlertUrl(e.target.value)}
            className="flex-1 rounded border border-[#2A2A32] bg-[#0B0B0D] px-3 py-1.5 font-mono text-[#F3F1EE]"
          />
          <button
            type="button"
            onClick={() => void saveAlerts()}
            className="rounded bg-[#dc4c2e] px-3 py-1.5 font-medium text-[#F3F1EE] hover:bg-[#e8532e]"
          >
            Save
          </button>
          <button
            type="button"
            onClick={() => void testAlert()}
            className="rounded border border-[#2A2A32] bg-[#1E1E24] px-3 py-1.5 text-[#F3F1EE] hover:border-[#dc4c2e]"
          >
            Send Test Alert
          </button>
        </div>
        <div className="mt-3 flex flex-wrap gap-4 text-[#8C8A87]">
          <label className="flex items-center gap-1.5">
            <input type="checkbox" checked={onKeyRevoked} onChange={(e) => setOnKeyRevoked(e.target.checked)} className="accent-[#dc4c2e]" />
            Key revoked (401)
          </label>
          <label className="flex items-center gap-1.5">
            <input type="checkbox" checked={onQuota90} onChange={(e) => setOnQuota90(e.target.checked)} className="accent-[#dc4c2e]" />
            Provider quota ≥ 90%
          </label>
          <label className="flex items-center gap-1.5">
            <input type="checkbox" checked={onErrorSpike} onChange={(e) => setOnErrorSpike(e.target.checked)} className="accent-[#dc4c2e]" />
            Error rate spike
          </label>
        </div>
      </section>

      {/* Danger Zone / Uninstall */}
      <section className="rounded-lg border border-[#e8532e]/40 bg-[#141418] p-5">
        <h2 className="text-sm font-semibold text-[#e8532e]">Danger Zone · Uninstall</h2>
        <p className="mt-1 text-xs text-[#8C8A87]">
          SQLite DB, encrypted vault, and logs live in <code className="text-[#F3F1EE]">%APPDATA%\CinnabarGate</code>{" "}
          (preserved by default on uninstall).
        </p>
        <div className="mt-3">
          {desktop?.isDesktop && info?.hasUninstaller ? (
            <button
              type="button"
              onClick={() => void handleUninstall()}
              className="inline-flex items-center gap-1.5 rounded border border-[#e8532e] bg-[#dc4c2e]/10 px-3 py-1.5 text-xs font-medium text-[#e8532e] hover:bg-[#dc4c2e] hover:text-[#F3F1EE]"
            >
              <Trash2 className="h-3.5 w-3.5" /> Launch Windows Uninstaller
            </button>
          ) : (
            <p className="text-xs text-[#8C8A87]">
              Portable/browser mode: close CinnabarGate and delete the executable folder.
            </p>
          )}
          {uninstallMsg && <p className="mt-2 text-xs text-[#D99A2B]">{uninstallMsg}</p>}
        </div>
      </section>
    </div>
  );
}
