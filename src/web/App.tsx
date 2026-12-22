import { useEffect, useState } from "react";
import {
  Activity,
  Bot,
  KeyRound,
  LayoutDashboard,
  MessageSquare,
  Route,
  ScrollText,
  Server,
  Settings,
  Wrench,
} from "lucide-react";
import type { HealthResponse, NavSection, ServiceStatus } from "../core/types";
import { ProvidersView } from "./components/ProvidersView";
import { KeysView } from "./components/KeysView";
import { RoutingView } from "./components/RoutingView";
import { LogsView } from "./components/LogsView";
import { AgentsView } from "./components/AgentsView";
import { PlaygroundView } from "./components/PlaygroundView";
import { ToolsView } from "./components/ToolsView";

interface NavItem {
  id: NavSection;
  label: string;
  phase: number;
  icon: typeof LayoutDashboard;
}

const NAV_ITEMS: NavItem[] = [
  { id: "overview", label: "Overview", phase: 1, icon: LayoutDashboard },
  { id: "providers", label: "Providers", phase: 2, icon: Server },
  { id: "keys", label: "API Keys", phase: 3, icon: KeyRound },
  { id: "routing", label: "Routing", phase: 6, icon: Route },
  { id: "logs", label: "Logs", phase: 7, icon: ScrollText },
  { id: "agents", label: "Agents", phase: 8, icon: Bot },
  { id: "playground", label: "Playground", phase: 9, icon: MessageSquare },
  { id: "tools", label: "Local Tools", phase: 10, icon: Wrench },
  { id: "settings", label: "Settings", phase: 1, icon: Settings },
];

export function App() {
  const [activeNav, setActiveNav] = useState<NavSection>("overview");
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [status, setStatus] = useState<ServiceStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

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

  const currentItem = NAV_ITEMS.find((item) => item.id === activeNav) ?? NAV_ITEMS[0];

  return (
    <div className="flex min-h-screen bg-[#0B0B0D] text-[#F3F1EE]">
      {/* Sidebar */}
      <aside className="flex w-60 shrink-0 flex-col border-r border-[#2A2A32] bg-[#141418]">
        <div className="flex h-16 items-center gap-3 border-b border-[#2A2A32] px-5">
          <div className="flex h-8 w-8 items-center justify-center rounded-md bg-[#E34234] text-sm font-bold text-[#F3F1EE]">
            CG
          </div>
          <div>
            <div className="text-sm font-semibold tracking-tight">CinnabarGate</div>
            <div className="text-[11px] text-[#8C8A87]">Local-First LLM Gateway</div>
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
                className={`flex w-full items-center justify-between rounded-md px-3 py-2 text-sm transition-colors ${
                  isActive
                    ? "bg-[rgba(227,66,52,0.12)] font-medium text-[#E34234]"
                    : "text-[#8C8A87] hover:bg-[#1E1E24] hover:text-[#F3F1EE]"
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="h-4 w-4" />
                  {item.label}
                </span>
                {item.phase > 1 && (
                  <span className="rounded bg-[#1E1E24] px-1.5 py-0.5 text-[10px] text-[#8C8A87]">
                    P{String(item.phase).padStart(2, "0")}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="border-t border-[#2A2A32] p-4 text-xs text-[#8C8A87]">
          <div>Bind: {status?.bind ?? "127.0.0.1:4100"}</div>
          <div className="mt-1">Phase {status?.phase ?? 1} · Local-First</div>
        </div>
      </aside>

      {/* Main content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-16 items-center justify-between border-b border-[#2A2A32] bg-[#141418]/70 px-6 backdrop-blur">
          <div className="flex items-center gap-2">
            <h1 className="text-base font-semibold tracking-tight">{currentItem.label}</h1>
            {currentItem.phase > 1 && (
              <span className="rounded border border-[#2A2A32] bg-[#1E1E24] px-2 py-0.5 text-[11px] text-[#8C8A87]">
                Planned · Phase {String(currentItem.phase).padStart(2, "0")}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 rounded-full border border-[#2A2A32] bg-[#1E1E24] px-3 py-1 text-xs">
            <span
              className="h-2 w-2 rounded-full"
              style={{
                backgroundColor: error ? "#E34234" : health ? "#2E9E6B" : "#D99A2B",
              }}
            />
            <span>{error ? "Offline" : health ? "Gateway Online" : "Connecting..."}</span>
          </div>
        </header>

        <main className="flex-1 p-6">
          {activeNav === "overview" && (
            <div className="mx-auto max-w-4xl space-y-6">
              <div className="rounded-lg border border-[#2A2A32] bg-[#141418] p-6">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <h2 className="text-lg font-semibold">CinnabarGate Gateway Shell</h2>
                    <p className="mt-1 text-sm text-[#8C8A87]">
                      Phase 01 core scaffold is active. Bound strictly to localhost for local-first
                      security. No mock provider counts or placeholder quota numbers are displayed.
                    </p>
                  </div>
                  <Activity className="h-5 w-5 shrink-0 text-[#E34234]" />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                <div className="rounded-lg border border-[#2A2A32] bg-[#141418] p-4">
                  <div className="text-xs uppercase tracking-wider text-[#8C8A87]">Status</div>
                  <div className="mt-2 text-lg font-semibold">
                    {error ? "Unreachable" : (health?.status?.toUpperCase() ?? "CHECKING")}
                  </div>
                  <div className="mt-1 text-xs text-[#8C8A87]">
                    {error ?? (health ? `Version ${health.version}` : "Querying /health")}
                  </div>
                </div>

                <div className="rounded-lg border border-[#2A2A32] bg-[#141418] p-4">
                  <div className="text-xs uppercase tracking-wider text-[#8C8A87]">Endpoint</div>
                  <div className="mt-2 font-mono text-sm font-semibold">
                    {health ? `http://${health.host}:${health.port}` : "http://127.0.0.1:4100"}
                  </div>
                  <div className="mt-1 text-xs text-[#8C8A87]">Localhost-first binding</div>
                </div>

                <div className="rounded-lg border border-[#2A2A32] bg-[#141418] p-4">
                  <div className="text-xs uppercase tracking-wider text-[#8C8A87]">Uptime</div>
                  <div className="mt-2 text-lg font-semibold">
                    {health ? `${health.uptimeSeconds}s` : "—"}
                  </div>
                  <div className="mt-1 text-xs text-[#8C8A87]">Live from /health</div>
                </div>
              </div>

              <div className="rounded-lg border border-[#2A2A32] bg-[#141418] p-5">
                <h3 className="text-sm font-semibold">Module Rollout Status</h3>
                <div className="mt-4 grid gap-2 sm:grid-cols-2">
                  {Object.entries(status?.features ?? {}).map(([name, enabled]) => (
                    <div
                      key={name}
                      className="flex items-center justify-between rounded-md border border-[#2A2A32] bg-[#1E1E24] px-3 py-2 text-sm"
                    >
                      <span className="capitalize text-[#F3F1EE]">{name}</span>
                      <span
                        className={`text-xs font-medium ${
                          enabled ? "text-[#2E9E6B]" : "text-[#8C8A87]"
                        }`}
                      >
                        {enabled ? "Active" : "Pending"}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {activeNav === "providers" && <ProvidersView />}
          {activeNav === "keys" && <KeysView />}
          {activeNav === "routing" && <RoutingView />}
          {activeNav === "logs" && <LogsView />}
          {activeNav === "agents" && <AgentsView />}
          {activeNav === "playground" && <PlaygroundView />}
          {activeNav === "tools" && <ToolsView />}

          {activeNav !== "overview" &&
            activeNav !== "providers" &&
            activeNav !== "keys" &&
            activeNav !== "routing" &&
            activeNav !== "logs" &&
            activeNav !== "agents" &&
            activeNav !== "playground" &&
            activeNav !== "tools" && (
            <div className="mx-auto max-w-2xl rounded-lg border border-[#2A2A32] bg-[#141418] p-8 text-center">
              <h2 className="text-base font-semibold">{currentItem.label}</h2>
              <p className="mt-2 text-sm text-[#8C8A87]">
                This module is scheduled for Phase {String(currentItem.phase).padStart(2, "0")}.
                Settings and live configuration are preserved across phases.
              </p>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
