import { t } from "./i18n.ts";

/** The three scales of the evol flow (plan §6.2). The identifiers are persistent: they do not depend on the language. */
export const SCALES = ["encargo", "feature", "ciclo"] as const;
export type Scale = (typeof SCALES)[number];

export interface ScaleInput {
	/** The project has an `evol.config.json`: without one there are no evol cycles. */
	hasEvolConfig: boolean;
	/** The work is governed by the six-phase pipeline of an evol cycle. */
	cycleWork: boolean;
	/** Security, integrity, privacy, authorization or data-loss risk the work could touch. */
	highRisk: boolean;
	/** Number of separable tasks the work needs. */
	tasks: number;
	/** The work touches more than one module or has an impact the person would call relevant. */
	relevantImpact: boolean;
	/** The work has to survive more than one session. */
	needsContinuity: boolean;
	/** The classification itself is in doubt. */
	ambiguous: boolean;
}

export type ScaleReason = "cycle" | "no_config" | "high_risk" | "multi_task" | "impact" | "continuity" | "ambiguous" | "bounded";

export interface ScaleDecision {
	escala: Scale;
	/** Stable codes: the visible text comes from `describeScale`. */
	motivos: ScaleReason[];
	/** An ambiguous case is not resolved by the agent alone: it picks the conservative scale and asks. */
	requiereAutorizacion: boolean;
}

const ORDER: Record<Scale, number> = { encargo: 0, feature: 1, ciclo: 2 };
const atLeast = (a: Scale, b: Scale): Scale => (ORDER[a] >= ORDER[b] ? a : b);

/**
 * Picks the scale of a piece of work. High-risk work is never an `encargo` (so it cannot be classified small to skip
 * controls), an ambiguous case takes the more conservative scale and asks the person, and without `evol.config.json`
 * the result is never `ciclo`.
 */
export function classifyScale(input: ScaleInput): ScaleDecision {
	const motivos: ScaleReason[] = [];
	let escala: Scale = "encargo";
	if (input.cycleWork) {
		escala = "ciclo";
		motivos.push("cycle");
	}
	if (input.highRisk) {
		escala = atLeast(escala, "feature");
		motivos.push("high_risk");
	}
	if (input.tasks > 1) {
		escala = atLeast(escala, "feature");
		motivos.push("multi_task");
	}
	if (input.relevantImpact) {
		escala = atLeast(escala, "feature");
		motivos.push("impact");
	}
	if (input.needsContinuity) {
		escala = atLeast(escala, "feature");
		motivos.push("continuity");
	}
	let requiereAutorizacion = false;
	if (input.ambiguous) {
		escala = atLeast(escala, "feature");
		motivos.push("ambiguous");
		requiereAutorizacion = true;
	}
	if (escala === "ciclo" && !input.hasEvolConfig) {
		escala = "feature";
		motivos.push("no_config");
		requiereAutorizacion = true;
	}
	if (motivos.length === 0) motivos.push("bounded");
	return { escala, motivos, requiereAutorizacion };
}

export function describeScale(decision: ScaleDecision): string[] {
	return decision.motivos.map((m) => t(`scale.reason.${m}`));
}
