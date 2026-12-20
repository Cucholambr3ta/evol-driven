// Skills approved at the factory (D56). The catalog that ships inside the package (`skills-evol/`) is the owner's own
// work, covered by the package's integrity (npm hash, SBOM), so a new person does not have to approve 64 skills by
// hand. The owner's approval is a lock file shipped with the package (`catalog.lock.json`): for each unit, the
// fingerprint of its bytes and the hash of the capabilities its scripts need. A skill stands as approved only while
// the copy in the person's library has exactly those bytes. Edit it and it falls back to the normal gate (not
// approved until the person audits and approves it); a person's own revocation always wins. Nothing here approves
// a skill that is not in the lock, and nothing here can be written by a tool: the lock lives in the package.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Type, type Static } from "typebox";
import Value from "typebox/value";
import { snapshotBase, type SkillsPaths } from "./dirs.ts";
import { gatherFolder } from "./inventory.ts";
import { readSkill, type Skill } from "./model.ts";
import { verifySnapshot, writeSnapshot } from "./snapshot.ts";
import type { ApprovalRecord } from "./store.ts";

export const LOCK_FILE = "catalog.lock.json";
export const FACTORY_APPROVER = "catálogo de fábrica (D56)";

/** `lib/evol/skills/` and `runtime/evol/skills/` are the same depth below the package root. */
export const packagedCatalogDir = (): string => fileURLToPath(new URL("../../../skills-evol/", import.meta.url));

const LockSchema = Type.Object({
	version: Type.Literal(1),
	decision: Type.Literal("D56"),
	fecha: Type.String({ minLength: 1 }),
	skills: Type.Record(Type.String(), Type.Object({ huella: Type.String({ pattern: "^[0-9a-f]{64}$" }), capacidadesHash: Type.String({ pattern: "^[0-9a-f]{64}$" }) })),
});
export type FactoryLock = Static<typeof LockSchema>;

/** The lock of a catalog folder, or null when there is none or it is not valid (then nothing is approved by it). */
export function readFactoryLock(dir: string = packagedCatalogDir()): FactoryLock | null {
	const file = join(dir, LOCK_FILE);
	if (!existsSync(file)) return null;
	try {
		const raw: unknown = JSON.parse(readFileSync(file, "utf8"));
		return Value.Check(LockSchema, raw) ? (raw as FactoryLock) : null;
	} catch {
		return null;
	}
}

/** The approvals the lock stands for, as records of the same shape the log holds. */
export function factoryApprovals(dir: string = packagedCatalogDir()): Map<string, ApprovalRecord> {
	const out = new Map<string, ApprovalRecord>();
	const lock = readFactoryLock(dir);
	if (!lock) return out;
	for (const [skill, entry] of Object.entries(lock.skills))
		out.set(skill, { skill, estado: "aprobada", huella: entry.huella, capacidadesHash: entry.capacidadesHash, declaradas: null, fecha: lock.fecha, aprobadaPor: FACTORY_APPROVER, avisosAceptados: false });
	return out;
}

/**
 * The audited, read-only copy of a factory skill. It is written from the packaged unit (never from the editable
 * library), and only when that unit still has exactly the locked bytes and the library copy is the same.
 */
export function materializeFactory(paths: SkillsPaths, skill: Skill, dir: string = packagedCatalogDir()): boolean {
	const locked = readFactoryLock(dir)?.skills[skill.id];
	if (!locked || locked.huella !== skill.huella) return false;
	const packaged = join(dir, skill.id);
	if (!existsSync(packaged) || readSkill(packaged).huella !== locked.huella) return false;
	const copy = join(snapshotBase(paths, skill.huella), "skill");
	if (existsSync(copy) && verifySnapshot(copy, skill.huella)) return true;
	writeSnapshot(paths, gatherFolder(packaged).entries, skill.huella);
	return verifySnapshot(copy, skill.huella);
}
