import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { runEvolCommand } from "../lib/evol/cli.ts";
import type { CliIo } from "../lib/evol/cli.ts";
import { journalRecorder } from "../lib/evol/events.ts";
import { setTranslator } from "../lib/evol/i18n.ts";
import { createEvent, redactPayload, redactText, toObservation } from "../lib/evol/memory/event.ts";
import { checkEngramProject, ensureEngramProject } from "../lib/evol/memory/project.ts";
import { appendEvent, readMirror, writeMirror } from "../lib/evol/memory/store.ts";
import { confirmEvent, MAX_ATTEMPTS, memoryStatus, readLegacyOdd, reconcile, syncPending } from "../lib/evol/memory/sync.ts";
import type { MemoryPort, Observation, SaveResult } from "../lib/evol/memory/sync.ts";
import { createMemoryTools, parseObservations, toolPort } from "../lib/evol/memory/tools.ts";
import { initState } from "../lib/evol/state.ts";
import { translatorFromEnv } from "../lib/i18n/index.ts";

setTranslator(translatorFromEnv({ env: {}, configured: "en" }));

function project(t: test.TestContext) {
	const root = mkdtempSync(join(tmpdir(), "evol-mem-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	writeFileSync(join(root, "evol.config.json"), JSON.stringify({ name: "demo", version: 1, modules: [{ name: "app", disciplinas: ["BDD"] }] }));
	initState(root);
	return root;
}

/** A fake Engram: stores observations per project, can be taken down, can lose the acknowledgement of a save. */
function fakeEngram() {
	const store: { id: string; project: string; topic: string; content: string }[] = [];
	const engram = {
		store, down: false, loseAck: false, rejectNext: false, saves: 0, nextId: 1,
		port: {
			async save(o): Promise<SaveResult> {
				engram.saves++;
				if (engram.down) return { ok: false, error: "could not reach the Engram HTTP server", retryable: true };
				if (engram.rejectNext) { engram.rejectNext = false; return { ok: false, error: "invalid observation", retryable: false }; }
				store.push({ id: String(engram.nextId++), project: o.project, topic: o.topicKey, content: o.content });
				return engram.loseAck ? { ok: true } : { ok: true, remoteId: store.at(-1)!.id };
			},
			async search(topic, project): Promise<Observation[] | null> {
				if (engram.down) return null;
				return store.filter((s) => (s.topic === topic || s.content.includes(topic)) && s.project === project).map((s) => ({ id: s.id, content: s.content }));
			},
		} as MemoryPort,
	};
	return engram;
}

const enqueue = (root: string, n = 1, kind: "aprobacion" | "pipeline" = "aprobacion") => {
	const events = [];
	for (let i = 0; i < n; i++) {
		const e = createEvent({ project: "evol-p1", kind, ref: `fase-${i}`, payload: { n: i } });
		appendEvent(root, e);
		events.push(e);
	}
	return events;
};

test("normal sync: queued events reach Engram under their topic and are confirmed with a remote id", async (t) => {
	const root = project(t);
	const [event] = enqueue(root);
	const engram = fakeEngram();
	const report = await syncPending(root, engram.port);
	assert.equal(report.confirmed, 1);
	assert.match(engram.store[0].topic, /^evol\/aprobacion\/[0-9a-f-]{36}$/);
	assert.match(engram.store[0].content, new RegExp(`evol-event: ${event.id}`));
	assert.equal(readMirror(root)[event.id].state, "confirmado");
	assert.equal((await syncPending(root, engram.port)).confirmed, 0, "a confirmed event is never sent again");
	assert.equal(engram.saves, 1);
});

test("Engram down: nothing is lost, the failure is recoverable, the rest stays pending, and a retry succeeds", async (t) => {
	const root = project(t);
	enqueue(root, 3);
	const engram = fakeEngram();
	engram.down = true;
	const first = await syncPending(root, engram.port);
	assert.deepEqual([first.failed, first.unreachable, engram.saves], [1, true, 1], "it stops at the first failure instead of hammering a dead server");
	assert.deepEqual(memoryStatus(root).byState, { pendiente: 2, "enviado-no-verificado": 0, confirmado: 0, "error-recuperable": 1, "error-bloqueante": 0 });
	engram.down = false;
	const second = await syncPending(root, engram.port);
	assert.equal(second.confirmed, 3);
	assert.equal(engram.store.length, 3, "no silent loss, no duplicate");
});

test("a lost acknowledgement stays 'sent, unverified' and reconciliation finds it without sending a duplicate", async (t) => {
	const root = project(t);
	const [event] = enqueue(root);
	const engram = fakeEngram();
	engram.loseAck = true;
	const report = await syncPending(root, engram.port);
	assert.equal(report.sentUnverified, 1);
	assert.equal(readMirror(root)[event.id].state, "enviado-no-verificado");
	engram.loseAck = false;
	const again = await syncPending(root, engram.port);
	assert.equal(again.confirmed, 1);
	assert.equal(engram.saves, 1, "it looked first and did not save a second copy");
	assert.equal(readMirror(root)[event.id].remote, "1");
});

test("a crash between saving and recording the ack, with the state file lost, is not duplicated", async (t) => {
	const root = project(t);
	const [event] = enqueue(root);
	const engram = fakeEngram();
	await engram.port.save(toObservation(event)); // Engram has it; the local mirror knows nothing
	rmSync(join(root, ".evol", "memoria-estado.json"));
	const report = await syncPending(root, engram.port);
	assert.equal(report.confirmed, 1);
	assert.equal(engram.store.length, 1);
});

test("duplicates already in Engram are reported by reconciliation, and one remote is kept as the reference", async (t) => {
	const root = project(t);
	const [event] = enqueue(root);
	const engram = fakeEngram();
	await engram.port.save(toObservation(event));
	await engram.port.save(toObservation(event));
	writeMirror(root, { [event.id]: { state: "enviado-no-verificado", attempts: 1, updated: "x" } });
	const report = await reconcile(root, engram.port);
	assert.deepEqual([report.confirmed, report.duplicates], [1, 1]);
	assert.equal(readMirror(root)[event.id].duplicates, 1);
});

test("reconciliation without Engram changes nothing and invents nothing", async (t) => {
	const root = project(t);
	const [event] = enqueue(root);
	writeMirror(root, { [event.id]: { state: "enviado-no-verificado", attempts: 1, updated: "x" } });
	const engram = fakeEngram();
	engram.down = true;
	const report = await reconcile(root, engram.port);
	assert.equal(report.unreachable, true);
	assert.equal(readMirror(root)[event.id].state, "enviado-no-verificado");
});

test("a rejection that retrying cannot fix is blocking; exhausted retries become blocking too", async (t) => {
	const root = project(t);
	const [a, b] = enqueue(root, 2);
	const engram = fakeEngram();
	engram.rejectNext = true;
	assert.equal((await syncPending(root, engram.port)).blocked, 1);
	assert.equal(readMirror(root)[a.id].state, "error-bloqueante");
	engram.rejectNext = false;
	writeMirror(root, { ...readMirror(root), [b.id]: { state: "error-recuperable", attempts: MAX_ATTEMPTS, error: "down", updated: "x" } });
	assert.equal((await syncPending(root, engram.port)).blocked, 1);
	assert.equal(readMirror(root)[b.id].state, "error-bloqueante");
});

test("evol_memoria_confirmar trusts Engram, never the model's claim", async (t) => {
	const root = project(t);
	const [event] = enqueue(root);
	const engram = fakeEngram();
	assert.deepEqual(await confirmEvent(root, engram.port, event.id), { confirmed: false, reason: "not-found" }, "the model says it saved it; Engram does not have it");
	assert.equal(readMirror(root)[event.id].state, "pendiente");
	assert.deepEqual(await confirmEvent(root, engram.port, "no-such-id"), { confirmed: false, reason: "unknown-event" });
	await engram.port.save(toObservation(event));
	assert.deepEqual(await confirmEvent(root, engram.port, event.id), { confirmed: true });
	engram.down = true;
	const [other] = enqueue(root);
	assert.deepEqual(await confirmEvent(root, engram.port, other.id), { confirmed: false, reason: "unreachable" });
});

test("projects are isolated: another project's observations never confirm this project's events", async (t) => {
	const root = project(t);
	const [event] = enqueue(root);
	const engram = fakeEngram();
	engram.store.push({ id: "99", project: "evol-otro", topic: "evol/aprobacion", content: `evol-event: ${event.id}` });
	assert.deepEqual(await confirmEvent(root, engram.port, event.id), { confirmed: false, reason: "not-found" });
});

test("restricted data never reaches memory: keys dropped, secrets redacted, in payload and observation", () => {
	const payload = redactPayload({ ok: "visible", apiKey: "x", nested: { password: "p", note: "token=abc12345 y ghp_" + "a".repeat(30) + " sk-" + "b".repeat(30), hmacKey: "k" }, list: ["Bearer " + "c".repeat(30)] }) as Record<string, any>;
	assert.deepEqual(Object.keys(payload).sort(), ["list", "nested", "ok"]);
	assert.deepEqual(Object.keys(payload.nested), ["note"]);
	const text = JSON.stringify(payload);
	for (const secret of ["abc12345", "ghp_", "sk-bbbb", "cccccccc"]) assert.ok(!text.includes(secret), secret);
	assert.match(redactText("-----BEGIN RSA PRIVATE KEY-----\nMIIE\n-----END RSA PRIVATE KEY-----"), /\[REDACTED:private-key\]/);
	const event = createEvent({ project: "p", kind: "decision", ref: "r", payload: { note: "password=hunter22" } });
	assert.doesNotMatch(toObservation(event).content, /hunter22/);
});

test("the recorder queues approvals and phase changes for memory, and a queue failure never breaks the act", (t) => {
	const root = project(t);
	const record = journalRecorder(root);
	record("approved", { phase: "briefing", approver: "persona", seq: 0 });
	record("something-local", { x: 1 });
	assert.deepEqual(memoryStatus(root), { total: 1, byState: { pendiente: 1, "enviado-no-verificado": 0, confirmado: 0, "error-recuperable": 0, "error-bloqueante": 0 }, unreadable: 0 });
	writeFileSync(join(root, ".evol", "memoria-eventos.jsonl"), "no es json\n{\"v\":99,\"id\":\"z\",\"kind\":\"x\"}\n");
	assert.equal(memoryStatus(root).unreadable, 2, "unreadable and newer-schema lines are counted, not guessed");
	rmSync(join(root, ".evol", "state.json"));
	assert.doesNotThrow(() => record("approved", { phase: "spec" }));
	assert.match(readFileSync(join(root, ".evol", "journal.jsonl"), "utf8"), /memory-queue-error/);
});

test("legacy ODD memory (odd/<feature>/tasks) is readable through the same port", async () => {
	const engram = fakeEngram();
	engram.store.push({ id: "5", project: "p", topic: "odd/mi-feature/tasks", content: "tarea vieja" });
	assert.deepEqual(await readLegacyOdd(engram.port, "p", "mi-feature"), [{ id: "5", content: "tarea vieja" }]);
	assert.deepEqual(await readLegacyOdd(engram.port, "p", "otra"), []);
});

test("the Engram project name comes from the project id, is written once and checked by doctor", (t) => {
	const root = project(t);
	const id = JSON.parse(readFileSync(join(root, ".evol", "state.json"), "utf8")).projectId;
	assert.equal(checkEngramProject(root, id).problem, "memory.project.missing");
	assert.deepEqual(ensureEngramProject(root, id), { created: true, project: `evol-${id}` });
	assert.equal(checkEngramProject(root, id).ok, true);
	writeFileSync(join(root, ".engram", "config.json"), JSON.stringify({ project_name: "evol-ajeno" }));
	assert.deepEqual(ensureEngramProject(root, id), { created: false, project: "evol-ajeno" }, "a person's own file is never overwritten");
	assert.equal(checkEngramProject(root, id).problem, "memory.project.mismatch");
});

test("the tool adapter acknowledges only what the runtime acknowledges, and its tools expose no approval", async (t) => {
	const root = project(t);
	const [event] = enqueue(root);
	const calls: string[] = [];
	const ctx = {
		async executeTool(name: string, args: Record<string, unknown>) {
			calls.push(name);
			if (name === "mem_save") return args["title"] ? { isError: false, content: [{ type: "text", text: '{"id":7,"status":"saved"}' }] } : { isError: true };
			return { isError: false, content: [{ type: "text", text: JSON.stringify([{ id: 7, content: `evol-event: ${event.id}` }]) }] };
		},
	};
	const tools = createMemoryTools(root);
	assert.deepEqual(tools.map((x) => x.name), ["evol_memoria_estado", "evol_memoria_sincronizar", "evol_memoria_confirmar"]);
	assert.ok(!tools.some((x) => /aprob|approve|next|avanz/i.test(x.name)), "no tool approves or advances");
	const sync = tools.find((x) => x.name === "evol_memoria_sincronizar")!;
	const out = await sync.execute("c1", {}, undefined, undefined, ctx);
	assert.equal((out.details as any).sent.confirmed, 1);
	assert.ok(calls.includes("mem_save"));
	const confirm = tools.find((x) => x.name === "evol_memoria_confirmar")!;
	assert.deepEqual((await confirm.execute("c2", { id: event.id }, undefined, undefined, ctx)).details, { confirmed: true });
	assert.ok(calls.includes("mem_search"));
	assert.equal(readMirror(root)[event.id].remote, "7");
	const failing = toolPort({ async executeTool() { return { isError: true, content: "could not reach the Engram HTTP server" }; } });
	assert.equal((await failing.save({ title: "t", content: "c", type: "d", topicKey: "evol/x", project: "p" })).retryable, true);
	assert.equal(await failing.search("evol/x", "p"), null);
	assert.deepEqual(parseObservations({ content: [{ type: "text", text: "#12 algo\nevol-event: abc" }] }).map((o) => o.id), ["12"]);
});

test("the CLI shows the mirror state read-only and says searching happens in the session", async (t) => {
	const root = project(t);
	enqueue(root, 2);
	const out: string[] = [];
	const io: CliIo = { interactive: false, cwd: root, env: {}, user: "x", ask: async () => "", out: (l) => out.push(l), err: () => {} };
	assert.equal(await runEvolCommand(["memoria"], io), 0);
	assert.match(out.join("\n"), /2 events; 2 pending/);
	assert.match(out.join("\n"), /inside the agent session/);
});

test("parseObservations counts an observation once even if the result repeats it (content text and details)", () => {
	const item = { id: 7, content: "evol-event: abc", title: "t" };
	const result = { content: [{ type: "text", text: JSON.stringify([item]) }], details: { data: [item] } };
	assert.equal(parseObservations(result).length, 1);
});
