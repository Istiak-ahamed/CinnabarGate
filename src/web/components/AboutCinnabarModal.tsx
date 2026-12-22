import { ExternalLink, RefreshCw, X } from "lucide-react";

interface AboutCinnabarModalProps {
  version: string;
  updateStatus: string;
  onCheckUpdates: () => void;
  onClose: () => void;
}

export function AboutCinnabarModal({
  version,
  updateStatus,
  onCheckUpdates,
  onClose,
}: AboutCinnabarModalProps) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-xl border border-[#2A2A32] bg-[#141418] p-6 shadow-2xl">
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-[#dc4c2e] text-base font-bold text-[#F3F1EE]">
              CG
            </div>
            <div>
              <h2 className="text-lg font-semibold text-[#F3F1EE]">CinnabarGate</h2>
              <div className="text-xs text-[#8C8A87]">v{version} · Local-First LLM Gateway</div>
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded p-1 text-[#8C8A87] hover:text-[#F3F1EE]">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 space-y-2 rounded-lg border border-[#2A2A32] bg-[#0B0B0D] p-4 text-xs text-[#8C8A87]">
          <div>
            <span className="text-[#F3F1EE] font-medium">Author:</span> Istiak Ahamed
          </div>
          <div>
            <span className="text-[#F3F1EE] font-medium">Ecosystem:</span> A Cinnabar Studio project —
            local-first tools for builders &amp; creators.
          </div>
          <div className="flex items-center justify-between pt-1">
            <span>Updates: <span className="text-[#F3F1EE]">{updateStatus}</span></span>
            <button
              type="button"
              onClick={onCheckUpdates}
              className="inline-flex items-center gap-1 rounded border border-[#2A2A32] bg-[#1E1E24] px-2 py-1 text-[11px] text-[#F3F1EE] hover:border-[#dc4c2e]"
            >
              <RefreshCw className="h-3 w-3" /> Check
            </button>
          </div>
        </div>

        <div className="mt-5 flex flex-wrap gap-2">
          <a
            href="https://github.com/Istiak-ahamed/CinnabarGate"
            target="_blank"
            rel="noreferrer"
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded bg-[#dc4c2e] px-3 py-2 text-xs font-medium text-[#F3F1EE] hover:bg-[#e8532e]"
          >
            Support Cinnabar on GitHub <ExternalLink className="h-3.5 w-3.5" />
          </a>
          <a
            href="https://github.com/Istiak-ahamed/CinnabarGate/issues"
            target="_blank"
            rel="noreferrer"
            className="rounded border border-[#2A2A32] bg-[#1E1E24] px-3 py-2 text-xs text-[#F3F1EE] hover:border-[#dc4c2e]"
          >
            Report Bug
          </a>
          <a
            href="https://github.com/Istiak-ahamed/CinnabarGate/releases"
            target="_blank"
            rel="noreferrer"
            className="rounded border border-[#2A2A32] bg-[#1E1E24] px-3 py-2 text-xs text-[#F3F1EE] hover:border-[#dc4c2e]"
          >
            Release Notes
          </a>
        </div>
      </div>
    </div>
  );
}
