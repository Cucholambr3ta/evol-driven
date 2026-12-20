import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import test from "node:test";
import { setTranslator } from "../lib/evol/i18n.ts";
import { translatorFromEnv } from "../lib/i18n/index.ts";

setTranslator(translatorFromEnv({ env: {}, configured: "en" }));
import { approveWithController, ensureProjectKey, openCycleWithController, recoverGate, snapshotArtifacts, verifyGate } from "../lib/evol/controller.ts";
import type { ControllerContext } from "../lib/evol/controller.ts";
import { findValidApproval, readLog } from "../lib/evol/gate.ts";
import { sha256 } from "../lib/evol/hash.ts";

function project(t: test.TestContext): ControllerContext {
	const root = mkdtempSync(join(tmpdir(), "evol-gate-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const ctx = { stateDir: join(root, "controller"), projectId: "p1", workspace: join(root, "ws") };
	mkdirSync(join(ctx.workspace, "docs"), { recursive: true });
	writeFileSync(join(ctx.workspace, "docs", "briefing.md"), "v1");
	ensureProjectKey(ctx);
	return ctx;
}
const approve = (ctx: ControllerContext, phase: "briefing" | "spec" | "plan" = "briefing", extra = {}) =>
	approveWithController(ctx, { phase, approver: "persona", artifacts: snapshotArtifacts(ctx, ["docs/briefing.md"]).artifacts, ...extra });

test("a valid approval verifies and is chained; the chain survives several entries", (t) => {
	const ctx = project(t);
	approve(ctx);
	approve(ctx, "spec");
	assert.deepEqual(verifyGate(ctx), { ok: true, entries: 2, anchored: true });
});

test("T06: a truncated log blocks, and no further approval is accepted", (t) => {
	const ctx = project(t);
	approve(ctx);
	approve(ctx, "spec");
	const file = join(ctx.workspace, ".evol", "gate-log.jsonl");
	writeFileSync(file, `${readFileSync(file, "utf8").split("\n").filter(Boolean).slice(0, 1).join("\n")}\n`);
	const result = verifyGate(ctx);
	assert.equal(result.ok, false);
	assert.equal(result.ok ? "" : result.reason, "gate.reason.rollback_short");
	assert.throws(() => approve(ctx, "plan"), /BLOCKED: rollback/);
});

test("T07: restoring an older complete log blocks", (t) => {
	const ctx = project(t);
	approve(ctx);
	const file = join(ctx.workspace, ".evol", "gate-log.jsonl");
	const old = readFileSync(file, "utf8");
	approve(ctx, "spec");
	writeFileSync(file, old);
	assert.equal(verifyGate(ctx).ok, false);
});

test("an edited entry, a forged entry and an unreadable log all block", (t) => {
	const ctx = project(t);
	approve(ctx);
	const file = join(ctx.workspace, ".evol", "gate-log.jsonl");
	const original = readFileSync(file, "utf8");
	writeFileSync(file, original.replace("persona", "otra"));
	assert.equal(verifyGate(ctx).ok, false);
	writeFileSync(file, `${original}{"seq":1}\n`);
	assert.equal(verifyGate(ctx).ok, false);
	writeFileSync(file, "{no es json\n");
	assert.equal(verifyGate(ctx).ok, false);
});

test("T05: an artifact changed after the snapshot no longer matches what was signed", (t) => {
	const ctx = project(t);
	const snap = snapshotArtifacts(ctx, ["docs/briefing.md"]);
	writeFileSync(join(ctx.workspace, "docs", "briefing.md"), "ALTERADO");
	assert.notEqual(sha256(readFileSync(join(ctx.workspace, "docs", "briefing.md"))), snap.artifacts["docs/briefing.md"]);
	approveWithController(ctx, { phase: "briefing", artifacts: snap.artifacts });
	const log = readLog(ctx.workspace);
	assert.equal(findValidApproval(log, "briefing", { "docs/briefing.md": sha256("ALTERADO") }), null);
	assert.ok(findValidApproval(log, "briefing", snap.artifacts));
});

test("T08: six concurrent approvals produce six valid entries, no corruption", async (t) => {
	const ctx = project(t);
	const code = `import(${JSON.stringify(pathToFileURL(join(import.meta.dirname, "../lib/evol/controller.ts")).href)}).then(m=>m.approveWithController(${JSON.stringify(ctx)},{phase:"briefing",approver:"p",artifacts:{}}))`;
	const children = Array.from({ length: 6 }, () => new Promise<number | null>((resolve) => {
		spawn(process.execPath, ["--experimental-strip-types", "-e", code], { stdio: "ignore" }).on("exit", resolve);
	}));
	assert.deepEqual(await Promise.all(children), [0, 0, 0, 0, 0, 0]);
	assert.deepEqual(verifyGate(ctx), { ok: true, entries: 6, anchored: true });
});

test("T09: a crash after the intent or after the log recovers verifiably", (t) => {
	const a = project(t);
	approve(a);
	assert.throws(() => approve(a, "spec", { crashAfter: "intent" }), /simulated crash/);
	assert.deepEqual(recoverGate(a), { recovered: true, completed: false });
	assert.equal(approve(a, "spec").seq, 1);
	assert.equal(verifyGate(a).ok, true);

	const b = project(t);
	approve(b);
	assert.throws(() => approve(b, "spec", { crashAfter: "log" }), /simulated crash/);
	assert.equal(verifyGate(b).ok, true, "a log ahead of the anchor is not a rollback");
	assert.deepEqual(recoverGate(b), { recovered: true, completed: true });
	const file = join(b.workspace, ".evol", "gate-log.jsonl");
	writeFileSync(file, `${readFileSync(file, "utf8").split("\n").filter(Boolean).slice(0, 1).join("\n")}\n`);
	assert.equal(verifyGate(b).ok, false, "after recovery the recovered entry cannot be truncated");
});

test("a state.json edited to skip an approval is refused by the write itself", (t) => {
	const ctx = project(t);
	approve(ctx, "briefing", { currentPhase: "briefing" });
	assert.throws(() => approve(ctx, "plan", { currentPhase: "plan" }), /signed log says "spec"/);
	assert.equal(approve(ctx, "spec", { currentPhase: "spec" }).seq, 1);
});

test("a cycle opening is signed and limits earlier approvals", (t) => {
	const ctx = project(t);
	approve(ctx);
	openCycleWithController(ctx, { ciclo: 2, phase: "briefing" });
	const log = readLog(ctx.workspace);
	assert.equal(log[1]?.action, "ciclo-nuevo");
	assert.equal(findValidApproval(log, "briefing", log[0]?.artifacts ?? {}, 2), null);
	assert.equal(verifyGate(ctx).ok, true);
});

test("a missing key blocks verification instead of passing", (t) => {
	const ctx = project(t);
	approve(ctx);
	rmSync(join(ctx.stateDir, "keys", "p1.key"));
	const result = verifyGate({ ...ctx, stateDir: ctx.stateDir });
	assert.equal(result.ok, false);
});

test("an evol 0.5 project (log without anchor) is adopted: its chain verifies and the tip is anchored on first use", (t) => {
	const ctx = project(t);
	approve(ctx);
	rmSync(join(ctx.stateDir, "anchors", "p1.json"));
	assert.deepEqual(verifyGate(ctx), { ok: true, entries: 1, anchored: false });
	approve(ctx, "spec");
	assert.deepEqual(verifyGate(ctx), { ok: true, entries: 2, anchored: true });
});

test("T10: a gate log written by the real evol 0.5.0 code verifies, its key is adopted from the legacy location, and the next entry chains onto it", (t) => {
	const root = mkdtempSync(join(tmpdir(), "evol-compat-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const fixture = join(import.meta.dirname, "../docs/fusion/spikes/s8/fixture-v050");
	const ctx = { stateDir: join(root, "controller"), projectId: "legacy-1", workspace: join(root, "ws") };
	mkdirSync(join(ctx.workspace, ".evol"), { recursive: true });
	copyFileSync(join(fixture, "gate-log.jsonl"), join(ctx.workspace, ".evol", "gate-log.jsonl"));
	mkdirSync(join(root, "config", "keys"), { recursive: true });
	copyFileSync(join(fixture, "clave-de-prueba.hex"), join(root, "config", "keys", "legacy-1.key"));
	const previous = process.env["EVOL_CONFIG_DIR"];
	process.env["EVOL_CONFIG_DIR"] = join(root, "config");
	t.after(() => { if (previous === undefined) delete process.env["EVOL_CONFIG_DIR"]; else process.env["EVOL_CONFIG_DIR"] = previous; });
	assert.deepEqual(verifyGate(ctx), { ok: true, entries: 4, anchored: false });
	const entry = approveWithController(ctx, { phase: "spec", approver: "persona", artifacts: {}, ciclo: 2 });
	assert.equal(entry.seq, 4);
	assert.deepEqual(verifyGate(ctx), { ok: true, entries: 5, anchored: true });
});
