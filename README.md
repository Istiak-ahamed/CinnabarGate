<div align="center">

<img src="./assets/banner.svg" width="100%" alt="CinnabarGate: coding agents, SDKs and the desktop app connect to one local endpoint at 127.0.0.1:4100, which routes to free, paid, local and search providers" />

# CinnabarGate

**Local-First, Open-Source OpenAI & Anthropic LLM Gateway, Smart Router, Encrypted Key Vault & Desktop Control Deck**

**[Download Desktop App (v1.2.0)](https://github.com/Istiak-ahamed/CinnabarGate/releases/latest)** · **[Quickstart](#quickstart)** · **[CLI & SDK](#cli--typescript-sdk)** · **[Contributing](./CONTRIBUTING.md)** · **[Discussions](https://github.com/Istiak-ahamed/CinnabarGate/discussions)** · **[Good First Issues](https://github.com/Istiak-ahamed/CinnabarGate/labels/good%20first%20issue)**

[![CI](https://img.shields.io/github/actions/workflow/status/Istiak-ahamed/CinnabarGate/ci.yml?branch=main&label=CI&style=flat-square)](https://github.com/Istiak-ahamed/CinnabarGate/actions/workflows/ci.yml)
[![Latest Release](https://img.shields.io/github/v/release/Istiak-ahamed/CinnabarGate?color=dc4c2e&label=release&style=flat-square)](https://github.com/Istiak-ahamed/CinnabarGate/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-2E9E6B?style=flat-square)](./LICENSE)
[![Platform: Windows | macOS | Linux | Docker](https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux%20%7C%20Docker-141418?style=flat-square)](https://github.com/Istiak-ahamed/CinnabarGate/releases)
[![Providers](https://img.shields.io/badge/providers-104-dc4c2e?style=flat-square)](#supported-providers--unified-search)
[![Coding Agents](https://img.shields.io/badge/coding%20agents-25-1E1E24?style=flat-square)](#one-click-coding-agent-auto-configurator)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-2E9E6B?style=flat-square)](./CONTRIBUTING.md)
[![GitHub Stars](https://img.shields.io/github/stars/Istiak-ahamed/CinnabarGate?style=flat-square&color=dc4c2e)](https://github.com/Istiak-ahamed/CinnabarGate/stargazers)

</div>

One localhost endpoint (`http://127.0.0.1:4100`) unifying **104 LLM & search providers**, **117 catalog models**, automatic failover, multi-key rotation, AES-256-GCM secret encryption, SQLite analytics, a TypeScript SDK, CLI, and 1-click auto-configuration for **25 coding agents**.

---

## Live Preview

<div align="center">
  <img src="./assets/demo.gif" width="100%" alt="CinnabarGate dashboard walkthrough: Home, Providers, API Keys & Vault, Routing & Chains, 25 Coding Agents, Analytics & Playground" />
</div>

<details>
<summary>View full-resolution screenshots (Home, 104 Providers, 25 Coding Agents, Analytics)</summary>

| Command Deck (Home) | 104 Providers & Keyless Start |
| :---: | :---: |
| ![Command Deck](./assets/screenshots/home.png) | ![Models & Providers](./assets/screenshots/providers.png) |

| 25 Coding Agent Auto-Configurators | 8-KPI SQLite Analytics & Logs |
| :---: | :---: |
| ![Coding Agents](./assets/screenshots/agents.png) | ![Analytics & Logs](./assets/screenshots/analytics.png) |

</details>

---

## Quickstart

### Option 1 — Desktop App (Windows, macOS & Linux)
Download the latest release from **[GitHub Releases](https://github.com/Istiak-ahamed/CinnabarGate/releases/latest)**:
- **Windows:** `CinnabarGate-1.2.0-win-x64.exe` (NSIS installer) or `CinnabarGate-1.2.0-portable-x64.exe` (portable)
- **macOS / Linux:** Build locally via `npm run desktop:mac` (`.dmg`/`.zip`) or `npm run desktop:linux` (`.AppImage`/`.deb`), or grab tagged CI artifacts from `.github/workflows/release.yml`

Launch it and connect immediately to `http://127.0.0.1:4100`. All data, SQLite logs, and encrypted keys live safely in your OS app-data directory (`%APPDATA%\CinnabarGate\data` on Windows).

### Option 2 — Docker (Headless Self-Hosting)
```bash
# Run from prebuilt GHCR image (tagged releases)
docker run -d --name cinnabargate -p 127.0.0.1:4100:4100 -v cinnabargate_data:/app/data \
  ghcr.io/istiak-ahamed/cinnabargate:latest

# Or build locally with Docker Compose
git clone https://github.com/Istiak-ahamed/CinnabarGate.git
cd CinnabarGate
docker compose up -d
```
Binds strictly to `127.0.0.1:4100` by default and persists SQLite analytics and the encrypted key vault in the `cinnabargate_data` volume (zero external database containers needed).

### Option 3 — Run from Source
```bash
git clone https://github.com/Istiak-ahamed/CinnabarGate.git
cd CinnabarGate
npm install
cp .env.example .env
npm run build
npm run start
```

Open `http://127.0.0.1:4100` for the web dashboard or point any OpenAI/Anthropic SDK at `http://127.0.0.1:4100/v1`.

### Quick `curl` Test
```bash
curl http://127.0.0.1:4100/v1/chat/completions \
  -H "Content-Type: application/json" \
  -d '{"model":"pollinations/openai-fast","messages":[{"role":"user","content":"Reply with OK"}]}'
```

---

## Why CinnabarGate?

Most developers juggle half a dozen LLM API keys, free-tier rate limits (`429`), local runtimes (`Ollama` / `LM Studio`), and separate configs for every AI coding agent. **CinnabarGate** replaces that sprawl with a single, privacy-first, open-source desktop app and local proxy server that keeps your keys and request logs strictly on your machine.

### How It Works

```mermaid
flowchart LR
  subgraph Clients["Local Clients & Coding Agents"]
    A["Claude Code / Cline / OpenCode / Aider (25 Agents)"]
    B["OpenAI & Anthropic SDKs / CLI / curl"]
    C["Desktop Control Deck & Web Dashboard"]
  end

  subgraph Gateway["CinnabarGate (http://127.0.0.1:4100)"]
    G1["Universal Proxy (/v1/chat, /v1/messages, /v1/responses, /v1/search)"]
    G2["Smart Router + Circuit Breaker + Multi-Key Pool"]
    G3["AES-256-GCM Key Vault + Virtual cg-... Keys"]
    G4["Local SQLite Analytics (node:sqlite)"]
  end

  subgraph Upstream["104 Providers & Local Runtimes"]
    U1["Free-Tier & Keyless Cloud APIs"]
    U2["Paid Providers (OpenAI, Anthropic, etc.)"]
    U3["Local Runtimes (Ollama / LM Studio)"]
    U4["Unified Web Search (8 Providers)"]
  end

  A & B & C --> G1
  G1 --> G2
  G2 --> G3
  G1 --> G4
  G2 --> U1 & U2 & U3 & U4
```

### How It Compares

| Feature | CinnabarGate | OpenRouter | LiteLLM | Portkey GW |
| :--- | :---: | :---: | :---: | :---: |
| **100% Local-First / Self-Hosted** | Yes (`127.0.0.1`) | No (Cloud) | Yes | Yes |
| **Native Desktop App + System Tray** | **Yes (Win / Mac / Linux)** | No | No | No |
| **Encrypted Multi-Key Vault (AES-256-GCM)** | **Yes** | Cloud-held | Env / DB | Partial |
| **Scoped Virtual Client Keys (`cg-...`)** | **Yes** | Yes | Yes | Yes |
| **OpenAI + Anthropic + Responses + Search** | **Yes** | OpenAI | Yes | Yes |
| **7 Routing Strategies + Named Chains** | **Yes** | Modifiers | Yes | Yes |
| **Built-in SQLite Analytics (zero Docker)** | **Yes (`node:sqlite`)** | Cloud | Postgres | Cloud |
| **25 Coding Agent Auto-Configurators (`.bak`)** | **Yes** | Manual | Manual | Manual |
| **TypeScript SDK + CLI Included** | **Yes** | SDK | Python SDK | SDK |

---

## Key Features

### Unified Universal Proxy (`/v1/*`)
OpenAI, Anthropic and web search formats behind one base URL.

<details>
<summary>Details</summary>

- **`POST /v1/chat/completions`** — OpenAI Chat Completions with real SSE streaming and upstream disconnect abort
- **`POST /v1/responses`** — OpenAI Responses API translated transparently
- **`POST /v1/messages`** — Anthropic Messages API (native for Anthropic, translated for OpenAI-compatible providers)
- **`POST /v1/embeddings`** — Unified embeddings endpoint
- **`POST /v1/search`** — Unified web search proxy across **8 search providers** (Tavily, Exa, Firecrawl, Brave Search, Linkup, Parallel, SerpSearch, Keenable)
- **`GET /v1/models`** — OpenAI-compatible model listing with published quota metadata and monthly token budget

</details>

### Supported Providers & Unified Search
104 providers, and it answers before you add a single key.

<details>
<summary>Details</summary>

- **104 real provider presets** across 5 groups: **Keyless / Local**, **Free-Tier**, **Paid**, **Search**, and **Custom**
- **117 catalog models** with context window, RPM/RPD, and published monthly quota metadata (`null` when dynamic/unpublished — **zero fake quota numbers**)
- **Zero-setup keyless start**: Works out of the box with `Pollinations AI` before adding a single API key
- **Extensible `providers.user.json`**: Add custom predefined providers without modifying source code (editable right from **Tools → Developer**)
- **Live `/models` Validation**: One-click HTTP health & model discovery checks per provider

</details>

### Encrypted Key Vault, Multi-Key Pools & Outbound Proxy
Your real keys stay encrypted. Agents get tokens you can revoke.

<details>
<summary>Details</summary>

- **AES-256-GCM Encrypted Vault** with masked previews only in UI & API responses
- **3-Tab Add Key Modal**: Searchable platform picker with sticky categories, bulk key paste, multi-format importer (`.env`, `.json`, `.jsonc`, `.csv`, `.md`, `.txt`) with preview, and custom endpoint `Fetch models`
- **Virtual Client Keys (`cg-...`)**: Share scoped, revocable tokens with coding agents instead of real upstream keys
- **Encrypted Vault Export / Import**: Password-encrypted backups ON by default (toggleable)
- **Outbound Proxy Matrix**: HTTP / HTTPS / SOCKS5 proxy support with per-provider toggle switches

</details>

### Smart Routing, Failover & Resilience
Seven strategies, named fallback chains and a circuit breaker.

<details>
<summary>Details</summary>

- **7 Routing Strategies**: `Manual`, `Balanced`, `Smartest`, `Fastest`, `Most Reliable`, `Custom Weights`, and `Decision` (prompt complexity heuristic)
- **Named Fallback Chains (`auto:<name>`)**: Call custom chains directly via `model: "auto:coding"`
- **Multi-Key Pool Rotation**: Round-robin key selection skipping keys currently in cooldown
- **Circuit Breaker & `Retry-After` Parsing**: Automatic failover on `429`, `402`, `5xx`, and timeouts
- **Pre-Flight Token Guard**: Offline token estimator prevents wasting requests exceeding context limits

</details>

### One-Click Coding Agent Auto-Configurator
Preview the change, apply it, undo it in one click.

<details>
<summary>Details</summary>

Safely configure **25 coding agents** with **read → diff preview → automatic `.bak` backup → patch → 1-click restore**:

> **Claude Code** · **OpenCode** · **Cline** · **Codex CLI** · **Continue** · **Aider** · **Goose** · **Qwen Code** · **Roo Code** · **Kilo Code** · **Crush** · **DeepSeek Harness** · **MiMo Code** · **AtomCode** · **OpenClaw** · **Hermes Agent** · **Pi** · **Reasonix** · **ZCode** · **Zero** · **Cursor** · **Zed** · **Factory Droid** · **Kimi Code** · **Nanocoder**

</details>

### Analytics, Observability & Local-First Tools
See requests, latency and errors without sending logs anywhere.

<details>
<summary>Details</summary>

- **8-KPI SQLite Analytics Dashboard** (`24h` / `7d` / `30d` / `90d` / `All time`): Requests, Success Rate, Input/Output Tokens, Avg Latency, P95 Latency, Avg TTFT, and **Est. Savings ($)**
- **Filterable Request Inspector** (`All` / `Success` / `Errors` / `Canceled`) + JSON export
- **Streaming Playground UI** with sampling controls (`temperature`, `top_p`, `max_tokens`), system prompt, `:online` toggle, and abort button
- **Local-First Extras**: Offline BPE-style tokenizer, exact-hash & cosine semantic cache interfaces, reversible PII/secret redaction toggle, and offline **OpenAPI 3.1** spec (`/openapi.json`)
- **Webhook Alerts & LAN Mode**: Optional HTTP / Discord / Telegram alert hooks and explicit opt-in `0.0.0.0:4100` headless LAN mode

</details>

### Flagship Desktop App (Obsidian + Cinnabar)
A Windows app with a system tray, command palette and updates.

<details>
<summary>Details</summary>

- **Frameless Unified Top Bar** with Adobe-style `File | View | Tools | Help` menus, `Ctrl+K` Command Palette, live `ONLINE` badge, and custom window controls
- **Collapsible Icon-Rail Sidebar** (`Ctrl+B`) persisted across restarts
- **System Tray Resident** with quick Copy Base URL, Start/Stop Gateway, and Quit
- **Interactive First-Time Onboarding Tutorial** & **Auto-Updater** via GitHub Releases (`Stable` / `Beta`)

</details>

---

## CLI & TypeScript SDK

### TypeScript / Node.js SDK (`@cinnabargate/sdk`)
```ts
import { CinnabarGate } from "@cinnabargate/sdk";

const client = new CinnabarGate({
  baseUrl: "http://127.0.0.1:4100",
  apiKey: process.env.CINNABARGATE_API_KEY, // optional cg-... virtual key
});

// Non-streaming
const reply = await client.chat.completions.create({
  model: "pollinations/openai-fast",
  messages: [{ role: "user", content: "Explain circuit breakers in one sentence." }],
});

// Streaming (AsyncIterable)
const stream = await client.chat.completions.create({
  model: "pollinations/openai-fast",
  messages: [{ role: "user", content: "Count 1 to 5" }],
  stream: true,
});
for await (const chunk of stream) {
  process.stdout.write(chunk.choices?.[0]?.delta?.content ?? "");
}
```
See [packages/sdk/README.md](./packages/sdk/README.md) for Responses, Anthropic Messages, Embeddings, Tools, and Error classes (`RateLimitError`, `CinnabarGateError`).

### CLI (`@cinnabargate/cli`)
```bash
cinnabargate start                 # Start background gateway daemon
cinnabargate status                # Live health, phase & monthly token budget
cinnabargate doctor                # Check Node runtime, SQLite DB, port & providers
cinnabargate keys list             # List masked upstream keys
cinnabargate keys add groq gsk_... # Add encrypted provider key
cinnabargate models budget         # Show enabled monthly token budget
cinnabargate setup opencode        # Preview diff for OpenCode (add --apply for .bak patch)
```
See [packages/cli/README.md](./packages/cli/README.md) for full CLI documentation.

---

## Security

- **Localhost-first by default:** Binds strictly to `127.0.0.1:4100`.
- **Encrypted at rest:** Upstream API keys use AES-256-GCM encryption via `CINNABAR_MASTER_KEY`.
- **Least privilege:** Share scoped, revocable `cg-...` virtual keys with agents — never expose real upstream keys.
- **No secrets committed:** `.env`, `data/`, `*.db`, and `release/` are gitignored.
- **Vulnerability reporting:** See [SECURITY.md](./SECURITY.md) for private disclosure via GitHub Security Advisories.

---

## Contributing & Roadmap

Contributions of all sizes are welcome! CinnabarGate is designed to be easy to extend without heavy infrastructure (zero Docker, pure TypeScript + native `node:sqlite`):

- **Browse [`good first issue`](https://github.com/Istiak-ahamed/CinnabarGate/labels/good%20first%20issue)** — scoped starter tasks ready to pick up
- **Add a provider or coding agent** — open a PR touching `src/core/providers.ts` or `src/core/agents.ts` with a unit test
- **Help with roadmap goals** — macOS & Linux desktop packaging, official Docker image, additional provider/agent presets, and local security hardening
- **Join [GitHub Discussions](https://github.com/Istiak-ahamed/CinnabarGate/discussions)** — share routing chains, ask questions, or propose ideas

Read [CONTRIBUTING.md](./CONTRIBUTING.md) to get running locally in under 2 minutes.

<details>
<summary>Development scripts</summary>

| Script | Description |
| :--- | :--- |
| `npm run dev` | Run gateway server in watch mode |
| `npm run dev:web` | Run Vite dev server (proxies `/health`, `/api`, `/v1` to `4100`) |
| `npm run build` | Compile server TypeScript, Vite web bundle, and `esbuild` single-file server |
| `npm run build:sdk` | Build `@cinnabargate/sdk` (ESM + CJS + `.d.ts`) |
| `npm run build:cli` | Build `@cinnabargate/cli` executable |
| `npm run desktop:win` | Generate `.ico`/`.png` icons and build Windows NSIS + portable `.exe` |
| `npm run desktop:mac` | Build macOS `.dmg` and `.zip` (`arm64` + `x64`) |
| `npm run desktop:linux` | Build Linux `.AppImage` and `.deb` (`x64`) |
| `npm run publish:packages` | Build & publish `@cinnabargate/sdk` and `@cinnabargate/cli` to npm |
| `npm run typecheck` | Strict TypeScript checks across server and web |
| `npm run test` | Run Vitest unit & integration test suite |

</details>

---

## License & Author

MIT © 2026 **Istiak Ahamed** · A **Cinnabar Studio** project.  
If CinnabarGate saves you time or API costs, please consider giving it a ⭐ on [GitHub](https://github.com/Istiak-ahamed/CinnabarGate)!

---

<sub>Keywords: open-source LLM gateway, self-hosted OpenAI proxy, Anthropic Messages proxy, local-first AI router, free tier LLM aggregator, multi-key rotation, circuit breaker, coding agent proxy, Claude Code proxy, OpenCode proxy, Cline proxy, Aider proxy, Electron AI desktop app, TypeScript LLM SDK, SQLite LLM observability.</sub>
