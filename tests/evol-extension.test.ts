import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import evolExtension from "../extensions/evol.ts";
import { createEvent } from "../lib/evol/memory/event.ts";
import { appendEvent } from "../lib/evol/memory/store.ts";
import { loadState } from "../lib/evol/state.ts";
import { EVOL_TOOL_NAMES } from "../lib/evol/agent-tools.ts";
import { initState } from "../lib/evol/state.ts";

type Tool = { name: string; description: string; parameters: unknown; execute: (id: string, params: unknown, signal: unknown, onUpdate: unknown, ctx: { cwd: string }) => Promise<{ content: { text: string }[] }> };

function fakePi(initialActive: string[] = ["read", "bash"]) {
	const tools = new Map<string, Tool>();
	const handlers = new Map<string, (event: unknown, ctx: { cwd: string }) => unknown>();
	let active = [...initialActive];
	const commands: string[] = [];
	const pi = {
		registerTool: (tool: Tool) => void tools.set(tool.name, tool),
		registerCommand: (name: string) => void commands.push(name),
		on: (event: string, handler: (event: unknown, ctx: { cwd: string }) => unknown) => void handlers.set(event, handler),
		getActiveTools: () => [...active],
		setActiveTools: (next: string[]) => void (active = [...next]),
	};
	return { pi, tools, handlers, commands, active: () => active };
}

function evolProject(t: test.TestContext): string {
	const root = mkdtempSync(join(tmpdir(), "evol-ext-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	writeFileSync(join(root, "evol.config.json"), JSON.stringify({ name: "demo", version: 1, locale: "en", modules: [{ name: "app", disciplinas: ["BDD"] }] }));
	initState(root);
	return root;
}

const env = { LC_ALL: "en_US.UTF-8" };

test("the extension registers every evol tool plus the three memory tools, with translated descriptions", () => {
	const f = fakePi();
	evolExtension(f.pi as never, env);
	for (const name of EVOL_TOOL_NAMES) assert.ok(f.tools.has(name), `missing ${name}`);
	for (const name of ["evol_memoria_estado", "evol_memoria_sincronizar", "evol_memoria_confirmar"]) assert.ok(f.tools.has(name), `missing ${name}`);
	for (const tool of f.tools.values()) assert.ok(!tool.description.startsWith("tool."), `${tool.name} description is an untranslated key`);
	assert.match(f.tools.get("evol_status")!.description, /pipeline status/i);
});

test("nothing registered can approve, advance or sign: no tool, no command", () => {
	const f = fakePi();
	evolExtension(f.pi as never, env);
	for (const name of [...f.tools.keys(), ...f.commands]) assert.doesNotMatch(name, /(^|_)(approve|aprobar|next|advance|avanzar|sign|firmar)(_|$)/i, name);
});

test("inside an evol project the tools answer; outside one they refuse in the project's terms", async (t) => {
	const root = evolProject(t);
	const f = fakePi();
	evolExtension(f.pi as never, env);
	const status = await f.tools.get("evol_status")!.execute("1", {}, undefined, undefined, { cwd: root });
	assert.match(status.content[0]!.text, /"fase":"briefing"/);
	const empty = mkdtempSync(join(tmpdir(), "evol-ext-empty-"));
	t.after(() => rmSync(empty, { recursive: true, force: true }));
	await assert.rejects(() => f.tools.get("evol_status")!.execute("2", {}, undefined, undefined, { cwd: empty }), /evol project|No evol/i);
	await assert.rejects(() => f.tools.get("evol_impact")!.execute("3", {}, undefined, undefined, { cwd: root }), /does not match its schema/);
});

test("the code-intelligence providers are wired: a project verifies with them without the caller passing anything", async (t) => {
	const root = evolProject(t);
	const f = fakePi();
	evolExtension(f.pi as never, env);
	const verify = await f.tools.get("evol_verify")!.execute("1", {}, undefined, undefined, { cwd: root });
	assert.match(verify.content[0]!.text, /"veredicto":"BLOCK"/);
});

test("session_start switches the evol tools on inside a project and off outside it, leaving the others alone", (t) => {
	const root = evolProject(t);
	const empty = mkdtempSync(join(tmpdir(), "evol-ext-empty-"));
	t.after(() => rmSync(empty, { recursive: true, force: true }));
	const outside = fakePi(["read", "evol_status", "evol_memoria_estado", "bash"]);
	evolExtension(outside.pi as never, env);
	outside.handlers.get("session_start")!({}, { cwd: empty });
	assert.deepEqual(outside.active(), ["read", "bash"]);
	const inside = fakePi(["read", "bash"]);
	evolExtension(inside.pi as never, env);
	inside.handlers.get("session_start")!({}, { cwd: root });
	assert.ok(inside.active().includes("evol_status") && inside.active().includes("evol_memoria_estado") && inside.active().includes("bash"));
	mkdirSync(join(root, "sub"), { recursive: true });
	inside.handlers.get("session_start")!({}, { cwd: join(root, "sub") });
	assert.ok(inside.active().includes("evol_status"), "a subfolder of the project is still the project");
});

test("T7 concurrency: every tool called at once, many times, leaves the gate files byte for byte as they were", async (t) => {
	const root = evolProject(t);
	const f = fakePi();
	evolExtension(f.pi as never, env);
	const files = ["state.json", "gate-log.jsonl"].map((n) => join(root, ".evol", n)).filter((p) => existsSync(p));
	const before = files.map((p) => readFileSync(p, "utf8"));
	const names = EVOL_TOOL_NAMES.filter((n) => !["evol_impact", "evol_trace", "evol_find_symbol"].includes(n));
	const calls = Array.from({ length: 4 }, () => names.map((n) => f.tools.get(n)!.execute("c", {}, undefined, undefined, { cwd: root }).then(() => "ok", () => "refused"))).flat();
	const results = await Promise.all(calls);
	assert.ok(results.includes("ok"));
	assert.deepEqual(files.map((p) => readFileSync(p, "utf8")), before);
});

test("T7 recovery: a damaged state.json is reported by the tools as a clear error, never as a crash or a pass; once repaired they answer again", async (t) => {
	const root = evolProject(t);
	const f = fakePi();
	evolExtension(f.pi as never, env);
	const state = join(root, ".evol", "state.json");
	const good = readFileSync(state, "utf8");
	writeFileSync(state, "{ not json");
	for (const name of ["evol_status", "evol_verify", "evol_handoff"]) {
		await assert.rejects(() => f.tools.get(name)!.execute("d", {}, undefined, undefined, { cwd: root }), (error: Error) => error.message.length > 0 && !/at .*\.ts:\d+/.test(error.message), name);
	}
	writeFileSync(state, good);
	const status = await f.tools.get("evol_status")!.execute("e", {}, undefined, undefined, { cwd: root });
	assert.match(status.content[0]!.text, /"fase":"briefing"/);
});

test("T7 memory outage: with an event waiting and Engram unreachable, syncing reports it and the event stays pending, never lost", async (t) => {
	const root = evolProject(t);
	const state = loadState(root);
	appendEvent(root, createEvent({ project: `evol-${state.projectId}`, kind: "decision", ref: "d1", payload: { text: "usar X" } }));
	const f = fakePi();
	evolExtension(f.pi as never, env);
	const down = { cwd: root, executeTool: async () => ({ isError: true, content: "could not reach the Engram HTTP server" }) };
	const out = await f.tools.get("evol_memoria_sincronizar")!.execute("m", {}, undefined, undefined, down as never);
	const sync = JSON.parse(out.content[0]!.text) as { sent: { failed: number; confirmed: number } };
	assert.equal(sync.sent.confirmed, 0);
	const after = JSON.parse((await f.tools.get("evol_memoria_estado")!.execute("m", {}, undefined, undefined, { cwd: root })).content[0]!.text) as { byState?: Record<string, number>; total?: number };
	assert.ok((after.total ?? 1) >= 1, "the event is still in the journal/mirror");
	assert.equal(after.byState?.["confirmado"] ?? 0, 0, "nothing was marked confirmed");
});

test("R14: with codemode in the loadout every evol declaration is hidden (still callable); without it they stay declared", (t) => {
	const root = evolProject(t);
	const f = fakePi();
	evolExtension(f.pi as never, env);
	const names = [...f.tools.keys()];
	const loadout = (declared: string[]) => ({ declared: declared.map((name) => ({ name })) });
	for (const name of names) {
		const prepare = (f.tools.get(name) as unknown as { prepareLoadout: (l: unknown) => { hiddenDeclarations?: string[] } | undefined }).prepareLoadout;
		assert.deepEqual(prepare(loadout(["codemode", name]))?.hiddenDeclarations, [name], `${name} hidden behind codemode`);
		assert.equal(prepare(loadout([name])), undefined, `${name} stays declared without codemode`);
	}
	const prompts: { appendSystemPrompt: string }[] = [];
	const beforeStart = f.handlers.get("before_agent_start")!;
	const hidden = { appendSystemPrompt: "", selectedTools: ["codemode", "evol_status"] };
	beforeStart({ systemPromptOptions: hidden }, { cwd: root });
	assert.match(hidden.appendSystemPrompt, /codemode as `tools\.evol_status/);
	beforeStart({ systemPromptOptions: hidden }, { cwd: root });
	assert.equal(hidden.appendSystemPrompt.split("tools.evol_status").length, 2, "the line is added once");
	const direct = { appendSystemPrompt: "", selectedTools: ["evol_status"] };
	beforeStart({ systemPromptOptions: direct }, { cwd: root });
	assert.equal(direct.appendSystemPrompt, "", "no route line when the tools are declared directly");
	const outside = { appendSystemPrompt: "", selectedTools: ["codemode", "evol_status"] };
	beforeStart({ systemPromptOptions: outside }, { cwd: tmpdir() });
	assert.equal(outside.appendSystemPrompt, "", "nothing outside an evol project");
	void prompts;
});
