# `@cinnabargate/cli`

Executable CLI for **CinnabarGate** (`http://127.0.0.1:4100`).

## Commands

- `cinnabargate start` — Start gateway daemon on `127.0.0.1:4100`
- `cinnabargate stop` — Stop background gateway daemon
- `cinnabargate status` — Show live `/health` and `/api/status` (including monthly token budget)
- `cinnabargate keys list|add|remove|test` — Manage upstream provider API keys
- `cinnabargate models list|budget` — List models or show enabled monthly token budget
- `cinnabargate providers list [--group keyless|free|paid|search|custom] [--json]`: List providers, their model count and whether a key is set
- `cinnabargate agents list [--json]`: List supported coding agents, whether a config file was found and whether a `.bak` backup exists
- `cinnabargate setup <agent> [--apply]` — Safe read → diff preview → `.bak` backup → patch for every agent in `agents list`
- `cinnabargate doctor` — Verify Node runtime, SQLite DB, live gateway port, and connected providers

Both `list` commands print a table by default. With `--json` they print one JSON object (`{ "providers": [...], "total": n }` or `{ "agents": [...], "total": n }`) for scripts:

```bash
cinnabargate agents list --json | jq -r '.agents[] | select(.exists) | .id'
```

They exit with code 1 and write the reason to stderr when the gateway is not running or the group is unknown.

Commands register through `CommandRegistry` so future Pro commands (`sync`, `team`, `cloud`, `license`) can plug in cleanly.
