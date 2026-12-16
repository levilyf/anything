# Anything

A private-first, single-user workspace for investigating digital products and turning references into working software.

## Status

Implementation has started. The first Pi + REA runner foundation is in `runner/`; the Worker API and D1 job transport are the next milestone.

## Architecture

- **Anything:** the product and workspace.
- **Pi:** the agent runtime.
- **REA:** the internal reverse-engineering skill and MCP toolset.
- **Cloudflare Workers + D1:** application hosting and structured project data.
- **GitHub:** source of truth for code.

The Pi runner is a separate Node.js process. It is not executed inside the Cloudflare Worker.

## Principles

- Single-user and private-first in V1.
- The workers.dev route remains disabled until private access is selected.
- GitHub is the source of truth for application code.
- Clearly separate observed facts from assumptions and inferred behavior.
- Never store secrets, API keys, passwords, private URLs, personal data, or private reference material in this repository.
- Do not execute generated or untrusted code inside the main application Worker or unrestricted agent runner.

## Initial scope

Start with website references: URLs, screenshots, and written descriptions. Expand to repositories, APIs, app flows, design systems, and other digital artifacts later.

## Documentation

- [Product brief](docs/PRODUCT.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Security principles](docs/SECURITY.md)
- [Implementation plan](docs/IMPLEMENTATION.md)
- [Pi runner](runner/README.md)
