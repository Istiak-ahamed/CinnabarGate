import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { estimateSavingsUsd } from "../core/pricing.js";
import { PROVIDER_PRESETS } from "../core/providers.js";

const PROVIDER_GROUPS = new Map(PROVIDER_PRESETS.map((p) => [p.id, p.group]));

export interface RequestLogEntry {
  id?: number;
  timestamp: string;
  method: string;
  path: string;
  providerId: string;
  model: string;
  statusCode: number;
  latencyMs: number;
  ttftMs?: number;
  inputTokens: number;
  outputTokens: number;
  agent?: string;
  clientIp?: string;
  attempts?: number;
  canceled?: boolean;
  guardReason?: string | null;
  errorMessage?: string | null;
}

export interface LogMetrics {
  totalRequests: number;
  errorRequests: number;
  successRate: number;
  errorRate: number;
  avgLatencyMs: number;
  p95LatencyMs: number;
  avgTtftMs: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  estSavingsUsd: number;
  byProvider: Array<{
    providerId: string;
    requests: number;
    errors: number;
    avgLatencyMs: number;
    p95LatencyMs: number;
    avgTtftMs: number;
    totalTokens: number;
  }>;
  byModel: Array<{
    model: string;
    providerId: string;
    requests: number;
    errors: number;
    savedUsd: number;
  }>;
  byAgent: Array<{ agent: string; requests: number }>;
  errorsByType: Array<{ type: string; count: number }>;
  timeSeries: Array<{
    bucket: string;
    success: number;
    errors: number;
    inputTokens: number;
    outputTokens: number;
  }>;
}

function percentile95(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1);
  return Math.round(sorted[idx]);
}

function windowToIsoCutoff(window?: string): string | null {
  const now = Date.now();
  switch (window) {
    case "24h":
      return new Date(now - 24 * 60 * 60 * 1000).toISOString();
    case "7d":
      return new Date(now - 7 * 24 * 60 * 60 * 1000).toISOString();
    case "30d":
      return new Date(now - 30 * 24 * 60 * 60 * 1000).toISOString();
    case "90d":
      return new Date(now - 90 * 24 * 60 * 60 * 1000).toISOString();
    default:
      return null;
  }
}

export class RequestLogger {
  private readonly db: DatabaseSync;

  constructor(dbPath = ":memory:") {
    if (dbPath !== ":memory:") {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.init();
  }

  private init(): void {
    this.db.exec(`
      PRAGMA busy_timeout = 5000;
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS request_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        timestamp TEXT NOT NULL,
        method TEXT NOT NULL,
        path TEXT NOT NULL,
        provider_id TEXT NOT NULL,
        model TEXT NOT NULL,
        status_code INTEGER NOT NULL,
        latency_ms INTEGER NOT NULL,
        input_tokens INTEGER NOT NULL DEFAULT 0,
        output_tokens INTEGER NOT NULL DEFAULT 0,
        error_message TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_request_logs_ts ON request_logs(timestamp DESC);
      CREATE INDEX IF NOT EXISTS idx_request_logs_provider ON request_logs(provider_id);
    `);

    // Safe additive schema migrations for existing v1.0.0 databases
    const extraCols = [
      ["ttft_ms", "INTEGER DEFAULT 0"],
      ["agent", "TEXT DEFAULT 'unknown'"],
      ["client_ip", "TEXT DEFAULT '127.0.0.1'"],
      ["attempts", "INTEGER DEFAULT 1"],
      ["canceled", "INTEGER DEFAULT 0"],
      ["guard_reason", "TEXT"],
    ];
    for (const [col, def] of extraCols) {
      try {
        this.db.exec(`ALTER TABLE request_logs ADD COLUMN ${col} ${def};`);
      } catch {
        // Column already exists
      }
    }
  }

  log(entry: RequestLogEntry): void {
    const stmt = this.db.prepare(`
      INSERT INTO request_logs (
        timestamp, method, path, provider_id, model,
        status_code, latency_ms, ttft_ms, input_tokens, output_tokens,
        agent, client_ip, attempts, canceled, guard_reason, error_message
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    stmt.run(
      entry.timestamp,
      entry.method,
      entry.path,
      entry.providerId,
      entry.model,
      entry.statusCode,
      Math.max(0, Math.round(entry.latencyMs)),
      Math.max(0, Math.round(entry.ttftMs ?? entry.latencyMs)),
      Math.max(0, Math.round(entry.inputTokens)),
      Math.max(0, Math.round(entry.outputTokens)),
      entry.agent ?? "unknown",
      entry.clientIp ?? "127.0.0.1",
      Math.max(1, Math.round(entry.attempts ?? 1)),
      entry.canceled ? 1 : 0,
      entry.guardReason ?? null,
      entry.errorMessage ?? null,
    );
  }

  list(options?: {
    limit?: number;
    providerId?: string;
    filter?: "all" | "success" | "errors" | "canceled";
  }): RequestLogEntry[] {
    const limit = Math.min(Math.max(options?.limit ?? 100, 1), 1000);
    const clauses: string[] = [];
    const params: Array<string | number> = [];

    if (options?.providerId) {
      clauses.push("provider_id = ?");
      params.push(options.providerId);
    }
    if (options?.filter === "success") {
      clauses.push("status_code < 400 AND canceled = 0");
    } else if (options?.filter === "errors") {
      clauses.push("status_code >= 400");
    } else if (options?.filter === "canceled") {
      clauses.push("canceled = 1");
    }

    const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
    const stmt = this.db.prepare(`
      SELECT id, timestamp, method, path, provider_id, model,
             status_code, latency_ms, ttft_ms, input_tokens, output_tokens,
             agent, client_ip, attempts, canceled, guard_reason, error_message
      FROM request_logs
      ${where}
      ORDER BY id DESC
      LIMIT ?
    `);
    return (stmt.all(...params, limit) as Array<Record<string, unknown>>).map((r) => this.mapRow(r));
  }

  private mapRow(row: Record<string, unknown>): RequestLogEntry {
    return {
      id: Number(row.id),
      timestamp: String(row.timestamp),
      method: String(row.method),
      path: String(row.path),
      providerId: String(row.provider_id),
      model: String(row.model),
      statusCode: Number(row.status_code),
      latencyMs: Number(row.latency_ms),
      ttftMs: Number(row.ttft_ms ?? 0),
      inputTokens: Number(row.input_tokens),
      outputTokens: Number(row.output_tokens),
      agent: row.agent ? String(row.agent) : "unknown",
      clientIp: row.client_ip ? String(row.client_ip) : "127.0.0.1",
      attempts: Number(row.attempts ?? 1),
      canceled: Boolean(row.canceled),
      guardReason: row.guard_reason ? String(row.guard_reason) : null,
      errorMessage: row.error_message ? String(row.error_message) : null,
    };
  }

  getMetrics(window?: string): LogMetrics {
    const cutoff = windowToIsoCutoff(window);
    const stmt = cutoff
      ? this.db.prepare(`
          SELECT timestamp, provider_id, model, status_code, latency_ms, ttft_ms,
                 input_tokens, output_tokens, agent
          FROM request_logs
          WHERE timestamp >= ?
          ORDER BY id ASC
        `)
      : this.db.prepare(`
          SELECT timestamp, provider_id, model, status_code, latency_ms, ttft_ms,
                 input_tokens, output_tokens, agent
          FROM request_logs
          ORDER BY id ASC
        `);

    const rows = (cutoff ? stmt.all(cutoff) : stmt.all()) as Array<Record<string, unknown>>;
    const totalRequests = rows.length;
    let errorRequests = 0;
    let totalLatency = 0;
    let totalTtft = 0;
    let totalInputTokens = 0;
    let totalOutputTokens = 0;
    let estSavingsUsd = 0;
    const latencies: number[] = [];

    const byProviderMap = new Map<
      string,
      { requests: number; errors: number; latencies: number[]; ttftSum: number; tokens: number }
    >();
    const byModelMap = new Map<string, { providerId: string; requests: number; errors: number; savedUsd: number }>();
    const byAgentMap = new Map<string, number>();
    const errorTypeMap = new Map<string, number>();
    const seriesMap = new Map<string, { success: number; errors: number; inputTokens: number; outputTokens: number }>();

    for (const r of rows) {
      const status = Number(r.status_code);
      const isErr = status >= 400;
      const lat = Number(r.latency_ms);
      const ttft = Number(r.ttft_ms ?? lat);
      const inTok = Number(r.input_tokens);
      const outTok = Number(r.output_tokens);
      const pid = String(r.provider_id);
      const model = String(r.model);
      const agent = String(r.agent ?? "unknown");
      const ts = String(r.timestamp);
      const bucket = ts.slice(0, 13) + ":00";

      if (isErr) {
        errorRequests += 1;
        const errKey = status === 429 ? "429" : status === 503 ? "503" : "Other";
        errorTypeMap.set(errKey, (errorTypeMap.get(errKey) ?? 0) + 1);
      }
      totalLatency += lat;
      totalTtft += ttft;
      latencies.push(lat);
      totalInputTokens += inTok;
      totalOutputTokens += outTok;

      // Paid and unknown providers cost the user money, so they never count as savings.
      const savings = estimateSavingsUsd(
        PROVIDER_GROUPS.get(pid) ?? "custom",
        model,
        inTok,
        outTok,
      );
      estSavingsUsd += savings;

      const pm = byProviderMap.get(pid) ?? { requests: 0, errors: 0, latencies: [], ttftSum: 0, tokens: 0 };
      pm.requests += 1;
      if (isErr) pm.errors += 1;
      pm.latencies.push(lat);
      pm.ttftSum += ttft;
      pm.tokens += inTok + outTok;
      byProviderMap.set(pid, pm);

      const mm = byModelMap.get(model) ?? { providerId: pid, requests: 0, errors: 0, savedUsd: 0 };
      mm.requests += 1;
      if (isErr) mm.errors += 1;
      mm.savedUsd += savings;
      byModelMap.set(model, mm);

      byAgentMap.set(agent, (byAgentMap.get(agent) ?? 0) + 1);

      const sb = seriesMap.get(bucket) ?? { success: 0, errors: 0, inputTokens: 0, outputTokens: 0 };
      if (isErr) sb.errors += 1;
      else sb.success += 1;
      sb.inputTokens += inTok;
      sb.outputTokens += outTok;
      seriesMap.set(bucket, sb);
    }

    const errorRate = totalRequests > 0 ? Number((errorRequests / totalRequests).toFixed(4)) : 0;

    return {
      totalRequests,
      errorRequests,
      successRate: totalRequests > 0 ? Number((1 - errorRate).toFixed(4)) : 0,
      errorRate,
      avgLatencyMs: totalRequests > 0 ? Math.round(totalLatency / totalRequests) : 0,
      p95LatencyMs: percentile95(latencies),
      avgTtftMs: totalRequests > 0 ? Math.round(totalTtft / totalRequests) : 0,
      totalInputTokens,
      totalOutputTokens,
      estSavingsUsd: Number(estSavingsUsd.toFixed(4)),
      byProvider: [...byProviderMap.entries()].map(([providerId, m]) => ({
        providerId,
        requests: m.requests,
        errors: m.errors,
        avgLatencyMs: Math.round(m.latencies.reduce((a, b) => a + b, 0) / m.requests),
        p95LatencyMs: percentile95(m.latencies),
        avgTtftMs: Math.round(m.ttftSum / m.requests),
        totalTokens: m.tokens,
      })),
      byModel: [...byModelMap.entries()].map(([model, m]) => ({
        model,
        providerId: m.providerId,
        requests: m.requests,
        errors: m.errors,
        savedUsd: Number(m.savedUsd.toFixed(4)),
      })),
      byAgent: [...byAgentMap.entries()].map(([agent, requests]) => ({ agent, requests })),
      errorsByType: [...errorTypeMap.entries()].map(([type, count]) => ({ type, count })),
      timeSeries: [...seriesMap.entries()].slice(-24).map(([bucket, s]) => ({ bucket, ...s })),
    };
  }

  clear(): void {
    this.db.exec("DELETE FROM request_logs;");
  }

  close(): void {
    this.db.close();
  }
}
