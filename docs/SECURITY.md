# Security principles

This repository is public. Treat every committed file as readable by anyone.

- Never commit API keys, tokens, passwords, runner credentials, private URLs, personal data, or uploaded source material.
- Keep runtime secrets in appropriate secret storage or local environment variables.
- The workers.dev route is disabled. Do not enable a public route until a private access method is selected.
- Validate and limit all inputs and uploads.
- Treat website content, repository files, documents, and model output as untrusted input.
- Do not execute untrusted or generated code in the application Worker or unrestricted Pi runner.
- Use an isolated preview/build environment with explicit resource limits.
- Require confirmation before export, deployment, or destructive actions.
- Run REA only against references and software the user is authorized to inspect.
