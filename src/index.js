import { DurableObject } from "cloudflare:workers";
import { createProvider, envApiKeyAuth } from "@earendil-works/pi-ai";
import { createModels } from "@earendil-works/pi-ai/models";
import { openAICompletionsApi } from "@earendil-works/pi-ai/api/openai-completions.lazy";
import { createRegistry, Harness } from "@earendil-works/pi-durable";
import { obj, str } from "@earendil-works/pi-schema";
import { PiHarness } from "agents/harness/pi";
import { Lifecycle } from "agents/lifecycle";

const MODEL_ID = "nvidia/nemotron-3-ultra-550b-a55b";
const model = {
  id: MODEL_ID,
  name: "Nemotron 3 Ultra 550B",
  api: "openai-completions",
  provider: "nvidia",
  baseUrl: "https://integrate.api.nvidia.com/v1",
  reasoning: true,
  input: ["text"],
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  contextWindow: 131072,
  maxTokens: 8192,
  compat: { supportsReasoningEffort: false }
};

const json = (data, status = 200) => Response.json(data, {
  status, headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" }
});
const makeId = () => crypto.randomUUID();
const clean = (value, max = 500) => String(value ?? "").trim().slice(0, max);


function safePublicUrl(input) {
  let url;
  try { url = new URL(input); } catch { throw new Error("Invalid website URL."); }
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!["http:","https:"].includes(url.protocol) || url.username || url.password ||
      (url.port && url.port !== (url.protocol === "https:" ? "443" : "80")) || !host.includes(".") ||
      host.includes(":") || /^[0-9.]+$/.test(host) || host === "localhost" ||
      host.endsWith(".localhost") || host.endsWith(".local") ||
      host.endsWith(".internal") || host.endsWith(".test") ||
      !/^[a-z0-9.-]+$/.test(host)) {
    throw new Error("Use a public website domain on standard HTTP/HTTPS ports.");
  }
  url.hash = "";
  return url;
}

function cleanHtmlText(value, max = 500) {
  return String(value || "")
    .replace(/<(script|style|noscript|svg)\b[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, "\"").replace(/&#39;/gi, "'")
    .replace(/&lt;/gi, "<").replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ").trim().slice(0, max);
}

function htmlAttr(tag, name) {
  const prefix = "\\b" + name + "\\s*=\\s*";
  const doubleQuoted = tag.match(new RegExp(prefix + "\"([^\"]*)\"", "i"));
  const singleQuoted = tag.match(new RegExp(prefix + "'([^']*)'", "i"));
  return doubleQuoted?.[1] ?? singleQuoted?.[1] ?? "";
}

async function inspectPublicHtml(input) {
  let url = safePublicUrl(input);
  for (let hop = 0; hop <= 4; hop++) {
    const response = await fetch(url.toString(), {
      redirect: "manual",
      signal: AbortSignal.timeout(12000),
      headers: { accept: "text/html,application/xhtml+xml;q=0.9", "user-agent": "AnythingResearchBot/0.1" }
    });
    if ([301,302,303,307,308].includes(response.status)) {
      const location = response.headers.get("location");
      if (!location || hop === 4) throw new Error("Too many redirects.");
      url = safePublicUrl(new URL(location, url).toString());
      continue;
    }
    if (!response.ok) throw new Error("Website returned HTTP " + response.status + ".");
    const type = (response.headers.get("content-type") || "").toLowerCase();
    if (!type.includes("text/html") && !type.includes("application/xhtml+xml")) throw new Error("URL did not return HTML.");
    if (Number(response.headers.get("content-length") || 0) > 800000) throw new Error("HTML exceeds the 800 KB limit.");
    const reader = response.body?.getReader();
    if (!reader) throw new Error("Unreadable website response.");
    const chunks = [];
    let total = 0;
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      total += part.value.byteLength;
      if (total > 800000) { await reader.cancel(); throw new Error("HTML exceeds the 800 KB limit."); }
      chunks.push(part.value);
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    const html = new TextDecoder().decode(bytes);
    const title = cleanHtmlText(html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] || "", 200) || null;
    const descriptionTag = (html.match(/<meta\b[^>]*>/gi) || []).find(tag => /name=["']description["']/i.test(tag));
    const description = descriptionTag ? cleanHtmlText(htmlAttr(descriptionTag, "content"), 500) : null;
    const headings = [];
    for (const match of html.matchAll(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi)) {
      const text = cleanHtmlText(match[2], 180);
      if (text && headings.length < 40) headings.push({ level: Number(match[1]), text });
    }
    const links = [];
    const seen = new Set();
    for (const tag of html.match(/<a\b[^>]*>/gi) || []) {
      const href = htmlAttr(tag, "href");
      if (!href || /^(javascript:|mailto:|tel:|data:|#)/i.test(href)) continue;
      try {
        const target = new URL(href, url);
        if (!["http:","https:"].includes(target.protocol)) continue;
        target.hash = "";
        const value = target.toString();
        if (!seen.has(value)) {
          seen.add(value);
          links.push({ url: value, internal: target.hostname === url.hostname });
          if (links.length >= 30) break;
        }
      } catch {}
    }
    const body = html.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i)?.[1] || html;
    return {
      url: url.toString(), httpStatus: response.status, contentType: type, bytesRead: total,
      title, description, headings, links,
      scripts: (html.match(/<script\b[^>]*src=/gi) || []).length,
      stylesheets: (html.match(/<link\b[^>]*rel=["']stylesheet/gi) || []).length,
      forms: (html.match(/<form\b/gi) || []).length,
      buttons: (html.match(/<button\b/gi) || []).length,
      inputs: (html.match(/<input\b/gi) || []).length,
      images: (html.match(/<img\b/gi) || []).length,
      hasViewportMeta: /<meta\b[^>]*name=["']viewport/i.test(html),
      visibleTextExcerpt: cleanHtmlText(body, 3500),
      limitations: ["Server-returned HTML only; JavaScript was not executed.", "No screenshots, interaction, authenticated content, or hidden application state were inspected."]
    };
  }
  throw new Error("Website could not be inspected.");
}

function installAnythingTools(registry, db) {
  const ProjectId = obj({ project_id: str() });
  registry.install({
    name: "anything_workspace",
    sections: [{
      key: "anything_identity", tag: false,
      render: () => [
        "You are the private Anything workspace agent.",
        "Help investigate authorized digital references and turn findings into evidence-backed implementation plans.",
        "When asked to inspect a website, use inspect_website with the user's project ID and URL; first use list_projects to identify the intended project, and ask which project only if the choice is ambiguous.",
        "Use get_project_context to review saved inspection reports before summarizing or planning.",
        "Clearly distinguish observed facts, inferences, and unknowns. Never claim to have inspected a source unless a tool actually did so.",
        "Website inspection currently reads server-returned HTML only; do not claim browser rendering, JavaScript execution, screenshots, or interaction.",
        "Do not claim perfect cloning. Ask before destructive actions, exports, or deployments."
      ].join("\n")
    }],
    tools: [
      {
        name: "list_projects",
        description: "List the user's existing Anything projects and their status.",
        parameters: obj({}),
        replay: "safe",
        async execute() {
          const result = await db.prepare("SELECT id,name,description,status,created_at,updated_at FROM projects ORDER BY updated_at DESC LIMIT 30").all();
          return { output: [{ type: "text", text: JSON.stringify(result.results ?? []) }] };
        }
      },
      {
        name: "inspect_website",
        description: "Inspect a public website's server-returned HTML and save observed evidence to a project. Use only sites the user is authorized to inspect. Does not execute JavaScript or bypass access controls.",
        parameters: obj({ project_id: str(), url: str() }),
        async execute({ project_id, url }) {
          const project = await db.prepare("SELECT id,name FROM projects WHERE id=?").bind(project_id).first();
          if (!project) return { output: [{ type: "text", text: "Project not found. Create or select a project first." }] };
          try {
            const evidence = await inspectPublicHtml(url);
            const report = { sourceUrl: evidence.url, inspectedAt: new Date().toISOString(), evidence };
            const id = makeId();
            const title = "Website inspection: " + (evidence.title || new URL(evidence.url).hostname);
            await db.prepare("INSERT INTO analyses (id,project_id,title,content_json,confidence) VALUES (?,?,?,?,'observed')").bind(id, project_id, title, JSON.stringify(report)).run();
            await db.prepare("INSERT INTO project_references (id,project_id,kind,title,source_url,notes) VALUES (?,?,'website',?,?,?)")
              .bind(makeId(), project_id, title, evidence.url, "Inspected HTML evidence saved in analysis " + id).run();
            await db.prepare("INSERT INTO activity_events (id,project_id,event_type,summary) VALUES (?,?,'website.inspected',?)").bind(makeId(), project_id, "Inspected " + evidence.url).run();
            return { output: [{ type: "text", text: JSON.stringify({ saved: true, project: project.name, analysis_id: id, ...report }) }] };
          } catch (error) {
            return { output: [{ type: "text", text: "Website inspection failed: " + clean(error?.message, 300) }] };
          }
        }
      },
      {
        name: "get_project_context",
        description: "Read a project's details and saved references.",
        parameters: ProjectId,
        replay: "safe",
        async execute({ project_id }) {
          const project = await db.prepare("SELECT id,name,description,status FROM projects WHERE id=?").bind(project_id).first();
          if (!project) return { output: [{ type: "text", text: "Project not found." }] };
          const [refs, analyses] = await Promise.all([
            db.prepare("SELECT id,kind,title,source_url,notes FROM project_references WHERE project_id=? ORDER BY created_at DESC").bind(project_id).all(),
            db.prepare("SELECT id,title,content_json,confidence,created_at FROM analyses WHERE project_id=? ORDER BY created_at DESC LIMIT 10").bind(project_id).all()
          ]);
          return { output: [{ type: "text", text: JSON.stringify({ project, references: refs.results ?? [], analyses: (analyses.results ?? []).map(item => ({ ...item, content: (() => { try { return JSON.parse(item.content_json); } catch { return item.content_json; } })() })) }) }] };
        }
      }
    ]
  });
}

export class Assistant extends DurableObject {
  registry;
  harness;
  lifecycle;

  constructor(ctx, env) {
    super(ctx, env);
    this.registry = createRegistry();
    const models = createModels();
    const nvidia = createProvider({
      id: "nvidia",
      name: "NVIDIA NIM",
      baseUrl: "https://integrate.api.nvidia.com/v1",
      auth: { apiKey: envApiKeyAuth("NVIDIA API key", ["NVIDIA_API_KEY"]) },
      models: [model],
      api: openAICompletionsApi()
    });
    models.setProvider(nvidia);
    const selectedModel = models.getModel("nvidia", MODEL_ID);
    if (!selectedModel) throw new Error("Nemotron 3 Ultra model registration failed.");
    this.harness = new PiHarness({
      harness: ({ storage, context, instrument }) =>
        Harness.open(storage, instrument({ models, registry: this.registry }), context),
      defaults: { model: selectedModel, maxTurns: 8 }
    });
    this.lifecycle = Lifecycle.install(this).use(this.harness);
    installAnythingTools(this.registry, env.DB);
  }

  async ask(prompt) {
    const text = clean(prompt, 12000);
    if (!text) throw new Error("Prompt is required.");
    const result = await this.harness.prompt(text);
    return { text: result.text ?? "", status: result.status ?? "done" };
  }

  async agentStatus() {
    return { busy: await this.harness.session().busy() };
  }
}

async function handleApi(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;

  if (path === "/api/health" && request.method === "GET")
    return json({ ok: true, app: "anything", version: "0.1.0", agent: "pi-durable", provider: "nvidia-nim", model: MODEL_ID });

  if (path === "/api/projects" && request.method === "GET") {
    const result = await env.DB.prepare("SELECT id,name,description,status,created_at,updated_at FROM projects ORDER BY updated_at DESC LIMIT 100").all();
    return json({ projects: result.results ?? [] });
  }

  if (path === "/api/projects" && request.method === "POST") {
    const body = await request.json();
    const name = clean(body.name, 100), description = clean(body.description, 1000);
    if (!name) return json({ error: "Project name is required." }, 400);
    const projectId = makeId();
    await env.DB.prepare("INSERT INTO projects (id,name,description,status) VALUES (?,?,?,'draft')").bind(projectId,name,description).run();
    await env.DB.prepare("INSERT INTO activity_events (id,project_id,event_type,summary) VALUES (?,?,'project.created',?)").bind(makeId(),projectId,"Created project "+name).run();
    return json({ project: { id: projectId,name,description,status:"draft" } }, 201);
  }

  const projectMatch = path.match(new RegExp("^/api/projects/([0-9a-f-]+)$", "i"));
  if (projectMatch && request.method === "GET") {
    const projectId = projectMatch[1];
    const project = await env.DB.prepare("SELECT id,name,description,status,created_at,updated_at FROM projects WHERE id=?").bind(projectId).first();
    if (!project) return json({ error: "Project not found." }, 404);
    const [references,analyses,activity] = await Promise.all([
      env.DB.prepare("SELECT id,kind,title,source_url,notes,created_at FROM project_references WHERE project_id=? ORDER BY created_at DESC").bind(projectId).all(),
      env.DB.prepare("SELECT id,title,content_json,confidence,created_at FROM analyses WHERE project_id=? ORDER BY created_at DESC").bind(projectId).all(),
      env.DB.prepare("SELECT id,event_type,summary,created_at FROM activity_events WHERE project_id=? ORDER BY created_at DESC LIMIT 20").bind(projectId).all()
    ]);
    return json({ project,references:references.results??[],analyses:analyses.results??[],activity:activity.results??[] });
  }

  const refsMatch = path.match(new RegExp("^/api/projects/([0-9a-f-]+)/references$", "i"));
  if (refsMatch && request.method === "POST") {
    const projectId = refsMatch[1], body = await request.json();
    const allowed = ["website","screenshot","figma","repository","api_docs","recording","description","other"];
    const kind = allowed.includes(body.kind) ? body.kind : "other";
    const title = clean(body.title,160), sourceUrl = clean(body.source_url,2000), notes = clean(body.notes,5000);
    if (!title) return json({ error: "Reference title is required." },400);
    if (!await env.DB.prepare("SELECT id FROM projects WHERE id=?").bind(projectId).first()) return json({ error:"Project not found." },404);
    const refId = makeId();
    await env.DB.prepare("INSERT INTO project_references (id,project_id,kind,title,source_url,notes) VALUES (?,?,?,?,?,?)").bind(refId,projectId,kind,title,sourceUrl||null,notes).run();
    await env.DB.prepare("UPDATE projects SET updated_at=datetime('now') WHERE id=?").bind(projectId).run();
    await env.DB.prepare("INSERT INTO activity_events (id,project_id,event_type,summary) VALUES (?,?,'reference.added',?)").bind(makeId(),projectId,"Added reference "+title).run();
    return json({ reference:{id:refId,project_id:projectId,kind,title,source_url:sourceUrl,notes} },201);
  }

  if (path === "/api/agent/prompt" && request.method === "POST") {
    const body = await request.json(), prompt = clean(body.prompt,12000);
    if (!prompt) return json({ error:"Message is required." },400);
    try {
      return json(await env.ASSISTANT.getByName("owner").ask(prompt));
    } catch (error) {
      console.error("Pi agent error",error);
      return json({ error:"The agent could not complete this request.",detail:clean(error?.message,300) },502);
    }
  }

  if (path === "/api/agent/status" && request.method === "GET")
    return json(await env.ASSISTANT.getByName("owner").agentStatus());

  return json({ error:"Not found." },404);
}

export default {
  async fetch(request,env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      if (!["GET","POST"].includes(request.method)) return json({error:"Method not allowed."},405);
      try { return await handleApi(request,env); }
      catch(error) { console.error("API error",error); return json({error:"Internal server error."},500); }
    }
    return env.ASSETS.fetch(request);
  }
};
