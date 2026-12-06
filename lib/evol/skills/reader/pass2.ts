import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { UserError } from "../../errors.ts";
import { snapshotBase, type SkillsPaths } from "../dirs.ts";
import { gatherFolder } from "../inventory.ts";
import { finding, verdictOf } from "../report.ts";
import type { AuditFinding, AuditReport } from "../report.ts";
import { verifySnapshot } from "../snapshot.ts";
import type { Reader } from "./config.ts";
import { readSkillWith } from "./read.ts";
import type { ReaderRun } from "./read.ts";

/** The tools whose absence leaves a skill «no auditada»; the recommended ones only warn. */
const REQUIRED = new Set(["gitleaks", "semgrep", "npm", "pip-audit"]);

export const reportPath = (paths: SkillsPaths, huella: string): string => join(snapshotBase(paths, huella), "informe.json");

export function loadReport(paths: SkillsPaths, huella: string): AuditReport {
	try {
		return JSON.parse(readFileSync(reportPath(paths, huella), "utf8")) as AuditReport;
	} catch {
		throw new UserError("skills.audit.no_report");
	}
}

/**
 * Pass 2 over a skill that pass 1 already audited. It works on the quarantined copy, and what the readers say can only
 * be added to the report: the verdict is recomputed from every finding, so a BLOCK from pass 1 stays a BLOCK and a
 * reader that says «pass» changes nothing. If a reader cannot do its job the skill is «no auditada» (unless pass 1
 * already blocked it): never a pass.
 */
export async function secondPass(paths: SkillsPaths, huella: string, readers: Reader[]): Promise<AuditReport> {
	const report = loadReport(paths, huella);
	const skillDir = join(snapshotBase(paths, huella), "skill");
	if (report.huella !== huella || !verifySnapshot(skillDir, huella)) throw new UserError("skills.audit.snapshot_changed");

	const entries = gatherFolder(skillDir).entries;
	const runs: ReaderRun[] = [];
	let failure: UserError | undefined;
	for (const reader of readers) {
		try {
			runs.push(await readSkillWith(reader, entries));
		} catch (e) {
			if (!(e instanceof UserError)) throw e;
			failure = e;
			break;
		}
	}

	// a second pass that is run again replaces the first one's findings instead of piling up
	const base = report.hallazgos.filter((h) => h.regla !== "subproceso" && h.regla !== "lecturas" && h.regla !== "subproceso-fallo");
	const added: AuditFinding[] = runs.flatMap((r) => r.aceptados.map(({ categoria: _categoria, ...f }) => f));
	const hasScripts = report.inventario.scripts.length > 0;
	if (failure === undefined && hasScripts && !report.origen.propia && runs.length < 2) added.push(finding("lecturas", "aviso", "skills.f.single_reading"));
	if (failure !== undefined) added.push(finding("subproceso-fallo", "aviso", "skills.f.pass2_failed", { detail: failure.message }));

	const hallazgos = [...base, ...added];
	// «no auditada» when a required tool of pass 1 did not run, or when pass 2 itself failed
	const incomplete = failure !== undefined || Object.entries(report.herramientas).some(([name, t]) => REQUIRED.has(name) && (t.estado === "falta" || t.estado === "fallo"));
	const updated: AuditReport = {
		...report,
		veredicto: verdictOf(hallazgos, incomplete),
		hallazgos,
		pasadas: { reglas: "hecha", subproceso: failure === undefined ? "hecha" : "fallo" },
		subproceso: {
			lectores: runs.map((r) => ({ id: r.id, modelo: r.modelo, promptHash: r.promptHash, entradaHash: r.entradaHash, ms: r.ms, intentos: r.intentos, veredictoPropuesto: r.veredictoPropuesto, aceptados: r.aceptados.length, descartados: r.descartados })),
			...(failure === undefined ? {} : { detalle: failure.message }),
		},
	};
	writeFileSync(reportPath(paths, huella), `${JSON.stringify(updated, null, 2)}\n`, { mode: 0o600 });
	return updated;
}
