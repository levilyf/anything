# Anything architecture

## Runtime

Anything uses the Cloudflare Agents SDK's Pi harness integration. Pi is not reimplemented and the Pi CLI is not installed in a Worker.

- Pi Durable + PiHarness: Pi's agent loop, transcript, tool execution, retries, and crash recovery.
- SQLite-backed Durable Object: owner-scoped assistant instance; Pi session data is stored in the object's SQLite database.
- NVIDIA NIM through Pi AI's built-in NVIDIA provider, using Nemotron 3 Ultra.
- Worker + Static Assets: same-origin API and workspace UI.
- D1: existing project, reference, analysis, artifact, and activity records.
- GitHub main: source of truth.

## Request flow

1. Browser loads the static workspace from the Worker.
2. Project and reference operations use the existing D1 database.
3. Agent prompts are routed to the owner-scoped Assistant Durable Object.
4. PiHarness runs the Pi Durable harness, backed by the Durable Object's SQLite storage.
5. Pi tools use narrowly scoped Anything capabilities and D1 queries.
6. The Agents SDK Lifecycle integration recovers interrupted Pi work.

## Model configuration

The Pi AI NVIDIA provider is registered with model ID `nvidia/nemotron-3-ultra-550b-a55b`. It uses NVIDIA NIM's OpenAI-compatible API endpoint through the built-in provider implementation.

Store the API key as a Cloudflare Worker secret named **`NVIDIA_API_KEY`**. The Worker has `nodejs_compat` and `nodejs_compat_populate_process_env` enabled, so Pi AI can resolve the secret through `process.env`. The key must never be committed to GitHub or exposed to the browser.

## Compatibility

Cloudflare Workers cannot host the normal Pi CLI process or arbitrary stdio MCP subprocesses. This uses the supported Pi Durable + PiHarness integration, embedding Pi's agent harness directly in a Durable Object. REA's methodology and capabilities must be adapted into Worker-compatible Pi extensions/tools; the local stdio MCP server is not run inside the Worker.

## Free-plan constraints

- Uses SQLite-backed Durable Objects, supported on Workers Free.
- Uses the existing D1 database.
- Calls NVIDIA NIM externally; NVIDIA API availability, quotas, and pricing are governed by NVIDIA's account and current terms.
- No Containers, R2, paid Cloudflare plan, or external agent runtime is required for this foundation.
- workers.dev remains disabled. Do not expose a public route until a simple private access method is agreed.

## Security boundaries

- Never commit API keys or secrets.
- Do not run arbitrary generated code inside the application Worker or agent Durable Object.
- Treat reference content and model output as untrusted.
- Require explicit approval before destructive actions, exports, or deployments.
- Distinguish observed evidence, inference, and unknowns.
