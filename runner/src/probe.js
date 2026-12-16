import {
  createAgentSession,
  createCodemodeExtension,
  createMcpExtension,
  createToolSearchExtension,
  DefaultResourceLoader,
  getAgentDir,
  SessionManager,
  SettingsManager
} from "@earendil-works/pi-coding-agent";

const reaVersion = "7.1.0";
const cwd = process.cwd();

function registerReaServer(pi) {
  pi.registerMcpServer("rea", {
    command: "npx",
    args: ["-y", "rea-agents@" + reaVersion, "mcp"],
    exposure: "deferred",
    description: "REA reverse-engineering tools for inspecting authorized websites, applications, and software artifacts."
  });
}

const resourceLoader = new DefaultResourceLoader({
  cwd,
  agentDir: getAgentDir(),
  extensionFactories: [
    createCodemodeExtension({ mode: "on" }),
    createToolSearchExtension(),
    registerReaServer,
    createMcpExtension()
  ]
});

await resourceLoader.reload();

const settingsManager = SettingsManager.create(cwd);
settingsManager.applyOverrides({
  defaultTools: ["+codemode", "+tool_search"]
});

const { session } = await createAgentSession({
  resourceLoader,
  settingsManager,
  sessionManager: SessionManager.inMemory()
});

try {
  await session.bindExtensions({});
  console.log("Anything Pi runner initialized.");
  console.log("Pi active tools:", session.getActiveToolNames().join(", "));
  console.log("REA MCP registration requested at version", reaVersion);
  console.log("This smoke test does not send a model prompt or consume model tokens.");
} finally {
  session.dispose();
}
