import { X } from "lucide-react";

export interface ToastItem {
  id: string;
  message: string;
  tone: "ok" | "warn" | "error";
}

interface ToastCenterProps {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}

export function ToastCenter({ toasts, onDismiss }: ToastCenterProps) {
  if (toasts.length === 0) return null;
  return (
    <div className="fixed bottom-11 right-4 z-50 flex max-w-sm flex-col gap-2">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`flex items-start justify-between gap-3 rounded-lg border px-3.5 py-2.5 text-xs shadow-lg ${
            t.tone === "ok"
              ? "border-[#2E9E6B]/50 bg-[#141418] text-[#F3F1EE]"
              : t.tone === "warn"
                ? "border-[#D99A2B]/50 bg-[#141418] text-[#F3F1EE]"
                : "border-[#e8532e]/60 bg-[#141418] text-[#F3F1EE]"
          }`}
        >
          <span>{t.message}</span>
          <button
            type="button"
            onClick={() => onDismiss(t.id)}
            className="shrink-0 text-[#8C8A87] hover:text-[#F3F1EE]"
            aria-label="Dismiss notification"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}
