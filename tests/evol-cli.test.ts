import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { decryptKey, encryptKey } from "../lib/evol/backup.ts";
import { ensureProjectKey } from "../lib/evol/controller.ts";
import { runEvolCommand } from "../lib/evol/cli.ts";
import type { CliIo } from "../lib/evol/cli.ts";
import { setTranslator } from "../lib/evol/i18n.ts";
import { spawnSync } from "node:child_process";
import { assertProtectedCycle, protectedModeSupport, reviewBinaryMayRun, sandboxArguments } from "../lib/evol/protected.ts";
import { initState, loadState } from "../lib/evol/state.ts";
import { translatorFromEnv } from "../lib/i18n/index.ts";

setTranslator(translatorFromEnv({ env: {}, configured: "en" }));

function project(t: test.TestContext) {
	const root = mkdtempSync(join(tmpdir(), "evol-cli-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	writeFileSync(join(root, "evol.config.json"), JSON.stringify({ name: "demo", version: 1, modules: [{ name: "app", disciplinas: ["BDD"] }] }));
	initState(root);
	mkdirSync(join(root, "tests", "features"), { recursive: true });
	writeFileSync(join(root, "tests", "features", "a.feature"), "Feature: x\n  Scenario: y\n    Given z\n");
	return { root, controller: join(root, "..", `ctl-${Date.now()}-${Math.random().toString(16).slice(2)}`) };
}

function io(root: string, controller: string, answers: string[], interactive = true) {
	const out: string[] = [];
	const err: string[] = [];
	const prompts: string[] = [];
	const value: CliIo = {
		interactive, cwd: root, user: "persona", env: { EVOL_DRIVEN_CONTROLLER_DIR: controller },
		ask: async (prompt) => { prompts.push(prompt); return answers.shift() ?? ""; },
		out: (line) => out.push(line), err: (line) => err.push(line),
	};
	return { value, out, err, prompts };
}

test("approve without an interactive terminal is refused and approves nothing (no --yes exists)", async (t) => {
	const { root, controller } = project(t);
	const run = io(root, controller, ["briefing"], false);
	assert.equal(await runEvolCommand(["approve", "briefing", "--yes"], run.value), 3);
	assert.match(run.err.join("\n"), /interactive terminal/);
	assert.equal(run.prompts.length, 0, "it never even asks");
	assert.equal(await runEvolCommand(["next"], io(root, controller, [], false).value), 3);
});

test("approve needs the phase name typed; anything else approves nothing; then next advances", async (t) => {
	const { root, controller } = project(t);
	const wrong = io(root, controller, ["si"]);
	assert.equal(await runEvolCommand(["approve", "briefing"], wrong.value), 1);
	assert.match(wrong.err.join("\n"), /does not match the phase/);
	const right = io(root, controller, ["briefing"]);
	assert.equal(await runEvolCommand(["approve", "briefing"], right.value), 0);
	assert.match(right.out.join("\n"), /Phase briefing approved/);
	const advanced = io(root, controller, []);
	assert.equal(await runEvolCommand(["next"], advanced.value), 0);
	assert.equal(loadState(root).currentPhase, "spec");
});

test("next without an approval exits 1 and says why", async (t) => {
	const { root, controller } = project(t);
	const run = io(root, controller, []);
	assert.equal(await runEvolCommand(["next"], run.value), 1);
	assert.match(run.err.join("\n"), /Cannot advance/);
});

test("backup-key writes an encrypted copy that only the passphrase opens, and never overwrites", async (t) => {
	const { root, controller } = project(t);
	ensureProjectKey({ stateDir: controller, projectId: loadState(root).projectId, workspace: root });
	const destination = join(root, "..", `backup-${Date.now()}.json`);
	t.after(() => rmSync(destination, { force: true }));
	const run = io(root, controller, ["una frase larga y segura", "una frase larga y segura"]);
	assert.equal(await runEvolCommand(["backup-key", destination], run.value), 0);
	// Windows has no POSIX permission bits
	if (process.platform !== "win32") assert.equal(statSync(destination).mode & 0o777, 0o600);
	const backup = JSON.parse(readFileSync(destination, "utf8"));
	assert.doesNotMatch(readFileSync(destination, "utf8"), /una frase/);
	assert.equal(decryptKey(backup, "una frase larga y segura").length, 64);
	assert.throws(() => decryptKey(backup, "otra frase distinta"), /could not be decrypted/);
	const again = io(root, controller, ["una frase larga y segura", "una frase larga y segura"]);
	assert.equal(await runEvolCommand(["backup-key", destination], again.value), 1);
	assert.match(again.err.join("\n"), /not overwritten/);
	assert.equal(await runEvolCommand(["backup-key", join(root, "x.json")], io(root, controller, ["corta", "corta"]).value), 1);
	assert.throws(() => encryptKey("ab", "p", "corta"), /at least 12/);
});

test("unknown commands exit 2; outside a project the error is clear", async () => {
	const run = io(tmpdir(), join(tmpdir(), "ctl-none"), []);
	assert.equal(await runEvolCommand(["nada"], run.value), 2);
	assert.equal(await runEvolCommand(["status"], io(mkdtempSync(join(tmpdir(), "evol-none-")), join(tmpdir(), "ctl-none"), []).value), 1);
});

test("T30: macOS and Windows refuse protected agentic cycles with a clear message; Linux needs bwrap and user namespaces", () => {
	for (const platform of ["darwin", "win32"] as const) {
		const support = protectedModeSupport({ platform, env: { PATH: "/usr/bin" } });
		assert.equal(support.ok, false);
		assert.throws(() => assertProtectedCycle({ platform, env: {} }), /only on Linux/);
	}
	assert.equal(protectedModeSupport({ platform: "linux", env: { PATH: "/nonexistent" } }).reason, "protected.reason.no_bwrap");
});

test("T31: the review binary runs only inside the sandbox; D54: no user namespaces fails closed", () => {
	const bin = mkdtempSync(join(tmpdir(), "evol-bin-"));
	writeFileSync(join(bin, "bwrap"), "#!/bin/sh\n", { mode: 0o755 });
	try {
		const probe = (canUnshareUser: boolean, userns = "1") => ({
			platform: "linux" as const, env: { PATH: bin }, canUnshareUser: () => canUnshareUser, readText: () => userns,
		});
		assert.equal(protectedModeSupport(probe(true)).ok, true);
		assert.equal(reviewBinaryMayRun(true, probe(true)), true);
		assert.equal(reviewBinaryMayRun(false, probe(true)), false, "outside the sandbox: never");
		assert.equal(reviewBinaryMayRun(true, probe(false)), false, "no sandbox available: review disabled");
		assert.equal(protectedModeSupport(probe(true, "0")).reason, "protected.reason.no_userns");
		assert.throws(() => assertProtectedCycle(probe(false)), /user namespaces are disabled/);
	} finally {
		rmSync(bin, { recursive: true, force: true });
	}
});

test("the sandbox hides the controller, keeps the filesystem read-only and protects the gate's files", (t) => {
	const { root, controller } = project(t);
	mkdirSync(join(root, ".evol"), { recursive: true });
	writeFileSync(join(root, ".evol", "gate-log.jsonl"), "");
	const args = sandboxArguments({ workspace: root, controllerDir: controller, command: ["pi"] });
	const joined = args.join(" ");
	assert.match(joined, /--ro-bind \/ \//);
	assert.ok(args.indexOf("--tmpfs") >= 0 && args.includes(controller), "controller directory is under an empty tmpfs");
	assert.ok(args.join(" ").includes(`--ro-bind ${join(root, "evol.config.json")} ${join(root, "evol.config.json")}`));
	assert.ok(args.join(" ").includes(`--ro-bind ${join(root, ".evol", "gate-log.jsonl")}`));
	assert.equal(args.at(-1), "pi");
	assert.ok(args.includes("--die-with-parent") && args.includes("--new-session"));
});

test("real bwrap: inside the sandbox the key is invisible and the config cannot be rewritten", { skip: !protectedModeSupport().ok }, (t) => {
	const { root, controller } = project(t);
	mkdirSync(join(controller, "keys"), { recursive: true });
	writeFileSync(join(controller, "keys", "k.key"), "secret");
	t.after(() => rmSync(controller, { recursive: true, force: true }));
	const script = `ls "${join(controller, "keys")}" | wc -l; (echo x >> "${join(root, "evol.config.json")}") 2>/dev/null && echo WROTE || echo READONLY; echo ok > "${join(root, "free.txt")}" && echo FREE`;
	const result = spawnSync("bwrap", sandboxArguments({ workspace: root, controllerDir: controller, command: ["sh", "-c", script] }), { encoding: "utf8" });
	assert.equal(result.status, 0, result.stderr);
	assert.deepEqual(result.stdout.trim().split("\n"), ["0", "READONLY", "FREE"]);
});
