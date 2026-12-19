import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

test("the executable refuses `skills approve` without a terminal (exit 3) and has no --yes", () => {
	const home = mkdtempSync(join(tmpdir(), "evol-bin-"));
	const env = { ...process.env, HOME: home, XDG_CONFIG_HOME: join(home, "c"), XDG_STATE_HOME: join(home, "s"), XDG_DATA_HOME: join(home, "d") };
	const run = (...args: string[]) => spawnSync(process.execPath, ["--experimental-strip-types", "bin/gentle-shell.mjs", ...args], { env, encoding: "utf8", input: "", timeout: 60_000 });
	assert.equal(run("skills", "approve", "demo-skill").status, 3);
	assert.equal(run("skills", "revoke", "demo-skill", "--motivo", "some reason").status, 3);
	assert.notEqual(run("skills", "approve", "demo-skill", "--yes").status, 0);
});
