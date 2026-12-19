// Bounded, concurrent coordination of subagents (E8, plan §10.4, R25). Pi-free: the executor that really launches a
// child is injected, so the rules are tested without a model. Guarantees, each with a test:
//   - at most `maxConcurrent` run at once;
//   - two WRITERS whose files may overlap never run at the same time (temporary ownership of the paths); readers do not wait;
//   - every run has a budget (seconds, turns, tokens): when it runs out the agent is aborted and the result says why;
//   - one failing agent does not take the others down, and its error text never reaches the flow (no stack, no message);
//   - an outside cancellation stops what is running and starts nothing else;
//   - a SCOPE VIOLATION (an answer that touches what it may not) halts the rest of the batch: a misbehaving agent is a
//     reason to stop and look, not to keep delegating;
//   - an answer is validated before it counts; a rejected one is reported as rejected, with the reasons.
import { t } from "../i18n.ts";
import type { EffectiveAgent } from "./config.ts";
import { validateSubagentOutput } from "./contract.ts";
import type { Rejection, SubagentInput, SubagentOutput } from "./contract.ts";

export interface SubagentTask {
	input: SubagentInput;
	agent: EffectiveAgent;
}

export interface Usage {
	turnos: number;
	tokens: number;
}

export interface RunContext {
	/** Aborted when the budget runs out, the batch is cancelled or halted. The executor should stop when it fires. */
	signal: AbortSignal;
	/** Reports consumption so far (cumulative). Going over the turn or token budget aborts the run. */
	report(usage: Partial<Usage>): void;
}

/** Launches one child and resolves with its raw answer. Throwing is a failure of that child only. */
export type Executor = (input: SubagentInput, context: RunContext) => Promise<unknown>;

export type EndReason = "completed" | "rejected" | "budget_seconds" | "budget_turns" | "budget_tokens" | "cancelled" | "halted" | "failed";

export interface SubagentResult {
	runId: string;
	disciplina: string;
	reason: EndReason;
	/** The validated answer, or a synthesized one (BLOCKED for a budget, FAILED otherwise) saying why there is none. */
	output: SubagentOutput;
	/** Set when the answer was rejected. */
	problems?: Rejection[];
	unverified?: string[];
	usage: Usage;
	durationMs: number;
}

export interface CoordinatorOptions {
	maxConcurrent?: number;
	/** Cancels the whole batch from outside. */
	signal?: AbortSignal;
	/** Milliseconds per budget "second". 1000 in production; tests shrink it. */
	msPerSecond?: number;
	/** The project, to check that cited evidence files exist. */
	root?: string;
	/** Rejection codes that halt the batch. */
	haltOn?: readonly string[];
}

export const DEFAULT_MAX_CONCURRENT = 3;
export const SCOPE_VIOLATIONS = ["file_not_allowed", "file_outside", "read_only_wrote", "evidence_path"] as const;

const wildcard = /[*?]/;
const prefixOf = (glob: string): string => (wildcard.test(glob) ? glob.slice(0, glob.search(wildcard)) : glob);

/** Whether two sets of globs may touch the same file. Conservative: when unsure, they overlap. */
export function mayOverlap(a: readonly string[], b: readonly string[]): boolean {
	return a.some((x) => b.some((y) => {
		const px = prefixOf(x);
		const py = prefixOf(y);
		return px.startsWith(py) || py.startsWith(px);
	}));
}

function synthesized(task: SubagentTask, estado: "BLOCKED" | "FAILED", reason: string): SubagentOutput {
	return { runId: task.input.runId, estado, hallazgos: [], archivosAfectados: [], evidencias: [], riesgos: [], bloqueos: [reason], recomendaciones: [], proximoPaso: t("agent.run.next_after_stop") };
}

export async function runSubagents(tasks: readonly SubagentTask[], executor: Executor, options: CoordinatorOptions = {}): Promise<SubagentResult[]> {
	const max = Math.max(1, options.maxConcurrent ?? DEFAULT_MAX_CONCURRENT);
	const ms = options.msPerSecond ?? 1000;
	const haltOn = options.haltOn ?? SCOPE_VIOLATIONS;
	const results: SubagentResult[] = new Array(tasks.length);
	const queue = tasks.map((task, index) => ({ task, index }));
	const writing: { index: number; files: readonly string[] }[] = [];
	const running = new Set<Promise<void>>();

	const batch = new AbortController();
	const onOutside = () => batch.abort("cancelled");
	if (options.signal?.aborted) batch.abort("cancelled");
	else options.signal?.addEventListener("abort", onOutside, { once: true });

	const finishQueued = (reason: "cancelled" | "halted") => {
		for (const { task, index } of queue.splice(0)) {
			results[index] = { runId: task.input.runId, disciplina: task.input.disciplina, reason, output: synthesized(task, "FAILED", t(`agent.run.${reason}`)), usage: { turnos: 0, tokens: 0 }, durationMs: 0 };
		}
	};

	async function runOne(task: SubagentTask, index: number): Promise<void> {
		const started = Date.now();
		const usage: Usage = { turnos: 0, tokens: 0 };
		const own = new AbortController();
		let endedBy: EndReason | undefined;
		const stop = (reason: EndReason) => {
			if (endedBy === undefined) {
				endedBy = reason;
				own.abort(reason);
			}
		};
		const budget = task.input.presupuesto;
		const timer = setTimeout(() => stop("budget_seconds"), budget.segundos * ms);
		const fromBatch = () => stop(batch.signal.reason === "halted" ? "halted" : "cancelled");
		if (batch.signal.aborted) fromBatch();
		else batch.signal.addEventListener("abort", fromBatch, { once: true });

		const context: RunContext = {
			signal: own.signal,
			report(partial) {
				if (partial.turnos !== undefined) usage.turnos = partial.turnos;
				if (partial.tokens !== undefined) usage.tokens = partial.tokens;
				if (usage.turnos > budget.turnos) stop("budget_turns");
				else if (usage.tokens > budget.tokens) stop("budget_tokens");
			},
		};
		const aborted = new Promise<"aborted">((resolve) => own.signal.addEventListener("abort", () => resolve("aborted"), { once: true }));
		let result: SubagentResult;
		try {
			// the race means a child that ignores its signal cannot hold the batch
			const settled = await Promise.race([executor(task.input, context).then((value) => ({ value }), () => ({ failed: true as const })), aborted]);
			const base = { runId: task.input.runId, disciplina: task.input.disciplina, usage, durationMs: Date.now() - started };
			if (settled === "aborted" || endedBy !== undefined) {
				const reason = endedBy ?? "cancelled";
				const estado = reason.startsWith("budget_") ? "BLOCKED" : "FAILED";
				result = { ...base, reason, output: synthesized(task, estado, t(`agent.run.${reason}`)) };
			} else if ("failed" in settled) {
				result = { ...base, reason: "failed", output: synthesized(task, "FAILED", t("agent.run.failed")) };
			} else {
				const verdict = validateSubagentOutput(settled.value, task.input, task.agent, options.root);
				if (verdict.ok) result = { ...base, reason: "completed", output: verdict.output!, unverified: verdict.unverified! };
				else {
					result = { ...base, reason: "rejected", output: synthesized(task, "FAILED", t("agent.run.rejected", { reasons: verdict.problems!.map((p) => p.code).join(", ") })), problems: verdict.problems! };
					if (verdict.problems!.some((p) => haltOn.includes(p.code)) && !batch.signal.aborted) batch.abort("halted");
				}
			}
		} finally {
			clearTimeout(timer);
			batch.signal.removeEventListener("abort", fromBatch);
		}
		results[index] = result;
	}

	const writer = (task: SubagentTask) => task.agent.permiso === "escritura";
	const canStart = (task: SubagentTask) => !writer(task) || !writing.some((w) => mayOverlap(w.files, task.input.archivosPermitidos));

	try {
		while (queue.length > 0 || running.size > 0) {
			if (batch.signal.aborted && queue.length > 0) finishQueued(batch.signal.reason === "halted" ? "halted" : "cancelled");
			const next = running.size < max ? queue.findIndex((q) => canStart(q.task)) : -1;
			if (next >= 0) {
				const [{ task, index }] = queue.splice(next, 1) as [{ task: SubagentTask; index: number }];
				const lock = writer(task) ? { index, files: task.input.archivosPermitidos } : undefined;
				if (lock) writing.push(lock);
				const promise: Promise<void> = runOne(task, index).finally(() => {
					if (lock) writing.splice(writing.indexOf(lock), 1);
					running.delete(promise);
				});
				running.add(promise);
				continue;
			}
			if (running.size === 0) break;
			await Promise.race(running);
		}
	} finally {
		options.signal?.removeEventListener("abort", onOutside);
	}
	return results;
}
