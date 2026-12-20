// D12/D22: what the agent can call here reads; it never approves, advances a phase or writes the gate's files.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import test from "node:test";
import Value from "typebox/value";
import { READ_ONLY_TOOLS } from "../lib/evol/code-tools.ts";
import { setTranslator } from "../lib/evol/i18n.ts";
import { addSource, reviewSource } from "../lib/evol/knowledge/sources.ts";
import { ingestSource } from "../lib/evol/knowledge/lexical-index.ts";
import { loadContext } from "../lib/evol/pipeline.ts";
import { initState } from "../lib/evol/state.ts";
import { translatorFromEnv } from "../lib/i18n/index.ts";
import catalogEn from "../lib/i18n/catalogs/en.json" with { type: "json" };
import catalogEs from "../lib/i18n/catalogs/es.json" with { type: "json" };
import { SAMPLE, write } from "./support/evol-codeintel.ts";
import { docs, GUIDE, isolatedKnowledge, LICENSE_URL, ORIGIN_URL, scanners } from "./support/evol-knowledge.ts";

setTranslator(translatorFromEnv({ env: {}, configured: "en" }));

const here = join(import.meta.dirname, "..", "lib", "evol");
const tools = Object.values(READ_ONLY_TOOLS);

test("every tool is declared read-only, has a schema and a description in both languages, and none can approve or advance", () => {
	assert.equal(new Set(tools.map((x) => x.name)).size, tools.length);
	for (const tool of tools) {
		assert.equal(tool.mutates, false, tool.name);
		assert.ok(Value.Check(tool.input, tool.name === "evol_knowledge_search" || tool.name === "evol_impact" || tool.name === "evol_trace" || tool.name === "evol_find_symbol" ? { query: "x" } : {}), tool.name);
		assert.ok(tool.descriptionKey in catalogEn && tool.descriptionKey in catalogEs, tool.descriptionKey);
		assert.doesNotMatch(tool.name, /approve|next|advance|sign|key|gate/i, tool.name);
	}
});

test("input is validated by the schema: an empty query or a limit out of range is not accepted", () => {
	assert.equal(Value.Check(READ_ONLY_TOOLS.evol_impact.input, { query: "" }), false);
	assert.equal(Value.Check(READ_ONLY_TOOLS.evol_impact.input, { query: "x", maxDepth: 0 }), false);
	assert.equal(Value.Check(READ_ONLY_TOOLS.evol_knowledge_search.input, { query: "x", limit: 21 }), false);
});

function files(dir: string, base = dir): string[] {
	return readdirSync(dir).flatMap((name) => {
		const path = join(dir, name);
		return statSync(path).isDirectory() ? files(path, base) : [relative(base, path)];
	});
}

const fingerprint = (root: string): Record<string, string> =>
	Object.fromEntries(files(root).filter((f) => !f.replaceAll("\\", "/").startsWith(".evol/codegraph")).sort().map((f) => [f, createHash("sha256").update(readFileSync(join(root, f))).digest("hex")]));

test("running every tool leaves state, signed log, configuration and sources untouched; the only thing written is the rebuildable graph cache", async (t) => {
	isolatedKnowledge(t);
	const root = mkdtempSync(join(tmpdir(), "evol-ro-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	writeFileSync(join(root, "evol.config.json"), JSON.stringify({ name: "demo", version: 1, knowledge: { activo: true }, modules: [{ name: "app", disciplinas: ["SDD", "BDD"] }] }));
	initState(root);
	for (const [rel, content] of Object.entries(SAMPLE)) write(root, rel, content);
	write(root, "docs/specs/SPEC.md", "# Spec\n\n- CA-1: something\n");
	// Stand-ins for what the controller and the gate keep in the workspace.
	write(root, ".evol/gate-log.jsonl", '{"seq":0,"phase":"briefing"}\n');
	write(root, ".evol/journal.jsonl", '{"type":"x"}\n');
	addSource({ id: "guide-1", nombre: "Guide", version: "1", licencia: "MIT", licenciaUrl: LICENSE_URL, ruta: docs(t, GUIDE), origen: ORIGIN_URL });
	reviewSource("guide-1", scanners);
	ingestSource("guide-1");
	const registryBefore = readFileSync(join(process.env["EVOL_DRIVEN_KNOWLEDGE_DIR"] as string, "sources.json"), "utf8");

	const before = fingerprint(root);
	const ctx = loadContext(root, { controllerDir: join(root, "..", `ctl-${Math.random().toString(16).slice(2)}`) });
	const stateBefore = JSON.stringify(ctx.state);
	assert.deepEqual((await READ_ONLY_TOOLS.evol_find_symbol.run({ query: "greet" }, ctx)).map((s) => s.id), ["src/b.ts#greet"]);
	assert.equal((await READ_ONLY_TOOLS.evol_impact.run({ query: "greet" }, ctx)).dependents.length, 4);
	assert.equal((await READ_ONLY_TOOLS.evol_trace.run({ query: "main" }, ctx)).steps.length, 4);
	assert.equal(READ_ONLY_TOOLS.evol_coverage.run({}, ctx).criterios.length, 1);
	assert.equal(READ_ONLY_TOOLS.evol_risk.run({}, ctx).length, 3);
	assert.ok(READ_ONLY_TOOLS.evol_knowledge_search.run({ query: "timeout" }, ctx).resultados.length > 0);
	assert.equal(READ_ONLY_TOOLS.evol_knowledge_status.run({}, ctx).length, 1);

	assert.deepEqual(fingerprint(root), before, "no file of the project changed");
	assert.equal(JSON.stringify(ctx.state), stateBefore);
	assert.equal(readFileSync(join(process.env["EVOL_DRIVEN_KNOWLEDGE_DIR"] as string, "sources.json"), "utf8"), registryBefore);
	assert.deepEqual(readdirSync(join(root, ".evol")).filter((f) => !f.startsWith("codegraph")).sort(), ["gate-log.jsonl", "journal.jsonl", "state.json"]);
});

/** Modules the agent-facing tools run through. They read; they must not even be able to reach the acts of a person. */
const AGENT_REACHABLE = [
	"code-tools.ts",
	"coverage.ts",
	"risk.ts",
	"providers.ts",
	...readdirSync(join(here, "codeintel")).map((f) => `codeintel/${f}`),
	"knowledge/search.ts",
	"knowledge/status.ts",
	"knowledge/lexical-index.ts",
	"knowledge/store.ts",
	"knowledge/model.ts",
];

test("the modules behind the tools do not import the controller, the signed log, the state writers or the human acts", () => {
	const forbidden = new Set(["controller", "gate", "protected", "backup", "cli", "interrogation", "disciplines-change", "adopt"].map((m) => join(here, `${m}.ts`)));
	const forbiddenNames = /\b(approvePhase|advance|approveWithController|saveState|markCompleted|ensureProjectKey|writeKeyBackup|recordInterrogation|changeDisciplines)\b/;
	for (const rel of AGENT_REACHABLE) {
		const source = readFileSync(join(here, rel), "utf8");
		for (const [, specifier] of source.matchAll(/from "(\.[^"]+)"/g)) {
			assert.equal(forbidden.has(resolve(dirname(join(here, rel)), specifier as string)), false, `${rel} imports ${specifier}`);
		}
		assert.doesNotMatch(source.replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, ""), forbiddenNames, rel);
		for (const line of source.split("\n").filter((l) => /from "(\.\.?\/)+pipeline\.ts"/.test(l))) assert.match(line, /^import type /, `${rel}: pipeline is imported for its types only`);
	}
});

test("the acts of a person in the knowledge stage (accept, retire, add, review) are not part of the agent's tools", () => {
	const source = readFileSync(join(here, "code-tools.ts"), "utf8");
	assert.doesNotMatch(source, /knowledge\/sources\.ts|acceptDocument|retireSource|addSource|reviewSource/);
});

test("reference documentation answers only where the project turned it on, and stays within the sources it narrowed to", async (t) => {
	isolatedKnowledge(t);
	for (const id of ["one", "two"]) {
		addSource({ id, nombre: id, version: "1", licencia: "MIT", licenciaUrl: LICENSE_URL, ruta: docs(t, { "d.md": `# ${id}\n\nthe shared timeout text of ${id}\n` }), origen: ORIGIN_URL });
		reviewSource(id, scanners);
		ingestSource(id);
	}
	const make = (knowledge?: object) => {
		const root = mkdtempSync(join(tmpdir(), "evol-ro-"));
		t.after(() => rmSync(root, { recursive: true, force: true }));
		writeFileSync(join(root, "evol.config.json"), JSON.stringify({ name: "demo", version: 1, ...(knowledge ? { knowledge } : {}), modules: [{ name: "app", disciplinas: ["SDD"] }] }));
		initState(root);
		return loadContext(root, { controllerDir: join(root, "..", `ctl-${Math.random().toString(16).slice(2)}`) });
	};
	assert.throws(() => READ_ONLY_TOOLS.evol_knowledge_search.run({ query: "timeout" }, make()), /is off in this project/);
	assert.throws(() => READ_ONLY_TOOLS.evol_knowledge_search.run({ query: "timeout" }, make({ activo: false })), /is off in this project/);
	assert.deepEqual(READ_ONLY_TOOLS.evol_knowledge_search.run({ query: "timeout" }, make({ activo: true })).consultadas.sort(), ["one", "two"]);
	assert.deepEqual(READ_ONLY_TOOLS.evol_knowledge_search.run({ query: "timeout" }, make({ activo: true, fuentes: ["two"] })).consultadas, ["two"]);
});
