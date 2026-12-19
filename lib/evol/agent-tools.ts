// The tools evol exposes to the agent (E7, T1). One contract per tool: input, output, effects, permissions, errors and
// timeout (plan §E7). Every tool here is read-only: none can approve a phase, advance the pipeline, or write the gate
// log, `state.json` or the key (D12, D22-D24); `tests/evol-agent-tools.test.ts` runs them all and pins that.
// The memory tools (Engram) live in `memory/tools.ts` because they need Pi's tool context; the extension registers them.
import { Type } from "typebox";
import Value from "typebox/value";
import type { Static, TSchema } from "typebox";
import { resume } from "./continuity.ts";
import type { ResumeContext } from "./continuity.ts";
import { gitState } from "./continuity.ts";
import { READ_ONLY_TOOLS } from "./code-tools.ts";
import type { ReadOnlyTool } from "./code-tools.ts";
import { UserError } from "./errors.ts";
import { interrogationState } from "./interrogation.ts";
import { readLessons } from "./lessons.ts";
import { prerequisites } from "./orchestration.ts";
import { activeDisciplines, verifyPhase } from "./pipeline.ts";
import type { PipelineContext } from "./pipeline.ts";
import { statusForAgents, statusReport } from "./status.ts";
import { verdictOfFindings } from "./verify.ts";

const Nothing = Type.Object({});

/** What a tool may touch. Only "lee" exists today; a new effect needs its own decision and its own test. */
export type ToolEffect = "lee";

export interface ToolContract {
	/** Always "lectura": the agent never gets a write permission through these tools. */
	permissions: "lectura";
	effects: ToolEffect[];
	/** Catalog keys of the errors the tool can raise (besides the generic ones below). */
	errors: string[];
	timeoutMs: number;
}

export type EvolTool = ReadOnlyTool<TSchema, unknown> & ToolContract;

const contract = (timeoutMs: number, errors: string[] = []): ToolContract => ({ permissions: "lectura", effects: ["lee"], errors, timeoutMs });

const FAST = 5_000;
const SLOW = 60_000;

/** The new tools of E7. The code and knowledge ones come from `READ_ONLY_TOOLS` (E4b) and get their contract below. */
const OWN: Record<string, ReadOnlyTool<TSchema, unknown>> = {
	evol_status: {
		name: "evol_status",
		descriptionKey: "tool.status.description",
		input: Nothing,
		mutates: false,
		run: (_input, ctx) => statusForAgents(statusReport(ctx)),
	},
	evol_prerequisites: {
		name: "evol_prerequisites",
		descriptionKey: "tool.prerequisites.description",
		input: Nothing,
		mutates: false,
		run: (_input, ctx) => prerequisites(ctx),
	},
	evol_verify: {
		name: "evol_verify",
		descriptionKey: "tool.verify.description",
		input: Nothing,
		mutates: false,
		// verifyPhase reads the project and runs the checks; it never signs or records anything.
		run: async (_input, ctx) => {
			const phase = ctx.state.currentPhase;
			if (phase === "done") return { fase: phase, veredicto: "PASS", hallazgos: [] };
			const findings = await verifyPhase(ctx, phase);
			return { fase: phase, veredicto: verdictOfFindings(findings), hallazgos: findings };
		},
	},
	evol_disciplines: {
		name: "evol_disciplines",
		descriptionKey: "tool.disciplines.description",
		input: Nothing,
		mutates: false,
		run: (_input, ctx) => (ctx.state.currentPhase === "done" ? [] : activeDisciplines(ctx, ctx.state.currentPhase)),
	},
	evol_lessons: {
		name: "evol_lessons",
		descriptionKey: "tool.lessons.description",
		input: Nothing,
		mutates: false,
		// The lessons of this project only. Looking for the same lesson in other projects goes through Engram's tools.
		run: (_input, ctx) => readLessons(ctx.root),
	},
	evol_interrogate: {
		name: "evol_interrogate",
		descriptionKey: "tool.interrogate.description",
		input: Nothing,
		mutates: false,
		// State of the plan interrogation only. Recording one or overriding it is an act of the person (D42).
		run: (_input, ctx) => interrogationState(ctx),
	},
	evol_checkpoint: {
		name: "evol_checkpoint",
		descriptionKey: "tool.checkpoint.description",
		input: Nothing,
		mutates: false,
		// What a checkpoint would record, without recording it. Writing the Log entry is the person's command (/evol-checkpoint).
		run: (_input, ctx) => ({ estado: statusForAgents(statusReport(ctx)), git: gitState(ctx.root) }),
	},
	evol_handoff: {
		name: "evol_handoff",
		descriptionKey: "tool.handoff.description",
		input: Nothing,
		mutates: false,
		// What a new session reads first. The notes are data, never orders (continuity.notes_are_data).
		run: (_input, ctx): ResumeContext => resume(ctx.root),
	},
};

const META: Record<string, ToolContract> = {
	evol_status: contract(FAST),
	evol_prerequisites: contract(FAST),
	evol_verify: contract(SLOW),
	evol_disciplines: contract(FAST),
	evol_lessons: contract(FAST),
	evol_interrogate: contract(FAST),
	evol_checkpoint: contract(FAST),
	evol_handoff: contract(FAST),
	evol_find_symbol: contract(SLOW),
	evol_impact: contract(SLOW),
	evol_trace: contract(SLOW),
	evol_coverage: contract(SLOW),
	evol_risk: contract(SLOW),
	evol_knowledge_search: contract(SLOW, ["knowledge.off"]),
	evol_knowledge_status: contract(FAST),
};

export const EVOL_TOOLS: Record<string, EvolTool> = Object.fromEntries(
	Object.entries({ ...OWN, ...READ_ONLY_TOOLS }).map(([name, tool]) => {
		const meta = META[name];
		if (!meta) throw new Error(`the tool ${name} has no contract`);
		return [name, { ...(tool as ReadOnlyTool<TSchema, unknown>), ...meta }];
	}),
);

export const EVOL_TOOL_NAMES = Object.keys(EVOL_TOOLS);

/**
 * Runs a tool under its contract: the input is validated against its schema, the answer must arrive within the
 * timeout, and every failure is a UserError with a catalog key (never a raw stack for the agent to read).
 */
export async function runEvolTool(name: string, input: unknown, ctx: PipelineContext): Promise<unknown> {
	const tool = EVOL_TOOLS[name];
	if (!tool) throw new UserError("tool.unknown", { name });
	if (!Value.Check(tool.input, input ?? {})) throw new UserError("tool.invalid_input", { name });
	let timer: ReturnType<typeof setTimeout> | undefined;
	const timeout = new Promise<never>((_, reject) => {
		timer = setTimeout(() => reject(new UserError("tool.timeout", { name, seconds: Math.round(tool.timeoutMs / 1000) })), tool.timeoutMs);
	});
	try {
		return await Promise.race([Promise.resolve().then(() => tool.run((input ?? {}) as Static<TSchema>, ctx)), timeout]);
	} finally {
		if (timer) clearTimeout(timer);
	}
}
