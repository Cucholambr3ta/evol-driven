// The single registry of skills (D14, plan §11.1): one row per skill with its identity, provenance, languages, hash,
// capabilities, dependencies and states. Loading goes through `resolveApprovedSkills`, which returns only skills with
// a standing approval and points at the immutable audited copy, never at the editable library folder (§11.4).
import { join } from "node:path";
import type { Locale } from "../../i18n/index.ts";
import { inferCapabilities, dependencyFindings } from "./analyze.ts";
import { snapshotBase, type SkillsPaths } from "./dirs.ts";
import { materializeFactory } from "./factory.ts";
import { gatherFolder, languageOf } from "./inventory.ts";
import { listSkills } from "./library.ts";
import { variantFolder } from "./model.ts";
import type { Skill } from "./model.ts";
import { verifySnapshot } from "./snapshot.ts";
import type { Capacidades } from "./report.ts";
import { auditState, capabilitiesHash, isApprovedState, readApprovals, readManifest } from "./store.ts";
import type { ApprovalRecord, AuditState } from "./store.ts";

/** What the scripts of a skill (every variant included) are found to do, from the files as they are now. */
export function inferredCapabilities(skillDir: string): Record<string, Capacidades> {
	const out: Record<string, Capacidades> = {};
	for (const e of gatherFolder(skillDir).entries) {
		if (e.data.includes(0) || languageOf(e.ruta, e.data.toString("utf8")) === null) continue;
		const cap = inferCapabilities(e.ruta, e.data.toString("utf8"));
		if (cap) out[e.ruta] = cap;
	}
	return out;
}

/** The state of one skill: only an approval of exactly these bytes and these capabilities counts. */
export function skillState(skill: Skill, record: ApprovalRecord | undefined): AuditState {
	if (!record || record.estado === "revocada") return auditState(skill, record, "");
	// capabilities are only worth recomputing when the content already matches
	const caps = record.huella === skill.huella ? capabilitiesHash(inferredCapabilities(skill.dir)) : "";
	return auditState(skill, record, caps);
}

export interface RegistryRow {
	id: string;
	nombre: string;
	version: string | null;
	procedencia: string | null;
	licencia: string | null;
	/** Language variants the unit carries; empty for a single tree used for every locale. */
	idiomas: string[];
	huella: string;
	capacidades: Record<string, Capacidades>;
	dependencias: string[];
	alcance: string | null;
	fases: string[];
	disciplina: string | null;
	estado: AuditState;
	aprobadaPor: string | null;
	error: string | null;
}

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v.trim() : null);

export function skillRegistry(paths: SkillsPaths, dir: string = paths.library): RegistryRow[] {
	const manifest = readManifest(dir);
	const approvals = readApprovals(paths);
	return listSkills(dir).map((skill): RegistryRow => {
		const entry = manifest.skills[skill.id];
		const record = approvals.get(skill.id);
		const fm = skill.frontmatter;
		const entries = gatherFolder(skill.dir).entries;
		return {
			id: skill.id,
			nombre: skill.nombre,
			version: entry?.version ?? str(fm["version"]) ?? str((fm["metadata"] as Record<string, unknown> | undefined)?.["version"]),
			procedencia: entry?.origen ?? str(fm["origin"]) ?? str(fm["source"]) ?? str(fm["repository"]),
			licencia: entry?.licencia ?? str(fm["license"]),
			idiomas: Object.keys(skill.variantes),
			huella: skill.huella,
			capacidades: inferredCapabilities(skill.dir),
			dependencias: dependencyFindings(entries).manifiestos,
			alcance: entry?.alcance ?? null,
			fases: entry?.fases ?? [],
			disciplina: entry?.disciplina ?? null,
			estado: skillState(skill, record),
			aprobadaPor: record && record.estado !== "revocada" ? record.aprobadaPor : null,
			error: skill.error ?? null,
		};
	});
}

export interface LoadableSkill {
	id: string;
	huella: string;
	/** The audited, read-only copy of the variant for the locale: one path per skill (S3), never the library folder. */
	path: string;
}

/**
 * The skills allowed to load for `locale`: those with a standing approval of exactly the bytes in the library AND of
 * the audited copy that is returned (re-hashed here, so a replaced copy is refused). Anything else is left out, and
 * the reason is reported, never silently ignored.
 */
export function resolveApprovedSkills(paths: SkillsPaths, locale: Locale, dir: string = paths.library): { loadable: LoadableSkill[]; refused: { id: string; estado: AuditState | "sin-copia" }[] } {
	const approvals = readApprovals(paths);
	const loadable: LoadableSkill[] = [];
	const refused: { id: string; estado: AuditState | "sin-copia" }[] = [];
	for (const skill of listSkills(dir)) {
		const state = skillState(skill, approvals.get(skill.id));
		if (!isApprovedState(state)) {
			refused.push({ id: skill.id, estado: state });
			continue;
		}
		const copy = join(snapshotBase(paths, skill.huella), "skill");
		// a catalog skill (approved at the factory or by the person) gets its audited copy from the package itself, the first
		// time it is needed; materializeFactory refuses anything that is not exactly the locked bytes
		if (!verifySnapshot(copy, skill.huella)) materializeFactory(paths, skill);
		if (!verifySnapshot(copy, skill.huella)) {
			refused.push({ id: skill.id, estado: "sin-copia" });
			continue;
		}
		const folder = variantFolder(skill, locale);
		loadable.push({ id: skill.id, huella: skill.huella, path: folder === "." ? copy : join(copy, folder) });
	}
	return { loadable, refused };
}
