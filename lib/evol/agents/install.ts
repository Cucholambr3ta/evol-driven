// Installs the project's agents into `.pi/agents/` (E8). It runs in the controller's process, from a person's command,
// never from the agent: `.pi/agents` is read only inside the sandbox (S2/S6). Only `evol-*.md` files are managed here;
// any other agent of the project is left alone. A mandatory agent that is off without a signed record refuses the install.
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { PipelineContext } from "../pipeline.ts";
import { translatorFromEnv } from "../../i18n/index.ts";
import { generateAgents } from "./generate.ts";
import { approvedSwitchOffs } from "./switch.ts";

export interface InstallResult {
	dir: string;
	written: string[];
	unchanged: string[];
	removed: string[];
}

export const PROJECT_AGENTS_DIR = join(".pi", "agents");
const MANAGED = /^evol-[a-z0-9]+\.md$/;

export function installAgents(ctx: PipelineContext, env: NodeJS.ProcessEnv = process.env): InstallResult {
	const translator = translatorFromEnv({ env, projectRoot: ctx.root, ...(ctx.config.locale ? { configured: ctx.config.locale } : {}) });
	// throws, naming the agent, when a mandatory one is off without a signed record
	const generated = generateAgents(ctx.registry.all(), ctx.config.agentes, translator, { apagadosAprobados: approvedSwitchOffs(ctx) });
	const dir = join(ctx.root, PROJECT_AGENTS_DIR);
	mkdirSync(dir, { recursive: true });
	const wanted = new Map(generated.filter((g) => g.agent.activo).map((g) => [g.file, g.content]));
	const result: InstallResult = { dir, written: [], unchanged: [], removed: [] };
	for (const [file, content] of wanted) {
		const target = join(dir, file);
		if (existsSync(target) && readFileSync(target, "utf8") === content) result.unchanged.push(file);
		else {
			const temporary = `${target}.${process.pid}.tmp`;
			writeFileSync(temporary, content);
			renameSync(temporary, target);
			result.written.push(file);
		}
	}
	for (const file of readdirSync(dir)) {
		if (MANAGED.test(file) && !wanted.has(file)) {
			rmSync(join(dir, file));
			result.removed.push(file);
		}
	}
	return result;
}
