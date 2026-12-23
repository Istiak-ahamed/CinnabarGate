# Contributing to CinnabarGate

Thank you for helping improve **CinnabarGate** — the local-first, open-source OpenAI & Anthropic LLM Gateway.

## Development Setup

```bash
git clone https://github.com/Istiak-ahamed/CinnabarGate.git
cd CinnabarGate
npm install
cp .env.example .env
npm run typecheck
npm run test
npm run build
```

## Guidelines

1. **Zero fake data:** Never commit fake API keys, mock quota numbers, or hardcoded LLM responses.
2. **Design palette:** Strictly stick to Obsidian (`#0B0B0D` / `#141418` / `#1E1E24`) and Cinnabar (`#dc4c2e` / `#e8532e`).
3. **Localhost-first security:** Keep `127.0.0.1:4100` as the default bind address.
4. **Tests:** Add or update Vitest unit tests under `tests/` and verify `npm run typecheck && npm run test && npm run build` passes before opening a PR.

## Reporting Issues

Open a bug report or feature request at [GitHub Issues](https://github.com/Istiak-ahamed/CinnabarGate/issues).
