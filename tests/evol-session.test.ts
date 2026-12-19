import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import evolExtension from "../extensions/evol.ts";
import { evolToolCallVerdict, PROTECTED_FILES } from "../lib/evol/guard.ts";
import { setTranslator } from "../lib/evol/i18n.ts";
import { runSessionCommand, SESSION_COMMANDS, sessionSummary } from "../lib/evol/session-commands.ts";
import { initState } from "../lib/evol/state.ts";
import { createWork, setActive } from "../lib/evol/work-doc.ts";
import { translatorFromEnv } from "../lib/i18n/index.ts";
import { oddPhaseRegistry } from "../lib/odd-phase.ts";

const env = { LC_ALL: "en_US.UTF-8" };
setTranslator(translatorFromEnv({ env, configured: "en" }));

function project(t: test.TestContext): string {
	const root = mkdtempSync(join(tmpdir(), "evol-session-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	writeFileSync(join(root, "evol.config.json"), JSON.stringify({ name: "demo", version: 1, locale: "en", modules: [{ name: "app", disciplinas: ["BDD"] }] }));
	initState(root);
	return root;
}
const scope = (cwd: string) => ({ cwd, env });

test("guard: a shell command that approves or advances is refused, in every spelling the project uses", () => {
	const root = "/p";
	for (const command of [
		"evol-driven approve briefing",
		"evol approve",
		"evol-dev next",
		"evol-driven evol next",
		"node bin/gentle-shell.mjs approve spec",
		"cd /p && evol-driven approve briefing",
		"echo ok; evol-driven next",
	]) assert.match(evolToolCallVerdict("bash", { command }, root) ?? "", /person|persona/i, command);
	for (const command of ["evol-driven status", "evol-driven evol status", "pnpm test", "echo evol-driven", "git log --grep=next", "grep approve README.md"]) {
		assert.equal(evolToolCallVerdict("bash", { command }, root), undefined, command);
	}
});

test("guard: the files of the gate and the configuration cannot be written by tools or by redirection", () => {
	const root = "/p";
	for (const file of PROTECTED_FILES) {
		assert.ok(evolToolCallVerdict("write", { path: file }, root), `write ${file}`);
		assert.ok(evolToolCallVerdict("edit", { file_path: join(root, file) }, root), `edit absolute ${file}`);
		assert.ok(evolToolCallVerdict("bash", { command: `echo x > ${file}` }, root), `redirect ${file}`);
		assert.equal(evolToolCallVerdict("bash", { command: `cat ${file}` }, root), undefined, `reading ${file} is fine`);
	}
	assert.ok(evolToolCallVerdict("bash", { command: "sed -i s/a/b/ evol.config.json" }, root));
	assert.ok(evolToolCallVerdict("write", { path: "../.evol/state.json" }, root, "/p/src"), "a relative path is resolved against the working directory");
	for (const ok of ["src/a.ts", ".evol/trabajo/x.md", "docs/evol.config.json.md"]) assert.equal(evolToolCallVerdict("write", { path: ok }, root), undefined, ok);
	assert.equal(evolToolCallVerdict("read", { path: ".evol/state.json" }, root), undefined, "reading is not writing");
});

test("commands: help, status, phase, memory and the errors of a project without work or without a symbol", async (t) => {
	const root = project(t);
	const help = (await runSessionCommand("evol", "", scope(root))).join("\n");
	for (const name of SESSION_COMMANDS.filter((n) => n !== "evol")) assert.ok(help.includes(`/${name}`), name);
	assert.match(help, /evol-driven approve/);
	assert.match((await runSessionCommand("evol-status", "", scope(root))).join("\n"), /briefing/);
	assert.match((await runSessionCommand("evol-fase", "", scope(root))).join("\n"), /Nothing is missing/);
	assert.match((await runSessionCommand("evol-memoria", "", scope(root))).join("\n"), /memory/i);
	await assert.rejects(() => runSessionCommand("evol-impacto", "  ", scope(root)), /Usage: \/evol-impacto/);
	await assert.rejects(() => runSessionCommand("evol-checkpoint", "", scope(root)), /no active work/i);
	const empty = mkdtempSync(join(tmpdir(), "evol-session-empty-"));
	t.after(() => rmSync(empty, { recursive: true, force: true }));
	assert.match((await runSessionCommand("evol-status", "", scope(empty))).join("\n"), /No evol project/, "the CLI says it in the output");
	await assert.rejects(() => runSessionCommand("evol-fase", "", scope(empty)), /No evol project/);
});

test("commands: checkpoint and handoff add a Log entry to the active work and never touch the gate", async (t) => {
	const root = project(t);
	createWork(root, { id: "trabajo-uno", escala: "feature", fase: "briefing", objetivo: "probar" });
	setActive(root, "trabajo-uno");
	const gate = join(root, ".evol", "state.json");
	const before = readFileSync(gate, "utf8");
	const out = await runSessionCommand("evol-checkpoint", "sigo con la prueba", scope(root));
	assert.match(out.join("\n"), /trabajo-uno/);
	await runSessionCommand("evol-handoff", "traspaso", scope(root));
	const doc = readFileSync(join(root, ".evol", "trabajo", "trabajo-uno.md"), "utf8");
	assert.match(doc, /checkpoint/);
	assert.match(doc, /handoff/);
	assert.match(doc, /sigo con la prueba/);
	assert.equal(readFileSync(gate, "utf8"), before, "state.json is untouched");
});

test("session summary informs and is empty outside a project", (t) => {
	const root = project(t);
	createWork(root, { id: "trabajo-dos", escala: "encargo", fase: null, objetivo: "x" });
	setActive(root, "trabajo-dos");
	const lines = sessionSummary(root);
	assert.ok(lines.length >= 2);
	assert.match(lines.join("\n"), /trabajo-dos/);
	assert.deepEqual(sessionSummary(tmpdir()), []);
});

test("extension: registers the session commands and the guard, which blocks with a reason", async (t) => {
	const root = project(t);
	const commands = new Map<string, { handler: (args: string, ctx: unknown) => Promise<void> }>();
	const handlers = new Map<string, (event: unknown, ctx: unknown) => unknown>();
	const pi = {
		registerTool() {},
		registerCommand: (name: string, def: { handler: (args: string, ctx: unknown) => Promise<void> }) => void commands.set(name, def),
		on: (event: string, handler: (event: unknown, ctx: unknown) => unknown) => void handlers.set(event, handler),
		getActiveTools: () => [],
		setActiveTools() {},
	};
	evolExtension(pi as never, env);
	assert.deepEqual([...commands.keys()].sort(), [...SESSION_COMMANDS].sort());
	for (const name of commands.keys()) assert.doesNotMatch(name, /approve|aprobar|next|advance|avanzar|firmar|sign/i);
	const notes: string[] = [];
	const ctx = { cwd: root, hasUI: true, ui: { notify: (text: string) => void notes.push(text) } };
	await commands.get("evol-status")!.handler("", ctx);
	assert.match(notes[0]!, /briefing/);
	await commands.get("evol-impacto")!.handler("", ctx);
	assert.match(notes[1]!, /Usage/);
	const blocked = handlers.get("tool_call")!({ toolName: "bash", input: { command: "evol-driven approve briefing" } }, ctx) as { block: boolean; reason: string };
	assert.equal(blocked.block, true);
	assert.match(blocked.reason, /person/i);
	assert.equal(handlers.get("tool_call")!({ toolName: "bash", input: { command: "pnpm test" } }, ctx), undefined);
	handlers.get("session_start")!({}, ctx);
	assert.match(notes.at(-1)!, /briefing/);
	assert.equal(handlers.get("tool_call")!({ toolName: "bash", input: { command: "evol-driven approve" } }, { ...ctx, cwd: tmpdir() }), undefined, "outside a project the guard has nothing to say");
});

test("phase label: a project's pipeline phase is reported to the ODD registry at session and turn start (D55)", (t) => {
	const root = project(t);
	const handlers = new Map<string, (event: unknown, ctx: unknown) => unknown>();
	const pi = { registerTool() {}, registerCommand() {}, on: (e: string, h: (event: unknown, ctx: unknown) => unknown) => void handlers.set(e, h), getActiveTools: () => [], setActiveTools() {} };
	evolExtension(pi as never, env);
	const ctx = { cwd: root, hasUI: false, sessionManager: { getSessionId: () => "sess-e7" } };
	oddPhaseRegistry.clear("sess-e7");
	handlers.get("session_start")!({}, ctx);
	assert.equal(oddPhaseRegistry.get("sess-e7"), "authorizing", "briefing -> authorizing");
	oddPhaseRegistry.clear("sess-e7");
	handlers.get("agent_start")!({}, ctx);
	assert.equal(oddPhaseRegistry.get("sess-e7"), "authorizing");
	oddPhaseRegistry.clear("sess-e7");
	handlers.get("agent_start")!({}, { ...ctx, cwd: tmpdir() });
	assert.equal(oddPhaseRegistry.get("sess-e7"), undefined, "outside a project nothing is reported");
	writeFileSync(join(root, ".evol", "state.json"), "{ broken");
	assert.doesNotThrow(() => handlers.get("agent_start")!({}, ctx), "a damaged state does not break the session");
	oddPhaseRegistry.clear("sess-e7");
});
