// The skills that ship inside the package (`skills-evol/`) and how they reach the library a person audits and approves
// (E9/T6). Syncing copies units and their descriptive manifest entries; it never approves, audits or installs anything,
// and it never overwrites a unit that differs from the packaged one unless the person asks (the old folder is moved
// aside, never deleted). Auditing the catalog is pass 1 for every packaged unit: a verdict per unit, no approval.
import { cpSync, existsSync, mkdirSync, renameSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { auditSkill } from "./audit.ts";
import type { SkillsPaths } from "./dirs.ts";
import { listSkills } from "./library.ts";
import { readSkill } from "./model.ts";
import type { Veredicto } from "./report.ts";
import { readManifest, writeManifest } from "./store.ts";

/** `lib/evol/skills/` and `runtime/evol/skills/` are the same depth below the package root. */
export const packagedCatalogDir = (): string => fileURLToPath(new URL("../../../skills-evol/", import.meta.url));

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
