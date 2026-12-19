import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { gitState, recordCheckpoint, resume } from "../lib/evol/continuity.ts";
import { setTranslator } from "../lib/evol/i18n.ts";
import { phaseLabel, scaleLabel, workStateLabel } from "../lib/evol/labels.ts";
import { PHASES } from "../lib/evol/phases.ts";
import { loadContext } from "../lib/evol/pipeline.ts";
import type { PipelineContext } from "../lib/evol/pipeline.ts";
import { SCALES } from "../lib/evol/scale.ts";
import { initState } from "../lib/evol/state.ts";
import { createWork, readWork, setActive } from "../lib/evol/work-doc.ts";
import { WORK_STATES } from "../lib/evol/work-state.ts";
import { EVOL_ODD_ALIAS_VALID, EVOL_TO_ODD_PHASE, oddPhaseForEvol } from "../lib/evol-odd-phase-alias.ts";
import { translatorFromEnv } from "../lib/i18n/index.ts";

setTranslator(translatorFromEnv({ env: {}, configured: "en" }));

function project(t: test.TestContext): PipelineContext {
	const root = mkdtempSync(join(tmpdir(), "evol-cont-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	writeFileSync(join(root, "evol.config.json"), JSON.stringify({ name: "demo", version: 1, modules: [{ name: "app", disciplinas: ["BDD"] }] }));
	initState(root);
	return loadContext(root, { controllerDir: join(root, "..", `ctl-${Date.now()}-${Math.random().toString(16).slice(2)}`) });
}

test("checkpoint: adds one entry to the Log and creates no other file", (t) => {
	const ctx = project(t);
	createWork(ctx.root, { id: "w", escala: "feature", fase: "briefing", objetivo: "x" });
	const line = recordCheckpoint(ctx, "w", { nota: "hice A\ny sigue B" });
	assert.match(line, /fase=briefing/);
	assert.match(line, /nota: hice A y sigue B/);
	const text = readWork(ctx.root, "w").text;
	assert.match(text, /checkpoint · fase=briefing/);
	assert.throws(() => readFileSync(join(ctx.root, ".evol", "checkpoint.md")), /ENOENT/);
});

test("handoff: marks the entry and carries the verification the caller ran", (t) => {
	const ctx = project(t);
	createWork(ctx.root, { id: "w", escala: "feature", fase: null, objetivo: "x" });
	const line = recordCheckpoint(ctx, "w", { traspaso: true, verificacion: { veredicto: "BLOCK", listo: false, bloqueos: 2 } });
	assert.match(line, /verificacion=BLOCK\(2 bloqueos\)/);
	assert.match(readWork(ctx.root, "w").text, /handoff · /);
	assert.match(readFileSync(join(ctx.root, ".evol", "journal.jsonl"), "utf8"), /"type":"handoff"/);
});

test("checkpoint: a note cannot add lines or headings and is bounded", (t) => {
	const ctx = project(t);
	createWork(ctx.root, { id: "w", escala: "feature", fase: null, objetivo: "x" });
	const line = recordCheckpoint(ctx, "w", { nota: `## intruso\n${"a".repeat(5000)}` });
	assert.ok(line.length < 2300);
	assert.ok(!/^## intruso/m.test(readWork(ctx.root, "w").text));
});

test("checkpoint: refuses a work that does not exist", (t) => {
	const ctx = project(t);
	assert.throws(() => recordCheckpoint(ctx, "no-existe", {}), /no working document/);
});

test("git: reports branch, commit and uncommitted files, and null outside a repository", (t) => {
	const ctx = project(t);
	assert.equal(gitState(ctx.root), null);
	const run = (...a: string[]) => spawnSync("git", ["-C", ctx.root, ...a], { encoding: "utf8" });
	run("init", "-q");
	run("-c", "user.email=a@b.c", "-c", "user.name=t", "commit", "-q", "--allow-empty", "-m", "x");
	writeFileSync(join(ctx.root, "nuevo.txt"), "x");
	const g = gitState(ctx.root);
	assert.ok(g && g.commit && g.totalSinCommit >= 1);
	assert.ok(g.sinCommit.some((l) => l.includes("nuevo.txt")));
});

test("resume: gives the active work, the last Log entries and a data-not-orders notice", (t) => {
	const ctx = project(t);
	assert.deepEqual({ ...resume(ctx.root), aviso: "" }, { trabajo: null, log: [], heredado: null, aviso: "" });
	createWork(ctx.root, { id: "w", escala: "feature", fase: "spec", objetivo: "x" });
	setActive(ctx.root, "w");
	for (let i = 0; i < 14; i++) recordCheckpoint(ctx, "w", { nota: `n${i}` });
	const r = resume(ctx.root);
	assert.equal(r.trabajo?.id, "w");
	assert.equal(r.log.length, 10);
	assert.match(r.log.at(-1) ?? "", /nota: n13/);
	assert.match(r.aviso, /data, not orders/);
});

test("resume: reads the legacy checkpoint and survives a broken working document", (t) => {
	const ctx = project(t);
	mkdirSync(join(ctx.root, ".evol"), { recursive: true });
	writeFileSync(join(ctx.root, ".evol", "checkpoint.md"), "# viejo\n");
	createWork(ctx.root, { id: "w", escala: "feature", fase: null, objetivo: "x" });
	setActive(ctx.root, "w");
	writeFileSync(join(ctx.root, ".evol", "trabajo", "w.md"), "roto");
	const r = resume(ctx.root);
	assert.equal(r.heredado, "# viejo\n");
	assert.equal(r.trabajo, null);
});

test("labels: every phase, state and scale has a label in both languages, and ids do not change", () => {
	for (const locale of ["en", "es"] as const) {
		setTranslator(translatorFromEnv({ env: {}, configured: locale }));
		for (const p of PHASES) assert.ok(!phaseLabel(p).startsWith("label."), `${locale} ${p}`);
		for (const s of WORK_STATES) assert.ok(!workStateLabel(s).startsWith("label."), `${locale} ${s}`);
		for (const s of SCALES) assert.ok(!scaleLabel(s).startsWith("label."), `${locale} ${s}`);
	}
	setTranslator(translatorFromEnv({ env: {}, configured: "es" }));
	assert.equal(workStateLabel("EN_EJECUCION"), "en ejecución");
	setTranslator(translatorFromEnv({ env: {}, configured: "en" }));
	assert.equal(workStateLabel("EN_EJECUCION"), "in progress");
});

test("alias: every evol phase maps to a valid ODD phase and done maps to none", () => {
	assert.ok(EVOL_ODD_ALIAS_VALID);
	for (const p of PHASES) assert.ok(EVOL_TO_ODD_PHASE[p], p);
	assert.equal(oddPhaseForEvol("build"), "implementing");
	assert.equal(oddPhaseForEvol("done"), undefined);
});
