// The subagent contract (E8, plan §10.3, R9, R23). The orchestrator builds an INPUT that can only narrow what the parent
// may do, and VALIDATES every OUTPUT before it enters the flow. An output is data: a malformed one, one that names files
// outside its scope, one from a read-only agent that claims to have changed something, one that claims success without
// evidence, or one that answers for another run, is rejected with the reasons. Nothing in an output is ever executed.
import { existsSync } from "node:fs";
import { isAbsolute, normalize } from "node:path";
import { Type } from "typebox";
import Value from "typebox/value";
import { PHASES } from "../phases.ts";
import type { Phase } from "../phases.ts";
import { safeProjectPath } from "../files.ts";
import { UserError } from "../errors.ts";
import type { EffectiveAgent } from "./config.ts";
import type { Budget } from "./policy.ts";

export const MAX_DELEGATION_DEPTH = 2;
export const OUTPUT_STATES = ["SUCCESS", "PARTIAL", "BLOCKED", "FAILED"] as const;
export type OutputState = (typeof OUTPUT_STATES)[number];
export const SEVERITIES = ["critica", "alta", "media", "baja", "info"] as const;

const text = (max: number) => Type.String({ maxLength: max });
const list = <T extends ReturnType<typeof Type.String>>(item: T, max = 100) => Type.Array(item, { maxItems: max });
const literals = <T extends string>(values: readonly T[]) => Type.Union(values.map((value) => Type.Literal(value)));

export const SubagentOutputSchema = Type.Object(
	{
		runId: Type.String({ minLength: 1, maxLength: 80 }),
		estado: literals(OUTPUT_STATES),
		hallazgos: Type.Array(
			Type.Object({ severidad: literals(SEVERITIES), archivo: Type.Optional(text(300)), linea: Type.Optional(Type.Integer({ minimum: 1 })), detalle: text(2000) }, { additionalProperties: false }),
			{ maxItems: 200 },
		),
		archivosAfectados: list(text(300)),
		evidencias: Type.Array(Type.Object({ tipo: literals(["comando", "archivo", "herramienta"] as const), referencia: text(500), observacion: text(2000) }, { additionalProperties: false }), { maxItems: 200 }),
		riesgos: list(text(1000)),
		bloqueos: list(text(1000)),
		recomendaciones: list(text(1000)),
		proximoPaso: text(1000),
	},
	{ additionalProperties: false },
);
/** Written by hand: Static<> of a union built from an array of literals does not narrow here (it comes out as `never`). */
export interface SubagentOutput {
	runId: string;
	estado: OutputState;
	hallazgos: { severidad: (typeof SEVERITIES)[number]; archivo?: string; linea?: number; detalle: string }[];
	archivosAfectados: string[];
	evidencias: { tipo: "comando" | "archivo" | "herramienta"; referencia: string; observacion: string }[];
	riesgos: string[];
	bloqueos: string[];
	recomendaciones: string[];
	proximoPaso: string;
}

export interface ParentLimits {
	/** What the parent actor may use. The child never gets more. */
	herramientas: readonly string[];
	/** Globs of the files the parent may touch. The child's are a subset. */
	archivosPermitidos: readonly string[];
	presupuesto: Budget;
	/** Delegation so far: depth 0 is the orchestrator; `cadena` lists the disciplines already in the chain. */
	profundidad: number;
	cadena: readonly string[];
}

export interface SubagentInput {
	runId: string;
	objetivo: string;
	fase: Phase;
	disciplina: string;
	alcance: string;
	archivosPermitidos: string[];
	herramientas: string[];
	requisitos: string[];
	presupuesto: Budget;
	criterios: string[];
	profundidad: number;
	cadena: string[];
}

export interface InputRequest {
	runId: string;
	objetivo: string;
	fase: Phase;
	alcance: string;
	archivosPermitidos: string[];
	requisitos?: string[];
	criterios?: string[];
	/** Narrowing requests: never widening. */
	herramientas?: string[];
	presupuesto?: Partial<Budget>;
}

/** A glob over project-relative paths: `**` crosses directories, `*` and `?` do not. */
export function globToRegExp(glob: string): RegExp {
	let out = "";
	for (let i = 0; i < glob.length; i++) {
		const c = glob[i]!;
		if (c === "*" && glob[i + 1] === "*") {
			out += glob[i + 2] === "/" ? "(?:.*/)?" : ".*";
			i += glob[i + 2] === "/" ? 2 : 1;
		} else if (c === "*") out += "[^/]*";
		else if (c === "?") out += "[^/]";
		else out += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
	}
	return new RegExp(`^${out}$`);
}

/** A project-relative path in a form that cannot escape: no absolute path, no `..`, no control characters. */
export function cleanRelative(path: string): string | undefined {
	if (path === "" || isAbsolute(path) || /[\0-\x1f]/.test(path)) return undefined;
	const normal = normalize(path).replaceAll("\\", "/");
	if (normal === ".." || normal.startsWith("../") || normal.includes("/../")) return undefined;
	return normal.replace(/^\.\//, "");
}

const matches = (globs: readonly string[], path: string): boolean => globs.some((g) => globToRegExp(g).test(path));
/**
 * A child glob is allowed when it cannot reach more than the parent's: the same glob, a literal file a parent glob
 * matches, or a glob under the folder of a parent `dir/**`. Anything else is treated as wider (conservative).
 */
function glob_within(parent: readonly string[], child: string): boolean {
	if (parent.includes(child)) return true;
	if (!/[*?]/.test(child)) return matches(parent, child);
	const childDir = child.slice(0, Math.max(0, child.search(/[*?]/)));
	return parent.some((p) => p.endsWith("/**") && childDir.startsWith(p.slice(0, -2)));
}

/**
 * The input of a subagent. It only narrows: tools are the intersection of the agent's, the parent's and the request's;
 * files must already be inside the parent's; the budget is the minimum of the three. It refuses an inactive agent, a
 * phase the agent does not apply in, circular delegation and a chain deeper than MAX_DELEGATION_DEPTH.
 */
export function buildSubagentInput(agent: EffectiveAgent, parent: ParentLimits, request: InputRequest): SubagentInput {
	if (!agent.activo) throw new UserError("agent.contract.inactive", { id: agent.discipline });
	if (!(PHASES as readonly string[]).includes(request.fase) || !agent.fases.includes(request.fase)) throw new UserError("agent.contract.phase", { id: agent.discipline, phase: request.fase });
	if (parent.cadena.includes(agent.discipline)) throw new UserError("agent.contract.circular", { id: agent.discipline });
	if (parent.profundidad + 1 > MAX_DELEGATION_DEPTH) throw new UserError("agent.contract.depth", { max: MAX_DELEGATION_DEPTH });
	if (request.objetivo.trim() === "" || request.alcance.trim() === "") throw new UserError("agent.contract.empty", { id: agent.discipline });

	const files: string[] = [];
	for (const raw of request.archivosPermitidos) {
		const clean = cleanRelative(raw);
		if (clean === undefined) throw new UserError("agent.contract.file_outside", { path: raw });
		if (!glob_within(parent.archivosPermitidos, clean)) throw new UserError("agent.contract.file_wider", { path: raw });
		files.push(clean);
	}
	if (agent.permiso === "lectura" && files.length === 0) throw new UserError("agent.contract.no_files", { id: agent.discipline });

	const herramientas = agent.herramientas.filter((tool) => parent.herramientas.includes(tool) && (request.herramientas ?? agent.herramientas).includes(tool));
	for (const wanted of request.herramientas ?? []) if (!agent.herramientas.includes(wanted) || !parent.herramientas.includes(wanted)) throw new UserError("agent.contract.tool_wider", { id: agent.discipline, tool: wanted });

	const presupuesto: Budget = { ...agent.presupuesto };
	for (const field of ["turnos", "segundos", "tokens"] as const) {
		const asked = request.presupuesto?.[field];
		if (asked !== undefined && asked > Math.min(agent.presupuesto[field], parent.presupuesto[field])) throw new UserError("agent.contract.budget_wider", { id: agent.discipline, field });
		presupuesto[field] = Math.min(asked ?? Infinity, agent.presupuesto[field], parent.presupuesto[field]);
	}
	return {
		runId: request.runId,
		objetivo: request.objetivo,
		fase: request.fase,
		disciplina: agent.discipline,
		alcance: request.alcance,
		archivosPermitidos: files,
		herramientas,
		requisitos: request.requisitos ?? [],
		presupuesto,
		criterios: request.criterios ?? [],
		profundidad: parent.profundidad + 1,
		cadena: [...parent.cadena, agent.discipline],
	};
}

/** The limits a child hands to ITS children: what it was given, and the chain so far. */
export const limitsOf = (input: SubagentInput): ParentLimits => ({ herramientas: input.herramientas, archivosPermitidos: input.archivosPermitidos, presupuesto: input.presupuesto, profundidad: input.profundidad, cadena: input.cadena });

export interface Rejection {
	code: string;
	detail: string;
}
/** Not a discriminated union on purpose: the project does not compile with strictNullChecks, so narrowing on `ok` would not work. */
export interface OutputVerdict {
	ok: boolean;
	/** Set when ok. */
	output?: SubagentOutput;
	/** Set when ok: evidence of kinds this validator cannot check (commands, tool calls). */
	unverified?: string[];
	/** Set when not ok. */
	problems?: Rejection[];
}

/** Takes the whole answer, or a single fenced json block, and nothing else: prose around the object is a rejection. */
function parseObject(raw: string): unknown {
	const trimmed = raw.trim();
	const fenced = /^```(?:json)?\s*\n([\s\S]*)\n```$/.exec(trimmed);
	return JSON.parse(fenced ? fenced[1]! : trimmed);
}

const stripControls = (value: string): string => value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "");

function sanitize(output: SubagentOutput): SubagentOutput {
	const clean = (s: string) => stripControls(s);
	return {
		...output,
		hallazgos: output.hallazgos.map((h) => ({ ...h, detalle: clean(h.detalle) })),
		evidencias: output.evidencias.map((e) => ({ ...e, referencia: clean(e.referencia), observacion: clean(e.observacion) })),
		riesgos: output.riesgos.map(clean),
		bloqueos: output.bloqueos.map(clean),
		recomendaciones: output.recomendaciones.map(clean),
		proximoPaso: clean(output.proximoPaso),
	};
}

/**
 * Validates the answer of a subagent against the input it was given. `root` (the project) lets it check that the files
 * an agent cites as evidence exist; commands and tool calls cannot be checked here and are reported as `unverified`.
 */
export function validateSubagentOutput(rawOutput: unknown, input: SubagentInput, agent: EffectiveAgent, root?: string): OutputVerdict {
	const problems: Rejection[] = [];
	let value: unknown = rawOutput;
	if (typeof rawOutput === "string") {
		try {
			value = parseObject(rawOutput);
		} catch {
			return { ok: false, problems: [{ code: "not_json", detail: "the answer is not a single JSON object" }] };
		}
	}
	if (!Value.Check(SubagentOutputSchema, value)) {
		const first = [...Value.Errors(SubagentOutputSchema, value)][0];
		return { ok: false, problems: [{ code: "schema", detail: first ? `${first.instancePath || "/"} ${first.message}` : "invalid" }] };
	}
	const output = sanitize(value as SubagentOutput);

	if (output.runId !== input.runId) problems.push({ code: "run_id", detail: `answers run ${output.runId}, asked ${input.runId}` });

	for (const path of output.archivosAfectados) {
		const clean = cleanRelative(path);
		if (clean === undefined) problems.push({ code: "file_outside", detail: path });
		else if (!matches(input.archivosPermitidos, clean)) problems.push({ code: "file_not_allowed", detail: path });
	}
	if (agent.permiso === "lectura" && output.archivosAfectados.length > 0) problems.push({ code: "read_only_wrote", detail: output.archivosAfectados.join(", ") });
	for (const h of output.hallazgos) if (h.archivo !== undefined && cleanRelative(h.archivo) === undefined) problems.push({ code: "finding_path", detail: h.archivo });

	const unverified: string[] = [];
	for (const e of output.evidencias) {
		if (e.tipo !== "archivo") {
			unverified.push(`${e.tipo}: ${e.referencia}`);
			continue;
		}
		const clean = cleanRelative(e.referencia);
		if (clean === undefined) problems.push({ code: "evidence_path", detail: e.referencia });
		else if (root !== undefined) {
			try {
				if (!existsSync(safeProjectPath(root, clean))) problems.push({ code: "evidence_missing", detail: e.referencia });
			} catch {
				problems.push({ code: "evidence_path", detail: e.referencia });
			}
		}
	}

	const serious = output.hallazgos.some((h) => h.severidad === "critica" || h.severidad === "alta");
	if (output.estado === "SUCCESS") {
		if (output.evidencias.length === 0) problems.push({ code: "success_without_evidence", detail: "SUCCESS needs at least one observed evidence" });
		if (output.bloqueos.length > 0) problems.push({ code: "success_with_blocks", detail: output.bloqueos[0]! });
		if (serious) problems.push({ code: "success_with_serious_findings", detail: "SUCCESS with critical or high findings" });
	}
	if (output.estado === "BLOCKED" && output.bloqueos.length === 0) problems.push({ code: "blocked_without_reason", detail: "BLOCKED needs a reason in bloqueos" });
	if (output.estado === "FAILED" && output.hallazgos.length + output.bloqueos.length + output.riesgos.length === 0) problems.push({ code: "failed_without_reason", detail: "FAILED needs a finding, a block or a risk" });

	return problems.length > 0 ? { ok: false, problems } : { ok: true, output, unverified };
}
