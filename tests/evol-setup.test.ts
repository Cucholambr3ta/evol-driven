import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { setTranslator } from "../lib/evol/i18n.ts";
import { buildPlan, installedSources, runSetup, SETUP_LOG, SETUP_PACKAGES, SETUP_PROGRESS } from "../lib/evol/setup.ts";
import type { InstallResult, SetupDeps, SetupOptions } from "../lib/evol/setup.ts";
import { translatorFromEnv } from "../lib/i18n/index.ts";

setTranslator(translatorFromEnv({ env: {}, configured: "en" }));

const ENGRAM = SETUP_PACKAGES[0].source;
const NO_TOOLS = { EVOL_DRIVEN_TOOL_SEMGREP: "", EVOL_DRIVEN_TOOL_GITLEAKS: "" };

function snapshot(root: string): string[] {
	const out: string[] = [];
	const walk = (dir: string) => {
		for (const name of readdirSync(dir).sort()) {
			const path = join(dir, name);
			if (statSync(path).isDirectory()) walk(path);
			else out.push(`${path} ${createHash("sha256").update(readFileSync(path)).digest("hex")}`);
		}
	};
	walk(root);
	return out;
}

/** A stand-in for Pi: `install` records the source in settings.json, as `pi install` does. */
function fakePi(home: string, behaviour: (source: string) => InstallResult | "throw" | "silent" = () => ({ ok: true, exitCode: 0 })) {
	const calls: string[] = [];
	const deps = {
		calls,
		tools: [] as string[][],
		answers: [] as boolean[],
		prompts: [] as string[],
		lines: [] as string[],
		errors: [] as string[],
		async install(source: string): Promise<InstallResult> {
			calls.push(source);
			const verdict = behaviour(source);
			if (verdict === "throw") throw new Error("killed mid-install");
			if (verdict === "silent") return { ok: true, exitCode: 0 };
			if (verdict.ok) {
				const file = join(home, "settings.json");
				const settings = existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as { packages?: string[] }) : {};
				settings.packages = [...(settings.packages ?? []).filter((s) => s.replace(/@[^@/]+$/, "") !== source.replace(/@[^@/]+$/, "")), source];
				writeFileSync(file, JSON.stringify(settings));
			}
			return verdict;
		},
		async runTool(argv: string[]): Promise<InstallResult> {
			deps.tools.push(argv);
			return { ok: true, exitCode: 0 };
		},
		async confirm(prompt: string): Promise<boolean> {
			deps.prompts.push(prompt);
			return deps.answers.shift() ?? false;
		},
		out(line: string) {
			deps.lines.push(line);
		},
		err(line: string) {
			deps.errors.push(line);
		},
		now: () => "2026-12-19T12:00:00.000Z",
	};
	return deps satisfies SetupDeps & Record<string, unknown>;
}

function setup(t: test.TestContext) {
	const base = mkdtempSync(join(tmpdir(), "evol-setup-"));
	t.after(() => rmSync(base, { recursive: true, force: true }));
	const home = join(base, "agent-home");
	mkdirSync(home, { recursive: true });
	const options = (over: Partial<SetupOptions> = {}): SetupOptions => ({ home, dryRun: false, interactive: false, withIds: [], acceptDownloads: true, env: NO_TOOLS, userHome: base, ...over });
	return { base, home, options };
}

test("every package is pinned to an exact version; the conflicting ask-user package and gentle-ai are not in the list", () => {
	for (const spec of SETUP_PACKAGES) {
		assert.match(spec.source, /^npm:(@[a-z0-9-]+\/)?[a-z0-9.-]+@\d+\.\d+\.\d+$/, spec.id);
		assert.equal(spec.source.endsWith(`@${spec.version}`), true);
		assert.equal(spec.licencia, "MIT");
	}
	assert.equal(SETUP_PACKAGES.filter((s) => s.necesidad === "obligatoria").map((s) => s.id).join(), "gentle-engram");
	assert.ok(!SETUP_PACKAGES.some((s) => /rpiv-ask-user-question|gentle-ai|gentle-pi/.test(s.source)));
});

test("--dry-run shows the plan and writes, installs and changes nothing", async (t) => {
	const s = setup(t);
	const pi = fakePi(s.home);
	const before = snapshot(s.base);
	const outcome = await runSetup(s.options({ dryRun: true }), pi);
	assert.equal(outcome.ok, true);
	assert.deepEqual(pi.calls, []);
	assert.deepEqual(snapshot(s.base), before);
	assert.ok(pi.lines.some((l) => l.includes(ENGRAM) && l.includes("will be installed")));
	assert.ok(pi.lines.at(-1)?.startsWith("Dry run"));
});

test("without a terminal it needs the explicit opt-in; declining in a terminal installs nothing", async (t) => {
	const s = setup(t);
	const pi = fakePi(s.home);
	const refused = await runSetup(s.options({ acceptDownloads: false }), pi);
	assert.equal(refused.ok, false);
	assert.equal(refused.exitCode, 3);
	assert.deepEqual(pi.calls, []);
	assert.deepEqual(readdirSync(s.home), []);
	pi.answers.push(false);
	const declined = await runSetup(s.options({ interactive: true }), pi);
	assert.equal(declined.ok, false);
	assert.deepEqual(pi.calls, []);
	assert.deepEqual(readdirSync(s.home), []);
});

test("with the opt-in it installs only the required package, logs it, and leaves no progress file; works with no gentle-ai anywhere (T20b)", async (t) => {
	const s = setup(t);
	const pi = fakePi(s.home);
	const outcome = await runSetup(s.options({ env: { ...NO_TOOLS, PATH: "" } }), pi);
	assert.equal(outcome.ok, true);
	assert.deepEqual(pi.calls, [ENGRAM]);
	assert.deepEqual(installedSources(s.home), [ENGRAM]);
	assert.equal(existsSync(join(s.home, SETUP_PROGRESS)), false);
	const log = readFileSync(join(s.home, SETUP_LOG), "utf8").trim().split("\n").map((l) => JSON.parse(l) as Record<string, unknown>);
	assert.deepEqual(log.map((e) => e["evento"]), ["paquete", "fin"]);
	assert.equal(log[0]["resultado"], "instalado");
	assert.ok(!readFileSync(join(s.home, SETUP_LOG), "utf8").includes("gentle-ai"));
});

test("repeating a finished setup changes nothing: no installs, no log growth", async (t) => {
	const s = setup(t);
	const everything = SETUP_PACKAGES.map((p) => p.id);
	const pi = fakePi(s.home);
	await runSetup(s.options({ withIds: everything }), pi);
	assert.deepEqual(installedSources(s.home).sort(), SETUP_PACKAGES.map((p) => p.source).sort());
	const before = snapshot(s.base);
	const again = fakePi(s.home);
	const outcome = await runSetup(s.options({ withIds: everything }), again);
	assert.equal(outcome.nothingToDo, true);
	assert.deepEqual(again.calls, []);
	assert.deepEqual(snapshot(s.base), before);
});

test("an interrupted run is recovered by running setup again: progress says where it stopped, installed packages are kept", async (t) => {
	const s = setup(t);
	const killed = fakePi(s.home, (source) => (source.includes("pi-btw") ? "throw" : { ok: true, exitCode: 0 }));
	await assert.rejects(runSetup(s.options({ withIds: ["pi-web-access", "pi-btw", "pi-lens"] }), killed), /killed mid-install/);
	assert.deepEqual(killed.calls.map((c) => c.split("@")[0]), ["npm:gentle-engram", "npm:pi-web-access", "npm:pi-btw"]);
	const progress = JSON.parse(readFileSync(join(s.home, SETUP_PROGRESS), "utf8")) as { actual: string; hechos: string[] };
	assert.equal(progress.actual, "pi-btw");
	assert.deepEqual(progress.hechos, ["gentle-engram", "pi-web-access"]);
	const plan = buildPlan(s.home, NO_TOOLS, s.base);
	assert.equal(plan.interrumpido?.paso, "pi-btw");
	const resumed = fakePi(s.home);
	const outcome = await runSetup(s.options({ withIds: ["pi-web-access", "pi-btw", "pi-lens"] }), resumed);
	assert.equal(outcome.ok, true);
	assert.deepEqual(resumed.calls.map((c) => c.split("@")[0]), ["npm:pi-btw", "npm:pi-lens"], "only what was missing");
	assert.equal(existsSync(join(s.home, SETUP_PROGRESS)), false);
});

test("a required failure stops and is recoverable; an optional failure does not stop the rest; exit code 0 without the file is a failure", async (t) => {
	const s = setup(t);
	const failing = fakePi(s.home, () => ({ ok: false, exitCode: 7 }));
	const failed = await runSetup(s.options({ withIds: ["pi-lens"] }), failing);
	assert.equal(failed.ok, false);
	assert.equal(failed.exitCode, 7);
	assert.equal(failed.failed, "gentle-engram");
	assert.match(failed.message ?? "", /Could not install npm:gentle-engram@0\.8\.0 \(exit code 7\)/, "a required failure is returned for the caller to show");
	assert.deepEqual(failing.calls, [ENGRAM], "stopped at the required one");
	assert.equal(existsSync(join(s.home, SETUP_PROGRESS)), true);
	const silent = fakePi(s.home, () => "silent");
	const unconfirmed = await runSetup(s.options(), silent);
	assert.equal(unconfirmed.ok, false, "ok exit code but settings.json does not list it");
	assert.match(unconfirmed.message ?? "", /finished without an error but did not record/, "exit 0 is not reported as «exit code 0»");
	assert.doesNotMatch(unconfirmed.message ?? "", /exit code 0/);
	const flaky = fakePi(s.home, (source) => (source.includes("pi-btw") ? { ok: false, exitCode: 1 } : { ok: true, exitCode: 0 }));
	const outcome = await runSetup(s.options({ withIds: ["pi-btw", "pi-lens"] }), flaky);
	assert.equal(outcome.ok, true);
	assert.deepEqual(outcome.installed, ["gentle-engram", "pi-lens"]);
	assert.ok(flaky.errors.some((e) => e.includes("pi-btw")), "an optional failure is reported while running");
});

test("in a terminal each optional package is asked on its own; a different installed version is changed only with consent", async (t) => {
	const s = setup(t);
	writeFileSync(join(s.home, "settings.json"), JSON.stringify({ packages: ["npm:gentle-engram@0.4.2", "npm:pi-lens@1.0.0"] }));
	const plan = buildPlan(s.home, NO_TOOLS, s.base);
	assert.equal(plan.steps.find((p) => p.id === "gentle-engram")?.estado, "otra-version");
	assert.equal(plan.steps.find((p) => p.id === "gentle-engram")?.encontrada, "0.4.2");
	const pi = fakePi(s.home);
	pi.answers.push(true, false, true, false, false); // required yes; web-access no; btw yes; intercom no; lens no
	const outcome = await runSetup(s.options({ interactive: true }), pi);
	assert.equal(outcome.ok, true);
	assert.equal(pi.prompts.filter((p) => p.startsWith("Also install")).length, 4);
	assert.deepEqual(pi.calls.map((c) => c.split("@")[0]), ["npm:gentle-engram", "npm:pi-btw"]);
	assert.deepEqual(outcome.declined?.sort(), ["pi-intercom", "pi-lens", "pi-web-access"]);
	assert.ok(installedSources(s.home).includes(ENGRAM) && !installedSources(s.home).includes("npm:gentle-engram@0.4.2"));
});

test("audit tools are offered only in a terminal and only with a yes; manual ones are only described; nothing runs without consent", async (t) => {
	const s = setup(t);
	writeFileSync(join(s.home, "settings.json"), JSON.stringify({ packages: SETUP_PACKAGES.map((p) => p.source) }));
	const quiet = fakePi(s.home);
	await runSetup(s.options(), quiet);
	assert.deepEqual(quiet.tools, [], "not interactive: never");
	const plan = fakePi(s.home);
	plan.answers.push(true);
	const outcome = await runSetup(s.options({ interactive: true }), plan);
	assert.equal(outcome.ok, true);
	assert.equal(plan.tools.length, 1);
	assert.deepEqual(plan.tools[0].slice(0, 3), ["uv", "tool", "install"]);
	assert.ok(plan.tools[0][3].startsWith("semgrep=="));
	assert.ok(plan.lines.some((l) => l.includes("gitleaks") && l.includes("install it yourself")));
	const log = readFileSync(join(s.home, SETUP_LOG), "utf8");
	assert.match(log, /"evento":"herramienta","id":"semgrep"/);
	const declined = fakePi(s.home);
	declined.answers.push(false);
	await runSetup(s.options({ interactive: true }), declined);
	assert.deepEqual(declined.tools, []);
});
