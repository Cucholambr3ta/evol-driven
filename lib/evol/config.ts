import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { isAbsolute, join, normalize } from "node:path";
import { Type, type Static } from "typebox";
import Value from "typebox/value";
import { AgentOverrideSchema, resolveAgents } from "./agents/config.ts";
import { canonicalDisciplineId, firstSchemaProblem, validateModuleOverrides } from "./disciplines.ts";
import type { DisciplineRegistry } from "./disciplines.ts";
import { UserError } from "./errors.ts";
import { t } from "./i18n.ts";
import { CONFIG_FILE } from "./paths.ts";

const nonEmpty = () => Type.String({ minLength: 1 });
const StringMap = () => Type.Record(Type.String(), nonEmpty());

const ModuleSchema = Type.Object({
	name: nonEmpty(),
	/** Defaults to ".". */
	root: Type.Optional(Type.String()),
	disciplinas: Type.Array(nonEmpty()),
	/** Moves an artifact: default path/pattern -> the path this project really uses (inside the module). */
	rutas: Type.Optional(StringMap()),
	/** Replaces the command a discipline runs: discipline id -> command. */
	comandos: Type.Optional(StringMap()),
});

/** evol 0.5 format (D20). Unknown legacy fields (`memory.wing`) are accepted and ignored: memory is Engram now (D0/D51). */
const ConfigSchema = Type.Object({
	name: nonEmpty(),
	version: Type.Literal(1),
	/** GitNexus is not part of evol-driven (D1): only the native indexer exists. */
	codeIntel: Type.Optional(Type.Union([Type.Literal("native"), Type.Literal("gitnexus")])),
	memory: Type.Optional(Type.Object({ wing: Type.Optional(nonEmpty()), enabled: Type.Optional(Type.Boolean()) })),
	/** Forces the interface language (D5); otherwise the system locale decides. */
	locale: Type.Optional(Type.Union([Type.Literal("es"), Type.Literal("en")])),
	qa: Type.Optional(
		Type.Object({
			requireTestsForChangedSymbols: Type.Optional(Type.Boolean()),
			/** Every CA-n criterion needs a scenario and a test that names it. */
			requireCriteriaCoverage: Type.Optional(Type.Boolean()),
		}),
	),
	modules: Type.Array(ModuleSchema, { minItems: 1 }),
	/** Per-discipline agents (E8, plan §10.1): `agentes.<ID>`. Validated against the ceilings of the role on load. */
	agentes: Type.Optional(Type.Record(Type.String({ minLength: 1 }), AgentOverrideSchema)),
	/** The reference documentation the agents of this project may query. Off unless the project turns it on. */
	knowledge: Type.Optional(Type.Object({ activo: Type.Optional(Type.Boolean()), fuentes: Type.Optional(Type.Array(nonEmpty())) })),
	/** Security tests that talk to a running service: only what is declared here counts as the project's own. */
	security: Type.Optional(
		Type.Object({
			objetivos: Type.Optional(
				Type.Array(
					Type.Object({
						nombre: nonEmpty(),
						url: Type.String({ pattern: "^https?://[^\\s/]+\\S*$" }),
						openapi: Type.Optional(nonEmpty()),
						/** Only reads (GET and HEAD) unless the project says writes are fine here. */
						escritura: Type.Optional(Type.Boolean()),
					}),
				),
			),
		}),
	),
	/** How the report looks. Without a brand the report is neutral. */
	report: Type.Optional(Type.Object({ brand: Type.Optional(Type.Object({ name: Type.Optional(nonEmpty()), color: Type.Optional(Type.String({ pattern: "^#?[0-9a-fA-F]{6}$" })) })) })),
});

type RawConfig = Static<typeof ConfigSchema>;
type RawModule = Static<typeof ModuleSchema>;

export type ModuleConfig = Omit<RawModule, "root"> & { root: string };
export type EvolConfig = Omit<RawConfig, "codeIntel" | "memory" | "qa" | "modules" | "security"> & {
	codeIntel: "native";
	memory: { wing?: string; enabled: boolean };
	qa: { requireTestsForChangedSymbols: boolean; requireCriteriaCoverage: boolean };
	modules: ModuleConfig[];
	security?: { objetivos: { nombre: string; url: string; openapi?: string; escritura: boolean }[] };
};

export function parseConfig(raw: unknown, registry?: DisciplineRegistry): EvolConfig {
	if (!Value.Check(ConfigSchema, raw)) throw new UserError("config.invalid", { file: CONFIG_FILE, detail: firstSchemaProblem(ConfigSchema, raw) });
	const config = raw as RawConfig;
	if (config.codeIntel === "gitnexus") throw new UserError("config.gitnexus_unsupported", { file: CONFIG_FILE });
	const names = new Set<string>();
	const modules: ModuleConfig[] = [];
	for (const mod of config.modules) {
		if (names.has(mod.name)) throw new UserError("config.duplicate_module", { file: CONFIG_FILE, name: mod.name });
		names.add(mod.name);
		const root = mod.root ?? ".";
		const normalized = normalize(root);
		if (isAbsolute(normalized) || normalized.startsWith("..")) throw new UserError("config.module_outside", { file: CONFIG_FILE, name: mod.name });
		const disciplinas = mod.disciplinas.map(canonicalDisciplineId);
		const comandos = mod.comandos ? Object.fromEntries(Object.entries(mod.comandos).map(([id, command]) => [canonicalDisciplineId(id), command])) : undefined;
		const resolved: ModuleConfig = { ...mod, root, disciplinas, ...(comandos ? { comandos } : {}) };
		if (registry) {
			const known = registry.ids();
			for (const id of disciplinas) if (!known.has(id)) throw new UserError("config.unknown_discipline", { file: CONFIG_FILE, name: mod.name, id });
			const problems = validateModuleOverrides(registry, resolved, (key, params) => t(key, params));
			if (problems.length > 0) throw new UserError("config.module_problems", { file: CONFIG_FILE, name: mod.name, problems: problems.join("\n  - ") });
		}
		modules.push(resolved);
	}
	if (registry && config.agentes) resolveAgents(registry.all(), config.agentes, { sinComprobarObligatorios: true });
	const { memory, qa, security, ...rest } = config;
	return {
		...rest,
		codeIntel: "native",
		memory: { ...(memory?.wing ? { wing: memory.wing } : {}), enabled: memory?.enabled ?? true },
		qa: { requireTestsForChangedSymbols: qa?.requireTestsForChangedSymbols ?? false, requireCriteriaCoverage: qa?.requireCriteriaCoverage ?? false },
		modules,
		...(security ? { security: { objetivos: (security.objetivos ?? []).map((o) => ({ ...o, escritura: o.escritura ?? false })) } } : {}),
	};
}

export function loadConfig(root: string, registry?: DisciplineRegistry): EvolConfig {
	const file = join(root, CONFIG_FILE);
	if (!existsSync(file)) throw new UserError("config.missing", { file: CONFIG_FILE, root });
	let raw: unknown;
	try {
		raw = JSON.parse(readFileSync(file, "utf8"));
	} catch (error) {
		throw new UserError("config.json_invalid", { file: CONFIG_FILE, detail: (error as Error).message });
	}
	return parseConfig(raw, registry);
}

/** Atomic, so a crash never leaves a half-written configuration (the file is part of what a person approves, D43). */
export function saveConfig(root: string, config: EvolConfig): void {
	const file = join(root, CONFIG_FILE);
	const temporary = `${file}.${process.pid}.tmp`;
	writeFileSync(temporary, `${JSON.stringify(config, null, 2)}\n`);
	renameSync(temporary, file);
}
