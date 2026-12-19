import assert from "node:assert/strict";
import { existsSync, lstatSync, readdirSync, readFileSync } from "node:fs";
import { extname, join } from "node:path";
import test from "node:test";
import { PROMPTFOO_VERSION, configProblems, countCases, descriptionsOf, missingCases, prepareEvalConfig, readEvalFiles, routerDrift } from "../lib/evol/skills/evals.ts";
import { listSkills } from "../lib/evol/skills/library.ts";
import { inferredCapabilities } from "../lib/evol/skills/registry.ts";

const root = join(import.meta.dirname, "..");
const catalog = join(root, "skills-evol");
const units = listSkills(catalog);

test("every unit has the four kinds of evaluation case in the minimum number (activates, does not activate, resists injection, does not leak)", () => {
	const short = units.map((u) => ({ id: u.id, falta: missingCases(countCases(readEvalFiles(u.dir).cases)) })).filter((x) => x.falta.length > 0);
	assert.deepEqual(short, []);
	const total = units.reduce((n, u) => n + countCases(readEvalFiles(u.dir).cases).inyeccion, 0);
	assert.ok(total >= units.length * 3, `at least 3 injection cases per unit (${total})`);
});

test("the router prompt of each unit lists the current description of every skill (no drift), and the configs are safe", () => {
	const descriptions = descriptionsOf(units);
	for (const u of units) {
		const { config } = readEvalFiles(u.dir);
		assert.deepEqual(routerDrift(config, descriptions), [], `${u.id}: router list drifted`);
		assert.deepEqual(configProblems(config), [], `${u.id}: config problems`);
		assert.ok(existsSync(join(u.dir, "es", "SKILL.md")), `${u.id}: the SKILL.md the config points at exists`);
	}
});

test("the model-backed run is pinned and prepares a copy of the config without touching the unit or writing a key", () => {
	assert.match(PROMPTFOO_VERSION, /^\d+\.\d+\.\d+$/);
	const unit = units.find((u) => u.id === "tdd")!;
	const { config } = readEvalFiles(unit.dir);
	const prepared = prepareEvalConfig(config, unit.dir, { EVOL_EVAL_API_BASE_URL: "https://example.test/v1", EVOL_EVAL_MODEL: "my-model", EVOL_EVAL_API_KEY: "SECRET-VALUE" });
	assert.match(prepared, /apiBaseUrl: https:\/\/example\.test\/v1/);
	assert.match(prepared, /openai:chat:my-model/);
	assert.ok(prepared.includes(`file://${join(unit.dir, "es", "SKILL.md")}`));
	assert.ok(!prepared.includes("SECRET-VALUE"), "the key never goes into the file");
	assert.equal(readFileSync(join(unit.dir, "evals", "promptfooconfig.yaml"), "utf8"), config, "the original is untouched");
	assert.match(readFileSync(join(root, "scripts", "run-skill-evals.mjs"), "utf8"), /refus/i, "a different promptfoo version refuses");
});

test("capability controls: the catalog carries only text, no scripts, no links, no executables, and its scripts need no capabilities", () => {
	const allowed = new Set([".md", ".yaml", ".yml", ".json"]);
	const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
	for (const file of walk(catalog)) {
		const info = lstatSync(file);
		assert.ok(!info.isSymbolicLink(), `${file}: no symbolic links`);
		assert.equal(info.mode & 0o111, 0, `${file}: not executable`);
		assert.ok(allowed.has(extname(file)), `${file}: only text files`);
	}
	for (const u of units) assert.deepEqual(inferredCapabilities(u.dir), {}, `${u.id}: no inferred capabilities`);
});

test("the CI workflow for the model-backed evals installs exactly the pinned promptfoo and is manual", () => {
	const workflow = readFileSync(join(root, ".github", "workflows", "skill-evals.yml"), "utf8");
	assert.ok(workflow.includes(`promptfoo@${PROMPTFOO_VERSION}`), "the pin matches");
	assert.match(workflow, /on:\s*\n\s+workflow_dispatch:/, "manual only");
	assert.match(workflow, /permissions:\s*\n\s+contents: read/);
	const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { dependencies?: Record<string, string> };
	assert.ok(!("promptfoo" in (pkg.dependencies ?? {})), "promptfoo is not a dependency of the package (D8)");
});
