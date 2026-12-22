import { useState } from "react";
import { ArrowRight, CheckCircle2, Copy, KeyRound, Rocket, Server, X } from "lucide-react";
import type { NavSection } from "../../core/types";

interface OnboardingModalProps {
  baseUrl: string;
  onClose: () => void;
  onNavigate: (section: NavSection) => void;
}

export function OnboardingModal({ baseUrl, onClose, onNavigate }: OnboardingModalProps) {
  const [step, setStep] = useState(0);
  const [copied, setCopied] = useState(false);

  const steps = [
    {
      title: "Welcome to CinnabarGate",
      icon: Rocket,
      body: (
        <div className="space-y-3 text-sm text-[#8C8A87]">
          <p>
            CinnabarGate is your <span className="text-[#F3F1EE]">local-first OpenAI &amp; Anthropic LLM gateway</span>.
            Everything runs on <span className="font-mono text-[#F3F1EE]">{baseUrl}</span> with local SQLite logging
            and AES-256-GCM key encryption.
          </p>
          <p>
            Use one endpoint and scoped <span className="font-mono text-[#F3F1EE]">cg-…</span> virtual keys across
            every coding agent, app, and SDK.
          </p>
        </div>
      ),
    },
    {
      title: "Connect a Provider",
      icon: Server,
      body: (
        <div className="space-y-3 text-sm text-[#8C8A87]">
          <div className="flex items-start gap-2.5 rounded-md border border-[#2E9E6B]/40 bg-[#2E9E6B]/10 p-3 text-xs text-[#F3F1EE]">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#2E9E6B]" />
            <div>
              <strong>Pollinations AI</strong> is already enabled out of the box (keyless) — no API key needed to
              test your first completion.
            </div>
          </div>
          <p>
            Add free-tier keys (Groq, Cerebras, OpenRouter, Gemini, Mistral) in{" "}
            <span className="text-[#F3F1EE]">API Keys</span> to unlock up to{" "}
            <strong className="text-[#F3F1EE]">78M+ published tokens/month</strong> and automatic failover.
          </p>
          <button
            type="button"
            onClick={() => {
              onClose();
              onNavigate("keys");
            }}
            className="inline-flex items-center gap-1.5 rounded border border-[#2A2A32] bg-[#1E1E24] px-3 py-1.5 text-xs text-[#F3F1EE] hover:border-[#E34234]"
          >
            <KeyRound className="h-3.5 w-3.5 text-[#E34234]" /> Go to API Keys later
          </button>
        </div>
      ),
    },
    {
      title: "Connect a Coding Agent or SDK",
      icon: Copy,
      body: (
        <div className="space-y-3 text-sm text-[#8C8A87]">
          <p>
            Point OpenCode, Claude Code, Cline, Codex CLI, Continue, or Aider straight to CinnabarGate — our
            <span className="text-[#F3F1EE]"> Agents</span> tab creates automatic <code className="text-[#F3F1EE]">.bak</code>{" "}
            backups and shows a full diff preview first.
          </p>
          <div className="flex items-center justify-between rounded border border-[#2A2A32] bg-[#0B0B0D] px-3 py-2 font-mono text-xs text-[#F3F1EE]">
            <span>{baseUrl}/v1</span>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard.writeText(`${baseUrl}/v1`);
                setCopied(true);
                window.setTimeout(() => setCopied(false), 1500);
              }}
              className="text-[#E34234] hover:underline"
            >
              {copied ? "Copied!" : "Copy URL"}
            </button>
          </div>
        </div>
      ),
    },
    {
      title: "You’re Ready!",
      icon: CheckCircle2,
      body: (
        <div className="space-y-3 text-sm text-[#8C8A87]">
          <p>
            Land on the CinnabarGate Command Deck to monitor live gateway status, monthly token budget,
            and jump into the streaming Playground.
          </p>
          <p className="text-xs">
            You can replay this guide anytime via <span className="text-[#F3F1EE]">Replay Tutorial</span> in the
            homepage header or Settings.
          </p>
        </div>
      ),
    },
  ];

  const current = steps[step];
  const Icon = current.icon;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="w-full max-w-lg rounded-xl border border-[#2A2A32] bg-[#141418] p-6 shadow-2xl">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-md bg-[rgba(227,66,52,0.12)] text-[#E34234]">
              <Icon className="h-4 w-4" />
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-wider text-[#8C8A87]">
                Step {step + 1} of {steps.length}
              </div>
              <h2 className="text-base font-semibold text-[#F3F1EE]">{current.title}</h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-[#8C8A87] hover:bg-[#1E1E24] hover:text-[#F3F1EE]"
            aria-label="Skip tutorial"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5">{current.body}</div>

        <div className="mt-6 flex items-center justify-between">
          <div className="flex gap-1.5">
            {steps.map((_, i) => (
              <span
                key={i}
                className={`h-1.5 rounded-full transition-all ${
                  i === step ? "w-6 bg-[#E34234]" : "w-1.5 bg-[#2A2A32]"
                }`}
              />
            ))}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 text-xs text-[#8C8A87] hover:text-[#F3F1EE]"
            >
              Skip
            </button>
            {step < steps.length - 1 ? (
              <button
                type="button"
                onClick={() => setStep((s) => s + 1)}
                className="inline-flex items-center gap-1 rounded bg-[#E34234] px-3.5 py-1.5 text-xs font-medium text-[#F3F1EE] hover:bg-[#C83428]"
              >
                Next <ArrowRight className="h-3.5 w-3.5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="rounded bg-[#E34234] px-3.5 py-1.5 text-xs font-medium text-[#F3F1EE] hover:bg-[#C83428]"
              >
                Finish
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
