#!/usr/bin/env node
// Writes or checks `skills-evol/catalog.lock.json` (D56): the fingerprint and capability hash of every packaged skill.
// This lock is the owner's factory approval of the shipped catalog; the runtime approves a catalog skill only while the
// library copy has exactly these bytes. `--write` is a release step of the owner; `--check` (CI) fails when a skill was
// changed without regenerating it. The date is kept while the content is the same, so the file is reproducible.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { LOCK_FILE, packagedCatalogDir, readFactoryLock } from "../lib/evol/skills/factory.ts";
import { listSkills } from "../lib/evol/skills/library.ts";
import { inferredCapabilities } from "../lib/evol/skills/registry.ts";
import { capabilitiesHash } from "../lib/evol/skills/store.ts";

export function buildLock(dir = packagedCatalogDir(), today = new Date().toISOString().slice(0, 10)) {
	const skills = {};
	for (const skill of listSkills(dir).sort((a, b) => (a.id < b.id ? -1 : 1))) {
		if (skill.error) throw new Error(`skill ${skill.id} cannot be read: ${skill.error}`);
		skills[skill.id] = { huella: skill.huella, capacidadesHash: capabilitiesHash(inferredCapabilities(skill.dir)) };
	}
	const previous = readFactoryLock(dir);
	const same = previous !== null && JSON.stringify(previous.skills) === JSON.stringify(skills);
	return { version: 1, decision: "D56", fecha: same ? previous.fecha : today, skills };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
	const dir = packagedCatalogDir();
	const file = join(dir, LOCK_FILE);
	const lock = buildLock(dir);
	const text = `${JSON.stringify(lock, null, 2)}\n`;
	const mode = process.argv[2];
	if (mode === "--check") {
		if (!existsSync(file) || readFileSync(file, "utf8") !== text) {
			console.error(`${LOCK_FILE} is out of date: run node scripts/build-skills-catalog-lock.mjs --write`);
			process.exit(1);
		}
		console.log(`${LOCK_FILE} matches the catalog (${Object.keys(lock.skills).length} skills)`);
	} else if (mode === "--write") {
		writeFileSync(file, text);
		console.log(`${LOCK_FILE} written (${Object.keys(lock.skills).length} skills)`);
	} else {
		console.error("usage: build-skills-catalog-lock.mjs --write|--check");
		process.exit(2);
	}
}
