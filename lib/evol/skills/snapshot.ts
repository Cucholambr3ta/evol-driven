import { chmodSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { snapshotBase, type SkillsPaths } from "./dirs.ts";
import type { Entry } from "./inventory.ts";
import { readSkill } from "./model.ts";

/**
 * The immutable copy that is audited, and that approval installs: files are written from memory (not copied from a
 * folder somebody can still change), read-only and without execute permission. It lives in the controller's
 * quarantine, outside the workspace.
 */
export function writeSnapshot(paths: SkillsPaths, entries: Entry[], huella: string): string {
	const base = snapshotBase(paths, huella);
	rmSync(base, { recursive: true, force: true });
	const skillDir = join(base, "skill");
	mkdirSync(skillDir, { recursive: true, mode: 0o700 });
	chmodSync(base, 0o700);
	for (const e of entries) {
		const target = resolve(skillDir, e.ruta);
		if (!target.startsWith(resolve(skillDir) + sep)) throw new Error(`path outside the quarantine: ${e.ruta}`);
		mkdirSync(dirname(target), { recursive: true, mode: 0o700 });
		writeFileSync(target, e.data, { mode: 0o444 });
		chmodSync(target, 0o444);
	}
	return skillDir;
}

/** True while the snapshot still has exactly the audited bytes. */
export function verifySnapshot(skillDir: string, huella: string): boolean {
	try {
		return readSkill(skillDir).huella === huella;
	} catch {
		// no copy yet (or an unreadable one) is not a copy of the audited bytes
		return false;
	}
}
