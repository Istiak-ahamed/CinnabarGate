# `@cinnabargate/cli`

Executable CLI for **CinnabarGate** (`http://127.0.0.1:4100`).

## Commands

- `cinnabargate start` — Start gateway daemon on `127.0.0.1:4100`
- `cinnabargate stop` — Stop background gateway daemon
- `cinnabargate status` — Show live `/health` and `/api/status` (including monthly token budget)
- `cinnabargate keys list|add|remove|test` — Manage upstream provider API keys
- `cinnabargate models list|budget` — List models or show enabled monthly token budget
- `cinnabargate setup <agent> [--apply]` — Safe read → diff preview → `.bak` backup → patch for all 12 coding agents
- `cinnabargate doctor` — Verify Node runtime, SQLite DB, live gateway port, and connected providers

Commands register through `CommandRegistry` so future Pro commands (`sync`, `team`, `cloud`, `license`) can plug in cleanly.
