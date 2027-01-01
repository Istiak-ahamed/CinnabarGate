# Contributing to CinnabarGate

Thank you for your interest in contributing to **CinnabarGate** — the local-first, open-source OpenAI & Anthropic LLM Gateway! Every bug report, provider preset, coding agent configurator, doc fix, and security improvement helps make the project better for everyone.

---

## Quick Development Setup

**Prerequisites:** Node.js **22.13+** (Node **24 LTS** recommended — uses native `node:sqlite`, zero Docker or native build tools required).

```bash
git clone https://github.com/Istiak-ahamed/CinnabarGate.git
cd CinnabarGate
npm install
cp .env.example .env

# Run checks
npm run typecheck
npm test
npm run build
```

To hack on the server and web dashboard together with hot reload:
```bash
# Terminal 1 — Gateway API (http://127.0.0.1:4100)
npm run dev

# Terminal 2 — Vite Dashboard (http://127.0.0.1:5173, proxies /api, /v1, /health)
npm run dev:web
```

---

## Repository Layout

| Path | Responsibility |
| :--- | :--- |
| `src/core/` | Shared schemas, provider catalog (`providers.ts`, `catalog-extra.ts`), coding agent specs (`agents.ts`), crypto, protocol translation, routing, pricing, tokenizer |
| `src/server/` | Hono HTTP gateway (`app.ts`, `index.ts`), proxy (`proxy.ts`), SQLite logger (`logger.ts`), circuit breaker (`resilience.ts`), encrypted key vault (`keyManager.ts`), and route handlers (`routes/`) |
| `src/web/` | React 19 + Tailwind CSS v4 dashboard UI |
| `electron/` | Electron desktop shell, system tray, splash screen, and auto-updater (`main.cjs`, `preload.cjs`) |
| `packages/sdk/` | Official TypeScript/Node.js SDK (`@cinnabargate/sdk`) |
| `packages/cli/` | Official CLI (`@cinnabargate/cli`) |
| `tests/` | Vitest unit & integration test suite |

---

## Great First Contributions

Looking for an easy, high-impact first PR? Check issues labeled [`good first issue`](https://github.com/Istiak-ahamed/CinnabarGate/labels/good%20first%20issue) or try one of these:

1. **Add an LLM or Search Provider Preset**
   - Add a verified preset in `src/core/providers.ts` (or `src/core/catalog-extra.ts`) following `ProviderPresetSchema`.
   - Use real official base URLs and docs URLs. Set `monthlyTokenLimit: null` if quotas are unpublished or dynamic (never invent quota numbers).
   - Add/update assertions in `tests/providers.test.ts`.
2. **Add a Coding Agent Auto-Configurator**
   - Add an entry to `AGENT_SPECS` and patching logic in `src/core/agents.ts`.
   - Add a temp-directory round-trip test (preview → apply with `.bak` → restore) in `tests/agents.test.ts`.
3. **Cross-Platform Desktop Packaging (macOS / Linux)**
   - Help extend `electron-builder.yml` and `electron/main.cjs` for macOS `.dmg` and Linux `.AppImage` / `.deb`.
4. **Tests, Security Hardening & Docs**
   - Strengthen edge-case tests under `tests/` (always use temp directories or `:memory:` SQLite — never write to the developer's real home directory!).

---

## Coding Guidelines

1. **Zero fake data:** Never commit real or fake API keys, mock quota numbers, hardcoded dummy LLM responses, or invented URLs.
2. **Localhost-first security:** Keep `127.0.0.1:4100` as the default bind address and respect existing config options (`HOST`, `PORT`, `CORS_ORIGIN`).
3. **Design identity (Obsidian + Cinnabar):** Keep UI changes strictly within Obsidian (`#0B0B0D`, `#141418`, `#1E1E24`, border `#2A2A32`) and Cinnabar (`#E34234`, hover `#C83428`), with `#2E9E6B` online and `#D99A2B` warning states.
4. **Isolated tests:** Unit tests must never modify files outside `os.tmpdir()`. Pass temp dirs / injected dependencies into `createApp` or constructors.
5. **Small, focused PRs:** Keep PRs scoped to one feature or fix, and ensure `npm run typecheck`, `npm test`, and `npm run build` all pass cleanly.

---

## Pull Request Process

1. Fork the repo and create a branch from `main` (e.g. `feat/add-provider-foo` or `fix/cors-preflight`).
2. Make your changes and add/update Vitest tests under `tests/`.
3. Run `npm run typecheck && npm test && npm run build`.
4. Open a PR using the template and link any related issue. GitHub Actions CI will automatically verify your branch.

Thank you for helping grow CinnabarGate!
