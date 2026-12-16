# Implementation plan

## Current foundation

- Cloudflare Worker and D1 database exist.
- The public workers.dev route is disabled while the workspace is private.
- GitHub is the source of truth for code.
- A local Pi SDK runner is being introduced separately from the Worker.
- REA is connected to Pi through its official stdio MCP command.

## Milestones

### 1. Pi + REA connection
- Run the local SDK smoke test.
- Confirm the REA MCP process starts and its tools are discoverable.
- Keep the runner independent of the user's unrelated Pi project configuration.

### 2. Worker API and job queue
- Add project, reference, and agent-job APIs to the Worker.
- Add an authenticated runner poll, claim, and result protocol.
- Store structured results in D1.
- Keep the public route disabled until a private access path is selected.

### 3. Investigation workflow
- Accept authorized website URLs and user-provided screenshots/descriptions.
- Use REA for evidence gathering where its supported tools fit.
- Store findings as observed, inferred, or unknown.
- Produce a reviewable blueprint before code generation.

### 4. Build and preview
- Add a separate, resource-limited build environment.
- Do not execute generated or untrusted code in the Worker or unrestricted runner process.
- Add visual and functional checks before presenting a build as complete.

## Constraints

- V1 is single-user and private.
- No public signup, billing, teams, or customer management.
- No Cloudflare Access / Zero Trust dependency.
- Do not expose a public route until private access is implemented.
- Keep secrets out of GitHub.
- R2 remains postponed until uploads and generated artifacts require it.
