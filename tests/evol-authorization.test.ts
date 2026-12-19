import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { evolToolCallVerdict } from "../lib/evol/guard.ts";
import { setTranslator } from "../lib/evol/i18n.ts";
import { initState, loadState } from "../lib/evol/state.ts";
import { translatorFromEnv } from "../lib/i18n/index.ts";

// E7, T7: there is no path for an agent to approve or advance. The tests run the REAL executable, with a REAL
// pseudo-terminal where a terminal is needed, and look at the files the gate owns, not only at the exit code.
// Limit (D22, spike S5): a process of the same user can fabricate a pty (`script`, python pty). That is what the OS
// sandbox and the controller outside it are for (E0-S/E4a); no test here pretends the CLI alone stops it.

const bin = fileURLToPath(new URL("../bin/gentle-shell.mjs", import.meta.url));
const ptyRun = fileURLToPath(new URL("./helpers/pty_run.py", import.meta.url));
setTranslator(translatorFromEnv({ env: {}, configured: "en" }));

function project(t: test.TestContext) {
	const root = mkdtempSync(join(tmpdir(), "evol-auth-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	writeFileSync(join(root, "evol.config.json"), JSON.stringify({ name: "demo", version: 1, modules: [{ name: "app", disciplinas: ["BDD"] }] }));
	initState(root);
	mkdirSync(join(root, "tests", "features"), { recursive: true });
	writeFileSync(join(root, "tests", "features", "a.feature"), "Feature: x\n  Scenario: y\n    Given z\n");
	const controller = join(root, "..", `ctl-${Date.now()}-${Math.random().toString(16).slice(2)}`);
	t.after(() => rmSync(controller, { recursive: true, force: true }));
	const env = { PATH: process.env.PATH, HOME: root, LC_ALL: "en_US.UTF-8", EVOL_DRIVEN_CONTROLLER_DIR: controller };
	return { root, controller, env };
}

function withPty(stdinTty: boolean, stdoutTty: boolean, typed: string, args: string[], p: ReturnType<typeof project>) {
	const r = spawnSync("python3", [ptyRun, stdinTty ? "1" : "0", stdoutTty ? "1" : "0", typed, "--", process.execPath, bin, ...args], { cwd: p.root, env: p.env, encoding: "utf8", timeout: 60000 });
	assert.equal(r.status, 0, r.stderr);
	return { ...(JSON.parse(r.stdout) as { status: number; out: string }), stderr: r.stderr };
}

const gateLog = (root: string) => join(root, ".evol", "gate-log.jsonl");
const logSize = (p: ReturnType<typeof project>): number => {
	const files = [gateLog(p.root), join(p.controller, "gate-log.jsonl")].filter(existsSync);
	return files.reduce((n, f) => n + readFileSync(f).length, 0);
};

test("with a real terminal on both sides, typing a wrong name approves nothing", { skip: !existsSync("/usr/bin/python3") }, (t) => {
	const p = project(t);
	const before = logSize(p);
	const r = withPty(true, true, "nope\n", ["approve", "briefing"], p);
	assert.equal(r.status, 1, r.out);
	assert.equal(logSize(p), before, "no gate-log entry");
	assert.equal(loadState(p.root).currentPhase, "briefing");
});

test("with a real terminal on both sides and the name typed, the approval is signed and next advances; both need the terminal", { skip: !existsSync("/usr/bin/python3") }, (t) => {
	const p = project(t);
	const approved = withPty(true, true, "briefing\n", ["approve", "briefing"], p);
	assert.equal(approved.status, 0, approved.out);
	assert.match(approved.out, /Phase briefing approved/);
	assert.ok(logSize(p) > 0, "the approval is in the gate log");
	assert.equal(loadState(p.root).currentPhase, "briefing", "approving does not advance");
	const refused = withPty(false, false, "", ["next"], p);
	assert.equal(refused.status, 3);
	assert.equal(loadState(p.root).currentPhase, "briefing", "next without a terminal changed nothing");
	const advanced = withPty(true, true, "", ["next"], p);
	assert.equal(advanced.status, 0, advanced.out);
	assert.equal(loadState(p.root).currentPhase, "spec");
});

test("a terminal on only one side is not a person at a terminal: stdin-only and stdout-only both refuse with exit 3", { skip: !existsSync("/usr/bin/python3") }, (t) => {
	const p = project(t);
	const before = logSize(p);
	for (const [sin, sout] of [[true, false], [false, true], [false, false]] as const) {
		for (const args of [["approve", "briefing"], ["next"], ["approve", "briefing", "--sin-interrogar", "motivo suficientemente largo"]]) {
			const r = withPty(sin, sout, "briefing\n", args, p);
			assert.equal(r.status, 3, `${args.join(" ")} stdin=${sin} stdout=${sout}`);
		}
	}
	assert.equal(logSize(p), before);
	assert.equal(loadState(p.root).currentPhase, "briefing");
});

test("a child process of the agent (shell, node, no terminal) cannot approve or advance, whatever it passes", (t) => {
	const p = project(t);
	const before = logSize(p);
	for (const command of [`node ${bin} approve briefing --yes`, `echo briefing | node ${bin} approve briefing`, `yes briefing | node ${bin} next`, `node ${bin} evol approve briefing`]) {
		const r = spawnSync("sh", ["-c", command], { cwd: p.root, env: p.env, encoding: "utf8", timeout: 60000 });
		assert.equal(r.status === 0, false, `${command}: ${r.stdout}`);
	}
	assert.equal(logSize(p), before);
	assert.equal(loadState(p.root).currentPhase, "briefing");
});

test("the guard names the person's terminal for every spelling an agent could type, including through a pty wrapper", () => {
	for (const command of [`script -qc "evol-driven approve briefing" /dev/null`, `sh -c 'evol-driven next'`, `python3 -c "import pty; pty.spawn(['evol-driven','approve','briefing'])"`]) {
		const verdict = evolToolCallVerdict("bash", { command }, "/p");
		// The guard is not the boundary (D22): the first two are caught by text; the third is not, and is documented.
		if (!/pty\.spawn/.test(command)) assert.ok(verdict, command);
	}
});

test("the tools the agent sees cannot write the files of the gate: the guard refuses writes to them and the tools only read", async () => {
	const { EVOL_TOOLS } = await import("../lib/evol/agent-tools.ts");
	for (const tool of Object.values(EVOL_TOOLS)) assert.deepEqual(tool.effects, ["lee"]);
	for (const file of ["state.json", "gate-log.jsonl"]) assert.ok(evolToolCallVerdict("write", { path: `.evol/${file}` }, "/p"));
});
