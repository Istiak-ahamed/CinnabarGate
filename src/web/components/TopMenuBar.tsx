import { useEffect, useRef, useState } from "react";
import { Download, Minus, Search, Square, X } from "lucide-react";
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
  const [isMaximized, setIsMaximized] = useState(false);
  const barRef = useRef<HTMLDivElement>(null);
  const desktop = typeof window !== "undefined" ? window.cinnabarDesktop : undefined;

  useEffect(() => {
    function onClickOutside(e: MouseEvent) {
      if (barRef.current && !barRef.current.contains(e.target as Node)) setOpenMenu(null);
    }
    window.addEventListener("mousedown", onClickOutside);
    return () => window.removeEventListener("mousedown", onClickOutside);
  }, []);

  useEffect(() => {
    if (!desktop) return undefined;
    void desktop.windowIsMaximized().then(setIsMaximized);
    return desktop.onMaximizeChanged(setIsMaximized);
  }, [desktop]);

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
      { label: "Quit", action: () => (desktop ? void desktop.windowClose() : window.close()) },
    ],
    view: [
      { label: "Toggle Sidebar", shortcut: "Ctrl+B", action: props.onToggleSidebar },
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
  const dragStyle = { WebkitAppRegion: "drag" } as React.CSSProperties;
  const noDragStyle = { WebkitAppRegion: "no-drag" } as React.CSSProperties;

  return (
    <div
      ref={barRef}
      style={dragStyle}
      onDoubleClick={(e) => {
        if (desktop && e.target === e.currentTarget) void desktop.windowMaximizeToggle();
      }}
      className="flex h-9 shrink-0 select-none items-center justify-between border-b border-[#2A2A32] bg-[#0A0A0A] pl-2.5 text-xs"
    >
      {/* Left: Mini seal + File View Tools Help */}
      <div className="flex items-center gap-0.5" style={noDragStyle}>
        <div className="mr-1.5 flex h-5 w-5 items-center justify-center rounded bg-[#dc4c2e] text-[9px] font-bold text-[#F3F1EE]">
          CG
        </div>
        {(["file", "view", "tools", "help"] as const).map((id) => (
          <div key={id} className="relative">
            <button
              type="button"
              onClick={() => setOpenMenu((cur) => (cur === id ? null : id))}
              onMouseEnter={() => openMenu && setOpenMenu(id)}
              className={`rounded px-2 py-1 capitalize transition-colors ${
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

      {/* Right: Command Palette, Update pill, Status dot, Window controls */}
      <div className="flex h-full items-center gap-2" style={noDragStyle}>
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
            <Download className="h-3 w-3" /> v{props.updateEvent.version}
          </button>
        )}

        <div className="mr-1 flex items-center gap-1.5 rounded-full border border-[#2A2A32] bg-[#141418] px-2.5 py-0.5 text-[11px]">
          <span className="h-2 w-2 rounded-full" style={{ backgroundColor: dotColor }} />
          <span className="font-medium text-[#F3F1EE]">
            {props.healthy ? "ONLINE" : props.connecting ? "STARTING" : "OFFLINE"}
          </span>
        </div>

        {/* Custom frameless window controls (Electron desktop only) */}
        {desktop && (
          <div className="flex h-full items-center">
            <button
              type="button"
              onClick={() => void desktop.windowMinimize()}
              title="Minimize"
              className="flex h-full w-10 items-center justify-center text-[#8C8A87] hover:bg-[#1E1E24] hover:text-[#F3F1EE]"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => void desktop.windowMaximizeToggle()}
              title={isMaximized ? "Restore" : "Maximize"}
              className="flex h-full w-10 items-center justify-center text-[#8C8A87] hover:bg-[#1E1E24] hover:text-[#F3F1EE]"
            >
              <Square className={isMaximized ? "h-2.5 w-2.5" : "h-3 w-3"} />
            </button>
            <button
              type="button"
              onClick={() => void desktop.windowClose()}
              title="Close to tray"
              className="flex h-full w-10 items-center justify-center text-[#8C8A87] hover:bg-[#dc4c2e] hover:text-[#F3F1EE]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
