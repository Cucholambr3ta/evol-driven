import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { classifyFindings, closeout } from "../lib/evol/closeout.ts";
import { readLog } from "../lib/evol/gate.ts";
import { setTranslator } from "../lib/evol/i18n.ts";
import { advance, approvePhase, loadContext } from "../lib/evol/pipeline.ts";
import type { PipelineContext } from "../lib/evol/pipeline.ts";
import { classifyScale } from "../lib/evol/scale.ts";
import type { Phase } from "../lib/evol/phases.ts";
import { initState } from "../lib/evol/state.ts";
import { createWork, readWork, setActive, setWorkState } from "../lib/evol/work-doc.ts";
import { translatorFromEnv } from "../lib/i18n/index.ts";

setTranslator(translatorFromEnv({ env: {}, configured: "en" }));

function project(t: test.TestContext, disciplinas = ["BDD"]): PipelineContext {
	const root = mkdtempSync(join(tmpdir(), "evol-e2e-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	writeFileSync(join(root, "evol.config.json"), JSON.stringify({ name: "demo", version: 1, modules: [{ name: "app", disciplinas }] }));
	initState(root);
	return loadContext(root, { controllerDir: join(root, "..", `ctl-${Date.now()}-${Math.random().toString(16).slice(2)}`) });
}
const feature = (ctx: PipelineContext, text = "Feature: x\n  Scenario: y\n    Given z\n") => {
	mkdirSync(join(ctx.root, "tests", "features"), { recursive: true });
	writeFileSync(join(ctx.root, "tests", "features", "a.feature"), text);
};
const person = async () => ({ approver: "persona" });

/** Authorized by the person and moved to EN_EJECUCION, the way a cycle starts a piece of work. */
function startWork(ctx: PipelineContext, id: string, fase: Phase | null) {
	createWork(ctx.root, { id, escala: "ciclo", fase, objetivo: "demo" });
	setActive(ctx.root, id);
	setWorkState(ctx.root, id, "AUTORIZADO", "persona");
	setWorkState(ctx.root, id, "EN_EJECUCION", "agente");
}

test("normal flow: classify, work, close, the agent stops, the person approves and advances, the work closes", async (t) => {
	const ctx = project(t);
	assert.equal(classifyScale({ hasEvolConfig: true, cycleWork: true, highRisk: false, tasks: 1, relevantImpact: false, needsContinuity: false, ambiguous: false }).escala, "ciclo");
	startWork(ctx, "briefing-1", "briefing");
	feature(ctx);
	const report = await closeout(ctx, "briefing-1");
	assert.equal(report.resultado, "listo");
	assert.equal(report.veredicto, "PASS");
	assert.equal(readWork(ctx.root, "briefing-1").header.estado, "LISTO_PARA_APROBACION");
	// the agent stopped: nothing was approved and the pipeline did not move
	assert.deepEqual(readLog(ctx.root), []);
	assert.equal(ctx.state.currentPhase, "briefing");
	assert.equal((await advance(ctx)).advanced, false, "without a human approval next does not move");
	// an agent cannot approve the work either
	assert.throws(() => setWorkState(ctx.root, "briefing-1", "APROBADO", "agente"), /only a person/);
	// the person approves the phase, moves the work to APROBADO, advances; the work closes
	await approvePhase(ctx, "briefing", person);
	setWorkState(ctx.root, "briefing-1", "APROBADO", "persona");
	assert.equal((await advance(ctx)).phase, "spec");
	setWorkState(ctx.root, "briefing-1", "CERRADO", "agente");
	assert.equal(readWork(ctx.root, "briefing-1").header.estado, "CERRADO");
	assert.match(readWork(ctx.root, "briefing-1").text, /cierre · PASS/);
});

test("blocked flow: a missing artifact blocks the close and the approval; fixing it unblocks", async (t) => {
	const ctx = project(t);
	startWork(ctx, "w", "briefing");
	const blocked = await closeout(ctx, "w");
	assert.equal(blocked.resultado, "bloqueado");
	assert.equal(blocked.veredicto, "BLOCK");
	assert.ok(blocked.hallazgos.length > 0);
	assert.equal(readWork(ctx.root, "w").header.estado, "BLOQUEADO");
	await assert.rejects(() => approvePhase(ctx, "briefing", person), /cannot be approved/);
	feature(ctx);
	setWorkState(ctx.root, "w", "EN_EJECUCION", "agente");
	const ok = await closeout(ctx, "w");
	assert.equal(ok.resultado, "listo");
	assert.equal(readWork(ctx.root, "w").header.estado, "LISTO_PARA_APROBACION");
});

test("blocked flow: a [[COMPLETAR]] marker blocks the close", async (t) => {
	const ctx = project(t);
	startWork(ctx, "w", "briefing");
	feature(ctx, "Feature: x\n  Scenario: y\n    Given [[COMPLETAR]]\n");
	assert.equal((await closeout(ctx, "w")).resultado, "bloqueado");
});

test("blocked flow: work that belongs to another phase is blocked and the phase is not verified", async (t) => {
	let ran = 0;
	const ctx = project(t);
	ctx.run = () => { ran++; return { ok: true, output: "" }; };
	startWork(ctx, "w", "spec");
	feature(ctx);
	const r = await closeout(ctx, "w");
	assert.equal(r.resultado, "bloqueado");
	assert.deepEqual(r.razones, ["other_phase"]);
	assert.equal(ran, 0);
	assert.equal(readWork(ctx.root, "w").header.estado, "BLOQUEADO");
});

test("blocked flow: a finished pipeline blocks new closes", async (t) => {
	const ctx = project(t);
	startWork(ctx, "w", null);
	ctx.state = { ...ctx.state, currentPhase: "done" };
	assert.deepEqual((await closeout(ctx, "w")).razones, ["pipeline_done"]);
});

test("closing needs work that is in execution: skipped states are refused", async (t) => {
	const ctx = project(t);
	createWork(ctx.root, { id: "w", escala: "feature", fase: "briefing", objetivo: "x" });
	await assert.rejects(() => closeout(ctx, "w"), /cannot go from PENDIENTE to EN_VERIFICACION/);
});

test("plan: closing without a valid interrogation is a BLOCK, never a pass (T29)", async (t) => {
	const ctx = project(t, ["SDD"]);
	ctx.state = { ...ctx.state, currentPhase: "plan" };
	startWork(ctx, "p", "plan");
	const r = await closeout(ctx, "p");
	assert.equal(r.resultado, "bloqueado");
	assert.ok(r.razones.includes("plan_not_interrogated"));
	assert.equal(r.veredicto, "BLOCK");
});

test("verdicts are deterministic and a critical WARN becomes a BLOCK (plan 6.5)", () => {
	const warn = (disciplina: string) => ({ modulo: "app", disciplina, mensaje: "m", nivel: "aviso" as const });
	const a = classifyFindings([warn("SecDD")], "build", true);
	const b = classifyFindings([warn("SecDD")], "build", true);
	assert.deepEqual(a, b);
	assert.equal(a.findings[0]?.nivel, "bloqueo");
	assert.deepEqual(a.razones, ["critical_warning"]);
	assert.equal(classifyFindings([warn("PrivacyDD")], "qa", true).findings[0]?.nivel, "bloqueo");
	// a non-critical warning stays a warning
	const soft = classifyFindings([warn("BDD")], "build", true);
	assert.equal(soft.findings[0]?.nivel, "aviso");
	assert.deepEqual(soft.razones, []);
	// the plan interrogation warning only blocks while there is no valid interrogation
	assert.equal(classifyFindings([warn("PLAN")], "plan", true).findings[0]?.nivel, "aviso");
	assert.equal(classifyFindings([warn("PLAN")], "plan", false).findings[0]?.nivel, "bloqueo");
});

test("stop rule: closing never writes the gate log or the pipeline state", async (t) => {
	const ctx = project(t);
	startWork(ctx, "w", "briefing");
	feature(ctx);
	const before = readFileSync(join(ctx.root, ".evol", "state.json"), "utf8");
	await closeout(ctx, "w");
	assert.equal(readFileSync(join(ctx.root, ".evol", "state.json"), "utf8"), before);
	assert.deepEqual(readLog(ctx.root), []);
});
