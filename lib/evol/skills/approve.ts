// Approving a skill is a human act at a terminal (D22, D27). This module checks what an audit must have done, shows
// what the person is accepting and records the approval against the exact bytes audited and the capabilities found.
// It never decides by itself: a `confirm` supplied by the terminal layer types the skill's name. The agent has no
// path to it (the Pi tools of the integration only read).
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { UserError } from "../errors.ts";
import { t } from "../i18n.ts";
import { snapshotBase, type SkillsPaths } from "./dirs.ts";
import { gatherFolder, languageOf } from "./inventory.ts";
import { findSkill } from "./library.ts";
import { loadReport, reportPath } from "./reader/pass2.ts";
import { isTrusted } from "./reader/trust.ts";
import { findingText, verdictLabel } from "./report.ts";
import type { AuditFinding, Capacidades } from "./report.ts";
import { appendApproval, capabilitiesHash, readApprovals, type ApprovalKind } from "./store.ts";
import { verifySnapshot } from "./snapshot.ts";

/** What a person has to do at the terminal to approve; the real one types, a test hands in its own. */
export interface ApproveConfirm {
	approver: string;
	/** Throws unless the person typed the skill's name. */
	name(skill: string): Promise<void>;
	/** Throws unless the person accepted, in writing, the warnings that were shown. */
	warnings(findings: AuditFinding[]): Promise<void>;
}

const describeCap = (c: Capacidades): string =>
	(["red", "escribe", "comandos", "entorno"] as const)
		.filter((k) => c[k].length > 0)
		.map((k) => `${k}: ${c[k].join(", ")}`)
		.join(" · ") || t("skills.approve.nothing_special");

/** The scripts of two copies, compared. With `diff` for what changed; without it, only which files. */
export function scriptDiff(previousDir: string | null, currentDir: string): string[] {
	const scripts = (dir: string): Map<string, Buffer> =>
		new Map(gatherFolder(dir).entries.filter((e) => !e.data.includes(0) && languageOf(e.ruta, e.data.toString("utf8")) !== null).map((e) => [e.ruta, e.data]));
	const now = scripts(currentDir);
	if (previousDir === null) return [...now.keys()].sort().map((r) => `+ ${r} (${t("skills.approve.script_new")})`);
	const before = scripts(previousDir);
	const lines: string[] = [];
	const work = mkdtempSync(join(tmpdir(), "evol-diff-"));
	try {
		for (const ruta of [...new Set([...before.keys(), ...now.keys()])].sort()) {
			const a = before.get(ruta);
			const b = now.get(ruta);
			if (a && b && a.equals(b)) continue;
			if (!a) lines.push(`+ ${ruta} (${t("skills.approve.script_new")})`);
			else if (!b) lines.push(`- ${ruta} (${t("skills.approve.script_removed")})`);
			else {
				lines.push(`~ ${ruta} (${t("skills.approve.script_changed")})`);
				writeFileSync(join(work, "a"), a);
				writeFileSync(join(work, "b"), b);
				const d = spawnSync("diff", ["-u", "--label", "before", "--label", "after", join(work, "a"), join(work, "b")], { encoding: "utf8" });
				if (d.stdout) lines.push(...d.stdout.trimEnd().split("\n").slice(0, 60).map((l) => `    ${l}`));
			}
		}
	} finally {
		rmSync(work, { recursive: true, force: true });
	}
	return lines.length > 0 ? lines : [t("skills.approve.scripts_unchanged")];
}

export interface ApproveResult {
	estado: Exclude<ApprovalKind, "revocada">;
	huella: string;
}

export interface ApproveContext {
	paths: SkillsPaths;
	/** The library folder the skill lives in. */
	dir: string;
}

/**
 * A skill gets in only through a person at a terminal. A BLOCK cannot be overridden, a skill that is «no auditada»
 * cannot be approved, and neither can one whose reader never passed the self-test.
 */
export async function approveSkill(ctx: ApproveContext, name: string, confirm: ApproveConfirm, show: (line: string) => void, now: Date = new Date()): Promise<ApproveResult> {
	const { paths, dir } = ctx;
	const skill = findSkill(dir, name);
	if (skill.error) throw new UserError("skills.approve.broken", { skill: skill.id });
	const report = loadReport(paths, skill.huella);
	if (report.huella !== skill.huella) throw new UserError("skills.approve.report_mismatch");
	if (report.veredicto === "block") throw new UserError("skills.approve.blocked");
	if (report.veredicto === "no-auditada") throw new UserError("skills.approve.not_audited");
	if (report.pasadas.subproceso !== "hecha" || (report.subproceso?.lectores.length ?? 0) === 0) throw new UserError("skills.approve.no_second_pass");
	for (const l of report.subproceso?.lectores ?? [])
		if (!isTrusted(paths, l.id, l.modelo, l.promptHash)) throw new UserError("skills.approve.reader_untrusted", { reader: l.id });
	if (!verifySnapshot(join(snapshotBase(paths, skill.huella), "skill"), skill.huella)) throw new UserError("skills.audit.snapshot_changed");

	const previous = readApprovals(paths).get(skill.id);
	const previousDir = previous && previous.huella !== skill.huella && existsSync(join(snapshotBase(paths, previous.huella), "skill")) ? join(snapshotBase(paths, previous.huella), "skill") : null;

	show(t("skills.approve.header", { skill: skill.id, huella: `${skill.huella.slice(0, 16)}…`, verdict: verdictLabel(report.veredicto) }));
	show(t(report.origen.propia ? "skills.approve.origin_own" : "skills.approve.origin_third", { origin: report.origen.tipo }));
	const locales = Object.keys(skill.variantes);
	if (locales.length > 0) show(t("skills.approve.variants", { locales: locales.join(", ") }));
	for (const l of report.subproceso?.lectores ?? []) show(t("skills.approve.reader_line", { id: l.id, model: l.modelo, accepted: l.aceptados, discarded: l.descartados }));
	const warnings = report.hallazgos.filter((h) => h.nivel === "aviso");
	if (warnings.length > 0) {
		show(t("skills.approve.warnings"));
		for (const h of warnings) show(`  ! ${findingText(h)}${h.archivo ? ` (${h.archivo})` : ""}`);
	}
	const caps = Object.entries(report.capacidades.declaradas ?? report.capacidades.inferidas);
	if (caps.length > 0) {
		show(t("skills.approve.capabilities"));
		for (const [ruta, c] of caps) show(`  ${ruta}: ${describeCap(c)}`);
	}
	if (report.inventario.scripts.length > 0) {
		show(t("skills.approve.scripts_vs_last"));
		for (const l of scriptDiff(previousDir, join(snapshotBase(paths, skill.huella), "skill"))) show(`  ${l}`);
	}

	await confirm.name(skill.id);
	const accepted = warnings.length > 0;
	if (accepted) await confirm.warnings(warnings);

	// The person took time to read: what is approved must still be exactly what was shown.
	if (findSkill(dir, name).huella !== skill.huella) throw new UserError("skills.approve.changed_while_confirming");

	const estado = accepted ? "con-avisos" : "aprobada";
	appendApproval(paths, {
		skill: skill.id,
		estado,
		huella: skill.huella,
		capacidadesHash: capabilitiesHash(report.capacidades.inferidas),
		declaradas: report.capacidades.declaradas,
		fecha: now.toISOString(),
		informe: reportPath(paths, skill.huella),
		aprobadaPor: confirm.approver,
		avisosAceptados: accepted,
	});
	return { estado, huella: skill.huella };
}

/** Takes an approval back. Also a human act: the confirm types the skill's name. */
export async function revokeSkill(ctx: ApproveContext, name: string, motivo: string, confirm: Pick<ApproveConfirm, "approver" | "name">, now: Date = new Date()): Promise<void> {
	const { paths, dir } = ctx;
	const skill = findSkill(dir, name);
	const previous = readApprovals(paths).get(skill.id);
	if (!previous || previous.estado === "revocada") throw new UserError("skills.revoke.not_approved", { skill: skill.id });
	if (motivo.trim().length < 3) throw new UserError("skills.revoke.reason_required");
	await confirm.name(skill.id);
	appendApproval(paths, { ...previous, estado: "revocada", fecha: now.toISOString(), aprobadaPor: confirm.approver, motivo: motivo.trim() });
}
