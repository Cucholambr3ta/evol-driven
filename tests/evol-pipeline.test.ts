import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { setTranslator } from "../lib/evol/i18n.ts";
import { advance, approvePhase, currentArtifacts, describe, loadContext, verifyPhase } from "../lib/evol/pipeline.ts";
import type { PipelineContext } from "../lib/evol/pipeline.ts";
import { initState, loadState } from "../lib/evol/state.ts";
import { MIN_OVERRIDE_REASON, recordInterrogation } from "../lib/evol/interrogation.ts";
import { isBlocking } from "../lib/evol/verify.ts";
import { translatorFromEnv } from "../lib/i18n/index.ts";

setTranslator(translatorFromEnv({ env: {}, configured: "en" }));

function project(t: test.TestContext, disciplinas = ["BDD"]): PipelineContext {
	const root = mkdtempSync(join(tmpdir(), "evol-pipe-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	writeFileSync(join(root, "evol.config.json"), JSON.stringify({ name: "demo", version: 1, modules: [{ name: "app", disciplinas }] }));
	initState(root);
	return loadContext(root, { controllerDir: join(root, "..", `ctl-${Date.now()}-${Math.random().toString(16).slice(2)}`) });
}
const person = async () => ({ approver: "persona" });
const feature = (ctx: PipelineContext, text = "Feature: x\n  Scenario: y\n    Given z\n") => {
	mkdirSync(join(ctx.root, "tests", "features"), { recursive: true });
	writeFileSync(join(ctx.root, "tests", "features", "a.feature"), text);
};

test("a phase with a missing artifact blocks approval; with it, the person approves and next advances", async (t) => {
	const ctx = project(t);
	assert.ok((await verifyPhase(ctx, "briefing")).some(isBlocking));
	await assert.rejects(() => approvePhase(ctx, "briefing", person), /cannot be approved/);
	feature(ctx);
	assert.equal((await verifyPhase(ctx, "briefing")).filter(isBlocking).length, 0);
	const approved = await approvePhase(ctx, "briefing", async (_phase, evidence) => {
		assert.ok(Object.keys(evidence).includes("tests/features/a.feature") && Object.keys(evidence).includes("evol.config.json"), "the evidence shows the signed hashes, config included");
		return { approver: "persona" };
	});
	assert.equal(approved.seq, 0);
	const result = await advance(ctx);
	assert.deepEqual([result.advanced, result.phase], [true, "spec"]);
	assert.equal(loadState(ctx.root).currentPhase, "spec");
});

test("next without an approval, or after the artifacts changed, does not advance", async (t) => {
	const ctx = project(t);
	feature(ctx);
	assert.equal((await advance(ctx)).advanced, false);
	await approvePhase(ctx, "briefing", person);
	feature(ctx, "Feature: x\n  Scenario: otro\n    Given cambio\n");
	const result = await advance(ctx);
	assert.equal(result.advanced, false);
	assert.match(result.problems.join("\n"), /no current approval of "briefing"/);
});

test("only the current phase can be approved, and the configuration is part of what is signed (D43)", async (t) => {
	const ctx = project(t);
	feature(ctx);
	await assert.rejects(() => approvePhase(ctx, "spec", person), /Only the current phase/);
	const before = currentArtifacts(ctx, "briefing");
	await approvePhase(ctx, "briefing", person);
	writeFileSync(join(ctx.root, "evol.config.json"), JSON.stringify({ name: "demo", version: 1, modules: [{ name: "app", disciplinas: ["BDD", "TDD"] }] }));
	assert.notEqual(currentArtifacts(ctx, "briefing")["evol.config.json"], before["evol.config.json"]);
	assert.equal((await advance(ctx)).advanced, false, "disabling or adding a control after approval invalidates it");
});

test("a state.json edited to skip a phase cannot be approved or advanced", async (t) => {
	const ctx = project(t);
	feature(ctx);
	await approvePhase(ctx, "briefing", person);
	await advance(ctx);
	const forged = { ...ctx.state, currentPhase: "qa" as const };
	writeFileSync(join(ctx.root, ".evol", "state.json"), JSON.stringify(forged));
	const tampered = { ...ctx, state: loadState(ctx.root) };
	await assert.rejects(() => approvePhase(tampered, "qa", person), /signed log says "spec"/);
	const result = await advance(tampered);
	assert.equal(result.advanced, false);
	assert.match(result.problems.join("\n"), /signed log says/);
});

test("a truncated gate log blocks approving and advancing", async (t) => {
	const ctx = project(t);
	feature(ctx);
	await approvePhase(ctx, "briefing", person);
	await advance(ctx);
	writeFileSync(join(ctx.root, ".evol", "gate-log.jsonl"), "");
	const next = { ...ctx, state: loadState(ctx.root) };
	assert.equal((await advance(next)).advanced, false);
	await assert.rejects(() => approvePhase(next, "spec", person), /BLOCKED/);
});

test("plan: needs a current interrogation or a signed override with a reason of enough length (D42, T29)", async (t) => {
	const ctx = project(t, ["SDD"]);
	ctx.state = { ...ctx.state, currentPhase: "plan" };
	const planArtifacts = currentArtifacts(ctx, "plan");
	assert.ok(planArtifacts["evol.config.json"]);
	await assert.rejects(() => approvePhase(ctx, "plan", person), /cannot be approved|was not interrogated/);
	const reasons = [undefined, "corto"];
	for (const sinInterrogar of reasons) await assert.rejects(() => approvePhase(ctx, "plan", person, sinInterrogar === undefined ? {} : { sinInterrogar }), /.+/);
	assert.ok(MIN_OVERRIDE_REASON >= 10);
	assert.equal(typeof recordInterrogation, "function");
});

test("describe is read-only and reports what is pending", (t) => {
	const ctx = project(t);
	const overview = describe(ctx);
	assert.equal(overview.phase, "briefing");
	assert.equal(overview.disciplines[0]?.artefactos[0]?.encontrados, 0);
	assert.equal(readFileSync(join(ctx.root, ".evol", "state.json"), "utf8").includes("briefing"), true);
});

test("D43: a person changing the disciplines is recorded in the signed log, rewinds the pipeline and keeps the gate consistent", async (t) => {
	const { changeDisciplines } = await import("../lib/evol/disciplines-change.ts");
	const { readLog } = await import("../lib/evol/gate.ts");
	const { verifyGate } = await import("../lib/evol/controller.ts");
	const { controllerOf } = await import("../lib/evol/pipeline.ts");
	const ctx = project(t, ["BDD", "TDD"]);
	feature(ctx);
	await approvePhase(ctx, "briefing", person);
	await advance(ctx);
	const summary = await changeDisciplines(ctx, { module: "app", enable: [], disable: ["BDD"] }, async () => ({ approver: "persona" }));
	assert.deepEqual(summary.disabled, ["BDD"]);
	assert.equal(summary.rewoundTo, "briefing");
	assert.equal(ctx.state.currentPhase, "briefing");
	const log = readLog(ctx.root);
	assert.equal(log.at(-1)?.action, "config-cambiada");
	assert.match(log.at(-1)?.anulacion ?? "", /app: \+- -BDD/);
	assert.equal(verifyGate(controllerOf(ctx)).ok, true);
	assert.deepEqual((await advance(ctx)).advanced, false, "the old approval does not carry over a changed configuration");
	await assert.rejects(() => changeDisciplines(ctx, { module: "app", enable: [], disable: ["BDD"] }, async () => ({ approver: "p" })), /is not active/);
});
