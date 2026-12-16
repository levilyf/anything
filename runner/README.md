# Anything Agent Runner

This is the first local runner integration for Anything. It embeds the official Pi TypeScript SDK and registers the official REA MCP server for the session.

## Requirements

- Node.js 22.23.4 or newer.
- Pi provider credentials already configured in the normal Pi agent directory if you later run model prompts.
- Network access for the first REA launch.

## Smoke test

From this directory, run npm install and then npm run probe.

The probe starts a Pi SDK session, registers REA MCP using the official command from the REA repository, and binds extensions. It does not send a model prompt, so it does not consume model tokens.

## Design notes

- Pi credentials remain in the user's normal Pi agent directory; no API keys belong in this repository.
- REA is launched as a local stdio MCP process by Pi.
- The runner is separate from the Cloudflare Worker. The Worker must never attempt to spawn Pi or execute generated project code.
- The current probe is a connection foundation, not yet the remote D1 job-polling service.
- REA is pinned to 7.1.0 for reproducibility. Review and update the pin deliberately.
