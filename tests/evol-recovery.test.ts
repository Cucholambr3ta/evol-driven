import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { runEvolCommand } from "../lib/evol/cli.ts";
import type { CliIo } from "../lib/evol/cli.ts";
import { approveWithController, ensureProjectKey, snapshotArtifacts, verifyGate } from "../lib/evol/controller.ts";
import { setTranslator } from "../lib/evol/i18n.ts";
import { journalAppend, journalRead, journalScan } from "../lib/evol/journal.ts";
import { defaultProbes, runDoctor } from "../lib/evol/doctor.ts";
import { loadState, initState, statePath } from "../lib/evol/state.ts";
import { translatorFromEnv } from "../lib/i18n/index.ts";

setTranslator(translatorFromEnv({ env: {}, configured: "en" }));

/**
 * E10/T5 (R22): what can be lost or damaged, what brings it back, and what refuses to be restored silently (plan §21).
 */
const PHRASE = "una frase larga y segura";

function project(t: test.TestContext) {
	const base = mkdtempSync(join(tmpdir(), "evol-recovery-"));
	t.after(() => rmSync(base, { recursive: true, force: true }));
	const root = join(base, "project");
	const controller = join(base, "controller");
	mkdirSync(join(root, "docs"), { recursive: true });
	writeFileSync(join(root, "evol.config.json"), JSON.stringify({ name: "demo", version: 1, locale: "en", modules: [{ name: "app", disciplinas: ["BDD"] }] }));
	writeFileSync(join(root, "docs", "briefing.md"), "v1");
	const state = initState(root);
	const ctx = { stateDir: controller, projectId: state.projectId, workspace: root };
	ensureProjectKey(ctx);
	return { base, root, controller, ctx, keyFile: join(controller, "keys", `${state.projectId}.key`) };
}

function io(root: string, controller: string, answers: string[], interactive = true) {
	const out: string[] = [];
	const err: string[] = [];
	const value: CliIo = {
		interactive, cwd: root, user: "persona", env: { EVOL_DRIVEN_CONTROLLER_DIR: controller, EVOL_CONFIG_DIR: join(root, "..", "no-legacy") },
		ask: async () => answers.shift() ?? "",
		out: (line) => out.push(line), err: (line) => err.push(line),
	};
	return { value, out, err };
}

const approve = (p: ReturnType<typeof project>, phase: "briefing" | "spec" = "briefing") =>
	approveWithController(p.ctx, { phase, approver: "persona", artifacts: snapshotArtifacts(p.ctx, ["docs/briefing.md"]).artifacts });

test("a lost key is restored from the encrypted copy and the signed gate verifies again", async (t) => {
	const p = project(t);
	approve(p);
	approve(p, "spec");
	const copy = join(p.base, "copy.json");
	assert.equal(await runEvolCommand(["backup-key", copy], io(p.root, p.controller, [PHRASE, PHRASE]).value), 0);
	const original = readFileSync(p.keyFile, "utf8");

	rmSync(p.keyFile);
	rmSync(join(p.controller, "anchors"), { recursive: true, force: true });
	const lost = verifyGate(p.ctx, { readOnly: true });
	assert.equal(lost.ok, false, "without the key nothing can be approved or trusted");

	const run = io(p.root, p.controller, [PHRASE]);
	assert.equal(await runEvolCommand(["restore-key", copy], run.value), 0, run.err.join("\n"));
	assert.equal(readFileSync(p.keyFile, "utf8"), original, "the very same key came back");
	if (process.platform !== "win32") assert.equal(statSync(p.keyFile).mode & 0o777, 0o600);
	assert.match(run.out.join("\n"), /2 entries verified/);
	assert.equal(verifyGate(p.ctx, { readOnly: true }).ok, true);
});

test("restore-key needs a person at a terminal, the right passphrase, the right project, and never overwrites a key", async (t) => {
	const p = project(t);
	approve(p);
	const copy = join(p.base, "copy.json");
	await runEvolCommand(["backup-key", copy], io(p.root, p.controller, [PHRASE, PHRASE]).value);
	const original = readFileSync(p.keyFile, "utf8");

	// a key exists: refused, untouched
	const present = io(p.root, p.controller, [PHRASE]);
	assert.equal(await runEvolCommand(["restore-key", copy], present.value), 1);
	assert.match(present.err.join("\n"), /not overwritten/);
	assert.equal(readFileSync(p.keyFile, "utf8"), original);

	rmSync(p.keyFile);
	assert.equal(await runEvolCommand(["restore-key", copy], io(p.root, p.controller, [PHRASE], false).value), 3, "no terminal, no restore");
	const wrong = io(p.root, p.controller, ["otra frase distinta"]);
	assert.equal(await runEvolCommand(["restore-key", copy], wrong.value), 1);
	assert.match(wrong.err.join("\n"), /wrong passphrase or altered file/);
	assert.throws(() => statSync(p.keyFile), "a failed restore leaves no key behind");

	const stranger = JSON.parse(readFileSync(copy, "utf8"));
	const other = join(p.base, "other.json");
	writeFileSync(other, JSON.stringify({ ...stranger, projectId: "another-project" }));
	const mismatch = io(p.root, p.controller, [PHRASE]);
	assert.equal(await runEvolCommand(["restore-key", other], mismatch.value), 1);
	assert.match(mismatch.err.join("\n"), /another project/);
	writeFileSync(join(p.base, "junk.json"), "{ not a copy");
	assert.equal(await runEvolCommand(["restore-key", join(p.base, "junk.json")], io(p.root, p.controller, [PHRASE]).value), 1);
	assert.throws(() => statSync(p.keyFile));
});

test("backup-key never invents a key: with the key lost it fails and says how to restore", async (t) => {
	const p = project(t);
	rmSync(p.keyFile);
	const run = io(p.root, p.controller, [PHRASE, PHRASE]);
	assert.equal(await runEvolCommand(["backup-key", join(p.base, "copy.json")], run.value), 1);
	assert.match(run.err.join("\n"), /restore-key/);
	assert.throws(() => statSync(p.keyFile), "no replacement key was minted");
});

test("a state.json that disagrees with the signed log blocks and is never repaired silently; putting back the real one clears it", (t) => {
	const p = project(t);
	approve(p);
	const good = readFileSync(statePath(p.root), "utf8");
	const tampered = JSON.parse(good);
	tampered.currentPhase = "qa";
	writeFileSync(statePath(p.root), JSON.stringify(tampered, null, 2));
	const before = readFileSync(statePath(p.root), "utf8");
	assert.equal(loadState(p.root).currentPhase, "qa");
	assert.equal(readFileSync(statePath(p.root), "utf8"), before, "reading it did not touch it");
	writeFileSync(statePath(p.root), good);
	assert.equal(loadState(p.root).projectId, p.ctx.projectId);
	writeFileSync(statePath(p.root), "{ torn");
	assert.throws(() => loadState(p.root), /state|invalid/i);
	assert.equal(readFileSync(statePath(p.root), "utf8"), "{ torn", "a damaged state is reported, not overwritten");
});

test("journal: a half-written last line never hides the valid events, the next event starts on its own line, and doctor reports the damage", async (t) => {
	const p = project(t);
	journalAppend(p.root, "approved", { phase: "briefing" });
	journalAppend(p.root, "checkpoint", { fase: "briefing" });
	appendFileSync(join(p.root, ".evol", "journal.jsonl"), '{"ts":"2026-12-19T00:00:00.000Z","type":"appr');
	assert.deepEqual(journalScan(p.root), { events: journalRead(p.root), damaged: 1 });
	assert.deepEqual(journalRead(p.root).map((e) => e.type), ["approved", "checkpoint"]);

	journalAppend(p.root, "phase-completed", { phase: "briefing" });
	assert.deepEqual(journalRead(p.root).map((e) => e.type), ["approved", "checkpoint", "phase-completed"], "the new event did not fuse with the broken line");
	assert.equal(journalScan(p.root).damaged, 1, "the damaged line stays as evidence; nothing was rewritten");

	const report = await runDoctor({ ...defaultProbes(p.root, { EVOL_DRIVEN_CONTROLLER_DIR: p.controller, HOME: p.base, LANG: "en_US.UTF-8" }), home: p.base, nodeVersion: "24.20.0", platform: "linux", protectedSupport: () => ({ ok: true }), engram: async () => ({ reachable: true, contract: true }), tools: () => [], piVersion: () => "1.8.0", git: () => ({ available: true, insideRepo: true, dirty: false }), reviewBinary: () => false });
	const found = report.checks.find((c) => c.id === "diario");
	assert.equal(found?.estado, "aviso");
	assert.equal(found?.params?.count, 1);
});

test("an older gate log put back as if it were current is refused (plan §21: never restore an old gate silently)", (t) => {
	const p = project(t);
	approve(p);
	const log = join(p.root, ".evol", "gate-log.jsonl");
	const old = readFileSync(log, "utf8");
	approve(p, "spec");
	writeFileSync(log, old);
	const result = verifyGate(p.ctx, { readOnly: true });
	assert.equal(result.ok, false);
	assert.equal(result.ok ? "" : result.reason, "gate.reason.rollback_short");
});
