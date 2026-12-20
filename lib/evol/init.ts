// `evol-driven init`: adopts a folder as an evol project (F2). It writes what a project needs before its first phase and
// nothing that approves or advances: the configuration, the state at `briefing`, the gate key in the controller's
// directory (never in the workspace), the Engram project name (D51) and the ignore lines. Joining a later phase, which
// would mark earlier ones done without approval, is not offered: a project always starts at `briefing`.
import { appendFileSync, existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { detectLayout } from "./adopt.ts";
import { parseConfig, saveConfig } from "./config.ts";
import type { EvolConfig, ModuleConfig } from "./config.ts";
import { controllerOf, loadContext } from "./pipeline.ts";
import { ensureProjectKey } from "./controller.ts";
import { loadDisciplines } from "./disciplines.ts";
import { UserError } from "./errors.ts";
import { journalAppend } from "./journal.ts";
import { ensureEngramProject } from "./memory/project.ts";
import { CONFIG_FILE, EVOL_DIR, findProjectRoot } from "./paths.ts";
import { getProfile } from "./profiles.ts";
import { STACK_IDS, isStackId } from "./stacks.ts";
import type { StackId } from "./stacks.ts";
import { initState } from "./state.ts";

export interface InitOptions {
	dir: string;
	name?: string;
	profile?: string;
	disciplines?: string[];
	/** `name=path[:ID,ID]` */
	modules?: string[];
	stack?: string;
	memory?: boolean;
	controllerDir?: string;
}

export interface InitResult {
	root: string;
	name: string;
	projectId: string;
	engramProject: string;
	engramCreated: boolean;
	keyCreated: boolean;
	notes: string[];
}

const MODULE_SPEC = /^([a-z][a-z0-9-]*)=([^:]+)(?::(.+))?$/;
const GITIGNORE_LINES = [".evol/codegraph.sqlite*", ".evol/codegraph.lock"];

export function sanitizeName(raw: string): string {
	const name = raw.replace(/^@[^/]+\//, "").toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "");
	if (!/^[a-z][a-z0-9-]*$/.test(name)) throw new UserError("init.bad_name", { raw });
	return name;
}

function folderName(root: string): string {
	const file = join(root, "package.json");
	if (existsSync(file)) {
		try {
			const pkg = JSON.parse(readFileSync(file, "utf8")) as { name?: unknown };
			if (typeof pkg.name === "string" && pkg.name !== "") return pkg.name;
		} catch {
			// not a readable package.json: the folder name is used
		}
	}
	return basename(root);
}

function ensureIgnoreLines(root: string): void {
	const file = join(root, ".gitignore");
	const current = existsSync(file) ? readFileSync(file, "utf8") : "";
	const missing = GITIGNORE_LINES.filter((line) => !current.split("\n").includes(line));
	if (missing.length === 0) return;
	const separator = current === "" || current.endsWith("\n") ? "" : "\n";
	writeFileSync(file, `${current}${separator}${current === "" ? "" : "\n"}# evol: derived data, rebuilt on demand\n${missing.join("\n")}\n`);
}

export function initProject(options: InitOptions): InitResult {
	const root = resolve(options.dir);
	if (!existsSync(root) || !statSync(root).isDirectory()) throw new UserError("init.no_folder", { dir: root });
	const enclosing = findProjectRoot(root);
	if (enclosing !== null) throw new UserError(enclosing === root ? "init.already_project" : "init.inside_project", { dir: root, enclosing, file: CONFIG_FILE });
	if (existsSync(join(root, EVOL_DIR, "state.json"))) throw new UserError("init.state_exists", { dir: join(root, EVOL_DIR) });
	if (options.profile !== undefined && options.disciplines !== undefined) throw new UserError("init.profile_and_disciplines");
	let stack: StackId | undefined;
	if (options.stack !== undefined) {
		if (!isStackId(options.stack)) throw new UserError("init.bad_stack", { stacks: STACK_IDS.join(", ") });
		stack = options.stack;
	}
	const registry = loadDisciplines();
	const name = sanitizeName(options.name ?? folderName(root));
	const shared = options.disciplines ?? getProfile(options.profile ?? "base").disciplinas;
	const specs = options.modules ?? [];
	const parsed = specs.length === 0
		? [{ name: "app", root: ".", ids: shared }]
		: specs.map((spec) => {
			const match = MODULE_SPEC.exec(spec);
			if (!match) throw new UserError("init.bad_module", { spec });
			const ids = match[3] === undefined ? shared : match[3].split(",").map((id) => id.trim()).filter((id) => id !== "");
			return { name: match[1] as string, root: match[2] as string, ids };
		});
	const notes: string[] = [];
	const modules: ModuleConfig[] = parsed.map((module) => {
		const dir = join(root, module.root);
		if (!existsSync(dir) || !statSync(dir).isDirectory()) throw new UserError("init.module_folder_missing", { name: module.name, dir });
		const detection = detectLayout(dir, module.ids, registry, stack === undefined ? {} : { lenguaje: stack });
		notes.push(...detection.notes.map((note) => `[${module.name}] ${note}`));
		return {
			name: module.name,
			root: module.root,
			disciplinas: module.ids,
			...(Object.keys(detection.rutas).length > 0 ? { rutas: detection.rutas } : {}),
			...(Object.keys(detection.comandos).length > 0 ? { comandos: detection.comandos } : {}),
		};
	});
	// Everything is validated before the first write: from here on files are only added.
	const config: EvolConfig = parseConfig(
		{ name, version: 1, codeIntel: "native", memory: { enabled: options.memory !== false }, qa: { requireTestsForChangedSymbols: false, requireCriteriaCoverage: false }, modules },
		registry,
	);
	saveConfig(root, config);
	const state = initState(root);
	const extra = options.controllerDir === undefined ? {} : { controllerDir: options.controllerDir };
	const key = ensureProjectKey(controllerOf(loadContext(root, extra)));
	const engram = ensureEngramProject(root, state.projectId);
	journalAppend(root, "project-initialized", { name, phase: state.currentPhase, perfil: options.profile ?? "base" });
	ensureIgnoreLines(root);
	return { root, name, projectId: state.projectId, engramProject: engram.project, engramCreated: engram.created, keyCreated: key.created, notes };
}
