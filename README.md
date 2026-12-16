# Anything

A private-first, single-user workspace for investigating digital products and turning references into working software.

## Stack

- Cloudflare Workers + Static Assets
- Cloudflare D1 for project data
- SQLite-backed Durable Object for the Pi agent
- Cloudflare Agents SDK + Pi Durable (PiHarness)
- NVIDIA NIM through Pi AI (Nemotron 3 Ultra)
- GitHub main as the source of truth

## Development

Install dependencies and run locally with npm install and npm run dev.
Deploy with npm run deploy.

## Current foundation

- Workspace UI with project creation and listing
- D1-backed project and reference APIs
- PiHarness agent running through a Durable Object
- Pi tools for listing projects and reading project context
- NVIDIA NIM model provider through Pi AI

## Required secret

Set the Cloudflare Worker secret **`NVIDIA_API_KEY`**. Anything registers a Pi AI OpenAI-compatible provider for NVIDIA NIM. Its `envApiKeyAuth` reads this exact environment variable; Cloudflare's `nodejs_compat_populate_process_env` flag makes Worker secrets available through `process.env`.

Never put the key in GitHub, source files, browser code, or chat.

The normal Pi CLI and its Node process are not run inside Workers. Anything uses the Cloudflare Agents SDK's PiHarness integration and Pi Durable. REA remains an internal methodology/tooling layer and will be adapted into Worker-compatible Pi extensions/tools rather than running a local stdio server.

The workspace remains unexposed: workers.dev is disabled and no public route is configured. Configure a private access method before making it reachable.

See docs/ARCHITECTURE.md and docs/SECURITY.md.
