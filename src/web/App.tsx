import { useEffect, useState } from "react";
import {
  Bot,
  KeyRound,
  LayoutDashboard,
  MessageSquare,
  Route,
  ScrollText,
  Server,
  Settings,
  Sparkles,
  Wrench,
} from "lucide-react";
import type { HealthResponse, NavSection, ServiceStatus } from "../core/types";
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

const ONBOARDING_STORAGE_KEY = "cinnabargate_onboarding_v1_done";

interface NavItem {
  id: NavSection;
  label: string;
  icon: typeof LayoutDashboard;
}

const NAV_ITEMS: NavItem[] = [
  { id: "overview", label: "Home", icon: LayoutDashboard },
  { id: "providers", label: "Providers", icon: Server },
  { id: "keys", label: "API Keys", icon: KeyRound },
  { id: "routing", label: "Routing", icon: Route },
  { id: "logs", label: "Logs", icon: ScrollText },
  { id: "agents", label: "Agents", icon: Bot },
  { id: "playground", label: "Playground", icon: MessageSquare },
  { id: "tools", label: "Local Tools", icon: Wrench },
  { id: "settings", label: "Settings", icon: Settings },
];

export function App() {
  const [activeNav, setActiveNav] = useState<NavSection>("overview");
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [status, setStatus] = useState<ServiceStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showOnboarding, setShowOnboarding] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(ONBOARDING_STORAGE_KEY) !== "1";
    } catch {
      return false;
    }
  });

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const [hRes, sRes] = await Promise.all([fetch("/health"), fetch("/api/status")]);
        if (!hRes.ok || !sRes.ok) {
          throw new Error(`HTTP ${hRes.status}/${sRes.status}`);
        }
        const [hData, sData] = (await Promise.all([hRes.json(), sRes.json()])) as [
          HealthResponse,
          ServiceStatus,
        ];
        if (!cancelled) {
          setHealth(hData);
          setStatus(sData);
          setError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Gateway unreachable");
        }
      }
    }

    void load();
    const timer = window.setInterval(() => void load(), 10000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  function closeOnboarding() {
    setShowOnboarding(false);
    try {
      window.localStorage.setItem(ONBOARDING_STORAGE_KEY, "1");
    } catch {
      // Ignore storage errors
    }
  }

  const currentItem = NAV_ITEMS.find((item) => item.id === activeNav) ?? NAV_ITEMS[0];
  const baseUrl = health ? `http://${health.host}:${health.port}` : "http://127.0.0.1:4100";

  return (
    <div className="flex min-h-screen bg-[#0B0B0D] text-[#F3F1EE]">
      {showOnboarding && (
        <OnboardingModal
          baseUrl={baseUrl}
          onClose={closeOnboarding}
          onNavigate={setActiveNav}
        />
      )}

      {/* Sidebar */}
      <aside className="flex w-60 shrink-0 flex-col border-r border-[#2A2A32] bg-[#141418]">
        <div className="flex h-16 items-center gap-3 border-b border-[#2A2A32] px-5">
          <div className="flex h-8 w-8 items-center justify-center rounded-md bg-[#E34234] text-sm font-bold text-[#F3F1EE]">
            CG
          </div>
          <div>
            <div className="text-sm font-semibold tracking-tight">CinnabarGate</div>
            <div className="text-[11px] text-[#8C8A87]">v{health?.version ?? "1.0.0"} · Local-First</div>
          </div>
        </div>

        <nav className="flex-1 space-y-1 p-3">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = item.id === activeNav;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveNav(item.id)}
                className={`flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-sm transition-colors ${
                  isActive
                    ? "bg-[rgba(227,66,52,0.12)] font-medium text-[#E34234]"
                    : "text-[#8C8A87] hover:bg-[#1E1E24] hover:text-[#F3F1EE]"
                }`}
              >
                <Icon className="h-4 w-4" />
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="border-t border-[#2A2A32] p-4 text-xs text-[#8C8A87]">
          <div className="font-mono text-[11px] text-[#F3F1EE]">{status?.bind ?? "127.0.0.1:4100"}</div>
          <div className="mt-1">
            {status?.providerCount ?? 33} providers · {status?.modelCount ?? 16} catalog models
          </div>
        </div>
      </aside>

      {/* Main content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-16 items-center justify-between border-b border-[#2A2A32] bg-[#141418]/70 px-6 backdrop-blur">
          <h1 className="text-base font-semibold tracking-tight">{currentItem.label}</h1>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setShowOnboarding(true)}
              className="hidden items-center gap-1 rounded border border-[#2A2A32] bg-[#1E1E24] px-2.5 py-1 text-xs text-[#8C8A87] hover:border-[#E34234] hover:text-[#F3F1EE] sm:inline-flex"
            >
              <Sparkles className="h-3 w-3 text-[#E34234]" /> Tutorial
            </button>
            <div className="flex items-center gap-2 rounded-full border border-[#2A2A32] bg-[#1E1E24] px-3 py-1 text-xs">
              <span
                className="h-2 w-2 rounded-full"
                style={{
                  backgroundColor: error ? "#E34234" : health ? "#2E9E6B" : "#D99A2B",
                }}
              />
              <span>{error ? "Offline" : health ? "Gateway Online" : "Starting..."}</span>
            </div>
          </div>
        </header>

        <main className="flex-1 p-6">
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
          {activeNav === "keys" && <KeysView />}
          {activeNav === "routing" && <RoutingView />}
          {activeNav === "logs" && <LogsView />}
          {activeNav === "agents" && <AgentsView />}
          {activeNav === "playground" && <PlaygroundView />}
          {activeNav === "tools" && <ToolsView />}
          {activeNav === "settings" && (
            <SettingsView onReplayTutorial={() => setShowOnboarding(true)} />
          )}
        </main>
      </div>
    </div>
  );
}
