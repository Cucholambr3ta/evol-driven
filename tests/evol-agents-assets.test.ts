import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { discoverAgentsIn } from "../lib/agents-config.ts";
import { loadDisciplines } from "../lib/evol/disciplines.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const script = join(root, "scripts", "build-evol-agents.mjs");
const run = (...args: string[]) => spawnSync(process.execPath, [script, ...args], { cwd: root, encoding: "utf8", timeout: 60000 });

test("the packaged agents match the generator (build-evol-agents --check)", () => {
	const r = run("--check");
	assert.equal(r.status, 0, r.stderr);
	assert.match(r.stdout, /70 files, 2 languages/);
});

test("--check fails on a missing, an edited and an extra file, and --write repairs them", () => {
	const out = mkdtempSync(join(tmpdir(), "evol-agents-"));
	try {
		const local = (...args: string[]) => spawnSync(process.execPath, [script, ...args], { cwd: root, encoding: "utf8", timeout: 60000, env: { ...process.env, EVOL_AGENTS_OUT: out } });
		assert.equal(local("--check").status, 1, "nothing generated yet");
		assert.equal(local("--write").status, 0);
		assert.equal(local("--check").status, 0);
		writeFileSync(join(out, "en", "evol-bdd.md"), "edited");
		assert.match(local("--check").stderr, /out of date: en\/evol-bdd\.md/);
		writeFileSync(join(out, "es", "extra.md"), "x");
		assert.match(local("--check").stderr, /extra: es\/extra\.md/);
		rmSync(join(out, "en", "evol-add.md"));
		assert.match(local("--check").stderr, /missing: en\/evol-add\.md/);
		assert.equal(local("--write").status, 0);
		assert.equal(local("--check").status, 0, "write removes the extra and repairs the edited and the missing file");
	} finally {
		rmSync(out, { recursive: true, force: true });
	}
});

test("Pi's own agent discovery reads all 35 agents of each language without errors", () => {
	const home = mkdtempSync(join(tmpdir(), "evol-agents-home-"));
	try {
		for (const locale of ["en", "es"]) {
			const found = discoverAgentsIn({ cwd: home, home, configHome: join(home, "cfg") } as never, [{ dir: join(root, "assets", "evol-agents", locale), scope: "user", source: "package" } as never]);
			assert.deepEqual(found.errors, [], locale);
			assert.equal(found.agents.length, loadDisciplines().all().length, locale);
			for (const agent of found.agents) {
				assert.match(agent.name, /^evol-/);
				assert.ok(agent.tools.length > 0);
			}
		}
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
});

test("the evol agents live beside the inherited ones (explore, worker, verify, jd-*, review-*) with no name clash", () => {
	const home = mkdtempSync(join(tmpdir(), "evol-agents-home-"));
	try {
		const dirs = [
			{ dir: join(root, "assets", "agents"), scope: "user", source: "package" },
			{ dir: join(root, "assets", "evol-agents", "en"), scope: "user", source: "package" },
		] as never[];
		const found = discoverAgentsIn({ cwd: home, home, configHome: join(home, "cfg") } as never, dirs);
		assert.deepEqual(found.errors, []);
		const names = found.agents.map((a) => a.name);
		assert.equal(new Set(names).size, names.length, "no duplicated name");
		for (const inherited of ["gentle-ai-explore", "gentle-ai-worker", "gentle-ai-verify", "jd-judge-a", "jd-judge-b", "jd-fix-agent", "review-risk"]) assert.ok(names.includes(inherited), inherited);
		assert.equal(names.filter((n) => n.startsWith("evol-")).length, 35);
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
});
