import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { Type, type Static } from "typebox";
import Value from "typebox/value";
import { UserError } from "./errors.ts";
import { evolPath, packageVersion } from "./paths.ts";
import { PHASES } from "./phases.ts";
import type { Phase } from "./phases.ts";

const PhaseSchema = Type.Union([Type.Literal("briefing"), Type.Literal("spec"), Type.Literal("plan"), Type.Literal("build"), Type.Literal("qa"), Type.Literal("retro")]);

/** evol 0.5 format (D20): same fields and meaning, validated with typebox instead of zod. */
const StateSchema = Type.Object({
	version: Type.Literal(1),
	projectId: Type.String({ minLength: 1 }),
	currentPhase: Type.Union([PhaseSchema, Type.Literal("done")]),
	completed: Type.Array(Type.Object({ phase: PhaseSchema, at: Type.String(), adopted: Type.Optional(Type.Boolean()) })),
	/** Which evol created the project. Projects from before this field simply do not have it. */
	creadoCon: Type.Optional(Type.Object({ version: Type.String(), canal: Type.String(), commit: Type.Union([Type.String(), Type.Null()]) })),
	/** Which pass through the pipeline this is; 1 until a second cycle opens. */
	ciclo: Type.Optional(Type.Integer({ minimum: 1 })),
	/** Cycles already closed, each with when it closed; the signed log keeps the real history. */
	ciclos: Type.Optional(Type.Array(Type.Object({ ciclo: Type.Integer({ minimum: 1 }), cerradoEl: Type.String() }))),
});

type RawState = Static<typeof StateSchema>;
export type PipelineState = Omit<RawState, "ciclo" | "ciclos"> & { ciclo: number; ciclos: { ciclo: number; cerradoEl: string }[] };

export function statePath(root: string): string {
	return evolPath(root, "state.json");
}

/**
 * New pipeline state. `phase` lets an existing project join midway: the earlier phases are marked
 * as adopted (done before evol), not approved.
 */
export function initState(root: string, phase: Phase = PHASES[0]): PipelineState {
	const at = new Date().toISOString();
	const state: PipelineState = {
		version: 1,
		projectId: randomUUID(),
		currentPhase: phase,
		completed: PHASES.slice(0, PHASES.indexOf(phase)).map((p) => ({ phase: p, at, adopted: true })),
		creadoCon: { version: packageVersion(), canal: "evol-driven", commit: null },
		ciclo: 1,
		ciclos: [],
	};
	saveState(root, state);
	return state;
}

export function parseState(text: string, origin: string): PipelineState {
	let json: unknown;
	try {
		json = JSON.parse(text);
	} catch {
		throw new UserError("state.invalid", { file: origin });
	}
	if (!Value.Check(StateSchema, json)) throw new UserError("state.invalid", { file: origin });
	const raw = json as RawState;
	return { ...raw, ciclo: raw.ciclo ?? 1, ciclos: raw.ciclos ?? [] };
}

export function loadState(root: string): PipelineState {
	const file = statePath(root);
	if (!existsSync(file)) throw new UserError("state.missing", { file });
	return parseState(readFileSync(file, "utf8"), file);
}

/** Atomic: a crash leaves either the old state or the new one, never a half-written file. */
export function saveState(root: string, state: PipelineState): void {
	const file = statePath(root);
	mkdirSync(dirname(file), { recursive: true });
	const temporary = `${file}.${process.pid}.tmp`;
	writeFileSync(temporary, `${JSON.stringify(state, null, 2)}\n`);
	renameSync(temporary, file);
}

export function markCompleted(state: PipelineState, phase: Phase, next: Phase | null): PipelineState {
	return { ...state, currentPhase: next ?? "done", completed: [...state.completed, { phase, at: new Date().toISOString() }] };
}
