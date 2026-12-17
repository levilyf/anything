import http from "node:http";
import net from "node:net";
import { spawn } from "node:child_process";
import { timingSafeEqual } from "node:crypto";

const publicPort = Number(process.env.PORT || 10000);
const reaPort = Number(process.env.REA_PORT || 3101);
const token = process.env.REA_PROXY_TOKEN;

if (!token || token.length < 32) {
  console.error("REA_PROXY_TOKEN must be set to a random value of at least 32 characters.");
  process.exit(1);
}

let ready = false;
let childExited = false;
let shuttingDown = false;
let probing = false;
let stderrBuffer = "";
let selfTestStarted = false;
let mcpVerified = false;
let toolCount = 0;
let smokeToolName = "";
let smokeToolOk = false;

const rea = spawn("rea", [
  "mcp", "--http", "--host", "127.0.0.1", "--port", String(reaPort)
], {
  env: { ...process.env, MCP_HOST: "127.0.0.1", MCP_PORT: String(reaPort) },
  stdio: ["ignore", "pipe", "pipe"]
});

console.log("Starting official rea-agents@7.1.0 MCP runtime.");

function logReaOutput(stream, chunk) {
  const value = String(chunk);
  if (value.includes("MCP transport listening")) ready = true;
  for (const line of value.split(/\r?\n/).filter(Boolean)) {
    console.error("[REA]", line);
  }
}

rea.stdout.setEncoding("utf8");
rea.stderr.setEncoding("utf8");
rea.stdout.on("data", (chunk) => logReaOutput("stdout", chunk));
rea.stderr.on("data", (chunk) => logReaOutput("stderr", chunk));

async function readMcpResponse(response) {
  const body = await response.text();
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${body.slice(0,400)}`);
  if (!body) return null;
  if ((response.headers.get("content-type") || "").includes("text/event-stream")) {
    const data = body.split(/\r?\n/).filter(line => line.startsWith("data:")).map(line => line.slice(5).trim()).filter(Boolean);
    for (let i = data.length - 1; i >= 0; i--) {
      try { return JSON.parse(data[i]); } catch {}
    }
    throw new Error("Unparseable MCP event stream");
  }
  return JSON.parse(body);
}

async function runMcpSelfTest() {
  if (selfTestStarted) return;
  selfTestStarted = true;
  let sessionId;
  try {
    const initResponse = await fetch(`http://127.0.0.1:${reaPort}/mcp`, {
      method: "POST",
      headers: { "content-type": "application/json", "accept": "application/json, text/event-stream" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-03-26",
          capabilities: {},
          clientInfo: { name: "anything-rea-host-selftest", version: "1.0.0" }
        }
      })
    });
    sessionId = initResponse.headers.get("mcp-session-id");
    const init = await readMcpResponse(initResponse);
    if (init?.error) throw new Error(init.error.message || "MCP initialize failed");
    if (!sessionId) throw new Error("MCP initialize did not return a session ID");

    await fetch(`http://127.0.0.1:${reaPort}/mcp`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "accept": "application/json, text/event-stream",
        "mcp-session-id": sessionId
      },
      body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })
    });

    const toolsResponse = await fetch(`http://127.0.0.1:${reaPort}/mcp`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "accept": "application/json, text/event-stream",
        "mcp-session-id": sessionId
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} })
    });
    const listed = await readMcpResponse(toolsResponse);
    if (listed?.error) throw new Error(listed.error.message || "MCP tools/list failed");
    const tools = listed?.result?.tools ?? [];
    toolCount = tools.length;
    mcpVerified = tools.length > 0;
    console.log(`REA MCP self-test ${mcpVerified ? "PASSED" : "FAILED"}: ${toolCount} tools exposed.`);
    if (tools.length) console.log("REA tool sample:", tools.slice(0, 12).map(tool => tool.name).join(", "));

    const safeReadOnlyTool = tools.find(tool =>
      /^(list|get|read|show|describe|help|version|status|capabilities|info)[_-]/i.test(tool.name) &&
      (!Array.isArray(tool.inputSchema?.required) || tool.inputSchema.required.length === 0)
    );
    if (safeReadOnlyTool) {
      smokeToolName = safeReadOnlyTool.name;
      const callResponse = await fetch(`http://127.0.0.1:${reaPort}/mcp`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "accept": "application/json, text/event-stream",
          "mcp-session-id": sessionId
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 3,
          method: "tools/call",
          params: { name: smokeToolName, arguments: {} }
        })
      });
      const callResult = await readMcpResponse(callResponse);
      smokeToolOk = !callResult?.result?.isError && !callResult?.error;
      console.log(`REA read-only tool smoke test ${smokeToolOk ? "PASSED" : "FAILED"}: ${smokeToolName}`);
      if (!smokeToolOk) console.error("REA smoke-test result:", JSON.stringify(callResult).slice(0, 700));
    } else {
      console.log("REA smoke test skipped: no safe no-argument read-only tool found.");
    }
  } catch (error) {
    console.error("REA MCP self-test failed:", error.message);
  } finally {
    if (sessionId) {
      try {
        await fetch(`http://127.0.0.1:${reaPort}/mcp`, {
          method: "DELETE",
          headers: { "mcp-session-id": sessionId }
        });
      } catch {}
    }
  }
}

const probeTimer = setInterval(() => {
  if (ready || childExited || probing) return;
  probing = true;
  const socket = net.createConnection({ host: "127.0.0.1", port: reaPort });
  socket.setTimeout(1000);
  socket.once("connect", () => {
    ready = true;
    probing = false;
    console.log("Official REA MCP listener is ready.");
    socket.end();
    void runMcpSelfTest();
  });
  socket.once("error", () => { probing = false; });
  socket.once("timeout", () => { socket.destroy(); probing = false; });
}, 500);
probeTimer.unref();

rea.on("error", (error) => {
  console.error("Could not start official REA runtime:", error);
  process.exit(1);
});
rea.on("exit", (code, signal) => {
  childExited = true;
  ready = false;
  clearInterval(probeTimer);
  console.error("REA runtime exited", { code, signal });
  if (!shuttingDown) process.exit(1);
});

function authorized(header) {
  if (typeof header !== "string" || !header.startsWith("Bearer ")) return false;
  const supplied = Buffer.from(header.slice(7));
  const expected = Buffer.from(token);
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

const server = http.createServer((req, res) => {
  if (req.method === "GET" && req.url === "/healthz") {
    const healthy = ready && !childExited;
    res.writeHead(healthy ? 200 : 503, { "content-type": "application/json", "cache-control": "no-store" });
    res.end(JSON.stringify({ ok: healthy, engine: "rea-agents@7.1.0", mcpVerified, toolCount, smokeToolName, smokeToolOk }));
    return;
  }

  if (req.url !== "/mcp") {
    res.writeHead(404, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "Not found" }));
    return;
  }

  if (!authorized(req.headers.authorization)) {
    res.writeHead(401, { "content-type": "application/json", "www-authenticate": "Bearer" });
    res.end(JSON.stringify({ error: "Unauthorized" }));
    return;
  }

  if (!ready || childExited) {
    res.writeHead(503, { "content-type": "application/json", "retry-after": "5" });
    res.end(JSON.stringify({ error: "REA is starting or unavailable" }));
    return;
  }

  const headers = {};
  for (const name of ["content-type", "accept", "mcp-session-id", "mcp-protocol-version"]) {
    if (req.headers[name] !== undefined) headers[name] = req.headers[name];
  }
  headers.host = `127.0.0.1:${reaPort}`;

  const upstream = http.request({
    host: "127.0.0.1",
    port: reaPort,
    path: "/mcp",
    method: req.method,
    headers
  }, (upstreamRes) => {
    const responseHeaders = {};
    for (const name of ["content-type", "cache-control", "mcp-session-id", "mcp-protocol-version", "retry-after"]) {
      if (upstreamRes.headers[name] !== undefined) responseHeaders[name] = upstreamRes.headers[name];
    }
    res.writeHead(upstreamRes.statusCode || 502, responseHeaders);
    upstreamRes.pipe(res);
  });

  upstream.on("error", (error) => {
    console.error("REA proxy request failed:", error.message);
    if (!res.headersSent) {
      res.writeHead(502, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "REA upstream unavailable" }));
    } else {
      res.destroy(error);
    }
  });

  req.on("aborted", () => upstream.destroy());
  res.on("close", () => {
    if (!res.writableEnded) upstream.destroy();
  });
  req.pipe(upstream);
});

server.listen(publicPort, "0.0.0.0", () => {
  console.log(`Authenticated REA gateway listening on port ${publicPort}`);
});

function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  ready = false;
  clearInterval(probeTimer);
  server.close();
  rea.kill("SIGTERM");
  const force = setTimeout(() => rea.kill("SIGKILL"), 8000);
  force.unref();
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
