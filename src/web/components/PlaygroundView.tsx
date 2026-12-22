import { useEffect, useRef, useState, type FormEvent } from "react";
import { Globe, Send, Square, Trash2 } from "lucide-react";

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  provider?: string;
  latencyMs?: number;
}

export function PlaygroundView() {
  const [models, setModels] = useState<string[]>(["cinnabar/auto", "cinnabar/auto-free"]);
  const [model, setModel] = useState("cinnabar/auto");
  const [systemPrompt, setSystemPrompt] = useState("You are a concise, helpful assistant.");
  const [temperature, setTemperature] = useState(0.7);
  const [topP, setTopP] = useState(1);
  const [maxTokens, setMaxTokens] = useState(512);
  const [stream, setStream] = useState(true);
  const [webSearch, setWebSearch] = useState(false);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    void fetch("/v1/models")
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { data?: Array<{ id: string }> } | null) => {
        if (data?.data && data.data.length > 0) {
          const ids = data.data.map((m) => m.id);
          setModels(ids);
          if (!ids.includes(model)) setModel(ids[0]);
        }
      })
      .catch(() => undefined);
  }, []);

  async function handleSend(e: FormEvent) {
    e.preventDefault();
    const prompt = input.trim();
    if (!prompt || busy) return;

    setError(null);
    setInput("");
    const nextMessages: ChatMessage[] = [...messages, { role: "user", content: prompt }];
    setMessages(nextMessages);
    setBusy(true);

    const controller = new AbortController();
    abortRef.current = controller;
    const start = Date.now();
    const effectiveModel = webSearch && !model.endsWith(":online") ? `${model}:online` : model;

    try {
      const apiMessages = [
        ...(systemPrompt.trim() ? [{ role: "system", content: systemPrompt.trim() }] : []),
        ...nextMessages.map((m) => ({ role: m.role, content: m.content })),
      ];

      const res = await fetch("/v1/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          model: effectiveModel,
          messages: apiMessages,
          temperature,
          top_p: topP,
          max_tokens: maxTokens,
          stream,
        }),
      });

      const provider = res.headers.get("x-cinnabar-provider") ?? "unknown";
      if (!res.ok) {
        const text = await res.text();
        throw new Error(`HTTP ${res.status}: ${text}`);
      }

      if (stream && res.body) {
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let assembled = "";
        setMessages((prev) => [...prev, { role: "assistant", content: "", provider }]);

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";
          for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line.startsWith("data:")) continue;
            const payload = line.slice(5).trim();
            if (payload === "[DONE]") continue;
            try {
              const parsed = JSON.parse(payload) as {
                choices?: Array<{ delta?: { content?: string } }>;
              };
              const delta = parsed.choices?.[0]?.delta?.content ?? "";
              if (delta) {
                assembled += delta;
                setMessages((prev) => {
                  const copy = [...prev];
                  copy[copy.length - 1] = {
                    role: "assistant",
                    content: assembled,
                    provider,
                    latencyMs: Date.now() - start,
                  };
                  return copy;
                });
              }
            } catch {
              // Ignore non-JSON SSE keepalives
            }
          }
        }
      } else {
        const data = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const content = data.choices?.[0]?.message?.content ?? "";
        setMessages((prev) => [
          ...prev,
          { role: "assistant", content, provider, latencyMs: Date.now() - start },
        ]);
      }
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        setError("Stream cancelled.");
      } else {
        setError(err instanceof Error ? err.message : "Request failed");
      }
    } finally {
      abortRef.current = null;
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto grid max-w-6xl gap-4 lg:grid-cols-[1fr_280px]">
      {/* Chat pane */}
      <div className="flex min-h-[540px] flex-col rounded-lg border border-[#2A2A32] bg-[#141418]">
        <div className="flex items-center justify-between border-b border-[#2A2A32] px-4 py-3">
          <div className="text-xs text-[#8C8A87]">
            Target: <span className="font-mono text-[#F3F1EE]">{model}</span>
            {webSearch && <span className="ml-2 text-[#D99A2B]">(:online)</span>}
          </div>
          <button
            type="button"
            onClick={() => {
              setMessages([]);
              setError(null);
            }}
            className="inline-flex items-center gap-1 text-xs text-[#8C8A87] hover:text-[#E34234]"
          >
            <Trash2 className="h-3.5 w-3.5" /> Clear
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-4">
          {messages.length === 0 && (
            <div className="py-12 text-center text-xs text-[#8C8A87]">
              Send a message to test live routing through `/v1/chat/completions`.
            </div>
          )}
          {messages.map((m, idx) => (
            <div
              key={idx}
              className={`rounded-md border p-3 text-sm ${
                m.role === "user"
                  ? "ml-8 border-[#E34234]/30 bg-[rgba(227,66,52,0.12)]"
                  : "mr-8 border-[#2A2A32] bg-[#1E1E24]"
              }`}
            >
              <div className="mb-1 flex items-center justify-between text-[10px] uppercase tracking-wider text-[#8C8A87]">
                <span>{m.role}</span>
                {m.provider && (
                  <span>
                    {m.provider}
                    {m.latencyMs !== undefined ? ` · ${m.latencyMs}ms` : ""}
                  </span>
                )}
              </div>
              <div className="whitespace-pre-wrap text-[#F3F1EE]">{m.content}</div>
            </div>
          ))}
          {error && (
            <div className="rounded border border-[#E34234]/40 bg-[rgba(227,66,52,0.12)] p-2.5 text-xs text-[#E34234]">
              {error}
            </div>
          )}
        </div>

        <form onSubmit={(e) => void handleSend(e)} className="flex gap-2 border-t border-[#2A2A32] p-3">
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask something..."
            className="flex-1 rounded border border-[#2A2A32] bg-[#0B0B0D] px-3 py-2 text-sm text-[#F3F1EE] focus:border-[#E34234] focus:outline-none"
          />
          {busy ? (
            <button
              type="button"
              onClick={() => abortRef.current?.abort()}
              className="inline-flex items-center gap-1.5 rounded border border-[#E34234] px-3 py-2 text-xs font-medium text-[#E34234]"
            >
              <Square className="h-3.5 w-3.5" /> Stop
            </button>
          ) : (
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded bg-[#E34234] px-3 py-2 text-xs font-medium text-[#F3F1EE] hover:bg-[#C83428]"
            >
              <Send className="h-3.5 w-3.5" /> Send
            </button>
          )}
        </form>
      </div>

      {/* Controls pane */}
      <aside className="space-y-4 rounded-lg border border-[#2A2A32] bg-[#141418] p-4 text-xs">
        <div>
          <label className="block text-[#8C8A87]">Model</label>
          <select
            value={model}
            onChange={(e) => setModel(e.target.value)}
            className="mt-1 w-full rounded border border-[#2A2A32] bg-[#0B0B0D] px-2.5 py-2 font-mono text-xs text-[#F3F1EE]"
          >
            {models.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[#8C8A87]">System Prompt</label>
          <textarea
            rows={4}
            value={systemPrompt}
            onChange={(e) => setSystemPrompt(e.target.value)}
            className="mt-1 w-full rounded border border-[#2A2A32] bg-[#0B0B0D] p-2 text-xs text-[#F3F1EE]"
          />
        </div>

        <label className="block">
          <div className="flex justify-between text-[#8C8A87]">
            <span>Temperature</span>
            <span className="text-[#F3F1EE]">{temperature}</span>
          </div>
          <input
            type="range"
            min={0}
            max={2}
            step={0.1}
            value={temperature}
            onChange={(e) => setTemperature(Number(e.target.value))}
            className="mt-1 w-full accent-[#E34234]"
          />
        </label>

        <label className="block">
          <div className="flex justify-between text-[#8C8A87]">
            <span>Top P</span>
            <span className="text-[#F3F1EE]">{topP}</span>
          </div>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={topP}
            onChange={(e) => setTopP(Number(e.target.value))}
            className="mt-1 w-full accent-[#E34234]"
          />
        </label>

        <div>
          <label className="block text-[#8C8A87]">Max Tokens</label>
          <input
            type="number"
            min={16}
            max={8192}
            value={maxTokens}
            onChange={(e) => setMaxTokens(Number(e.target.value))}
            className="mt-1 w-full rounded border border-[#2A2A32] bg-[#0B0B0D] px-2.5 py-1.5 text-xs text-[#F3F1EE]"
          />
        </div>

        <label className="flex items-center gap-2 text-[#F3F1EE]">
          <input
            type="checkbox"
            checked={stream}
            onChange={(e) => setStream(e.target.checked)}
            className="accent-[#E34234]"
          />
          Stream SSE responses
        </label>

        <label className="flex items-center gap-2 text-[#F3F1EE]">
          <input
            type="checkbox"
            checked={webSearch}
            onChange={(e) => setWebSearch(e.target.checked)}
            className="accent-[#E34234]"
          />
          <Globe className="h-3.5 w-3.5 text-[#D99A2B]" />
          Web search (`:online`)
        </label>
      </aside>
    </div>
  );
}
