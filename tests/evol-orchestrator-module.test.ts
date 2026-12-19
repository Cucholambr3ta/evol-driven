import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { __testing } from "../extensions/gentle-ai.ts";
import { PHASES } from "../lib/evol/phases.ts";
import { SCALES } from "../lib/evol/scale.ts";
import { WORK_STATES } from "../lib/evol/work-state.ts";

const assets = join(import.meta.dirname, "..", "assets");
const mod = readFileSync(join(assets, "orchestrator-evol.md"), "utf8");
const render = (mode: "organic" | "full-delegation", evol: boolean) =>
	__testing.renderOrchestratorPrompt(assets, undefined, undefined, mode, evol).replaceAll(assets, "/fixture/assets");
const bytes = (s: string) => Buffer.byteLength(s, "utf8");

// D50 (en): core <= 9,350 B and core + declarations <= 16,859 B. The pointer must not move either number.
test("E6: a project without evol.config.json renders the core exactly as before", () => {
	const plain = render("organic", false);
	assert.ok(!plain.includes("orchestrator-evol.md"));
	assert.equal(plain, __testing.renderOrchestratorPrompt(assets).replaceAll(assets, "/fixture/assets"));
});

test("E6: an evol project gets the pointer in both modes and never a larger core", () => {
	for (const mode of ["organic", "full-delegation"] as const) {
		const plain = render(mode, false);
		const evol = render(mode, true);
		assert.match(evol, /Evol project: orchestrator-evol\.md\./, mode);
		assert.ok(bytes(evol) <= bytes(plain), `${mode}: evol core ${bytes(evol)} B vs plain ${bytes(plain)} B`);
	}
	assert.ok(bytes(render("organic", true)) <= 9350);
});

test("E6: the lazy module is bounded and exists as a single file", () => {
	assert.ok(bytes(mod) <= 4000, `module ${bytes(mod)} B`);
});

test("E6: the lazy module names every state, scale and phase of the code", () => {
	for (const s of WORK_STATES) assert.ok(mod.includes(s), `state ${s}`);
	for (const s of SCALES) assert.ok(mod.includes(`**${s}**`), `scale ${s}`);
	for (const p of PHASES) assert.ok(mod.includes(p), `phase ${p}`);
});

test("E6: the lazy module keeps the controls that cannot be dropped", () => {
	const must: Array<[string, RegExp]> = [
		["human approval", /Only a person approves/],
		["approve command", /evol-driven approve/],
		["next command", /evol-driven next/],
		["no self-run", /You never run either/],
		["no shortcut flags", /never add a flag or shortcut/],
		["no phase skipping", /never skip a phase/],
		["interrogation in plan", /In plan, the interrogation must be valid/],
		["security WARN is BLOCK", /A WARN about security, integrity, privacy or authorization is a BLOCK/],
		["high risk is not encargo", /never an encargo/],
		["ambiguity asks", /more conservative scale and ask the person/],
		["no simulated memory", /do not simulate it/],
		["placeholder stops", /\[\[COMPLETAR\]\]/],
		["code graph stays out of memory", /code graph is never saved to memory/],
	];
	for (const [name, re] of must) assert.match(mod, re, name);
});
