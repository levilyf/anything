# Anything

A private-first, single-user workspace for investigating digital products and turning references into working software.

## Stack

- Cloudflare Workers + Static Assets
- Cloudflare D1 for project data
- SQLite-backed Durable Object for the Pi agent
- Cloudflare Agents SDK + Pi Durable (PiHarness)
- Workers AI through Pi AI
- GitHub main as the source of truth

## Development

Install dependencies and run locally with npm install and npm run dev.
Deploy with npm run deploy.

## Current foundation

- Workspace UI with project creation and listing
- D1-backed project and reference APIs
- PiHarness agent running through a Durable Object
- Pi tools for listing projects and reading project context
- Workers AI model provider integration

The normal Pi CLI and its Node process are not run inside Workers. Anything uses Cloudflare's supported Pi Durable + PiHarness integration. REA remains an internal methodology/tooling layer and will be adapted into Worker-compatible Pi extensions rather than running a local stdio server.

The workspace remains unexposed: workers.dev is disabled and no public route is configured. Configure a private access method before making it reachable.

See docs/ARCHITECTURE.md and docs/SECURITY.md.
