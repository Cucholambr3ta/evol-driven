import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { detectLayout } from "../lib/evol/adopt.ts";
import { buildExport, ExportSchema } from "../lib/evol/export.ts";
import { setTranslator } from "../lib/evol/i18n.ts";
import { checkLessons, readLessons, renderLessonCheck } from "../lib/evol/lessons.ts";
import { lessonsOf, phaseDisciplines, prerequisites, verification } from "../lib/evol/orchestration.ts";
import { approvePhase, advance, loadContext } from "../lib/evol/pipeline.ts";
import type { PipelineContext } from "../lib/evol/pipeline.ts";
import { PROFILES, getProfile, profileSummary } from "../lib/evol/profiles.ts";
import { renderStatus, renderStatusLine, statusForAgents, statusReport } from "../lib/evol/status.ts";
import { initState } from "../lib/evol/state.ts";
import { closestProfile, suggestDisciplines } from "../lib/evol/suggest.ts";
import { loadDisciplines } from "../lib/evol/disciplines.ts";
import Value from "typebox/value";
import { translatorFromEnv } from "../lib/i18n/index.ts";

setTranslator(translatorFromEnv({ env: {}, configured: "en" }));

function project(t: test.TestContext, disciplinas = ["BDD"]): PipelineContext {
	const root = mkdtempSync(join(tmpdir(), "evol-views-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	writeFileSync(join(root, "evol.config.json"), JSON.stringify({ name: "demo", version: 1, modules: [{ name: "app", disciplinas }] }));
	initState(root);
	return loadContext(root, { controllerDir: join(root, "..", `ctl-${Date.now()}-${Math.random().toString(16).slice(2)}`) });
}

test("status reports the approval state from the controller: pending, current, stale, and no key", async (t) => {
	const ctx = project(t);
	assert.equal(statusReport(ctx).approval.state, "pendiente");
	mkdirSync(join(ctx.root, "tests", "features"), { recursive: true });
	writeFileSync(join(ctx.root, "tests", "features", "a.feature"), "Feature: x\n  Scenario: y\n");
	await approvePhase(ctx, "briefing", async () => ({ approver: "persona" }));
	assert.equal(statusReport(ctx).approval.state, "vigente");
	writeFileSync(join(ctx.root, "tests", "features", "a.feature"), "Feature: x\n  Scenario: cambiado\n");
	assert.equal(statusReport(ctx).approval.state, "obsoleta");
	const text = renderStatus(statusReport(ctx)).join("\n");
	assert.match(text, /Approval of "briefing": stale/);
	assert.match(renderStatusLine(statusReport(ctx)), /^Evol · briefing · /);
	assert.equal((statusForAgents(statusReport(ctx)).aprobacion as { estado: string }).estado, "obsoleta");
	rmSync(join(ctx.controllerDir as string, "keys"), { recursive: true });
	assert.equal(statusReport(ctx).approval.state, "no-verificable");
	await advance(ctx);
});

test("orchestration reads prerequisites, disciplines with their role and verification, and lessons", async (t) => {
	const ctx = project(t, ["BDD", "TDD"]);
	const view = phaseDisciplines(ctx);
	assert.equal(view.disciplinas.find((d) => d.id === "BDD")?.ejecucion, "subagente");
	assert.equal(prerequisites(ctx, "spec").anterior, "briefing");
	assert.equal(prerequisites(ctx, "spec").listo, false);
	const end = await verification(ctx, "fin");
	assert.equal(end.veredicto, "BLOCK");
	writeFileSync(join(ctx.root, "lecciones.md"), "### Usar anclas — 2026-12-05\nEl log necesita ancla.\n### Otra\nTexto\n");
	assert.equal(lessonsOf(ctx.root).total, 2);
	assert.equal(lessonsOf(ctx.root, "ancla").lecciones[0]?.fecha, "2026-12-05");
	assert.equal(readLessons(ctx.root).length, 2);
});

test("lessons found in other Engram projects are reported, the project's own never match", async () => {
	const matches = await checkLessons([{ titulo: "A", texto: "t" }], async () => [
		{ id: "1", project: "evol-otro", text: "misma lección", score: 0.9 },
		{ id: "2", project: "evol-propio", text: "la mía", score: 0.99 },
		{ id: "3", project: "evol-otro", text: "poco parecida", score: 0.2 },
	], { ownProject: "evol-propio" });
	assert.deepEqual(matches[0]?.repetidas.map((r) => r.project), ["evol-otro"]);
	assert.match(renderLessonCheck(matches).join("\n"), /already recorded in 1 place/);
});

test("profiles use the renamed ids, every profile discipline exists, and suggestions follow files and dependencies", (t) => {
	const registry = loadDisciplines();
	for (const [name, profile] of Object.entries(PROFILES)) for (const id of profile.disciplinas) assert.ok(registry.get(id), `${name}: ${id}`);
	assert.match(profileSummary("base"), /14 base disciplines/);
	assert.throws(() => getProfile("nope"), /Unknown profile/);
	assert.equal(closestProfile(new Set(PROFILES["api"]?.disciplinas ?? [])), "api");
	const root = mkdtempSync(join(tmpdir(), "evol-suggest-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	writeFileSync(join(root, "package.json"), JSON.stringify({ dependencies: { express: "1", pino: "1" } }));
	const ids = suggestDisciplines(root, new Set()).map((s) => s.id);
	assert.ok(ids.includes("OAPIDD") && ids.includes("OBSDD"), "suggestions carry the renamed ids");
});

test("adopt maps existing documents and the test command of an older project", (t) => {
	const registry = loadDisciplines();
	const root = mkdtempSync(join(tmpdir(), "evol-adopt-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	writeFileSync(join(root, "SPEC.md"), "x");
	writeFileSync(join(root, "package.json"), JSON.stringify({ scripts: { test: "node --test" } }));
	const detection = detectLayout(root, ["SDD", "TDD"], registry);
	assert.equal(detection.rutas["docs/specs/SPEC.md"], "SPEC.md");
	assert.equal(detection.comandos["TDD"], "npm test");
});

test("the export is deterministic, validates against its schema and never carries keys or signatures", (t) => {
	const ctx = project(t);
	const a = buildExport(ctx);
	assert.ok(Value.Check(ExportSchema, a));
	assert.deepEqual(a, buildExport(ctx));
	assert.equal(a.riesgo.disponible, false);
	assert.doesNotMatch(JSON.stringify(a), /signature|nonce|previous_hash|\.key/);
});
