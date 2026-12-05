// S1: ¿una herramienta de la extensión puede guardar en Engram con `ctx.executeTool("mem_save")` y
// observar el resultado REAL (no el texto del modelo)? Sesión Pi real, proveedor sin red, Engram aislada.
// Uso: ENGRAM_URL=http://127.0.0.1:7447 ENGRAM_BIN=/bin/false node --experimental-strip-types s1-harness.ts <ruta/gentle-engram/index.ts> <cwd-proyecto>
import { mkdtempSync, rmSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { AssistantMessage, ToolCall } from "@earendil-works/pi-ai";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";

const [engramIndex, projectCwd] = process.argv.slice(2);
const sdk = await import("@earendil-works/pi-coding-agent");
const ai = await import("@earendil-works/pi-ai");
const { default: gentleEngram } = await import(pathToFileURL(engramIndex).href);

const root = mkdtempSync(join(tmpdir(), "s1-"));
mkdirSync(projectCwd, { recursive: true });
const observed: Array<Record<string, unknown>> = [];
let probeOutcome: unknown;
const model = { id: "driver", name: "driver", provider: "s1-fixture", api: "s1-fixture", baseUrl: "http://invalid.local", reasoning: false, input: ["text"], contextWindow: 1_000_000, maxTokens: 1024, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } } as const;
const settings = sdk.SettingsManager.inMemory({ compaction: { enabled: false }, retry: { enabled: false }, cacheWarming: "off", packages: [] });
const runtime = await sdk.ModelRuntime.create({ credentials: new ai.InMemoryCredentialStore(), modelsPath: null, modelsStorePath: join(root, "models.json"), refreshOnCreate: false, allowModelNetwork: false });
const script: Array<{ name: string; arguments: Record<string, unknown> } | undefined> = [
	{ name: "evol_probe", arguments: { title: "s1-prueba", content: "guardado vía executeTool", topic: "evol/s1/prueba" } },
	{ name: "evol_probe", arguments: { title: "s1-fallo", content: "debe fallar", topic: "evol/s1/x", tool: "mem_inexistente" } },
	undefined,
];
let n = 0;
const loader = new sdk.DefaultResourceLoader({
	cwd: projectCwd, agentDir: join(root, "profile"), settingsManager: settings,
	noExtensions: true, noSkills: true, noPromptTemplates: true, noThemes: true, noContextFiles: true,
	extensionFactories: [(pi: ExtensionAPI) => {
		gentleEngram(pi);
		pi.on("tool_execution_end", (e: any) => { observed.push({ toolName: e.toolName, isError: e.isError, parent: e.parentToolCallId ?? null, resultHead: JSON.stringify(e.result).slice(0, 160) }); });
		pi.registerTool({
			name: "evol_probe", label: "evol_probe", description: "S1 probe: saves through executeTool and reports the real outcome.",
			parameters: Type.Object({ title: Type.String(), content: Type.String(), topic: Type.String(), tool: Type.Optional(Type.String()) }),
			async execute(_id: string, p: any, _signal: unknown, _upd: unknown, ctx: any) {
				const out = await ctx.executeTool(p.tool ?? "mem_save", { title: p.title, content: p.content, type: "decision", topic_key: p.topic });
				(probeOutcome as any) = [...((probeOutcome as any) ?? []), { tool: p.tool ?? "mem_save", isError: out?.isError ?? null, keys: Object.keys(out ?? {}), head: JSON.stringify(out).slice(0, 220) }];
				return { content: [{ type: "text", text: out?.isError ? "FALLO real" : "OK real" }], details: {} };
			},
		} as never);
		pi.registerProvider("s1-fixture", {
			api: "s1-fixture", apiKey: "fixture-only", baseUrl: "http://invalid.local",
			models: [{ id: model.id, name: model.name, reasoning: false, input: ["text"], cost: model.cost, contextWindow: model.contextWindow, maxTokens: model.maxTokens }],
			streamSimple() {
				const req = script[n++];
				const stream = ai.createAssistantMessageEventStream();
				const message: AssistantMessage = { role: "assistant", api: model.api, provider: model.provider, model: model.id, content: [], stopReason: "pending" as never, timestamp: Date.now(), usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
				queueMicrotask(() => {
					stream.push({ type: "start", partial: message });
					if (req) { const tc: ToolCall = { type: "toolCall", id: `c${n}`, ...req } as ToolCall; message.content.push(tc); stream.push({ type: "toolcall_start", contentIndex: 0, partial: message }); stream.push({ type: "toolcall_end", contentIndex: 0, toolCall: tc, partial: message }); }
					message.stopReason = req ? "toolUse" : "stop";
					stream.push({ type: "done", reason: message.stopReason, message }); stream.end();
				});
				return stream;
			},
		});
	}],
});
await loader.reload();
console.log("errores de carga:", JSON.stringify(loader.getExtensions().errors));
const { session } = await sdk.createAgentSession({ cwd: projectCwd, agentDir: join(root, "profile"), modelRuntime: runtime, model: model as never, thinkingLevel: "off", resourceLoader: loader, tools: ["read", "evol_probe", "mem_save"], sessionManager: sdk.SessionManager.inMemory(projectCwd), settingsManager: settings });
console.log("herramientas activas:", JSON.stringify(session.getActiveToolNames?.() ?? null));
try { await session.prompt("probar"); await session.agent?.waitForIdle?.(); } finally { session.dispose?.(); }
console.log("RESULTADO executeTool:", JSON.stringify(probeOutcome, null, 1));
console.log("EVENTOS tool_execution_end:", JSON.stringify(observed, null, 1));
rmSync(root, { recursive: true, force: true });
process.exit(0);
