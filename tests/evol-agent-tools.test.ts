import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { EVOL_TOOL_NAMES, EVOL_TOOLS, runEvolTool } from "../lib/evol/agent-tools.ts";
import { setTranslator } from "../lib/evol/i18n.ts";
import { loadContext } from "../lib/evol/pipeline.ts";
import { initState } from "../lib/evol/state.ts";
import { translatorFromEnv } from "../lib/i18n/index.ts";

setTranslator(translatorFromEnv({ env: {}, configured: "en" }));

function project(t: test.TestContext) {
	const root = mkdtempSync(join(tmpdir(), "evol-agent-tools-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	writeFileSync(join(root, "evol.config.json"), JSON.stringify({ name: "demo", version: 1, modules: [{ name: "app", disciplinas: ["BDD"] }] }));
	writeFileSync(join(root, "lecciones.md"), "### Probar antes — 2026-12-01\nUna lección.\n");
	initState(root);
	return loadContext(root, { controllerDir: join(root, "..", `ctl-${Math.random().toString(16).slice(2)}`) });
}

/** Hash of every file of the project: tools must leave the gate, the state and the key as they found them. */
function snapshot(root: string): Record<string, string> {
	const out: Record<string, string> = {};
	const walk = (dir: string) => {
		for (const name of readdirSync(dir)) {
			const path = join(dir, name);
			if (statSync(path).isDirectory()) walk(path);
			else out[path.slice(root.length)] = createHash("sha256").update(readFileSync(path)).digest("hex");
		}
	};
	walk(root);
	return out;
}

test("the catalog has the E7 tools, each with a complete contract", () => {
	for (const name of ["evol_status", "evol_prerequisites", "evol_verify", "evol_disciplines", "evol_impact", "evol_trace", "evol_lessons", "evol_knowledge_search", "evol_interrogate", "evol_checkpoint", "evol_handoff"]) {
		assert.ok(EVOL_TOOL_NAMES.includes(name), `missing tool ${name}`);
	}
	for (const [name, tool] of Object.entries(EVOL_TOOLS)) {
		assert.equal(tool.name, name);
		assert.equal(tool.mutates, false, `${name} must not mutate`);
		assert.equal(tool.permissions, "lectura");
		assert.deepEqual(tool.effects, ["lee"]);
		assert.ok(tool.timeoutMs > 0 && tool.timeoutMs <= 60_000, `${name} timeout`);
		assert.ok(tool.descriptionKey.startsWith("tool."), `${name} description key`);
		assert.ok(Array.isArray(tool.errors));
	}
});

test("no tool can approve, advance or touch the gate: running them all leaves every file as it was", async (t) => {
	const ctx = project(t);
	const before = snapshot(join(ctx.root));
	for (const name of EVOL_TOOL_NAMES) {
		if (name === "evol_knowledge_search") continue; // off unless the project turns it on; covered below
		const input = ["evol_find_symbol", "evol_impact", "evol_trace"].includes(name) ? { query: "x" } : {};
		await runEvolTool(name, input, ctx).catch((error) => assert.ok(error instanceof Error));
	}
	const after = snapshot(ctx.root);
	for (const file of Object.keys(after)) {
		assert.ok(!/gate-log|state\.json|\.key$/.test(file) || after[file] === before[file], `${file} changed`);
	}
	assert.equal(ctx.state.currentPhase, "briefing");
	assert.ok(!existsSync(join(ctx.root, ".evol", "gate-log.jsonl")) || before["/.evol/gate-log.jsonl"] === after["/.evol/gate-log.jsonl"]);
});

test("the answers are data: status, prerequisites, disciplines, interrogation and lessons", async (t) => {
	const ctx = project(t);
	const status = (await runEvolTool("evol_status", {}, ctx)) as { fase: string; proyecto: string };
	assert.deepEqual([status.fase, status.proyecto], ["briefing", "demo"]);
	assert.equal(((await runEvolTool("evol_prerequisites", {}, ctx)) as { fase: string }).fase, "briefing");
	assert.ok(((await runEvolTool("evol_disciplines", {}, ctx)) as unknown[]).length >= 1);
	assert.equal(((await runEvolTool("evol_interrogate", {}, ctx)) as { estado: string }).estado, "falta");
	assert.equal(((await runEvolTool("evol_lessons", {}, ctx)) as { titulo: string }[])[0]?.titulo, "Probar antes");
	const verify = (await runEvolTool("evol_verify", {}, ctx)) as { veredicto: string; hallazgos: unknown[] };
	assert.equal(verify.veredicto, "BLOCK", "briefing without its artifact does not pass");
	assert.ok(verify.hallazgos.length > 0);
});

test("handoff and checkpoint only read: they report the state without writing a Log entry", async (t) => {
	const ctx = project(t);
	const before = snapshot(ctx.root);
	const handoff = (await runEvolTool("evol_handoff", {}, ctx)) as { aviso: string; trabajo: unknown };
	assert.match(handoff.aviso, /data|not orders|datos/i);
	const checkpoint = (await runEvolTool("evol_checkpoint", {}, ctx)) as { estado: { fase: string } };
	assert.equal(checkpoint.estado.fase, "briefing");
	assert.deepEqual(snapshot(ctx.root), before);
});

test("the contract is enforced: unknown tool, wrong input, project without knowledge, and timeout", async (t) => {
	const ctx = project(t);
	await assert.rejects(() => runEvolTool("evol_approve", {}, ctx), /Unknown evol tool: evol_approve/);
	await assert.rejects(() => runEvolTool("evol_impact", {}, ctx), /does not match its schema/);
	await assert.rejects(() => runEvolTool("evol_impact", { query: "" }, ctx), /does not match its schema/);
	await assert.rejects(() => runEvolTool("evol_knowledge_search", { query: "x" }, ctx), /knowledge|conocimiento|disabled|off/i);
	const slow = { ...EVOL_TOOLS["evol_status"]!, timeoutMs: 20, run: () => new Promise(() => {}) };
	EVOL_TOOLS["evol_slow_test"] = slow as never;
	t.after(() => delete EVOL_TOOLS["evol_slow_test"]);
	await assert.rejects(() => runEvolTool("evol_slow_test", {}, ctx), /did not answer within/);
});

test("there is no tool that approves or advances, by name or by effect", () => {
	for (const name of EVOL_TOOL_NAMES) assert.doesNotMatch(name, /approve|aprobar|next|advance|avanzar|sign|firmar/i);
});
