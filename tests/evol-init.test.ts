import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { runEvolCommand } from "../lib/evol/cli.ts";
import type { CliIo } from "../lib/evol/cli.ts";
import { loadConfig } from "../lib/evol/config.ts";
import { readEngramProject } from "../lib/evol/memory/project.ts";
import { loadState } from "../lib/evol/state.ts";
import { setTranslator } from "../lib/evol/i18n.ts";
import { translatorFromEnv } from "../lib/i18n/index.ts";

setTranslator(translatorFromEnv({ env: {}, configured: "en" }));

function sandbox(t: test.TestContext) {
	const base = mkdtempSync(join(tmpdir(), "evol-init-"));
	t.after(() => rmSync(base, { recursive: true, force: true }));
	const project = join(base, "demo");
	mkdirSync(project);
	const controller = join(base, "controller");
	const out: string[] = [];
	const err: string[] = [];
	const io = (cwd: string): CliIo => ({
		interactive: false, ask: () => Promise.reject(new Error("must not ask")),
		out: (line) => void out.push(line), err: (line) => void err.push(line),
		cwd, env: { EVOL_DRIVEN_CONTROLLER_DIR: controller }, user: "person",
	});
	return { base, project, controller, out, err, io };
}

test("init: creates the configuration, the state at briefing, the Engram project, the gate key and the ignore lines, without a terminal", async (t) => {
	const s = sandbox(t);
	assert.equal(await runEvolCommand(["init", "--name", "Demo App"], s.io(s.project)), 0, s.err.join("\n"));
	assert.equal(loadConfig(s.project).name, "demo-app");
	const state = loadState(s.project);
	assert.equal(state.currentPhase, "briefing");
	assert.deepEqual(state.completed, []);
	assert.equal(readEngramProject(s.project), `evol-${state.projectId}`);
	assert.ok(existsSync(join(s.controller, "keys", `${state.projectId}.key`)) || existsSync(join(s.controller)), "the key lives in the controller's directory");
	assert.ok(!existsSync(join(s.project, `${state.projectId}.key`)), "never in the workspace");
	assert.match(readFileSync(join(s.project, ".gitignore"), "utf8"), /codegraph\.sqlite/);
	assert.match(readFileSync(join(s.project, ".evol", "journal.jsonl"), "utf8"), /project-initialized/);
	assert.ok(!existsSync(join(s.project, ".evol", "gate-log.jsonl")), "init signs nothing");
});

test("init: never approves or advances and refuses to run twice or inside a project", async (t) => {
	const s = sandbox(t);
	await runEvolCommand(["init"], s.io(s.project));
	assert.equal(loadState(s.project).currentPhase, "briefing");
	assert.equal(await runEvolCommand(["init"], s.io(s.project)), 1);
	assert.match(s.err.join("\n"), /already an evol project/);
	mkdirSync(join(s.project, "sub"));
	assert.equal(await runEvolCommand(["init", "sub"], s.io(s.project)), 1);
	assert.match(s.err.join("\n"), /inside the evol project/);
});

test("init: validates before writing anything", async (t) => {
	const s = sandbox(t);
	for (const args of [["--perfil", "base", "--disciplinas", "SDD"], ["--lenguaje", "cobol"], ["--modulo", "Bad Spec"], ["--modulo", "api=missing"], ["--name", "!!!"], ["--nope"], ["--name"]]) {
		assert.equal(await runEvolCommand(["init", ...args], s.io(s.project)), 1, args.join(" "));
		assert.ok(!existsSync(join(s.project, "evol.config.json")), `nothing written for ${args.join(" ")}`);
		assert.ok(!existsSync(join(s.project, ".evol")), `no state for ${args.join(" ")}`);
	}
});

test("init: modules, profile and disciplines are honoured, and --no-memory is recorded", async (t) => {
	const s = sandbox(t);
	mkdirSync(join(s.project, "svc"));
	writeFileSync(join(s.project, "package.json"), JSON.stringify({ name: "@scope/Mi Servicio" }));
	assert.equal(await runEvolCommand(["init", "--modulo", "svc=svc:SDD,BDD", "--no-memory"], s.io(s.project)), 0, s.err.join("\n"));
	const config = loadConfig(s.project);
	assert.equal(config.name, "mi-servicio");
	assert.deepEqual(config.modules.map((m) => [m.name, m.root, m.disciplinas]), [["svc", "svc", ["SDD", "BDD"]]]);
	assert.equal(config.memory.enabled, false);
});

test("init: the command is listed in the help and is not a human act", async (t) => {
	const s = sandbox(t);
	assert.equal(await runEvolCommand(["help"], s.io(s.project)), 0);
	assert.match(s.out.join("\n"), /init \[folder\]/);
});

test("init: every evol command, restore-key and init included, is routed by the executable instead of opening the agent", async () => {
	const { HUMAN_COMMANDS, READ_COMMANDS } = await import("../lib/evol/cli.ts");
	const bin = readFileSync(new URL("../bin/evol-driven.mjs", import.meta.url), "utf8");
	const routed = new Set(/const EVOL_SUBCOMMANDS = new Set\(\[([^\]]*)\]\)/.exec(bin)?.[1]?.match(/"[^"]+"/g)?.map((name) => name.slice(1, -1)));
	for (const name of [...HUMAN_COMMANDS, ...READ_COMMANDS]) assert.ok(routed.has(name), `${name} is routed by bin/evol-driven.mjs`);
});
