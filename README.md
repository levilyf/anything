# Anything

A private-first, single-user workspace for investigating digital products and turning references into working software.

## Status

Early foundation. Product scope and architecture are being defined before implementation.

## Principles

- Single-user and private-first in V1.
- GitHub is the source of truth for application code.
- Cloudflare is the hosting platform.
- Clearly separate observed facts from assumptions and inferred behavior.
- Never store secrets, API keys, private user data, or private reference material in this repository.
- Do not execute generated or untrusted code inside the main application Worker.

## Initial scope

Start with website references: URLs, screenshots, and written descriptions. Expand to repositories, APIs, app flows, design systems, and other digital artifacts in later stages.

## Documentation

- [Product brief](docs/PRODUCT.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Security principles](docs/SECURITY.md)
