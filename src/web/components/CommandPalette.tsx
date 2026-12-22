import { useState } from "react";
import { Search, X } from "lucide-react";
import type { NavSection } from "../../core/types";

interface CommandItem {
  id: string;
  label: string;
  category: string;
  action: () => void;
}

interface CommandPaletteProps {
  onNavigate: (s: NavSection) => void;
  onOpenAddKey: () => void;
  onOpenAbout: () => void;
  onOpenFaq: () => void;
  onClearPressure: () => void;
  onClose: () => void;
}

export function CommandPalette(props: CommandPaletteProps) {
  const [query, setQuery] = useState("");
  const items: CommandItem[] = [
    { id: "home", label: "Go to Home (Command Deck)", category: "Navigation", action: () => props.onNavigate("overview") },
    { id: "providers", label: "Go to Models & Providers", category: "Navigation", action: () => props.onNavigate("providers") },
    { id: "keys", label: "Go to API Keys & Vault", category: "Navigation", action: () => props.onNavigate("keys") },
    { id: "routing", label: "Go to Routing & Chains", category: "Navigation", action: () => props.onNavigate("routing") },
    { id: "logs", label: "Go to Analytics & Logs", category: "Navigation", action: () => props.onNavigate("logs") },
    { id: "agents", label: "Go to Coding Agents (21)", category: "Navigation", action: () => props.onNavigate("agents") },
    { id: "playground", label: "Go to Playground & Compare", category: "Navigation", action: () => props.onNavigate("playground") },
    { id: "tools", label: "Go to Local Tools", category: "Navigation", action: () => props.onNavigate("tools") },
    { id: "settings", label: "Go to Settings & Updates", category: "Navigation", action: () => props.onNavigate("settings") },
    { id: "add-key", label: "Add Provider Key (3-Tab Modal)", category: "Action", action: props.onOpenAddKey },
    { id: "clear", label: "Clear Router Pressure / Cooldowns", category: "Action", action: props.onClearPressure },
    { id: "faq", label: "Open FAQ & providers.user.json Docs", category: "Help", action: props.onOpenFaq },
    { id: "about", label: "About & Support Cinnabar", category: "Help", action: props.onOpenAbout },
  ];

  const q = query.trim().toLowerCase();
  const filtered = q ? items.filter((i) => i.label.toLowerCase().includes(q) || i.category.toLowerCase().includes(q)) : items;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/70 pt-24 backdrop-blur-sm">
      <div className="w-full max-w-lg overflow-hidden rounded-xl border border-[#2A2A32] bg-[#141418] shadow-2xl">
        <div className="flex items-center gap-2 border-b border-[#2A2A32] px-4 py-3">
          <Search className="h-4 w-4 text-[#8C8A87]" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Type a command or page..."
            className="flex-1 bg-transparent text-sm text-[#F3F1EE] placeholder:text-[#8C8A87] focus:outline-none"
          />
          <button type="button" onClick={props.onClose} className="text-[#8C8A87] hover:text-[#F3F1EE]">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="max-h-72 overflow-y-auto py-1">
          {filtered.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                props.onClose();
                item.action();
              }}
              className="flex w-full items-center justify-between px-4 py-2 text-left text-xs text-[#F3F1EE] hover:bg-[#dc4c2e]/15 hover:text-[#e8532e]"
            >
              <span>{item.label}</span>
              <span className="text-[10px] text-[#8C8A87]">{item.category}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
