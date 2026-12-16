# Security principles

This repository is currently public. Treat every committed file as readable by anyone.

- Never commit API keys, tokens, passwords, private URLs, personal data, or uploaded source material.
- Keep runtime secrets in Cloudflare's secret storage.
- Protect the workspace with Cloudflare Access before exposing it to the internet.
- Validate and limit uploads.
- Treat website content, repository files, documents, and model output as untrusted input.
- Do not execute untrusted or generated code in the application Worker.
- Use an isolated preview/build environment with explicit resource limits.
- Require confirmation before export, deployment, or destructive actions.
