// The `agentes.<ID>` section of evol.config.json and its resolution (E8, plan §10.1 and §10.2):
// role → discipline → project → authorization of the work → effective policy. The result never exceeds a ceiling.
import { Type, type Static } from "typebox";
import Value from "typebox/value";
import { canonicalDisciplineId } from "../disciplines.ts";
import type { Discipline } from "../disciplines.ts";
import { UserError } from "../errors.ts";
import { PHASES } from "../phases.ts";
import type { Phase } from "../phases.ts";
import type { RoleId } from "../roles.ts";
import { defaultTools, effectiveCeiling, GLOBAL_CEILING, MODES, WRITE_TOOLS } from "./policy.ts";
import type { Budget, Mode, Permission } from "./policy.ts";

export const MAX_INSTRUCTIONS = 2000;
/** When the agent starts: at the beginning of each phase it applies in, or only when the orchestrator calls it. */
export const ACTIVATIONS = ["inicio-de-fase", "bajo-demanda"] as const;
export type Activation = (typeof ACTIVATIONS)[number];

const literals = <T extends string>(values: readonly T[]) => Type.Union(values.map((value) => Type.Literal(value)));

export const AgentOverrideSchema = Type.Object(
	{
		/** `provider/model`, for example `anthropic/claude-sonnet-5-5`. Absent: the session's own model. */
		modelo: Type.Optional(Type.String({ pattern: "^[A-Za-z0-9_.-]+/[A-Za-z0-9_.:-]+$" })),
		modo: Type.Optional(literals(MODES)),
		permiso: Type.Optional(literals(["lectura", "escritura"] as const)),
		herramientas: Type.Optional(Type.Array(Type.String({ minLength: 1 }), { maxItems: 32 })),
		fases: Type.Optional(Type.Array(literals(PHASES), { minItems: 1 })),
		activacion: Type.Optional(literals(ACTIVATIONS)),
		activo: Type.Optional(Type.Boolean()),
		instrucciones: Type.Optional(Type.String({ maxLength: MAX_INSTRUCTIONS })),
		presupuesto: Type.Optional(
			Type.Object(
				{ turnos: Type.Optional(Type.Integer({ minimum: 1 })), segundos: Type.Optional(Type.Integer({ minimum: 1 })), tokens: Type.Optional(Type.Integer({ minimum: 1 })) },
				{ additionalProperties: false },
			),
		),
	},
	{ additionalProperties: false },
);
export type AgentOverride = Static<typeof AgentOverrideSchema>;

export interface EffectiveAgent {
	discipline: string;
	role: RoleId;
	modelo: string | undefined;
	modo: Mode;
	permiso: Permission;
	herramientas: string[];
	fases: Phase[];
	activacion: Activation;
	activo: boolean;
	instrucciones: string;
	presupuesto: Budget;
	/** The agent of a mandatory role (verifier, security): switching it off is a human act (D43). */
	obligatorio: boolean;
}

export interface ResolveOptions {
	/** Agents whose switching off a person approved and recorded (D43). Empty by default. */
	apagadosAprobados?: readonly string[];
	/** Skips the mandatory-agent check: for the shape and ceiling validation of a configuration, which cannot know the signed log. */
	sinComprobarObligatorios?: boolean;
}

const hasControlChars = (text: string): boolean => /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(text);

/** Checks one override against the schema, ignoring the ceilings. */
export function checkOverrideShape(id: string, raw: unknown): AgentOverride {
	if (!Value.Check(AgentOverrideSchema, raw)) {
		const first = [...Value.Errors(AgentOverrideSchema, raw)][0];
		throw new UserError("agent.invalid.override", { id, detail: first ? `${first.instancePath || "/"} ${first.message}` : "?" });
	}
	return raw as AgentOverride;
}

/** The effective agent of a discipline. Throws a UserError, with the field, when the override asks for more than a ceiling. */
export function resolveAgent(discipline: Discipline, rawOverride: unknown, options: ResolveOptions = {}): EffectiveAgent {
	const id = discipline.id;
	const role = discipline.rol;
	const override = rawOverride === undefined ? {} : checkOverrideShape(id, rawOverride);
	const ceiling = effectiveCeiling(role);

	const permiso: Permission = override.permiso ?? (ceiling.permiso === "lectura" ? "lectura" : "escritura");
	if (permiso === "escritura" && ceiling.permiso === "lectura") throw new UserError("agent.ceiling.permission", { id, role });

	const herramientas = [...new Set(override.herramientas ?? defaultTools(role))];
	for (const tool of herramientas) {
		if (!ceiling.tools.includes(tool)) throw new UserError(isKnownTool(tool) ? "agent.ceiling.tool" : "agent.invalid.tool", { id, role, tool });
	}
	// a project may lower an agent to read only, and then it keeps no write tool either
	if (permiso === "lectura" && herramientas.some((tool) => (WRITE_TOOLS as readonly string[]).includes(tool) || tool === "bash")) {
		throw new UserError("agent.ceiling.read_only_tool", { id, tool: herramientas.find((tool) => (WRITE_TOOLS as readonly string[]).includes(tool) || tool === "bash") ?? "" });
	}

	const budget = { ...ceiling.budget, ...(override.presupuesto ?? {}) };
	for (const field of ["turnos", "segundos", "tokens"] as const) {
		if (budget[field] > ceiling.budget[field]) throw new UserError("agent.ceiling.budget", { id, field, max: ceiling.budget[field] });
	}

	const instrucciones = override.instrucciones ?? "";
	if (hasControlChars(instrucciones)) throw new UserError("agent.invalid.instructions", { id });

	const activo = override.activo ?? true;
	if (!activo && ceiling.obligatorio && !options.sinComprobarObligatorios && !(options.apagadosAprobados ?? []).includes(id)) throw new UserError("agent.mandatory", { id, role });

	return {
		discipline: id,
		role,
		modelo: override.modelo,
		modo: override.modo ?? "task",
		permiso,
		herramientas,
		fases: (override.fases ?? discipline.fases) as Phase[],
		activacion: override.activacion ?? "inicio-de-fase",
		activo,
		instrucciones,
		presupuesto: budget,
		obligatorio: ceiling.obligatorio,
	};
}

const isKnownTool = (tool: string): boolean => GLOBAL_CEILING.tools.includes(tool);

/** Resolves the `agentes` section for every discipline; an entry for an id that is not a discipline is an error. */
export function resolveAgents(disciplines: readonly Discipline[], section: Record<string, unknown> | undefined, options: ResolveOptions = {}): EffectiveAgent[] {
	const known = new Set(disciplines.map((d) => d.id));
	const canonical: Record<string, unknown> = {};
	for (const [id, value] of Object.entries(section ?? {})) {
		const key = canonicalDisciplineId(id);
		if (!known.has(key)) throw new UserError("agent.invalid.discipline", { id });
		canonical[key] = value;
	}
	return [...disciplines].sort((a, b) => a.id.localeCompare(b.id)).map((d) => resolveAgent(d, canonical[d.id], options));
}
