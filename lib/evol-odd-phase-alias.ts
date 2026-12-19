import { ODD_PHASES } from "./odd-phase.ts";
import type { OddPhase } from "./odd-phase.ts";
import type { Phase } from "./evol/phases.ts";

/**
 * Alias of `gentle_odd_phase` for evol cycles (E6). The tool keeps its name and its schema: an evol phase is reported
 * through it as the ODD phase that best describes the work, so the prompt label follows the pipeline without a second
 * tool. Exploring and checking are still inferred from tool activity; this only covers what tools cannot show.
 * Best-effort UI signal, never a source of truth: the phase of record is `.evol/state.json`.
 */
export const EVOL_TO_ODD_PHASE: Readonly<Record<Phase, OddPhase>> = {
	briefing: "authorizing",
	spec: "deciding",
	plan: "planning",
	build: "implementing",
	qa: "checking",
	retro: "closing",
};

export function oddPhaseForEvol(phase: Phase | "done"): OddPhase | undefined {
	return phase === "done" ? undefined : EVOL_TO_ODD_PHASE[phase];
}

/** Guards the table against an ODD phase that no longer exists. */
export const EVOL_ODD_ALIAS_VALID = Object.values(EVOL_TO_ODD_PHASE).every((p) => (ODD_PHASES as readonly string[]).includes(p));
