// S3: variantes de skills por locale con resources_discover, en una sesión Pi real.
import { join } from "node:path";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
const L = process.argv[2];
const sdk = await import("@earendil-works/pi-coding-agent");
const ai = await import("@earendil-works/pi-ai");
for (const locale of ["es", "en"]) {
	const root = mkdtempSync(join(tmpdir(), "s3-"));
	const proj = join(L, "proj"), agentDir = join(root, "agent");
	const model = { id: "d", name: "d", provider: "s3", api: "s3", baseUrl: "http://invalid.local", reasoning: false, input: ["text"], contextWindow: 1e6, maxTokens: 1024, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } } as const;
	const settings = sdk.SettingsManager.inMemory({ compaction: { enabled: false }, retry: { enabled: false }, cacheWarming: "off", packages: [] });
	const runtime = await sdk.ModelRuntime.create({ credentials: new ai.InMemoryCredentialStore(), modelsPath: null, modelsStorePath: join(root, "m.json"), refreshOnCreate: false, allowModelNetwork: false });
	const loader = new sdk.DefaultResourceLoader({
		cwd: proj, agentDir, settingsManager: settings, noExtensions: true, noSkills: true, noPromptTemplates: true, noThemes: true, noContextFiles: true,
		extensionFactories: [(pi: ExtensionAPI) => {
			pi.on("resources_discover", () => ({ skillPaths: [join(L, `skills-${locale}`)] }));
			pi.registerProvider("s3", { api: "s3", apiKey: "x", baseUrl: "http://invalid.local", models: [{ id: "d", name: "d", reasoning: false, input: ["text"], cost: model.cost, contextWindow: 1e6, maxTokens: 1024 }], streamSimple() { throw new Error("no se usa"); } });
		}],
	});
	await loader.reload();
	const { session } = await sdk.createAgentSession({ cwd: proj, agentDir, modelRuntime: runtime, model: model as never, thinkingLevel: "off", resourceLoader: loader, tools: ["read"], sessionManager: sdk.SessionManager.inMemory(proj), settingsManager: settings });
	await (session as any).bindExtensions?.({}); await new Promise((r) => setTimeout(r, 300));
	console.log(`S3 locale=${locale}:`, JSON.stringify(loader.getSkills().skills.map((s: any) => ({ name: s.name, description: s.description }))));
	session.dispose?.(); rmSync(root, { recursive: true, force: true });
}
process.exit(0);
