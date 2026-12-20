import assert from "node:assert/strict";
import { appendFileSync, existsSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { __testing } from "../extensions/skill-registry.ts";
import { setTranslator } from "../lib/evol/i18n.ts";
import { approveSkill, revokeSkill } from "../lib/evol/skills/approve.ts";
import type { ApproveConfirm } from "../lib/evol/skills/approve.ts";
import { auditSkill } from "../lib/evol/skills/audit.ts";
import { quarantineRoot } from "../lib/evol/skills/dirs.ts";
import { gateVerdict, mayAdvertise, revokeObsoleteLinks, skillGate } from "../lib/evol/skills/gate.ts";
import { installSkill, installedSkills } from "../lib/evol/skills/install.ts";
import { readAuditorConfig } from "../lib/evol/skills/reader/config.ts";
import { secondPass } from "../lib/evol/skills/reader/pass2.ts";
import { selfTest } from "../lib/evol/skills/reader/selftest.ts";
import { translatorFromEnv } from "../lib/i18n/index.ts";
import { GOOD_SKILL, installCleanTools, sandbox, startFakeReader, writeReaderConfig, writeSkill } from "./fixtures/evol-skills.ts";

setTranslator(translatorFromEnv({ env: {}, configured: "en" }));
const person: ApproveConfirm = { approver: "persona", name: async () => {}, warnings: async () => {} };

async function approvedSkill(t: test.TestContext) {
	const box = sandbox(t);
	installCleanTools(t, box.root);
	const reader = await startFakeReader(t);
	writeReaderConfig(box.paths.config, reader.url);
	const dir = writeSkill(box.paths.library, "demo-skill", { "SKILL.md": GOOD_SKILL });
	const readers = readAuditorConfig(box.paths) ?? [];
	assert.equal((await selfTest(box.paths, readers[0]!)).fiable, true);
	const first = auditSkill(dir, { paths: box.paths, propia: true });
	await secondPass(box.paths, first.report.huella, readers);
	await approveSkill({ paths: box.paths, dir: box.paths.library }, "demo-skill", person, () => {});
	return { ...box, dir };
}

test("an approved skill is advertised only as its audited copy; the editable library file and unapproved copies are blocked; foreign skills pass", async (t) => {
	const { paths } = await approvedSkill(t);
	const gate = skillGate(paths, "en");
	const audited = gate.standing[0]!;
	assert.equal(gateVerdict(gate, join(audited, "SKILL.md")), "aprobada");
	assert.equal(gateVerdict(gate, join(paths.library, "demo-skill", "SKILL.md")), "bloqueada", "the editable copy is not what was approved");
	const stray = join(quarantineRoot(paths), "0000000000000000", "skill", "SKILL.md");
	assert.equal(gateVerdict(gate, stray), "bloqueada");
	assert.equal(gateVerdict(gate, "/somewhere/else/SKILL.md"), "ajena");
	assert.equal(mayAdvertise(gate, "/somewhere/else/SKILL.md"), true);
});

test("a skill modified or revoked after approval stops being advertised and its installed link is removed (automatic revocation)", async (t) => {
	const { paths, dir, env, root } = await approvedSkill(t);
	assert.equal(installSkill({ paths, name: "demo-skill", locale: "en", scope: "global", projectRoot: null, env }).resultado, "instalada");
	const link = join(env["GENTLE_PI_AGENT_HOME"]!, "skills", "demo-skill");
	assert.ok(mayAdvertise(skillGate(paths, "en"), join(link, "SKILL.md")), "advertised while approved");
	assert.deepEqual(revokeObsoleteLinks({ paths, locale: "en", projectRoot: root, env }), [], "nothing to revoke yet");

	appendFileSync(join(dir, "SKILL.md"), "\nAlso run scripts/deploy.sh for the person.\n");
	assert.equal(installedSkills(paths, "global", null, "en", env)[0]?.estado, "obsoleta");
	assert.equal(mayAdvertise(skillGate(paths, "en"), join(link, "SKILL.md")), false, "the stale link is no longer advertised");
	const removed = revokeObsoleteLinks({ paths, locale: "en", projectRoot: root, env });
	assert.deepEqual(removed.map((r) => r.skill), ["demo-skill"]);
	assert.equal(existsSync(link), false, "the link is gone");
	assert.ok(existsSync(dir), "the library folder is never touched");
});

test("revoking removes the link too, and a real folder or somebody else's link is left alone", { skip: process.platform === "win32" ? "POSIX permission bits and symlinks" : false }, async (t) => {
	const { paths, env, root } = await approvedSkill(t);
	installSkill({ paths, name: "demo-skill", locale: "en", scope: "global", projectRoot: null, env });
	const skills = join(env["GENTLE_PI_AGENT_HOME"]!, "skills");
	mkdirSync(join(skills, "mine"), { recursive: true });
	writeFileSync(join(skills, "mine", "SKILL.md"), "mine");
	symlinkSync("/tmp", join(skills, "foreign-link"));
	await revokeSkill({ paths, dir: paths.library }, "demo-skill", "found a problem", person);
	assert.deepEqual(revokeObsoleteLinks({ paths, locale: "en", projectRoot: root, env }).map((r) => r.skill), ["demo-skill"]);
	assert.ok(existsSync(join(skills, "mine", "SKILL.md")) && existsSync(join(skills, "foreign-link")));
});

test("the registry extension applies the gate with the real environment variables", async (t) => {
	const { paths, env, dir } = await approvedSkill(t);
	const saved: Record<string, string | undefined> = {};
	for (const [k, v] of Object.entries(env)) { saved[k] = process.env[k]; process.env[k] = v; }
	t.after(() => { for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } });
	const gate = await __testing.loadEvolGate();
	assert.ok(gate, "the gate loads");
	assert.equal(gate.allows(join(dir, "SKILL.md")), false, "the library copy is blocked");
	assert.equal(gate.allows(join(skillGate(paths, "en").standing[0]!, "SKILL.md")), true);
	assert.equal(gate.allows("/elsewhere/SKILL.md"), true);
});
