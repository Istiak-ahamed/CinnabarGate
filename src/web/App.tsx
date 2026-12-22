import { useCallback, useEffect, useState } from "react";
import {
  Bot,
  KeyRound,
  LayoutDashboard,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Route,
  ScrollText,
  Server,
  Settings,
  Sparkles,
  Wrench,
} from "lucide-react";
import type { HealthResponse, NavSection, ServiceStatus } from "../core/types";
import { TopMenuBar } from "./components/TopMenuBar";
import { ToastCenter, type ToastItem } from "./components/ToastCenter";
import { AboutCinnabarModal } from "./components/AboutCinnabarModal";
import { FaqDocsModal } from "./components/FaqDocsModal";
import { CommandPalette } from "./components/CommandPalette";
import { AddKeyModal } from "./components/AddKeyModal";
import { UserProvidersModal } from "./components/UserProvidersModal";
import { HomeView } from "./components/HomeView";
import { ProvidersView } from "./components/ProvidersView";
import { KeysView } from "./components/KeysView";
import { RoutingView } from "./components/RoutingView";
import { LogsView } from "./components/LogsView";
import { AgentsView } from "./components/AgentsView";
import { PlaygroundView } from "./components/PlaygroundView";
import { ToolsView } from "./components/ToolsView";
import { SettingsView } from "./components/SettingsView";
import { OnboardingModal } from "./components/OnboardingModal";
import type { UpdaterEvent } from "./desktop";

const ONBOARDING_STORAGE_KEY = "cinnabargate_onboarding_v1_done";
const SIDEBAR_STORAGE_KEY = "cinnabargate_sidebar_collapsed";

const NAV_ITEMS: Array<{ id: NavSection; label: string; icon: typeof LayoutDashboard }> = [
  { id: "overview", label: "Home", icon: LayoutDashboard },
  { id: "providers", label: "Models & Providers", icon: Server },
  { id: "keys", label: "API Keys & Vault", icon: KeyRound },
  { id: "routing", label: "Routing & Chains", icon: Route },
  { id: "logs", label: "Analytics & Logs", icon: ScrollText },
  { id: "agents", label: "Agents (21)", icon: Bot },
  { id: "playground", label: "Playground", icon: MessageSquare },
  { id: "tools", label: "Local Tools", icon: Wrench },
  { id: "settings", label: "Settings", icon: Settings },
];

export function App() {
  const [activeNav, setActiveNav] = useState<NavSection>("overview");
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === "1";
    } catch {
      return false;
    }
  });

  const toggleSidebar = useCallback(() => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? "1" : "0");
      } catch {
        // ignore
      }
      return next;
    });
  }, []);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [status, setStatus] = useState<ServiceStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [updateEvent, setUpdateEvent] = useState<UpdaterEvent | null>(null);

  const [showOnboarding, setShowOnboarding] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(ONBOARDING_STORAGE_KEY) !== "1";
    } catch {
      return false;
    }
  });
  const [showAddKey, setShowAddKey] = useState(false);
  const [showPalette, setShowPalette] = useState(false);
  const [showAbout, setShowAbout] = useState(false);
  const [showFaq, setShowFaq] = useState(false);
  const [showUserProviders, setShowUserProviders] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const pushToast = useCallback((message: string, tone: "ok" | "warn" | "error" = "ok") => {
    setToasts((prev) => {
      if (prev.some((t) => t.message === message)) return prev; // deduplicate identical active toasts
      const id = `${Date.now()}-${Math.random()}`;
      window.setTimeout(() => setToasts((cur) => cur.filter((x) => x.id !== id)), 4500);
      return [...prev.slice(-3), { id, message, tone }];
    });
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const [hRes, sRes] = await Promise.all([fetch("/health"), fetch("/api/status")]);
        if (!hRes.ok || !sRes.ok) throw new Error(`HTTP ${hRes.status}/${sRes.status}`);
        const [hData, sData] = (await Promise.all([hRes.json(), sRes.json()])) as [HealthResponse, ServiceStatus];
        if (!cancelled) {
          setHealth(hData);
          setStatus(sData);
          setError(null);
        }
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "Gateway unreachable");
      }
    }
    void load();
    const timer = window.setInterval(() => void load(), 10000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    if (!window.cinnabarDesktop) return undefined;
    return window.cinnabarDesktop.onUpdaterEvent((evt) => {
      setUpdateEvent(evt);
      if (evt.state === "downloaded") pushToast(`Update v${evt.version} ready to install`, "ok");
    });
  }, [pushToast]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setShowPalette((v) => !v);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "n") {
        e.preventDefault();
        setShowAddKey(true);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "b") {
        e.preventDefault();
        toggleSidebar();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [toggleSidebar]);

  async function clearPressure() {
    const res = await fetch("/api/resilience");
    if (res.ok) {
      const data = (await res.json()) as { circuits: Array<{ id: string }> };
      await Promise.all(data.circuits.map((c) => fetch(`/api/resilience/reset/${encodeURIComponent(c.id)}`, { method: "POST" })));
      pushToast(`Cleared ${data.circuits.length} active circuit cooldown(s)`, "ok");
    }
  }

  async function runDoctor() {
    const res = await fetch("/health");
    pushToast(res.ok ? "Gateway doctor: ONLINE (HTTP 200)" : "Gateway doctor: UNREACHABLE", res.ok ? "ok" : "error");
  }

  async function checkUpdates() {
    if (!window.cinnabarDesktop) {
      pushToast("Auto-update checks require the packaged desktop app.", "warn");
      return;
    }
    const res = await window.cinnabarDesktop.checkForUpdates();
    setUpdateEvent(res);
    pushToast(res.message ?? `Update check: ${res.state}`, res.state === "error" ? "error" : "ok");
  }

  function closeOnboarding() {
    setShowOnboarding(false);
    try {
      window.localStorage.setItem(ONBOARDING_STORAGE_KEY, "1");
    } catch {
      // ignore
    }
  }

  const baseUrl = health ? `http://${health.host}:${health.port}` : "http://127.0.0.1:4100";
  const currentItem = NAV_ITEMS.find((i) => i.id === activeNav) ?? NAV_ITEMS[0];

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[#0B0B0D] text-[#F3F1EE]">
      <TopMenuBar
        healthy={Boolean(health && !error)}
        connecting={!health && !error}
        updateEvent={updateEvent}
        onNavigate={setActiveNav}
        onOpenAddKey={() => setShowAddKey(true)}
        onOpenCommandPalette={() => setShowPalette(true)}
        onOpenAbout={() => setShowAbout(true)}
        onOpenFaq={() => setShowFaq(true)}
        onOpenUserProviders={() => setShowUserProviders(true)}
        onReplayTutorial={() => setShowOnboarding(true)}
        onToggleSidebar={toggleSidebar}
        onClearPressure={() => void clearPressure()}
        onRunDoctor={() => void runDoctor()}
        onCheckUpdates={() => void checkUpdates()}
        onOpenDataFolder={() => void window.cinnabarDesktop?.openLogsDir()}
        onToast={pushToast}
      />

      <div className="flex min-h-0 flex-1">
        <aside
          className={`flex shrink-0 flex-col border-r border-[#2A2A32] bg-[#141418] transition-[width] duration-150 ${
            sidebarCollapsed ? "w-[56px]" : "w-[232px]"
          }`}
        >
          {/* Exact h-14 (56px) box-border to align seamlessly with main page header border */}
          <div
            className={`box-border flex h-14 shrink-0 items-center border-b border-[#2A2A32] ${
              sidebarCollapsed ? "justify-center px-1" : "justify-between px-4"
            }`}
          >
            {!sidebarCollapsed && (
              <div className="flex items-center gap-2.5 overflow-hidden">
                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded bg-[#dc4c2e] text-xs font-bold text-[#F3F1EE]">
                  CG
                </div>
                <div className="truncate">
                  <div className="truncate text-sm font-semibold tracking-tight">CinnabarGate</div>
                  <div className="truncate text-[10px] text-[#8C8A87]">
                    v{health?.version ?? "1.1.1"} · Local-First
                  </div>
                </div>
              </div>
            )}
            <button
              type="button"
              onClick={toggleSidebar}
              title={sidebarCollapsed ? "Expand sidebar (Ctrl+B)" : "Collapse sidebar (Ctrl+B)"}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded text-[#8C8A87] hover:bg-[#1E1E24] hover:text-[#F3F1EE]"
            >
              {sidebarCollapsed ? (
                <PanelLeftOpen className="h-4 w-4" />
              ) : (
                <PanelLeftClose className="h-4 w-4" />
              )}
            </button>
          </div>

          <nav className="flex-1 space-y-0.5 overflow-y-auto p-2">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = item.id === activeNav;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveNav(item.id)}
                  title={sidebarCollapsed ? item.label : undefined}
                  className={`flex w-full items-center rounded-md py-2 text-xs transition-colors ${
                    sidebarCollapsed ? "justify-center px-0" : "gap-2.5 px-3"
                  } ${
                    isActive
                      ? "bg-[#dc4c2e]/15 font-medium text-[#e8532e]"
                      : "text-[#8C8A87] hover:bg-[#1E1E24] hover:text-[#F3F1EE]"
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                </button>
              );
            })}
          </nav>

          {!sidebarCollapsed && (
            <div className="border-t border-[#2A2A32] p-3 text-[11px] text-[#8C8A87]">
              <div className="font-mono text-[#F3F1EE]">{status?.bind ?? "127.0.0.1:4100"}</div>
              <div className="mt-0.5">
                {status?.providerCount ?? 99} providers · {status?.modelCount ?? 118} models
              </div>
            </div>
          )}
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          {/* Exact h-14 (56px) box-border to align seamlessly with sidebar header border */}
          <header className="box-border flex h-14 shrink-0 items-center justify-between border-b border-[#2A2A32] bg-[#141418]/70 px-6">
            <h1 className="text-sm font-semibold tracking-tight">{currentItem.label}</h1>
            <button
              type="button"
              onClick={() => setShowOnboarding(true)}
              className="inline-flex items-center gap-1 rounded border border-[#2A2A32] bg-[#1E1E24] px-2.5 py-1 text-[11px] text-[#8C8A87] hover:border-[#dc4c2e] hover:text-[#F3F1EE]"
            >
              <Sparkles className="h-3 w-3 text-[#dc4c2e]" /> Tutorial
            </button>
          </header>

          <main className="flex-1 overflow-y-auto p-6 pb-14">
            {activeNav === "overview" && (
              <HomeView
                health={health}
                status={status}
                error={error}
                onNavigate={setActiveNav}
                onReplayTutorial={() => setShowOnboarding(true)}
              />
            )}
            {activeNav === "providers" && <ProvidersView />}
            {activeNav === "keys" && (
              <KeysView onOpenAddKey={() => setShowAddKey(true)} onToast={pushToast} />
            )}
            {activeNav === "routing" && <RoutingView />}
            {activeNav === "logs" && <LogsView />}
            {activeNav === "agents" && <AgentsView />}
            {activeNav === "playground" && <PlaygroundView />}
            {activeNav === "tools" && <ToolsView />}
            {activeNav === "settings" && (
              <SettingsView onReplayTutorial={() => setShowOnboarding(true)} onToast={pushToast} />
            )}
          </main>
        </div>
      </div>

      {/* Subtle persistent bottom-right Support & About Cinnabar trigger */}
      <button
        type="button"
        onClick={() => setShowAbout(true)}
        className="fixed bottom-2.5 right-4 z-40 rounded-full border border-[#2A2A32] bg-[#141418]/90 px-3 py-1 text-[11px] text-[#8C8A87] backdrop-blur hover:border-[#dc4c2e] hover:text-[#F3F1EE]"
      >
        About · Cinnabar
      </button>

      <ToastCenter
        toasts={toasts}
        onDismiss={(id) => setToasts((cur) => cur.filter((t) => t.id !== id))}
      />

      {showOnboarding && (
        <OnboardingModal baseUrl={baseUrl} onClose={closeOnboarding} onNavigate={setActiveNav} />
      )}
      {showAddKey && (
        <AddKeyModal
          onClose={() => setShowAddKey(false)}
          onAdded={(msg) => pushToast(msg, "ok")}
        />
      )}
      {showPalette && (
        <CommandPalette
          onNavigate={setActiveNav}
          onOpenAddKey={() => setShowAddKey(true)}
          onOpenAbout={() => setShowAbout(true)}
          onOpenFaq={() => setShowFaq(true)}
          onClearPressure={() => void clearPressure()}
          onClose={() => setShowPalette(false)}
        />
      )}
      {showAbout && (
        <AboutCinnabarModal
          version={health?.version ?? "1.1.0"}
          updateStatus={updateEvent?.state ?? "Up to date"}
          onCheckUpdates={() => void checkUpdates()}
          onClose={() => setShowAbout(false)}
        />
      )}
      {showFaq && (
        <FaqDocsModal
          onClose={() => setShowFaq(false)}
          onOpenEditor={() => setShowUserProviders(true)}
        />
      )}
      {showUserProviders && (
        <UserProvidersModal
          onClose={() => setShowUserProviders(false)}
          onSaved={(msg) => pushToast(msg, "ok")}
        />
      )}
    </div>
  );
}
