import { extractUsage } from "./proxy.js";

export interface StreamSummary {
  inputTokens: number;
  outputTokens: number;
  /** Milliseconds until the first bytes, or null if none arrived. */
  firstByteMs: number | null;
  /** The client stopped reading before the end. */
  canceled: boolean;
  error: string | null;
}

/**
 * Passes an SSE stream through unchanged and reports what it contained once it is over.
 * Anthropic splits usage over two events and repeats running totals, so the highest
 * value of each count is the final one.
 */
export function meterStream(
  source: ReadableStream<Uint8Array>,
  onEnd: (summary: StreamSummary) => void,
): ReadableStream<Uint8Array> {
  const reader = source.getReader();
  const decoder = new TextDecoder();
  const startedAt = Date.now();
  const summary: StreamSummary = { inputTokens: 0, outputTokens: 0, firstByteMs: null, canceled: false, error: null };
  let buffer = "";
  let ended = false;

  function end(): void {
    if (ended) return;
    ended = true;
    readLine(buffer);
    onEnd(summary);
  }

  function readLine(line: string): void {
    if (!line.startsWith("data:") || !line.includes('"usage"')) return;
    try {
      const event = JSON.parse(line.slice(5)) as { message?: unknown };
      const usage = extractUsage(event) ?? extractUsage(event.message);
      if (!usage) return;
      summary.inputTokens = Math.max(summary.inputTokens, usage.inputTokens);
      summary.outputTokens = Math.max(summary.outputTokens, usage.outputTokens);
    } catch {
      // not JSON, so nothing to count
    }
  }

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { done, value } = await reader.read();
        if (done) {
          end();
          controller.close();
          return;
        }
        summary.firstByteMs ??= Date.now() - startedAt;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() ?? "";
        lines.forEach(readLine);
        controller.enqueue(value);
      } catch (err) {
        summary.error = err instanceof Error ? err.message : "Stream failed";
        end();
        controller.error(err);
      }
    },
    cancel(reason) {
      summary.canceled = true;
      end();
      return reader.cancel(reason);
    },
  });
}
