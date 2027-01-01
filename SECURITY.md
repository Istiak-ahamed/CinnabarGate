# Security Policy

## Supported Versions

Security fixes are applied to the latest release on `main`:

| Version | Supported |
| :--- | :--- |
| `1.1.x` | Yes |
| `< 1.1.0` | Upgrade to latest |

## Security Model

CinnabarGate is designed as a **local-first** LLM gateway:
- Binds strictly to `127.0.0.1:4100` by default (LAN binding `0.0.0.0` is opt-in).
- Encrypts stored provider keys at rest with AES-256-GCM (`CINNABAR_MASTER_KEY`).
- Uses scoped, revocable virtual client keys (`cg-...`) so coding agents never receive raw upstream credentials.

## Reporting a Vulnerability

If you discover a security vulnerability (such as local-API CSRF/DNS rebinding, vault encryption issues, path traversal, or secret leakage), **please do not open a public GitHub issue** with exploit details.

Instead, report it privately via **[GitHub Security Advisories](https://github.com/Istiak-ahamed/CinnabarGate/security/advisories/new)**.

Please include:
- A clear description of the vulnerability and impact
- Minimal reproduction steps or a failing test
- Any suggested fix (if you have one)

We aim to acknowledge reports within **72 hours** and credit researchers in the release notes unless they prefer to remain anonymous.
