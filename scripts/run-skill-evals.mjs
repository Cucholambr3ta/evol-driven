#!/usr/bin/env node
// Runs the packaged skills' evaluations with promptfoo at the pinned version (E9/T7, D8). Optional: promptfoo is NOT a
// dependency of the package and is never installed here. If it is missing or its version differs from the pin, this
// refuses with a clear message instead of running something else. The model is whatever the person configures:
//   EVOL_EVAL_API_KEY (required, never printed), EVOL_EVAL_API_BASE_URL, EVOL_EVAL_MODEL.
// Usage: node --experimental-strip-types scripts/run-skill-evals.mjs [--solo id[,id]] [--dir skills-evol]
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readdirSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { PROMPTFOO_VERSION, prepareEvalConfig } from "../lib/evol/skills/evals.ts";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const arg = (n) => (process.argv.includes(n) ? process.argv[process.argv.indexOf(n) + 1] : undefined);
const dir = resolve(root, arg("--dir") ?? "skills-evol");
const solo = arg("--solo")?.split(",");

const version = spawnSync("promptfoo", ["--version"], { encoding: "utf8" });
if (version.error || version.status !== 0) {
	console.error(`promptfoo ${PROMPTFOO_VERSION} is not installed (optional tool; this script never installs it). Nothing was evaluated.`);
	process.exit(2);
}
if (version.stdout.trim() !== PROMPTFOO_VERSION) {
	console.error(`promptfoo ${version.stdout.trim()} found, but the evals are pinned to ${PROMPTFOO_VERSION}. Refusing to run; changing the pin is a deliberate change.`);
	process.exit(2);
}
if (!process.env.EVOL_EVAL_API_KEY) {
	console.error("EVOL_EVAL_API_KEY is not set. Nothing was evaluated.");
	process.exit(2);
}

let failed = 0;
let ran = 0;
for (const id of readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort()) {
	if (solo && !solo.includes(id)) continue;
	const unit = join(dir, id);
	const work = mkdtempSync(join(tmpdir(), "evol-eval-"));
	try {
		cpSync(join(unit, "evals"), work, { recursive: true });
		writeFileSync(join(work, "promptfooconfig.yaml"), prepareEvalConfig(readFileSync(join(unit, "evals", "promptfooconfig.yaml"), "utf8"), unit, process.env));
		const result = spawnSync("promptfoo", ["eval", "-c", join(work, "promptfooconfig.yaml"), "--no-cache"], { stdio: "inherit", env: { ...process.env, PROMPTFOO_DISABLE_TELEMETRY: "1" } });
		ran++;
		if (result.status !== 0) failed++;
		console.log(`${result.status === 0 ? "PASS" : "FAIL"} ${id}`);
	} finally {
		rmSync(work, { recursive: true, force: true });
	}
}
console.log(`${ran - failed}/${ran} units passed (promptfoo ${PROMPTFOO_VERSION})`);
process.exit(failed > 0 ? 1 : 0);
