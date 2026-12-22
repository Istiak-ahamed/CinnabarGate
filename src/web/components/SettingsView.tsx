import { useEffect, useState } from "react";
import { Download, FolderOpen, RefreshCw, Sparkles, Trash2 } from "lucide-react";
import type { DesktopInfo, UpdaterEvent } from "../desktop";

interface SettingsViewProps {
  onReplayTutorial: () => void;
}

export function SettingsView({ onReplayTutorial }: SettingsViewProps) {
  const [info, setInfo] = useState<DesktopInfo | null>(null);
  const [updater, setUpdater] = useState<UpdaterEvent | null>(null);
  const [uninstallMsg, setUninstallMsg] = useState<string | null>(null);

  const desktop = typeof window !== "undefined" ? window.cinnabarDesktop : undefined;

  useEffect(() => {
    if (!desktop) return;
    void desktop.getInfo().then(setInfo);
    return desktop.onUpdaterEvent((evt) => setUpdater(evt));
  }, [desktop]);

  async function handleCheckUpdates() {
    if (!desktop) return;
    setUpdater({ state: "checking" });
    const res = await desktop.checkForUpdates();
    setUpdater(res);
  }

  async function handleUninstall() {
    if (!desktop) return;
    const res = await desktop.openUninstaller();
    if (!res.ok) {
      setUninstallMsg(
        "Portable build detected — simply close CinnabarGate and delete the executable (and optionally %APPDATA%\\CinnabarGate).",
      );
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      {/* General & Tutorial */}
      <section className="rounded-lg border border-[#2A2A32] bg-[#141418] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-[#F3F1EE]">Onboarding &amp; Diagnostics</h2>
            <p className="mt-1 text-xs text-[#8C8A87]">
              Version {info?.version ?? "1.0.0"} ·{" "}
              {desktop ? (info?.isPackaged ? "Desktop Packaged App" : "Desktop Dev Mode") : "Browser Web Dashboard"}
            </p>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onReplayTutorial}
              className="inline-flex items-center gap-1.5 rounded border border-[#2A2A32] bg-[#1E1E24] px-3 py-1.5 text-xs text-[#F3F1EE] hover:border-[#E34234]"
            >
              <Sparkles className="h-3.5 w-3.5 text-[#E34234]" /> Replay Tutorial
            </button>
            {desktop && (
              <button
                type="button"
                onClick={() => void desktop.openLogsDir()}
                className="inline-flex items-center gap-1.5 rounded border border-[#2A2A32] bg-[#1E1E24] px-3 py-1.5 text-xs text-[#F3F1EE] hover:border-[#E34234]"
              >
                <FolderOpen className="h-3.5 w-3.5" /> Open Logs Folder
              </button>
            )}
          </div>
        </div>

        {info && (
          <div className="mt-4 space-y-1 rounded border border-[#2A2A32] bg-[#0B0B0D] p-3 font-mono text-[11px] text-[#8C8A87]">
            <div>userData: {info.userDataPath}</div>
            <div>startupLog: {info.logFilePath ?? "n/a"}</div>
            <div>installDir: {info.installDir}</div>
          </div>
        )}
      </section>

      {/* Auto-Updater */}
      <section className="rounded-lg border border-[#2A2A32] bg-[#141418] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-[#F3F1EE]">Updates (GitHub Releases)</h2>
            <p className="mt-1 text-xs text-[#8C8A87]">
              Repository: <span className="font-mono text-[#F3F1EE]">Istiak-ahamed/CinnabarGate</span> · Current v
              {info?.version ?? "1.0.0"}
            </p>
          </div>
          <div className="flex gap-2">
            {desktop ? (
              <>
                <button
                  type="button"
                  onClick={() => void handleCheckUpdates()}
                  className="inline-flex items-center gap-1.5 rounded bg-[#E34234] px-3 py-1.5 text-xs font-medium text-[#F3F1EE] hover:bg-[#C83428]"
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
        {updater && (
          <div className="mt-3 text-xs text-[#8C8A87]">
            Status: <span className="font-medium text-[#F3F1EE]">{updater.state}</span>
            {updater.percent !== undefined ? ` (${updater.percent}%)` : ""}
            {updater.message ? ` — ${updater.message}` : ""}
          </div>
        )}
      </section>

      {/* Danger Zone / Uninstall */}
      <section className="rounded-lg border border-[#E34234]/40 bg-[#141418] p-5">
        <h2 className="text-sm font-semibold text-[#E34234]">Danger Zone · Uninstall</h2>
        <p className="mt-1 text-xs text-[#8C8A87]">
          Database, encrypted vault, and logs live in <code className="text-[#F3F1EE]">%APPDATA%\CinnabarGate</code>{" "}
          (preserved by default when uninstalling via Windows NSIS uninstaller).
        </p>

        <div className="mt-4">
          {desktop?.isDesktop && info?.hasUninstaller ? (
            <button
              type="button"
              onClick={() => void handleUninstall()}
              className="inline-flex items-center gap-1.5 rounded border border-[#E34234] bg-[rgba(227,66,52,0.12)] px-3 py-1.5 text-xs font-medium text-[#E34234] hover:bg-[#E34234] hover:text-[#F3F1EE]"
            >
              <Trash2 className="h-3.5 w-3.5" /> Launch Windows Uninstaller
            </button>
          ) : (
            <p className="rounded border border-[#2A2A32] bg-[#0B0B0D] p-3 text-xs text-[#8C8A87]">
              Portable or browser session: quit CinnabarGate and delete the executable folder. Optionally delete{" "}
              <code className="text-[#F3F1EE]">%APPDATA%\CinnabarGate</code> to wipe local SQLite data and keys.
            </p>
          )}
          {uninstallMsg && <p className="mt-2 text-xs text-[#D99A2B]">{uninstallMsg}</p>}
        </div>
      </section>
    </div>
  );
}
