import { useEffect, useState } from "react";
import { X } from "lucide-react";

interface UserProvidersModalProps {
  onClose: () => void;
  onSaved: (msg: string) => void;
}

export function UserProvidersModal({ onClose, onSaved }: UserProvidersModalProps) {
  const [filePath, setFilePath] = useState("");
  const [content, setContent] = useState('{\n  "providers": []\n}');
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    void fetch("/api/settings/user-providers")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { path: string; content: string; error: string | null } | null) => {
        if (d) {
          setFilePath(d.path);
          setContent(d.content);
          setErr(d.error);
        }
      });
  }, []);

  async function save() {
    setErr(null);
    const res = await fetch("/api/settings/user-providers", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content }),
    });
    const data = (await res.json()) as { error?: { message: string } | string; loaded?: number };
    if (!res.ok) {
      setErr(typeof data.error === "string" ? data.error : data.error?.message ?? "Save failed");
      return;
    }
    onSaved(`Reloaded providers.user.json (${data.loaded ?? 0} provider(s))`);
    onClose();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="w-full max-w-2xl rounded-xl border border-[#2A2A32] bg-[#141418] p-5 shadow-2xl">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-[#F3F1EE]">Developer: Edit providers.user.json</h2>
            <div className="font-mono text-[10px] text-[#8C8A87]">{filePath}</div>
          </div>
          <button type="button" onClick={onClose} className="text-[#8C8A87] hover:text-[#F3F1EE]">
            <X className="h-4 w-4" />
          </button>
        </div>

        {err && (
          <div className="mt-3 rounded border border-[#e8532e]/50 bg-[#dc4c2e]/10 px-3 py-2 text-xs text-[#e8532e]">
            {err}
          </div>
        )}

        <textarea
          rows={14}
          value={content}
          onChange={(e) => setContent(e.target.value)}
          className="mt-3 w-full rounded border border-[#2A2A32] bg-[#0B0B0D] p-3 font-mono text-xs text-[#F3F1EE]"
        />

        <div className="mt-3 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-[#2A2A32] px-3 py-1.5 text-xs text-[#8C8A87] hover:text-[#F3F1EE]"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void save()}
            className="rounded bg-[#dc4c2e] px-3 py-1.5 text-xs font-medium text-[#F3F1EE] hover:bg-[#e8532e]"
          >
            Save &amp; Reload
          </button>
        </div>
      </div>
    </div>
  );
}
