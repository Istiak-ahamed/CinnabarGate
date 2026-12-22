import { useEffect, useRef, useState } from "react";
import { Download, Search } from "lucide-react";
import type { NavSection } from "../../core/types";
import type { UpdaterEvent } from "../desktop";

export interface TopMenuBarProps {
  healthy: boolean;
  connecting: boolean;
  updateEvent: UpdaterEvent | null;
  onNavigate: (s: NavSection) => void;
  onOpenAddKey: () => void;
  onOpenCommandPalette: () => void;
  onOpenAbout: () => void;
  onOpenFaq: () => void;
  onOpenUserProviders: () => void;
  onReplayTutorial: () => void;
  onToggleSidebar: () => void;
  onClearPressure: () => void;
  onRunDoctor: () => void;
  onCheckUpdates: () => void;
  onOpenDataFolder: () => void;
  onToast: (msg: string, tone?: "ok" | "warn" | "error") => void;
}

type MenuId = "file" | "view" | "tools" | "help" | null;

export function TopMenuBar(props: TopMenuBarProps) {
  const [openMenu, setOpenMenu] = useState<MenuId>(null);
  const barRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function onClickOutside(e: MouseEvent) {
      if (barRef.current && !barRef.current.contains(e.target as Node)) setOpenMenu(null);
    }
    window.addEventListener("mousedown", onClickOutside);
    return () => window.removeEventListener("mousedown", onClickOutside);
  }, []);

  function run(fn: () => void) {
    setOpenMenu(null);
    fn();
  }

  const menus: Record<Exclude<MenuId, null>, Array<{ label: string; shortcut?: string; action: () => void } | "sep">> = {
    file: [
      { label: "Add Provider Key", shortcut: "Ctrl+N", action: props.onOpenAddKey },
      { label: "Import Vault / Keys", action: () => props.onNavigate("keys") },
      { label: "Export Vault Backup", action: () => props.onNavigate("keys") },
      "sep",
      { label: "Open Data & Logs Folder", action: props.onOpenDataFolder },
      { label: "Check for Updates", action: props.onCheckUpdates },
      "sep",
      { label: "Quit", action: () => window.close() },
    ],
    view: [
      { label: "Toggle Sidebar", action: props.onToggleSidebar },
      { label: "Reset Zoom", shortcut: "Ctrl+0", action: () => { document.body.style.zoom = "100%"; } },
      { label: "Zoom In", shortcut: "Ctrl+=", action: () => { document.body.style.zoom = "110%"; } },
      { label: "Zoom Out", shortcut: "Ctrl+-", action: () => { document.body.style.zoom = "90%"; } },
      "sep",
      { label: "Replay First-Time Tutorial", action: props.onReplayTutorial },
    ],
    tools: [
      { label: "Command Palette", shortcut: "Ctrl+K", action: props.onOpenCommandPalette },
      { label: "Request Replay", action: () => props.onNavigate("logs") },
      { label: "Clear Router Pressure", action: props.onClearPressure },
      "sep",
      { label: "Developer: Edit providers.user.json", action: props.onOpenUserProviders },
      { label: "Run Gateway Doctor Check", action: props.onRunDoctor },
    ],
    help: [
      { label: "First-Time Tutorial", action: props.onReplayTutorial },
      { label: "FAQ & Docs (providers.user.json)", action: props.onOpenFaq },
      "sep",
      { label: "Check for Updates", action: props.onCheckUpdates },
      {
        label: "GitHub Repository",
        action: () => window.open("https://github.com/Istiak-ahamed/CinnabarGate", "_blank", "noreferrer"),
      },
      {
        label: "Report Issue",
        action: () => window.open("https://github.com/Istiak-ahamed/CinnabarGate/issues", "_blank", "noreferrer"),
      },
      "sep",
      { label: "About & Support Cinnabar", action: props.onOpenAbout },
    ],
  };

  const dotColor = props.healthy ? "#2E9E6B" : props.connecting ? "#D99A2B" : "#e8532e";

  return (
    <div
      ref={barRef}
      className="flex h-9 shrink-0 select-none items-center justify-between border-b border-[#2A2A32] bg-[#0A0A0A] px-3 text-xs"
    >
      <div className="flex items-center gap-0.5">
        {(["file", "view", "tools", "help"] as const).map((id) => (
          <div key={id} className="relative">
            <button
              type="button"
              onClick={() => setOpenMenu((cur) => (cur === id ? null : id))}
              onMouseEnter={() => openMenu && setOpenMenu(id)}
              className={`rounded px-2.5 py-1 capitalize transition-colors ${
                openMenu === id
                  ? "bg-[#1E1E24] text-[#F3F1EE]"
                  : "text-[#8C8A87] hover:bg-[#141418] hover:text-[#F3F1EE]"
              }`}
            >
              {id}
            </button>
            {openMenu === id && (
              <div className="absolute left-0 top-full z-50 mt-0.5 w-64 rounded-md border border-[#2A2A32] bg-[#141418] py-1 shadow-xl">
                {menus[id].map((item, idx) =>
                  item === "sep" ? (
                    <div key={`sep-${idx}`} className="my-1 border-t border-[#2A2A32]" />
                  ) : (
                    <button
                      key={item.label}
                      type="button"
                      onClick={() => run(item.action)}
                      className="flex w-full items-center justify-between px-3 py-1.5 text-left text-xs text-[#F3F1EE] hover:bg-[#dc4c2e]/15 hover:text-[#e8532e]"
                    >
                      <span>{item.label}</span>
                      {item.shortcut && <span className="font-mono text-[10px] text-[#8C8A87]">{item.shortcut}</span>}
                    </button>
                  ),
                )}
              </div>
            )}
          </div>
        ))}
      </div>

      <div className="flex items-center gap-2.5">
        <button
          type="button"
          onClick={props.onOpenCommandPalette}
          className="hidden items-center gap-2 rounded border border-[#2A2A32] bg-[#141418] px-2.5 py-0.5 text-[11px] text-[#8C8A87] hover:border-[#dc4c2e] hover:text-[#F3F1EE] sm:inline-flex"
        >
          <Search className="h-3 w-3" />
          <span>Search / Command Palette</span>
          <kbd className="rounded bg-[#0B0B0D] px-1 font-mono text-[10px]">Ctrl+K</kbd>
        </button>

        {props.updateEvent?.state === "available" && (
          <button
            type="button"
            onClick={() => props.onNavigate("settings")}
            className="inline-flex items-center gap-1 rounded-full bg-[#dc4c2e]/15 px-2.5 py-0.5 text-[11px] font-medium text-[#e8532e] hover:bg-[#dc4c2e]/25"
          >
            <Download className="h-3 w-3" /> v{props.updateEvent.version} available
          </button>
        )}

        <div className="flex items-center gap-1.5 rounded-full border border-[#2A2A32] bg-[#141418] px-2.5 py-0.5 text-[11px]">
          <span className="h-2 w-2 rounded-full" style={{ backgroundColor: dotColor }} />
          <span className="font-medium text-[#F3F1EE]">
            {props.healthy ? "ONLINE" : props.connecting ? "STARTING" : "OFFLINE"}
          </span>
        </div>
      </div>
    </div>
  );
}
