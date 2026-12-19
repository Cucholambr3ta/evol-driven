import assert from "node:assert/strict";
import test from "node:test";
import { resolveAgent } from "../lib/evol/agents/config.ts";
import { buildSubagentInput } from "../lib/evol/agents/contract.ts";
import type { ParentLimits, SubagentInput, SubagentOutput } from "../lib/evol/agents/contract.ts";
import { mayOverlap, runSubagents } from "../lib/evol/agents/coordinator.ts";
import type { Executor, SubagentTask } from "../lib/evol/agents/coordinator.ts";
import { loadDisciplines } from "../lib/evol/disciplines.ts";
import { setTranslator } from "../lib/evol/i18n.ts";
import type { Phase } from "../lib/evol/phases.ts";
import { translatorFromEnv } from "../lib/i18n/index.ts";

setTranslator(translatorFromEnv({ env: {}, configured: "en" }));
const all = loadDisciplines().all();
const verifier = resolveAgent(all.find((d) => d.rol === "verificador")!, undefined);
const builder = resolveAgent(all.find((d) => d.rol === "constructor")!, undefined);
const parent: ParentLimits = { herramientas: [...builder.herramientas], archivosPermitidos: ["src/**", "tests/**"], presupuesto: { turnos: 100, segundos: 100, tokens: 400_000 }, profundidad: 0, cadena: [] };

let counter = 0;
function task(agent = verifier, files = ["src/**"], budget: Record<string, number> = {}): SubagentTask {
	const input = buildSubagentInput(agent, parent, { runId: `run-${++counter}`, objetivo: "x", fase: agent.fases[0] as Phase, alcance: "y", archivosPermitidos: files, presupuesto: budget });
	return { input, agent };
}
const answer = (input: SubagentInput, over: Partial<SubagentOutput> = {}): SubagentOutput => ({ runId: input.runId, estado: "SUCCESS", hallazgos: [], archivosAfectados: [], evidencias: [{ tipo: "comando", referencia: "c", observacion: "o" }], riesgos: [], bloqueos: [], recomendaciones: [], proximoPaso: "n", ...over });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const ok: Executor = async (input) => answer(input);

test("results come back in task order, each validated and complete", async () => {
	const tasks = [task(), task(), task()];
	const results = await runSubagents(tasks, async (input) => { await sleep(input.runId === tasks[0]!.input.runId ? 30 : 1); return answer(input); });
	assert.deepEqual(results.map((r) => r.runId), tasks.map((t) => t.input.runId));
	assert.ok(results.every((r) => r.reason === "completed" && r.output.estado === "SUCCESS"));
});

test("at most maxConcurrent children run at once", async () => {
	let now = 0;
	let peak = 0;
	const tasks = Array.from({ length: 8 }, () => task());
	await runSubagents(tasks, async (input) => { peak = Math.max(peak, ++now); await sleep(10); now--; return answer(input); }, { maxConcurrent: 2 });
	assert.equal(peak, 2);
	let defaultPeak = 0;
	now = 0;
	await runSubagents(tasks.map(() => task()), async (input) => { defaultPeak = Math.max(defaultPeak, ++now); await sleep(10); now--; return answer(input); });
	assert.equal(defaultPeak, 3, "the default is 3");
});

test("two writers that may touch the same files never overlap in time; disjoint writers and readers do run together", async () => {
	const spans = new Map<string, [number, number]>();
	const exec: Executor = async (input) => { const s = Date.now(); await sleep(40); spans.set(input.runId, [s, Date.now()]); return answer(input); };
	const a = task(builder, ["src/a/**"]);
	const b = task(builder, ["src/a/x.ts"]);
	const c = task(builder, ["tests/**"]);
	const r1 = task(verifier, ["src/**"]);
	await runSubagents([a, b, c, r1], exec, { maxConcurrent: 4 });
	const [sa, ea] = spans.get(a.input.runId)!;
	const [sb, eb] = spans.get(b.input.runId)!;
	assert.ok(sb >= ea - 2 || sa >= eb - 2, "overlapping writers ran one after the other");
	const [sc] = spans.get(c.input.runId)!;
	assert.ok(sc < ea, "a disjoint writer did not wait");
	const [sr] = spans.get(r1.input.runId)!;
	assert.ok(sr < ea, "a reader did not wait for a writer");
	assert.ok(mayOverlap(["src/**"], ["src/a.ts"]) && !mayOverlap(["src/**"], ["tests/**"]));
});

test("the seconds budget aborts a child that runs too long, and the others are unaffected", async () => {
	const slow = task(verifier, ["src/**"], { segundos: 1 });
	const fast = task();
	let sawAbort = false;
	const results = await runSubagents([slow, fast], async (input, ctx) => {
		if (input.runId === slow.input.runId) { await new Promise<void>((r) => ctx.signal.addEventListener("abort", () => { sawAbort = true; r(); })); return "late"; }
		return answer(input);
	}, { msPerSecond: 20 });
	assert.equal(results[0]!.reason, "budget_seconds");
	assert.equal(results[0]!.output.estado, "BLOCKED");
	assert.match(results[0]!.output.bloqueos[0]!, /time budget/);
	assert.ok(sawAbort, "the child was told to stop");
	assert.equal(results[1]!.reason, "completed");
});

test("a child that ignores its abort signal cannot hold the batch", async () => {
	const stuck = task(verifier, ["src/**"], { segundos: 1 });
	const started = Date.now();
	const [r] = await runSubagents([stuck], () => new Promise(() => {}), { msPerSecond: 20 });
	assert.equal(r!.reason, "budget_seconds");
	assert.ok(Date.now() - started < 2000);
});

test("turn and token budgets abort the child as soon as it reports going over", async () => {
	const turns = task(verifier, ["src/**"], { turnos: 3 });
	const tokens = task(verifier, ["src/**"], { tokens: 1000 });
	const results = await runSubagents([turns, tokens], async (input, ctx) => {
		if (input.runId === turns.input.runId) { for (let i = 1; i <= 10; i++) { ctx.report({ turnos: i }); await sleep(2); if (ctx.signal.aborted) break; } }
		else { ctx.report({ tokens: 5000 }); await sleep(20); }
		return answer(input);
	});
	assert.equal(results[0]!.reason, "budget_turns");
	assert.ok(results[0]!.usage.turnos <= 4, `stopped near the limit, saw ${results[0]!.usage.turnos}`);
	assert.equal(results[1]!.reason, "budget_tokens");
	assert.equal(results[1]!.output.estado, "BLOCKED");
});

test("a failing child is isolated: the others finish, and its error text never reaches the result", async () => {
	const bad = task();
	const results = await runSubagents([task(), bad, task()], async (input) => { if (input.runId === bad.input.runId) throw new Error("secreto: /home/x/.ssh/id_rsa en línea 3"); return answer(input); });
	assert.deepEqual(results.map((r) => r.reason), ["completed", "failed", "completed"]);
	assert.equal(results[1]!.output.estado, "FAILED");
	assert.doesNotMatch(JSON.stringify(results[1]), /secreto|id_rsa/);
});

test("outside cancellation stops what runs, starts nothing else, and reports every task", async () => {
	const outside = new AbortController();
	const tasks = Array.from({ length: 5 }, () => task());
	let started = 0;
	const promise = runSubagents(tasks, async (input, ctx) => { started++; await new Promise<void>((r) => ctx.signal.addEventListener("abort", () => r())); return answer(input); }, { maxConcurrent: 2, signal: outside.signal });
	await sleep(20);
	outside.abort();
	const results = await promise;
	assert.equal(started, 2, "the queued ones never started");
	assert.equal(results.length, 5);
	assert.ok(results.every((r) => r.reason === "cancelled" && r.output.estado === "FAILED"));
	const already = new AbortController();
	already.abort();
	const none = await runSubagents([task()], async (i) => { throw new Error("should not run"); }, { signal: already.signal });
	assert.equal(none[0]!.reason, "cancelled");
});

test("a rejected answer is reported as rejected with its reasons and is not used", async () => {
	const t1 = task();
	const [r] = await runSubagents([t1], async (input) => answer(input, { estado: "SUCCESS", evidencias: [] }));
	assert.equal(r!.reason, "rejected");
	assert.equal(r!.problems![0]!.code, "success_without_evidence");
	assert.equal(r!.output.estado, "FAILED");
	const [prose] = await runSubagents([task()], async () => "todo bien");
	assert.equal(prose!.reason, "rejected");
});

test("a scope violation halts the rest of the batch: running siblings are stopped and queued ones do not start", async () => {
	const violator = task(verifier, ["src/**"]);
	let startedAfter = 0;
	const tasks = [violator, task(), task(), task(), task()];
	const results = await runSubagents(tasks, async (input, ctx) => {
		if (input.runId === violator.input.runId) { await sleep(5); return answer(input, { archivosAfectados: ["src/a.ts"] }); }
		startedAfter++;
		await new Promise<void>((r) => { ctx.signal.addEventListener("abort", () => r()); setTimeout(r, 200); });
		return answer(input);
	}, { maxConcurrent: 2 });
	assert.equal(results[0]!.reason, "rejected");
	assert.ok(results.slice(1).every((r) => r.reason === "halted"), results.map((r) => r.reason).join());
	assert.ok(startedAfter <= 1, "only the sibling that was already running had started");
});

test("a rejection that is not about scope does not halt the batch", async () => {
	const prose = task();
	const results = await runSubagents([prose, task(), task()], async (input) => (input.runId === prose.input.runId ? "solo prosa" : answer(input)));
	assert.deepEqual(results.map((r) => r.reason), ["rejected", "completed", "completed"]);
});
