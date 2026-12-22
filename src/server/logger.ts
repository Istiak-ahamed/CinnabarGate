import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

export interface RequestLogEntry {
  id?: number;
  timestamp: string;
  method: string;
  path: string;
  providerId: string;
  model: string;
  statusCode: number;
  latencyMs: number;
  inputTokens: number;
  outputTokens: number;
  errorMessage?: string | null;
}

export interface LogMetrics {
  totalRequests: number;
  errorRequests: number;
  errorRate: number;
  avgLatencyMs: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  byProvider: Array<{
    providerId: string;
    requests: number;
    errors: number;
    avgLatencyMs: number;
    totalTokens: number;
  }>;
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
  }

  log(entry: RequestLogEntry): void {
    const stmt = this.db.prepare(`
      INSERT INTO request_logs (
        timestamp, method, path, provider_id, model,
        status_code, latency_ms, input_tokens, output_tokens, error_message
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    stmt.run(
      entry.timestamp,
      entry.method,
      entry.path,
      entry.providerId,
      entry.model,
      entry.statusCode,
      Math.max(0, Math.round(entry.latencyMs)),
      Math.max(0, Math.round(entry.inputTokens)),
      Math.max(0, Math.round(entry.outputTokens)),
      entry.errorMessage ?? null,
    );
  }

  list(options?: { limit?: number; providerId?: string }): RequestLogEntry[] {
    const limit = Math.min(Math.max(options?.limit ?? 100, 1), 1000);
    if (options?.providerId) {
      const stmt = this.db.prepare(`
        SELECT id, timestamp, method, path, provider_id, model,
               status_code, latency_ms, input_tokens, output_tokens, error_message
        FROM request_logs
        WHERE provider_id = ?
        ORDER BY id DESC
        LIMIT ?
      `);
      return (stmt.all(options.providerId, limit) as Array<Record<string, unknown>>).map(this.mapRow);
    }
    const stmt = this.db.prepare(`
      SELECT id, timestamp, method, path, provider_id, model,
             status_code, latency_ms, input_tokens, output_tokens, error_message
      FROM request_logs
      ORDER BY id DESC
      LIMIT ?
    `);
    return (stmt.all(limit) as Array<Record<string, unknown>>).map(this.mapRow);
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
      inputTokens: Number(row.input_tokens),
      outputTokens: Number(row.output_tokens),
      errorMessage: row.error_message ? String(row.error_message) : null,
    };
  }

  getMetrics(): LogMetrics {
    const totals = this.db
      .prepare(
        `SELECT
          COUNT(*) as total,
          SUM(CASE WHEN status_code >= 400 THEN 1 ELSE 0 END) as errors,
          AVG(latency_ms) as avg_latency,
          SUM(input_tokens) as in_tokens,
          SUM(output_tokens) as out_tokens
         FROM request_logs`,
      )
      .get() as Record<string, number | null>;

    const totalRequests = Number(totals.total ?? 0);
    const errorRequests = Number(totals.errors ?? 0);

    const rows = this.db
      .prepare(
        `SELECT
          provider_id,
          COUNT(*) as requests,
          SUM(CASE WHEN status_code >= 400 THEN 1 ELSE 0 END) as errors,
          AVG(latency_ms) as avg_latency,
          SUM(input_tokens + output_tokens) as total_tokens
         FROM request_logs
         GROUP BY provider_id
         ORDER BY requests DESC`,
      )
      .all() as Array<Record<string, unknown>>;

    return {
      totalRequests,
      errorRequests,
      errorRate: totalRequests > 0 ? Number((errorRequests / totalRequests).toFixed(4)) : 0,
      avgLatencyMs: Math.round(Number(totals.avg_latency ?? 0)),
      totalInputTokens: Number(totals.in_tokens ?? 0),
      totalOutputTokens: Number(totals.out_tokens ?? 0),
      byProvider: rows.map((r) => ({
        providerId: String(r.provider_id),
        requests: Number(r.requests),
        errors: Number(r.errors ?? 0),
        avgLatencyMs: Math.round(Number(r.avg_latency ?? 0)),
        totalTokens: Number(r.total_tokens ?? 0),
      })),
    };
  }

  clear(): void {
    this.db.exec("DELETE FROM request_logs;");
  }

  close(): void {
    this.db.close();
  }
}
