import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const bin = fileURLToPath(new URL("../bin/gentle-shell.mjs", import.meta.url));

// The real executable, with no terminal: the human acts refuse without opening the agent.
test("evol-driven approve and next refuse without a terminal, with exit code 3 and no way around it", () => {
	const dir = mkdtempSync(join(tmpdir(), "evol-bin-"));
	try {
		writeFileSync(join(dir, "evol.config.json"), JSON.stringify({ name: "demo", version: 1, modules: [{ name: "app", disciplinas: ["BDD"] }] }));
		const env = { PATH: process.env.PATH, HOME: dir, LANG: "en_US.UTF-8", EVOL_DRIVEN_CONTROLLER_DIR: join(dir, "ctl") };
		for (const args of [["approve", "briefing"], ["approve", "briefing", "--yes"], ["next"], ["interrogate", "plan.md"], ["backup-key", "k.json"]]) {
			const result = spawnSync(process.execPath, [bin, ...args], { cwd: dir, env, encoding: "utf8", input: "briefing\n", timeout: 30000 });
			assert.equal(result.status, 3, `${args.join(" ")}: ${result.stderr}`);
			assert.match(result.stderr, /interactive terminal/);
		}
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("evol-driven doctor reports whether protected mode is available, from the plain Node path", () => {
	const result = spawnSync(process.execPath, [bin, "doctor"], { env: { PATH: process.env.PATH, HOME: tmpdir(), LANG: "en_US.UTF-8" }, encoding: "utf8", timeout: 30000 });
	assert.match(result.stdout, /Protected mode (available|unavailable)/);
});

test("evol-driven memoria reads the local mirror from the real executable, without opening the agent or touching Engram", () => {
	const dir = mkdtempSync(join(tmpdir(), "evol-memoria-"));
	try {
		writeFileSync(join(dir, "evol.config.json"), "{}");
		const result = spawnSync(process.execPath, [bin, "memoria"], { cwd: dir, env: { PATH: process.env.PATH, HOME: dir, LANG: "en_US.UTF-8", ENGRAM_STARTUP_POLICY: "deny" }, encoding: "utf8", timeout: 30000 });
		assert.match(`${result.stdout}${result.stderr}`, /evol memory: 0 events/);
		assert.equal(result.status, 0);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});
