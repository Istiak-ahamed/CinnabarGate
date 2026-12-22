import { X } from "lucide-react";

interface FaqDocsModalProps {
  onClose: () => void;
  onOpenEditor: () => void;
}

const SAMPLE_JSON = `{
  "providers": [
    {
      "id": "my-custom-llm",
      "name": "My Custom Provider",
      "group": "free",
      "baseUrl": "https://api.example.com/v1",
      "modelsPath": "/models",
      "chatPath": "/chat/completions",
      "authType": "bearer",
      "quotaLabel": "10M/mo",
      "monthlyTokenLimit": 10000000,
      "rpm": 30,
      "rpd": 1000,
      "models": ["model-a", "model-b"]
    }
  ]
}`;

export function FaqDocsModal({ onClose, onOpenEditor }: FaqDocsModalProps) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-[#2A2A32] bg-[#141418] p-6 shadow-2xl">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-[#F3F1EE]">FAQ &amp; Docs</h2>
          <button type="button" onClick={onClose} className="rounded p-1 text-[#8C8A87] hover:text-[#F3F1EE]">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-4 text-xs text-[#8C8A87]">
          <section className="rounded-lg border border-[#2A2A32] bg-[#0B0B0D] p-4">
            <h3 className="text-sm font-semibold text-[#F3F1EE]">
              How to add custom predefined providers (`providers.user.json`)
            </h3>
            <ol className="mt-2 list-decimal space-y-1.5 pl-4">
              <li>Open <code className="text-[#F3F1EE]">Tools → Developer: Edit providers.user.json</code>.</li>
              <li>Paste one or more provider entries matching the schema below.</li>
              <li>Click <strong className="text-[#F3F1EE]">Save &amp; Reload</strong> — CinnabarGate validates the JSON immediately and adds your providers with zero code changes.</li>
              <li>File location on Windows: <code className="text-[#F3F1EE]">%APPDATA%\CinnabarGate\data\providers.user.json</code></li>
            </ol>
            <pre className="mt-3 overflow-x-auto rounded border border-[#2A2A32] bg-[#141418] p-3 font-mono text-[11px] text-[#F3F1EE]">
              {SAMPLE_JSON}
            </pre>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenEditor();
              }}
              className="mt-3 rounded bg-[#dc4c2e] px-3 py-1.5 text-xs font-medium text-[#F3F1EE] hover:bg-[#e8532e]"
            >
              Open providers.user.json Editor
            </button>
          </section>

          <section className="rounded-lg border border-[#2A2A32] bg-[#0B0B0D] p-4">
            <h3 className="text-sm font-semibold text-[#F3F1EE]">Where is my data stored?</h3>
            <p className="mt-1">
              All SQLite request logs, encrypted keys, and user provider definitions stay strictly in{" "}
              <code className="text-[#F3F1EE]">%APPDATA%\CinnabarGate\data</code> (never inside{" "}
              <code className="text-[#F3F1EE]">Program Files</code> or <code className="text-[#F3F1EE]">app.asar</code>).
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
