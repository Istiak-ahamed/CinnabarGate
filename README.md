# CinnabarGate

**Local-First OpenAI & Anthropic LLM Gateway** built with Node.js, TypeScript, Hono, React 19, Vite, Tailwind CSS v4, and built-in `node:sqlite`.

- Default bind: `http://127.0.0.1:4100` (localhost-first security)
- Design identity: **Obsidian + Cinnabar** (`#0B0B0D` background, `#141418` surface, `#E34234` cinnabar accent)
- Zero mock quota numbers, zero fake API keys, zero hardcoded dummy LLM responses

## Quickstart

```bash
npm install
cp .env.example .env
npm run build
npm run start
```

Open `http://127.0.0.1:4100` for the dashboard, or send API requests straight to `http://127.0.0.1:4100/v1/*`.

## Scripts

- `npm run dev` — Run gateway server in watch mode
- `npm run dev:web` — Run Vite dev server (proxies `/health`, `/api`, `/v1` to port `4100`)
- `npm run build` — Build server TypeScript + Vite dashboard bundle
- `npm run typecheck` — Strict `tsc --noEmit` across server and web
- `npm run test` — Run Vitest unit & integration suite
- `npm run start` — Start compiled gateway server
- `node scripts/package-desktop.mjs` — Assemble real offline desktop bundle in `dist/desktop-bundle`

## Implemented Modules (Phases 01–12)

1. **Core Gateway Shell** — Hono HTTP server, Zod config schema, Obsidian + Cinnabar dashboard shell
2. **Provider Registry** — 4 groups (`keyless`, `free`, `paid`, `custom`) with live HTTP `/models` validation
3. **Encrypted Key Vault & Outbound Proxy** — AES-256-GCM upstream keys, scoped `cg-...` virtual client keys, HTTP/HTTPS/SOCKS5 proxy config with per-provider toggle
4. **Core Proxy Endpoints** — `/v1/models`, `/v1/chat/completions` (SSE streaming + abort), `/v1/responses`, `/v1/embeddings`, `/v1/messages` (Anthropic-compat)
5. **Resilience Engine** — Multi-key round-robin pool rotation, `429`/`402`/timeout failover, circuit breaker (`closed`/`open`/`half_open`), `Retry-After` parsing, live scoring
6. **Routing Engine** — 7 strategies (`manual`, `balanced`, `smartest`, `fastest`, `most_reliable`, `custom`, `decision`), fallback chain editor, and live decision simulator
7. **SQLite Logging & Analytics** — Built-in `node:sqlite` (WAL mode) storing request metadata, live metrics API, JSON export, and Logs UI
8. **Coding Agents Auto-Configurator** — Safe `diff preview -> .bak backup -> patch -> restore` for 12 coding agents (Claude Code, Cline, OpenCode, Codex CLI, Continue, Aider, Goose, Qwen Code, Roo Code, Kilo Code, Crush, DeepSeek Harness)
9. **Streaming Playground UI** — Live SSE chat, abort button, sampling controls, system prompt, and `:online` toggle
10. **Local-First Extras** — Offline BPE-style tokenizer, exact-hash & cosine semantic cache interfaces, reversible PII/secret redaction toggle, and offline OpenAPI 3.1 spec (`/openapi.json`)
11. **E2E Verification** — Automated Vitest suite + live `curl`/REST checks against keyless & open-catalog endpoints
12. **Desktop Packaging** — Electron shell (`electron/main.cjs`), brand SVG asset, and real bundle packager (`scripts/package-desktop.mjs`)

## Security Notes

- Always binds to `127.0.0.1` by default.
- Never commit `.env` or `data/`.
- Use `CINNABAR_MASTER_KEY` for persistent AES-256-GCM encryption of upstream API keys.
- Share only scoped `cg-...` virtual keys with local coding agents.
