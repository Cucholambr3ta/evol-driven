import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { setTranslator } from "../lib/evol/i18n.ts";
import { classifyScale, describeScale } from "../lib/evol/scale.ts";
import type { ScaleInput } from "../lib/evol/scale.ts";
import { appendLog, createWork, parseHeader, readActive, readLegacyCheckpoint, readWork, setActive, setWorkState, workPath } from "../lib/evol/work-doc.ts";
import { allowedTransitions, transition, WORK_STATES } from "../lib/evol/work-state.ts";
import type { WorkState } from "../lib/evol/work-state.ts";
import { translatorFromEnv } from "../lib/i18n/index.ts";

setTranslator(translatorFromEnv({ env: {}, configured: "en" }));

const base: ScaleInput = { hasEvolConfig: true, cycleWork: false, highRisk: false, tasks: 1, relevantImpact: false, needsContinuity: false, ambiguous: false };

function tmp(t: test.TestContext): string {
	const root = mkdtempSync(join(tmpdir(), "evol-work-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	return root;
}

test("scale: bounded low-risk work is an encargo", () => {
	const d = classifyScale(base);
	assert.equal(d.escala, "encargo");
	assert.deepEqual(d.motivos, ["bounded"]);
	assert.equal(d.requiereAutorizacion, false);
});

test("scale: high risk is never an encargo", () => {
	assert.equal(classifyScale({ ...base, highRisk: true }).escala, "feature");
});

test("scale: tasks, impact and continuity raise it to feature", () => {
	assert.equal(classifyScale({ ...base, tasks: 3 }).escala, "feature");
	assert.equal(classifyScale({ ...base, relevantImpact: true }).escala, "feature");
	assert.equal(classifyScale({ ...base, needsContinuity: true }).escala, "feature");
});

test("scale: a cycle needs evol.config.json, otherwise it becomes a feature and asks", () => {
	assert.equal(classifyScale({ ...base, cycleWork: true }).escala, "ciclo");
	const d = classifyScale({ ...base, cycleWork: true, hasEvolConfig: false });
	assert.equal(d.escala, "feature");
	assert.equal(d.requiereAutorizacion, true);
	assert.ok(d.motivos.includes("no_config"));
});

test("scale: ambiguity takes the conservative scale and asks the person", () => {
	const d = classifyScale({ ...base, ambiguous: true });
	assert.equal(d.escala, "feature");
	assert.equal(d.requiereAutorizacion, true);
	assert.ok(describeScale(d).length >= 1);
});

test("scale: the same input always gives the same answer", () => {
	const input = { ...base, highRisk: true, tasks: 4 };
	assert.deepEqual(classifyScale(input), classifyScale(input));
});

test("state: the normal path goes through every step and ends in CERRADO", () => {
	let s: WorkState = WORK_STATES[0];
	const path = [
		["AUTORIZADO", "persona"],
		["EN_EJECUCION", "agente"],
		["EN_VERIFICACION", "agente"],
		["LISTO_PARA_APROBACION", "agente"],
		["APROBADO", "persona"],
		["CERRADO", "agente"],
	] as const;
	for (const [to, actor] of path) s = transition(s, to, actor);
	assert.equal(s, "CERRADO");
	assert.deepEqual(allowedTransitions("CERRADO"), []);
});

test("state: no skipped steps", () => {
	assert.throws(() => transition("PENDIENTE", "EN_EJECUCION", "persona"));
	assert.throws(() => transition("EN_EJECUCION", "LISTO_PARA_APROBACION", "persona"));
	assert.throws(() => transition("LISTO_PARA_APROBACION", "CERRADO", "persona"));
});

test("state: an agent cannot authorize or approve", () => {
	assert.throws(() => transition("PENDIENTE", "AUTORIZADO", "agente"), /only a person/);
	assert.throws(() => transition("LISTO_PARA_APROBACION", "APROBADO", "agente"), /only a person/);
});

test("state: BLOQUEADO can be left only toward a working state", () => {
	assert.equal(transition("BLOQUEADO", "EN_EJECUCION", "agente"), "EN_EJECUCION");
	assert.throws(() => transition("BLOQUEADO", "APROBADO", "persona"));
	assert.throws(() => transition("BLOQUEADO", "CERRADO", "persona"));
});

test("doc: creates, reads back and refuses to overwrite", (t) => {
	const root = tmp(t);
	const h = createWork(root, { id: "demo-1", escala: "feature", fase: "spec", objetivo: "hacer algo" });
	assert.equal(h.estado, "PENDIENTE");
	const r = readWork(root, "demo-1");
	assert.deepEqual(r.header, h);
	assert.match(r.text, /hacer algo/);
	assert.throws(() => createWork(root, { id: "demo-1", escala: "feature", fase: null, objetivo: "" }), /already exists/);
});

test("doc: ids cannot leave .evol/trabajo", (t) => {
	const root = tmp(t);
	for (const id of ["../x", "a/b", "A", "", "-a", "a".repeat(65), ".."]) assert.throws(() => workPath(root, id), /invalid work id/);
});

test("doc: state changes go through the state machine and leave journal and log", (t) => {
	const root = tmp(t);
	createWork(root, { id: "w", escala: "encargo", fase: null, objetivo: "x" });
	assert.throws(() => setWorkState(root, "w", "AUTORIZADO", "agente"));
	assert.equal(readWork(root, "w").header.estado, "PENDIENTE");
	assert.equal(setWorkState(root, "w", "AUTORIZADO", "persona").estado, "AUTORIZADO");
	const text = readWork(root, "w").text;
	assert.match(text, /PENDIENTE -> AUTORIZADO \(persona\)/);
	const journal = readFileSync(join(root, ".evol", "journal.jsonl"), "utf8");
	assert.match(journal, /trabajo\.creado/);
	assert.match(journal, /trabajo\.estado/);
});

test("doc: log entries are appended and cannot inject lines or headings", (t) => {
	const root = tmp(t);
	createWork(root, { id: "w", escala: "feature", fase: "plan", objetivo: "x" });
	appendLog(root, "w", "checkpoint", "uno\n## intruso\ndos");
	const text = readWork(root, "w").text;
	assert.ok(!/^## intruso/m.test(text));
	assert.match(text, /checkpoint · uno ## intruso dos/);
});

test("doc: the active work is stored apart and ignores a corrupt file", (t) => {
	const root = tmp(t);
	assert.equal(readActive(root), null);
	createWork(root, { id: "w", escala: "feature", fase: null, objetivo: "x" });
	setActive(root, "w");
	assert.deepEqual(readActive(root), { id: "w" });
	writeFileSync(join(root, ".evol", "activo.json"), "{no");
	assert.equal(readActive(root), null);
	assert.throws(() => setActive(root, "no-existe"), /no working document/);
});

test("doc: a tampered header is rejected", () => {
	assert.throws(() => parseHeader("---\nid: a\nescala: gigante\nfase: -\nestado: PENDIENTE\n---\n"), /malformed/);
	assert.throws(() => parseHeader("---\nid: a\nescala: feature\nfase: -\nestado: HECHO\n---\n"), /malformed/);
	assert.throws(() => parseHeader("sin cabecera"), /malformed/);
});

test("doc: the legacy checkpoint is read and never touched", (t) => {
	const root = tmp(t);
	assert.equal(readLegacyCheckpoint(root), null);
	mkdirSync(join(root, ".evol"));
	writeFileSync(join(root, ".evol", "checkpoint.md"), "# viejo\n");
	assert.equal(readLegacyCheckpoint(root), "# viejo\n");
	createWork(root, { id: "w", escala: "feature", fase: null, objetivo: "x" });
	appendLog(root, "w", "handoff", "n");
	assert.equal(readFileSync(join(root, ".evol", "checkpoint.md"), "utf8"), "# viejo\n");
	assert.ok(existsSync(workPath(root, "w")));
});
