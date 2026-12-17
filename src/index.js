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
  try { url = new URL(input); } catch { throw new Error("Enter a valid public website URL."); }
  if (!["http:", "https:"].includes(url.protocol)) throw new Error("Only HTTP and HTTPS websites can be inspected.");
  if (url.username || url.password) throw new Error("URLs containing credentials are not allowed.");
  const host = url.hostname.toLowerCase().replace(/^\\[|\\]$/g, "");
  if (!host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") ||
      /^(127\\.|10\\.|192\\.168\\.|169\\.254\\.|0\\.)/.test(host) ||
      /^172\\.(1[6-9]|2[0-9]|3[01])\\./.test(host) || host === "::1" || host.startsWith("fc") || host.startsWith("fd") || host.startsWith("fe80:")) {
    throw new Error("Private and local network addresses cannot be inspected.");
  }
  return url;
}

async function inspectPublicWebsite(input) {
  let url = safePublicUrl(input);
  let response;
  for (let redirects = 0; redirects < 5; redirects++) {
    response = await fetch(url.toString(), {
      redirect: "manual",
      headers: { "user-agent": "Anything-Website-Inspector/1.0", "accept": "text/html,application/xhtml+xml" },
      signal: AbortSignal.timeout(15000)
    });
    if (![301,302,303,307,308].includes(response.status)) break;
    const location = response.headers.get("location");
    if (!location) break;
    url = safePublicUrl(new URL(location, url).toString());
  }
  if (!response) throw new Error("The website did not respond.");
  const contentType = response.headers.get("content-type") || "";
  if (!response.ok) throw new Error("Website returned HTTP " + response.status + ".");
  if (!/text\\/(html|xhtml)/i.test(contentType)) throw new Error("The URL did not return an HTML page (content type: " + contentType + ").");
  const raw = (await response.text()).slice(0, 1200000);
  const title = (raw.match(/<title[^>]*>([\\s\\S]*?)<\\/title>/i)?.[1] || "").replace(/<[^>]+>/g," ").replace(/\\s+/g," ").trim();
  const meta = [...raw.matchAll(/<meta\\b([^>]+)>/gi)].slice(0,100).map(m => {
    const a = m[1], name = (a.match(/(?:name|property)=["']([^"']+)/i)?.[1] || "").toLowerCase();
    const content = a.match(/content=["']([^"']*)/i)?.[1] || "";
    return name && content ? {name,content:content.slice(0,300)} : null;
  }).filter(Boolean);
  const headings = [...raw.matchAll(/<h([1-6])\\b[^>]*>([\\s\\S]*?)<\\/h\\1>/gi)].slice(0,80).map(m => ({
    level:Number(m[1]), text:m[2].replace(/<[^>]+>/g," ").replace(/\\s+/g," ").trim().slice(0,220)
  })).filter(x=>x.text);
  const links = [...raw.matchAll(/<a\\b([^>]*?)href=["']([^"'#]+)["']([^>]*)>([\\s\\S]*?)<\\/a>/gi)].slice(0,160).map(m => {
    let href; try { href = new URL(m[2],url).toString(); } catch { return null; }
    return {text:m[4].replace(/<[^>]+>/g," ").replace(/\\s+/g," ").trim().slice(0,120),url:href};
  }).filter(Boolean);
  const scripts = [...raw.matchAll(/<script\\b([^>]*)>/gi)].slice(0,80).map(m => m[1].match(/src=["']([^"']+)/i)?.[1]).filter(Boolean).map(src => { try { return new URL(src,url).toString(); } catch { return null; } }).filter(Boolean);
  const stylesheets = [...raw.matchAll(/<link\\b([^>]*?)>/gi)].filter(m=>/rel=["']stylesheet["']/i.test(m[1])).slice(0,40).map(m=>m[1].match(/href=["']([^"']+)/i)?.[1]).filter(Boolean).map(href=>{try{return new URL(href,url).toString()}catch{return null}}).filter(Boolean);
  const images = [...raw.matchAll(/<img\\b([^>]+)>/gi)].slice(0,80).map(m => {
    const src=m[1].match(/src=["']([^"']+)/i)?.[1]; if(!src)return null;
    let absolute; try{absolute=new URL(src,url).toString()}catch{return null}
    return {src:absolute,alt:(m[1].match(/alt=["']([^"']*)/i)?.[1]||"").slice(0,180)};
  }).filter(Boolean);
  const forms = [...raw.matchAll(/<form\\b([^>]*)>/gi)].slice(0,30).map(m=>({
    action:m[1].match(/action=["']([^"']*)/i)?.[1]||"",
    method:(m[1].match(/method=["']([^"']*)/i)?.[1]||"get").toLowerCase()
  }));
  const frameworkSignals = [];
  const haystack = raw.slice(0,1200000);
  for (const [label,pattern] of [
    ["Next.js",/__NEXT_DATA__|_next\\/static|next\\/dist/i],
    ["Nuxt",/__NUXT__|_nuxt\\//i],["React",/react(?:-dom)?(?:\\.production)?\\.min\\.js|data-reactroot/i],
    ["Vue",/vue(?:\\.runtime)?(?:\\.global)?(?:\\.prod)?\\.js|data-v-[a-f0-9]+/i],
    ["Angular",/ng-version=|angular(?:\\.min)?\\.js/i],["Svelte",/svelte(?:-internal)?/i],
    ["WordPress",/wp-content\\/|wp-includes\\//i],["Shopify",/cdn\\.shopify\\.com|Shopify\\.theme/i],
    ["Webflow",/webflow\\.js|data-wf-page/i],["Vite",/@vite\\/client|vite\\/modulepreload/i]
  ]) if(pattern.test(haystack)) frameworkSignals.push(label);
  const visibleText = raw.replace(/<(script|style|noscript|svg)\\b[\\s\\S]*?<\\/\\1>/gi," ").replace(/<[^>]+>/g," ").replace(/&nbsp;/gi," ").replace(/&amp;/gi,"&").replace(/&lt;/gi,"<").replace(/&gt;/gi,">").replace(/\\s+/g," ").trim().slice(0,5000);
  return {
    inspected_url:url.toString(), http_status:response.status, content_type:contentType,
    fetched_at:new Date().toISOString(), inspection_mode:"static HTTP/HTML inspection; JavaScript was not executed and no browser screenshot was captured",
    page:{title,description:meta.find(x=>x.name==="description")?.content||"",language:raw.match(/<html[^>]*lang=["']([^"']+)/i)?.[1]||"",meta},
    structure:{headings,links:links.slice(0,100),forms,images:images.slice(0,50)},
    assets:{scripts,stylesheets},
    framework_signals:frameworkSignals,
    visible_text_excerpt:visibleText,
    limitations:["This is source-level inspection of the returned HTML, not a rendered browser session.","Client-side content loaded only after JavaScript execution may be missing.","Interactions, computed CSS, responsive breakpoints, authenticated pages, and network activity are not verified."]
  };
}

function installAnythingTools(registry, db, rea) {
  const ProjectId = obj({ project_id: str() });
  const WebsiteInspection = obj({ project_id: str(), url: str() });
  registry.install({
    name: "anything_workspace",
    sections: [{
      key: "anything_identity", tag: false,
      render: () => [
        "You are the private Anything workspace agent.",
        "Help investigate authorized digital references and turn findings into evidence-backed implementation plans.",
        "For a public website URL, call inspect_website with the current project ID and URL before making claims. This tool performs real static HTTP/HTML inspection and saves the findings. Be explicit that it does not render pages or execute JavaScript. Use official REA tools only when the input is a native binary or a capability genuinely matches REA's discovered tools. Never claim browser-based inspection unless it actually occurred.",
        "Clearly distinguish observed facts, inferences, and unknowns. Never claim to have inspected a source unless a tool actually did so. If REA is unavailable or a capability is missing, say so plainly.",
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
        name: "get_project_context",
        description: "Read a project's details and saved references.",
        parameters: ProjectId,
        replay: "safe",
        async execute({ project_id }) {
          const project = await db.prepare("SELECT id,name,description,status FROM projects WHERE id=?").bind(project_id).first();
          if (!project) return { output: [{ type: "text", text: "Project not found." }] };
          const refs = await db.prepare("SELECT id,kind,title,source_url,notes FROM project_references WHERE project_id=? ORDER BY created_at DESC").bind(project_id).all();
          return { output: [{ type: "text", text: JSON.stringify({ project, references: refs.results ?? [] }) }] };
        }
      },
      {
        name: "inspect_website",
        description: "Fetch and inspect the public HTML source of a website. Extract its title, metadata, headings, links, forms, images, script and stylesheet URLs, and framework clues. This is static HTTP inspection, not a rendered browser or JavaScript execution.",
        parameters: WebsiteInspection,
        replay: "never",
        async execute({ project_id, url }) {
          const project = await db.prepare("SELECT id FROM projects WHERE id=?").bind(project_id).first();
          if (!project) return { output: [{ type: "text", text: "Project not found." }] };
          const findings = await inspectPublicWebsite(url);
          const id = makeId();
          await db.prepare("INSERT INTO analyses (id,project_id,title,content_json,confidence) VALUES (?,?,?,?,?)")
            .bind(id,project_id,"Website source inspection: "+findings.page.title,JSON.stringify(findings),"source-observed").run();
          await db.prepare("UPDATE projects SET updated_at=datetime('now') WHERE id=?").bind(project_id).run();
          await db.prepare("INSERT INTO activity_events (id,project_id,event_type,summary) VALUES (?,?,'website.inspected',?)")
            .bind(makeId(),project_id,"Inspected public HTML for "+findings.inspected_url).run();
          return { output: [{ type: "text", text: JSON.stringify(findings) }] };
        }
      },
      {
        name: "rea_list_tools",
        description: "List the real tools exposed by the official REA MCP server. Call this first to discover available REA capabilities and their input schemas.",
        parameters: obj({}),
        replay: "safe",
        async execute() {
          const result = await rea.listTools();
          return { output: [{ type: "text", text: JSON.stringify(result) }] };
        }
      },
      {
        name: "rea_call_tool",
        description: "Call a tool on the official REA MCP server. First use rea_list_tools to discover valid tool names and input schemas. Pass arguments_json as a JSON object string matching the selected tool's input schema.",
        parameters: obj({ tool_name: str(), arguments_json: str() }),
        replay: "never",
        async execute({ tool_name, arguments_json }) {
          let args;
          try { args = JSON.parse(arguments_json || "{}"); }
          catch { return { output: [{ type: "text", text: "arguments_json must be valid JSON." }] }; }
          const result = await rea.callTool(tool_name, args);
          return { output: [{ type: "text", text: JSON.stringify(result) }] };
        }
      }
    ]
  });
}

export class Assistant extends DurableObject {
  registry;
  harness;
  lifecycle;
  ctx;
  env;
  reaRequestId = 1;

  constructor(ctx, env) {
    super(ctx, env);
    this.ctx = ctx;
    this.env = env;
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
    installAnythingTools(this.registry, env.DB, { listTools: () => this.reaListTools(), callTool: (name,args) => this.reaCallTool(name,args) });
  }

  async parseReaResponse(response) {
    const body = await response.text();
    if (!response.ok) throw new Error(`REA MCP HTTP ${response.status}: ${body.slice(0,500)}`);
    if (!body) return null;
    const contentType = response.headers.get("content-type") || "";
    if (contentType.includes("text/event-stream")) {
      const events = body.split(/\r?\n/).filter(line => line.startsWith("data:")).map(line => line.slice(5).trim()).filter(Boolean);
      for (let i = events.length - 1; i >= 0; i--) {
        try { return JSON.parse(events[i]); } catch {}
      }
      throw new Error("REA returned an unreadable event-stream response.");
    }
    try { return JSON.parse(body); }
    catch { throw new Error("REA returned an unreadable response."); }
  }

  async reaPost(payload, sessionId) {
    const headers = {
      "authorization": `Bearer ${this.env.REA_PROXY_TOKEN}`,
      "content-type": "application/json",
      "accept": "application/json, text/event-stream"
    };
    if (sessionId) headers["mcp-session-id"] = sessionId;
    const response = await fetch("https://anything-rea.onrender.com/mcp", {
      method: "POST",
      headers,
      body: JSON.stringify(payload)
    });
    const newSessionId = response.headers.get("mcp-session-id");
    const parsed = await this.parseReaResponse(response);
    return { parsed, sessionId: newSessionId || sessionId, status: response.status };
  }

  async ensureReaSession() {
    let sessionId = await this.ctx.storage.get("rea_mcp_session_id");
    if (sessionId) return sessionId;
    const init = await this.reaPost({
      jsonrpc: "2.0",
      id: this.reaRequestId++,
      method: "initialize",
      params: {
        protocolVersion: "2025-03-26",
        capabilities: {},
        clientInfo: { name: "anything-workspace", version: "0.1.0" }
      }
    });
    if (init.parsed?.error) throw new Error(init.parsed.error.message || "REA MCP initialization failed.");
    sessionId = init.sessionId;
    if (!sessionId) throw new Error("REA MCP server did not return a session ID.");
    await this.ctx.storage.put("rea_mcp_session_id", sessionId);
    await this.reaPost({ jsonrpc: "2.0", method: "notifications/initialized" }, sessionId);
    return sessionId;
  }

  async reaRpc(method, params = {}) {
    let sessionId = await this.ensureReaSession();
    let result;
    try {
      result = await this.reaPost({
        jsonrpc: "2.0",
        id: this.reaRequestId++,
        method,
        params
      }, sessionId);
    } catch (error) {
      if (!String(error?.message || "").includes("404") && !String(error?.message || "").includes("session")) throw error;
      await this.ctx.storage.delete("rea_mcp_session_id");
      sessionId = await this.ensureReaSession();
      result = await this.reaPost({
        jsonrpc: "2.0",
        id: this.reaRequestId++,
        method,
        params
      }, sessionId);
    }
    if (result.parsed?.error) throw new Error(result.parsed.error.message || "REA MCP request failed.");
    return result.parsed?.result ?? result.parsed;
  }

  async reaListTools() {
    const result = await this.reaRpc("tools/list");
    const tools = result?.tools ?? [];
    await this.ctx.storage.put("rea_mcp_tools", tools);
    return tools;
  }

  async reaCallTool(name, args) {
    const tools = await this.ctx.storage.get("rea_mcp_tools") || await this.reaListTools();
    const selected = tools.find(tool => tool.name === name);
    if (!selected) throw new Error(`Unknown REA tool "${name}". Call rea_list_tools to see available tools.`);
    return await this.reaRpc("tools/call", { name, arguments: args });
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

  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname !== "/stream" || request.method !== "POST")
      return new Response("Not found", { status: 404 });
    const body = await request.json();
    const prompt = clean(body.prompt, 12000);
    if (!prompt) return json({ error: "Message is required." }, 400);
    const encoder = new TextEncoder();
    const session = this.harness.session();
    const responseStream = new ReadableStream({
      start: async (controller) => {
        let eventStream;
        const send = (payload) => {
          try { controller.enqueue(encoder.encode("data: " + JSON.stringify(payload) + "\\n\\n")); }
          catch {}
        };
        try {
          eventStream = await session.events();
          send({ type: "snapshot", snapshot: eventStream.snapshot });
          eventStream.start((events) => send({ type: "events", events }));
          const result = await this.harness.prompt(prompt);
          await eventStream.stop();
          send({ type: "done", result: { text: result.text ?? "", status: result.status ?? "done" } });
        } catch (error) {
          try { await eventStream?.stop(); } catch {}
          send({ type: "error", error: clean(error?.message || "Agent stream failed.", 500) });
        } finally {
          try { controller.close(); } catch {}
        }
      },
      cancel: async () => {}
    });
    return new Response(responseStream, {
      headers: {
        "content-type": "text/event-stream; charset=utf-8",
        "cache-control": "no-cache, no-transform",
        "connection": "keep-alive",
        "x-accel-buffering": "no"
      }
    });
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

  if (path === "/api/agent/stream" && request.method === "POST") {
    const stub = env.ASSISTANT.getByName("owner");
    return stub.fetch(new Request("https://assistant/stream", request));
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
