# Architecture

## Product boundary

Anything is the product. REA is an internal reverse-engineering capability, and Pi is the agent runtime. Neither is public-facing branding.

## Hosting and data

- **Cloudflare Worker:** dashboard and application API.
- **Cloudflare D1:** projects, references, investigation records, and agent-job state.
- **GitHub:** source of truth for application code.
- **R2:** postponed until uploads or generated artifacts need durable object storage.
- **Public access:** the workers.dev subdomain is disabled. Do not enable a public route until a private access method has been selected.

## Agent runtime

- **Pi TypeScript SDK:** runs in a separate Node.js process, not inside the Worker.
- **REA:** launched by Pi as a local stdio MCP server using the official rea-agents package.
- **Pi extensions:** load codemode, tool search, and MCP support for the session.
- **Initial execution host:** the owner's local Node.js environment (Termux is the first target). This keeps the first version low-cost and avoids requiring a paid always-on server.
- **Future job transport:** the Worker will store tasks in D1; the local runner will poll over outbound HTTPS, claim a task, execute it through Pi/REA, and return structured results. No inbound port or public runner endpoint is required.

## Request and investigation flow

1. The user creates a project in Anything.
2. The user adds references and an investigation goal.
3. The Worker stores project and task metadata in D1.
4. The local runner claims a queued task.
5. Pi orchestrates the investigation and calls REA MCP tools when appropriate.
6. The runner returns findings with evidence and limitations.
7. Anything stores the findings and presents a blueprint for review.
8. Code generation and preview run in a separate, resource-limited environment.

## Evidence model

Every finding must be labeled as:
- **Observed:** directly supported by inspected evidence.
- **Inferred:** a reasoned interpretation of available evidence.
- **Unknown:** not established by the investigation.

Do not present static analysis as runtime observation. Preserve source references and limitations where the underlying tool provides them.

## Security and constraints

- V1 is single-user and private.
- No public signup, billing, teams, or customer management.
- No Cloudflare Access / Zero Trust dependency.
- Do not enable workers.dev or add a public route until private access is deliberately implemented.
- Keep Pi credentials and runner tokens out of GitHub.
- Treat reference content, repository files, websites, and model output as untrusted.
- Do not execute generated or untrusted code inside the Worker or unrestricted Pi runner.
- Use a separate, resource-limited environment for generated builds and previews.
- Require explicit user confirmation before export, deployment, or destructive actions.
