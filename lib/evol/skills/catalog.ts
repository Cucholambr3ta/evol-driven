// The skills that ship inside the package (`skills-evol/`) and how they reach the library a person audits and approves
// (E9/T6). Syncing copies units and their descriptive manifest entries; it never approves, audits or installs anything,
// and it never overwrites a unit that differs from the packaged one unless the person asks (the old folder is moved
// aside, never deleted). Auditing the catalog is pass 1 for every packaged unit: a verdict per unit, no approval.
import { cpSync, existsSync, mkdirSync, renameSync } from "node:fs";
import { join } from "node:path";
import { auditSkill } from "./audit.ts";
import type { SkillsPaths } from "./dirs.ts";
import type { Locale } from "../../i18n/index.ts";
import { packagedCatalogDir, readFactoryLock } from "./factory.ts";
import { installSkill } from "./install.ts";
import { listSkills } from "./library.ts";
import { readSkill } from "./model.ts";
import { resolveApprovedSkills } from "./registry.ts";
import type { Veredicto } from "./report.ts";
import { readManifest, writeManifest } from "./store.ts";

export { packagedCatalogDir };

export type SyncResult = "copiada" | "sin-cambios" | "diferente" | "reemplazada";
export interface SyncRow {
	id: string;
	resultado: SyncResult;
}

export function syncCatalog(opts: { paths: SkillsPaths; source?: string; replace?: boolean; now?: () => number }): SyncRow[] {
	const source = opts.source ?? packagedCatalogDir();
	const target = opts.paths.library;
	mkdirSync(target, { recursive: true });
	const packagedManifest = readManifest(source);
	const manifest = readManifest(target);
	const rows: SyncRow[] = [];
	for (const unit of listSkills(source)) {
		const dest = join(target, unit.id);
		let resultado: SyncResult;
		if (!existsSync(dest)) {
			cpSync(join(source, unit.id), dest, { recursive: true, dereference: false, verbatimSymlinks: true });
			resultado = "copiada";
		} else if (readSkill(dest).huella === unit.huella) {
			resultado = "sin-cambios";
		} else if (opts.replace === true) {
			const aside = join(target, ".reemplazadas");
			mkdirSync(aside, { recursive: true });
			renameSync(dest, join(aside, `${unit.id}-${(opts.now ?? Date.now)()}`));
			cpSync(join(source, unit.id), dest, { recursive: true, dereference: false, verbatimSymlinks: true });
			resultado = "reemplazada";
		} else {
			resultado = "diferente";
		}
		// descriptive data only (it grants nothing): written when the library has no entry, or when the unit was just put there
		const entry = packagedManifest.skills[unit.id];
		if (entry && (resultado === "copiada" || resultado === "reemplazada" || !manifest.skills[unit.id])) manifest.skills[unit.id] = entry;
		rows.push({ id: unit.id, resultado });
	}
	writeManifest(target, manifest);
	return rows;
}

export interface CatalogAuditRow {
	id: string;
	veredicto: Veredicto;
	bloqueos: number;
	avisos: number;
	herramientasFaltan: string[];
}

/** Pass 1 on every packaged unit that is in the library. Units the library does not have are reported as missing. */
export function auditCatalog(opts: { paths: SkillsPaths; source?: string }): { filas: CatalogAuditRow[]; ausentes: string[] } {
	const ids = listSkills(opts.source ?? packagedCatalogDir()).map((s) => s.id);
	const filas: CatalogAuditRow[] = [];
	const ausentes: string[] = [];
	for (const id of ids) {
		const dir = join(opts.paths.library, id);
		if (!existsSync(dir)) {
			ausentes.push(id);
			continue;
		}
		const { report } = auditSkill(dir, { paths: opts.paths, propia: true });
		filas.push({
			id,
			veredicto: report.veredicto,
			bloqueos: report.hallazgos.filter((h) => h.nivel === "bloqueo").length,
			avisos: report.hallazgos.filter((h) => h.nivel === "aviso").length,
			herramientasFaltan: Object.entries(report.herramientas).filter(([, r]) => r.estado === "falta" || r.estado === "fallo").map(([n]) => n),
		});
	}
	return { filas, ausentes };
}

export interface ProvisionResult {
	/** Skills of the lock that are now linked where Pi reads them (new links and links already there). */
	disponibles: string[];
	/** Skills left as they are: the library copy differs from the packaged one, or a folder of the person is in the way. */
	omitidas: { id: string; motivo: string }[];
}

/**
 * Puts the catalog approved at the factory (D56) within reach of a new person: copies the packaged units into the library
 * (never replacing one that differs) and links the approved ones in the global skills folder of Pi. It approves nothing
 * by itself: the approval is the lock the package ships, checked against the bytes here. Safe to repeat.
 */
export function provisionFactorySkills(opts: { paths: SkillsPaths; locale: Locale; env?: NodeJS.ProcessEnv; home?: string; source?: string }): ProvisionResult {
	const lock = readFactoryLock(opts.source);
	const result: ProvisionResult = { disponibles: [], omitidas: [] };
	if (!lock) return result;
	syncCatalog({ paths: opts.paths, ...(opts.source ? { source: opts.source } : {}) });
	const resolved = resolveApprovedSkills(opts.paths, opts.locale);
	for (const id of Object.keys(lock.skills)) {
		const outcome = installSkill({ resolved, paths: opts.paths, name: id, locale: opts.locale, scope: "global", projectRoot: null, ...(opts.env ? { env: opts.env } : {}), ...(opts.home ? { home: opts.home } : {}) });
		if (outcome.resultado === "instalada" || outcome.resultado === "sin-cambios" || outcome.resultado === "reemplazada") result.disponibles.push(id);
		else result.omitidas.push({ id, motivo: outcome.codigo ?? outcome.resultado });
	}
	return result;
}
