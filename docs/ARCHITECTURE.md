# Initial architecture

## Hosting

Cloudflare is the selected hosting platform. GitHub repository `levilyf/anything` on `main` is the source of truth.

## Proposed components

- **Workers + Static Assets:** application shell and server-side API.
- **D1:** project metadata, settings, job records, and structured analysis results.
- **R2:** user-provided reference uploads and generated artifacts.
- **Cloudflare Access:** protect the single-user workspace.
- **Browser Rendering:** inspect permitted public web references and collect evidence.
- **Workflows or Queues:** coordinate long-running inspection and build tasks.
- **Isolated execution environment:** run generated previews and tests away from the main Worker.

## Request flow

1. The browser UI submits a project task to the Worker API.
2. The API validates the request and stores project/job metadata in D1.
3. Uploaded files are stored in R2.
4. Background work inspects references and produces evidence-backed structured results.
5. The user reviews the blueprint before implementation proceeds.
6. Generated code is previewed and tested in an isolated environment.
7. Export or deployment requires an explicit user action.

## Constraints

- Keep V1 single-user.
- Avoid paid infrastructure until the need and expected cost are clear.
- Do not run arbitrary generated code inside the main Worker.
- Do not create Cloudflare resources or enable paid products until their requirements and costs are checked.
- Keep secrets in Cloudflare secrets or other appropriate secret storage, never in Git.
