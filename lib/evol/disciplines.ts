import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Type, type Static, type TSchema } from "typebox";
import Value from "typebox/value";
import { UserError } from "./errors.ts";
import { packageRoot } from "./paths.ts";
import { PHASES, phaseIndex } from "./phases.ts";
import type { Phase } from "./phases.ts";
import { ROLE_IDS } from "./roles.ts";

/** The documentation checks a `documentos` verification can ask for (the checks themselves arrive with E4c). */
export const DOC_PARTS = ["granular", "requisitos", "evidencia", "sprints"] as const;

/** Ids of evol 0.5 renamed to avoid the acronym clash with Organic Driven Development (D15). Old configs keep working. */
export const LEGACY_DISCIPLINE_IDS: Readonly<Record<string, string>> = { ODD_API: "OAPIDD", ODD_OBS: "OBSDD" };

export function canonicalDisciplineId(id: string): string {
	return LEGACY_DISCIPLINE_IDS[id] ?? id;
}

export const FORMATS = ["md", "json", "yaml", "feature", "sql", "ts", "avsc", "puml", "tf", "texto"] as const;
export type Format = (typeof FORMATS)[number];

const literals = <T extends string>(values: readonly T[]) => Type.Union(values.map((value) => Type.Literal(value)));
const PhaseSchema = Type.Union([Type.Literal("briefing"), Type.Literal("spec"), Type.Literal("plan"), Type.Literal("build"), Type.Literal("qa"), Type.Literal("retro")]);
const optionalPhases = { fases: Type.Optional(Type.Array(PhaseSchema, { minItems: 1 })) };

const ArtifactSchema = Type.Object({
	patron: Type.String({ minLength: 1 }),
	formato: literals(FORMATS),
	/** Minimum number of files. 0 means optional: validated only if present. Defaults to 1. */
	min: Type.Optional(Type.Integer({ minimum: 0 })),
});

const VerificationSchema = Type.Union([
	Type.Object({ tipo: Type.Literal("contiene"), archivo: Type.String({ minLength: 1 }), patron: Type.String({ minLength: 1 }), flags: Type.Optional(Type.String({ pattern: "^[imsu]*$" })), mensaje: Type.String({ minLength: 1 }), ...optionalPhases }),
	Type.Object({ tipo: Type.Literal("escenarios"), ...optionalPhases }),
	Type.Object({ tipo: Type.Literal("documentos"), comprobacion: literals(DOC_PARTS), ...optionalPhases }),
	Type.Object({
		tipo: Type.Literal("secciones"),
		patron: Type.String({ minLength: 1 }),
		secciones: Type.Array(Type.Object({ nombre: Type.String({ minLength: 1 }), motivo: Type.Optional(Type.String({ minLength: 1 })) }), { minItems: 1 }),
		nivel: Type.Optional(literals(["bloqueo", "aviso"] as const)),
		...optionalPhases,
	}),
	Type.Object({ tipo: Type.Literal("sqlPar"), base: Type.String({ minLength: 1 }), ...optionalPhases }),
	Type.Object({ tipo: Type.Literal("sinCriticos"), archivo: Type.String({ minLength: 1 }), ...optionalPhases }),
	Type.Object({ tipo: Type.Literal("escaneoSeguridad"), ...optionalPhases }),
	Type.Object({ tipo: Type.Literal("comando"), comando: Type.String({ minLength: 1 }), ...optionalPhases }),
]);

export const DisciplineSchema = Type.Object({
	id: Type.String({ pattern: "^[A-Za-z0-9_]+$" }),
	nombre: Type.String({ minLength: 1 }),
	tipo: literals(["base", "extendida"] as const),
	/** The one role that applies this discipline (see roles.ts): every discipline has exactly one. */
	rol: literals(ROLE_IDS),
	/** The skill that applies this discipline: its id (folder name) in the skills library. */
	skill: Type.Optional(Type.String({ pattern: "^[a-z0-9]+(-[a-z0-9]+)*$" })),
	fases: Type.Array(PhaseSchema, { minItems: 1 }),
	/** Transversal disciplines apply from their first phase onwards. */
	transversal: Type.Optional(Type.Boolean()),
	artefactos: Type.Array(ArtifactSchema, { minItems: 1 }),
	verificaciones: Type.Array(VerificationSchema),
});

export type Discipline = Omit<Static<typeof DisciplineSchema>, "artefactos"> & { artefactos: (Static<typeof ArtifactSchema> & { min: number })[] };
export type Artifact = Discipline["artefactos"][number];
export type Verification = Static<typeof VerificationSchema>;

export function firstSchemaProblem(schema: TSchema, value: unknown): string {
	for (const error of Value.Errors(schema, value)) return `${error.instancePath || "/"}: ${error.message}`;
	return "";
}

export class DisciplineRegistry {
	private readonly byId: Map<string, Discipline>;

	constructor(disciplines: Discipline[]) {
		this.byId = new Map(disciplines.map((d) => [d.id, d]));
	}

	get(id: string): Discipline | undefined {
		return this.byId.get(canonicalDisciplineId(id));
	}

	ids(): ReadonlySet<string> {
		return new Set(this.byId.keys());
	}

	all(): Discipline[] {
		return [...this.byId.values()];
	}
}

export function loadDisciplines(dir: string = join(packageRoot(), "disciplines")): DisciplineRegistry {
	const found: Discipline[] = [];
	for (const file of readdirSync(dir).filter((f) => f.endsWith(".json")).sort()) {
		const raw: unknown = JSON.parse(readFileSync(join(dir, file), "utf8"));
		if (!Value.Check(DisciplineSchema, raw)) throw new UserError("discipline.invalid", { file, detail: firstSchemaProblem(DisciplineSchema, raw) });
		const parsed = raw as Static<typeof DisciplineSchema>;
		if (parsed.id !== file.replace(/\.json$/, "")) throw new UserError("discipline.id_mismatch", { file });
		found.push({ ...parsed, artefactos: parsed.artefactos.map((a) => ({ ...a, min: a.min ?? 1 })) });
	}
	return new DisciplineRegistry(found);
}

export function appliesIn(discipline: Discipline, phase: Phase): boolean {
	if (discipline.transversal) {
		const first = Math.min(...discipline.fases.map(phaseIndex));
		return phaseIndex(phase) >= first;
	}
	return discipline.fases.includes(phase);
}

export function verificationAppliesIn(verification: Verification, phase: Phase): boolean {
	return verification.fases ? verification.fases.includes(phase) : true;
}

interface ModuleOverrides {
	rutas?: Record<string, string> | undefined;
	comandos?: Record<string, string> | undefined;
	disciplinas: string[];
}

function insideModule(path: string): boolean {
	return !path.startsWith("/") && !/^[A-Za-z]:/.test(path) && !path.split(/[\\/]/).includes("..");
}

/** Every default artifact path/pattern the given disciplines refer to. */
export function artifactPaths(registry: DisciplineRegistry, ids: string[]): Set<string> {
	const paths = new Set<string>();
	for (const d of ids.flatMap((id) => registry.get(id) ?? [])) {
		for (const a of d.artefactos) paths.add(a.patron);
		for (const v of d.verificaciones) {
			if (v.tipo === "contiene" || v.tipo === "sinCriticos") paths.add(v.archivo);
			if (v.tipo === "secciones") paths.add(v.patron);
			if (v.tipo === "sqlPar") paths.add(v.base);
		}
	}
	return paths;
}

/** Everything in a module's `rutas`/`comandos` that does not match its disciplines, as translated messages. */
export function validateModuleOverrides(registry: DisciplineRegistry, mod: ModuleOverrides, translate: (key: string, params: Record<string, string>) => string): string[] {
	const paths = artifactPaths(registry, mod.disciplinas);
	const ids = mod.disciplinas.map(canonicalDisciplineId);
	const problems: string[] = [];
	for (const [from, to] of Object.entries(mod.rutas ?? {})) {
		if (!paths.has(from)) problems.push(translate("config.override.not_artifact", { path: from }));
		// the document checks look at fixed folders: moving the artifact would leave them checking nothing
		const fixed = ids.flatMap((id) => registry.get(id) ?? []).find((d) => d.verificaciones.some((v) => v.tipo === "documentos") && d.artefactos.some((a) => a.patron === from));
		if (fixed) problems.push(translate("config.override.fixed_folders", { path: from, id: fixed.id }));
		if (!insideModule(to)) problems.push(translate("config.override.outside_module", { path: to }));
	}
	for (const id of Object.keys(mod.comandos ?? {})) {
		const canonical = canonicalDisciplineId(id);
		const d = registry.get(canonical);
		if (!d || !ids.includes(canonical)) problems.push(translate("config.override.not_discipline", { id }));
		else if (!d.verificaciones.some((v) => v.tipo === "comando")) problems.push(translate("config.override.no_command", { id }));
	}
	return problems;
}

/** The discipline as this module sees it: artifacts moved and commands replaced as configured. */
export function resolveDiscipline(d: Discipline, mod: ModuleOverrides): Discipline {
	const move = (path: string): string => mod.rutas?.[path] ?? path;
	const command = mod.comandos?.[d.id] ?? Object.entries(mod.comandos ?? {}).find(([id]) => canonicalDisciplineId(id) === d.id)?.[1];
	return {
		...d,
		artefactos: d.artefactos.map((a) => ({ ...a, patron: move(a.patron) })),
		verificaciones: d.verificaciones.map((v) => {
			switch (v.tipo) {
				case "contiene":
				case "sinCriticos":
					return { ...v, archivo: move(v.archivo) };
				case "sqlPar":
					return { ...v, base: move(v.base) };
				case "secciones":
					return { ...v, patron: move(v.patron) };
				case "comando":
					return command ? { ...v, comando: command } : v;
				default:
					return v;
			}
		}),
	};
}
