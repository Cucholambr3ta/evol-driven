// S2 (agentes generados + sobrescrituras) y S3 (variantes de skills por locale con resources_discover).
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { discoverAgentsIn, profileAgentDirectories } from "../../../lib/agents-config.ts";
const L = process.argv[2];
const proj = join(L, "proj"), home = join(L, "home");
const found = discoverAgentsIn({ cwd: proj, home, agentHome: join(home, ".pi", "agent"), configHome: join(L, "cfg") } as never, profileAgentDirectories({ cwd: proj, home, agentHome: join(home, ".pi", "agent") } as never));
console.log("S2 errores:", JSON.stringify(found.errors));
for (const a of found.agents) if (["evol-tdd", "gentle-ai-verify"].includes(a.name))
	console.log("S2", a.name, JSON.stringify({ origen: found.sources.get(a.name), scope: a.scope, model: a.model, thinking: a.thinking, mode: a.mode, tools: a.tools }));
console.log("S2 total agentes descubiertos:", found.agents.length);

const sdk = await import("@earendil-works/pi-coding-agent");
for (const locale of ["es", "en"]) {
	const settings = sdk.SettingsManager.inMemory({ packages: [] });
	const loader = new sdk.DefaultResourceLoader({
		cwd: proj, agentDir: join(home, ".pi", "agent"), settingsManager: settings,
		noExtensions: true, noSkills: false, noPromptTemplates: true, noThemes: true, noContextFiles: true,
		extensionFactories: [(pi: ExtensionAPI) => { pi.on("resources_discover", () => ({ skillPaths: [join(L, `skills-${locale}`)] })); }],
	});
	await loader.reload();
	const { skills } = loader.getSkills();
	console.log(`S3 locale=${locale}:`, JSON.stringify(skills.map((s: any) => ({ name: s.name, description: s.description }))));
}
