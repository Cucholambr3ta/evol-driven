import { UserError } from "./errors.ts";
import { t } from "./i18n.ts";

/**
 * Logical states of a piece of work (plan §6.4). They do not replace or change the persistent pipeline state
 * (`.evol/state.json`): closing work is not approving a phase.
 */
export const WORK_STATES = [
	"PENDIENTE",
	"AUTORIZADO",
	"EN_EJECUCION",
	"EN_VERIFICACION",
	"BLOQUEADO",
	"LISTO_PARA_APROBACION",
	"APROBADO",
	"CERRADO",
] as const;
export type WorkState = (typeof WORK_STATES)[number];

export type Actor = "persona" | "agente";

const NEXT: Record<WorkState, readonly WorkState[]> = {
	PENDIENTE: ["AUTORIZADO", "BLOQUEADO"],
	AUTORIZADO: ["EN_EJECUCION", "BLOQUEADO"],
	EN_EJECUCION: ["EN_VERIFICACION", "BLOQUEADO"],
	EN_VERIFICACION: ["EN_EJECUCION", "LISTO_PARA_APROBACION", "BLOQUEADO"],
	BLOQUEADO: ["PENDIENTE", "AUTORIZADO", "EN_EJECUCION", "EN_VERIFICACION"],
	LISTO_PARA_APROBACION: ["APROBADO", "EN_EJECUCION", "BLOQUEADO"],
	APROBADO: ["CERRADO"],
	CERRADO: [],
};

/** Moves that only a person can make: authorizing and approving are never an agent's call. */
const HUMAN_ONLY: ReadonlySet<WorkState> = new Set(["AUTORIZADO", "APROBADO"]);

export function isWorkState(value: string): value is WorkState {
	return (WORK_STATES as readonly string[]).includes(value);
}

export function allowedTransitions(from: WorkState): readonly WorkState[] {
	return NEXT[from];
}

/** Returns the new state or throws: no skipped step, nothing after CERRADO, and no authorization or approval by an agent. */
export function transition(from: WorkState, to: WorkState, actor: Actor): WorkState {
	if (!NEXT[from].includes(to)) throw new UserError(t("work.state.invalid", { from, to }));
	if (HUMAN_ONLY.has(to) && actor !== "persona") throw new UserError(t("work.state.human_only", { to }));
	return to;
}
