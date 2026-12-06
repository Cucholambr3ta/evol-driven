import { verifyGate } from "./controller.ts";
import { findValidApproval, readLog } from "./gate.ts";
import { t } from "./i18n.ts";
import { interrogationState } from "./interrogation.ts";
import { currentArtifacts, controllerOf, describe } from "./pipeline.ts";
import type { PhaseOverview, PipelineContext } from "./pipeline.ts";
import { PHASES } from "./phases.ts";
import type { Phase } from "./phases.ts";

/** Codes, not text: they are shown through status.approval.<state> and handed to agents as they are. */
export type ApprovalState = "vigente" | "pendiente" | "obsoleta" | "no-verificable" | "no-integro";

export interface StatusReport extends PhaseOverview {
	project: string;
	adopted: Phase[];
	approval: { state: ApprovalState; detail?: string };
	/** Only while the plan is the current phase: whether it was interrogated (and the mark still holds). */
	interrogation?: "vigente" | "obsoleta" | "falta";
}

/** Read-only picture of the pipeline. Nothing is executed and nothing is written. */
export function statusReport(ctx: PipelineContext): StatusReport {
	const overview = describe(ctx);
	const report: StatusReport = {
		...overview,
		project: ctx.config.name,
		adopted: ctx.state.completed.filter((c) => c.adopted).map((c) => c.phase),
		approval: { state: "pendiente" },
	};
	if (overview.phase === "done") return report;
	const phase = overview.phase;
	if (phase === "plan") report.interrogation = interrogationState(ctx).estado;

	const verified = verifyGate(controllerOf(ctx));
	const log = readLog(ctx.root);
	if (!verified.ok) {
		// a project that never approved anything has no key yet and nothing to verify: it is simply pending
		if (verified.reason === "gate.key_missing") return { ...report, approval: { state: log.length === 0 ? "pendiente" : "no-verificable" } };
		return { ...report, approval: { state: "no-integro", detail: t(verified.reason as string, verified.params ?? {}) } };
	}
	if (findValidApproval(log, phase, currentArtifacts(ctx, phase), ctx.state.ciclo)) {
		report.approval = { state: "vigente" };
	} else if (log.some((e) => e.action === "approved" && e.phase === phase && (e.ciclo ?? 1) === ctx.state.ciclo)) {
		// only an approval of this cycle can have gone stale: the previous cycle's does not count at all
		report.approval = { state: "obsoleta" };
	}
	return report;
}

const approvalText = (state: ApprovalState): string => t(`status.approval.${state.replace("-", "_")}`);

/** One short line for an IDE's status bar: counts what still blocks the phase; with nothing pending, the approval state. */
export function renderStatusLine(report: StatusReport): string {
	if (report.phase === "done") return t("status.line.done");
	const pending = report.disciplines.reduce((sum, d) => sum + d.artefactos.reduce((s, a) => s + Math.max(0, a.min - a.encontrados) + a.pendientes, 0), 0);
	const summary = pending > 0 ? t("status.line.pending", { count: pending }) : approvalText(report.approval.state);
	return t("status.line", { phase: report.phase, summary });
}

export function renderStatus(report: StatusReport): string[] {
	const lines = [t("status.project", { name: report.project })];
	lines.push(t("status.pipeline", { phases: PHASES.map((p) => (report.adopted.includes(p) ? `~${p}` : report.completed.includes(p) ? `✓${p}` : p)).join(" → ") }));
	if (report.adopted.length > 0) lines.push(t("status.adopted_legend"));
	if (report.phase === "done") {
		lines.push(t("status.finished"));
		return lines;
	}
	lines.push(t("status.current_phase", { phase: report.phase }));
	if (report.disciplines.length === 0) lines.push(t("status.no_disciplines"));
	for (const d of report.disciplines) {
		lines.push(`  [${d.module}] ${d.id} — ${d.nombre}`);
		for (const a of d.artefactos) {
			const ok = a.encontrados >= a.min && a.pendientes === 0;
			const need = a.min === 0 ? t("status.optional") : `≥${a.min}`;
			const pending = a.pendientes > 0 ? t("status.with_placeholder", { count: a.pendientes }) : "";
			lines.push(`      ${ok ? "✓" : "✗"} ${a.patron}  ${t("status.found", { count: a.encontrados, need, pending })}`);
		}
	}
	if (report.interrogation) lines.push(t("status.plan_interrogated", { state: t(`status.interrogation.${report.interrogation}`) }));
	const detail = report.approval.detail && report.approval.state !== "obsoleta" ? ` — ${report.approval.detail}` : "";
	lines.push(t("status.approval_of", { phase: report.phase, state: approvalText(report.approval.state), detail }));
	return lines;
}

/** The agent-facing shape of the status: stable Spanish keys (they are an interface, not visible text). */
export function statusForAgents(report: StatusReport): Record<string, unknown> {
	return {
		proyecto: report.project,
		fase: report.phase,
		completadas: report.completed,
		adoptadas: report.adopted,
		disciplinas: report.disciplines.map((d) => ({ modulo: d.module, id: d.id, nombre: d.nombre, artefactos: d.artefactos })),
		aprobacion: { estado: report.approval.state, detalle: report.approval.detail ?? null },
		...(report.interrogation ? { planInterrogado: report.interrogation } : {}),
	};
}
