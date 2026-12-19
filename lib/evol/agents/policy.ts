// Agent permission ceilings (E8, R9, plan §7.3 and §10). The effective permissions of an agent are the INTERSECTION of
// the global ceiling, the ceiling of its role, the discipline, the project configuration and the work's authorization.
// No configuration can widen a ceiling: a request beyond it is REJECTED with a reason, never silently clamped, so a
// project cannot believe an agent can do what it cannot. Instructions added by a project are data, not controls.
import type { RoleId } from "../roles.ts";

export const READ_TOOLS = ["read", "grep", "find", "ls"] as const;
export const WRITE_TOOLS = ["edit", "write", "apply_patch"] as const;
export const SHELL_TOOLS = ["bash"] as const;
/**
 * The read-only evol tools of E7. The memory tools are not for subagents: they send data to Engram. Listed here, not
 * imported from agent-tools.ts, because that module pulls in the pipeline and the configuration, which import this one;
 * tests/evol-agents.test.ts checks the list against EVOL_TOOL_NAMES.
 */
export const EVOL_READ_TOOLS: readonly string[] = [
	"evol_status", "evol_prerequisites", "evol_verify", "evol_disciplines", "evol_lessons", "evol_interrogate", "evol_checkpoint", "evol_handoff",
	"evol_find_symbol", "evol_impact", "evol_trace", "evol_coverage", "evol_risk", "evol_knowledge_search", "evol_knowledge_status",
];

export type Permission = "lectura" | "escritura";
export type Mode = "task" | "background";
export const MODES: readonly Mode[] = ["task", "background"];

export interface Budget {
	/** Model turns. */
	turnos: number;
	/** Wall-clock seconds. */
	segundos: number;
	/** Tokens in plus out. */
	tokens: number;
}

export interface Ceiling {
	permiso: Permission;
	tools: readonly string[];
	budget: Budget;
	/** Roles whose agents may not be switched off without a recorded human act (D43). */
	obligatorio: boolean;
}

const READERS = [...READ_TOOLS, ...EVOL_READ_TOOLS];

/** The global ceiling: nothing above it exists, whatever the role. */
export const GLOBAL_CEILING: Ceiling = {
	permiso: "escritura",
	tools: [...READERS, ...WRITE_TOOLS, ...SHELL_TOOLS],
	budget: { turnos: 200, segundos: 3600, tokens: 2_000_000 },
	obligatorio: false,
};

/**
 * The ceiling of each role. Security and verifier are read only (plan §7.3): no write tools and no shell, because a shell
 * can write. A verifier that must run tests does it through the controller's sandbox (D40), not through its own bash.
 */
export const ROLE_CEILINGS: Readonly<Record<RoleId, Ceiling>> = {
	analista: { permiso: "escritura", tools: [...READERS, "edit", "write"], budget: { turnos: 80, segundos: 1800, tokens: 800_000 }, obligatorio: false },
	arquitecto: { permiso: "escritura", tools: [...READERS, "edit", "write"], budget: { turnos: 80, segundos: 1800, tokens: 800_000 }, obligatorio: false },
	constructor: { permiso: "escritura", tools: [...READERS, ...WRITE_TOOLS, ...SHELL_TOOLS], budget: { turnos: 200, segundos: 3600, tokens: 2_000_000 }, obligatorio: false },
	operaciones: { permiso: "escritura", tools: [...READERS, ...WRITE_TOOLS, ...SHELL_TOOLS], budget: { turnos: 120, segundos: 2400, tokens: 1_200_000 }, obligatorio: false },
	verificador: { permiso: "lectura", tools: READERS, budget: { turnos: 60, segundos: 900, tokens: 500_000 }, obligatorio: true },
	seguridad: { permiso: "lectura", tools: READERS, budget: { turnos: 60, segundos: 900, tokens: 500_000 }, obligatorio: true },
};

/** Tools an agent gets when the project says nothing: the least its role needs, never the whole ceiling. */
export function defaultTools(role: RoleId): string[] {
	const ceiling = ROLE_CEILINGS[role];
	if (ceiling.permiso === "lectura") return [...READERS];
	const writes = role === "constructor" || role === "operaciones" ? [...WRITE_TOOLS, ...(role === "constructor" ? SHELL_TOOLS : [])] : ["edit", "write"];
	return [...READERS, ...writes];
}

/** The intersection of two ceilings. Used to combine the global one with the role's. */
export function intersect(a: Ceiling, b: Ceiling): Ceiling {
	const tools = a.tools.filter((tool) => b.tools.includes(tool));
	return {
		permiso: a.permiso === "lectura" || b.permiso === "lectura" ? "lectura" : "escritura",
		tools,
		budget: { turnos: Math.min(a.budget.turnos, b.budget.turnos), segundos: Math.min(a.budget.segundos, b.budget.segundos), tokens: Math.min(a.budget.tokens, b.budget.tokens) },
		obligatorio: a.obligatorio || b.obligatorio,
	};
}

export const effectiveCeiling = (role: RoleId): Ceiling => {
	const role_ = intersect(GLOBAL_CEILING, ROLE_CEILINGS[role]);
	// a read-only ceiling never keeps a write tool, whatever the list says
	return role_.permiso === "lectura" ? { ...role_, tools: role_.tools.filter((tool) => !(WRITE_TOOLS as readonly string[]).includes(tool) && !(SHELL_TOOLS as readonly string[]).includes(tool)) } : role_;
};
