import { t } from "./i18n.ts";
import { interrogationState } from "./interrogation.ts";
import { appendLog, readWork, setWorkState } from "./work-doc.ts";
import type { WorkHeader } from "./work-doc.ts";
import { verifyPhase } from "./pipeline.ts";
import type { PipelineContext } from "./pipeline.ts";
import type { Phase } from "./phases.ts";
import { isBlocking, verdictOfFindings } from "./verify.ts";
import type { Finding, Verdict } from "./verify.ts";
import { transition } from "./work-state.ts";

/**
 * Closing a piece of work inside an evol cycle (plan §6.6, steps 1-6). It runs the phase verification, validates the
 * artifacts through it and, in plan, the interrogation; then it leaves the work in LISTO_PARA_APROBACION or in
 * BLOQUEADO and STOPS. It never approves and never advances: those are `evol-driven approve` and `next`, a person's act.
 */

/** Disciplines whose warnings are never acceptable (plan §6.5): security, integrity, privacy and authorization. */
export const CRITICAL_DISCIPLINES: ReadonlySet<string> = new Set(["SecDD", "PrivacyDD"]);

export type CloseoutReason = "other_phase" | "pipeline_done" | "critical_warning" | "plan_not_interrogated";

export interface CloseoutReport {
	trabajo: WorkHeader;
	veredicto: Verdict;
	/** `listo` = the work waits for a person to approve the phase; `bloqueado` = something has to be fixed first. */
	resultado: "listo" | "bloqueado";
	hallazgos: Finding[];
	razones: CloseoutReason[];
}

/**
 * A WARN about a critical discipline is a BLOCK, and so is a plan that has no valid interrogation (T29): the signed
 * human override exists only at approval time, so an agent closing the work cannot count on it.
 */
export function classifyFindings(findings: Finding[], phase: Phase, planInterrogated: boolean): { findings: Finding[]; razones: CloseoutReason[] } {
	const razones = new Set<CloseoutReason>();
	const out = findings.map((f): Finding => {
		if (f.nivel !== "aviso") return f;
		if (CRITICAL_DISCIPLINES.has(f.disciplina)) {
			razones.add("critical_warning");
			return { ...f, nivel: "bloqueo" };
		}
		if (phase === "plan" && f.disciplina === "PLAN" && !planInterrogated) {
			razones.add("plan_not_interrogated");
			return { ...f, nivel: "bloqueo" };
		}
		return f;
	});
	return { findings: out, razones: [...razones] };
}

/** Closes the work `id`: verification, then LISTO_PARA_APROBACION or BLOQUEADO. Read-only on the pipeline and the gate. */
export async function closeout(ctx: PipelineContext, id: string): Promise<CloseoutReport> {
	const { header } = readWork(ctx.root, id);
	const phase = ctx.state.currentPhase;
	const stop = (razon: CloseoutReason, from: WorkHeader): CloseoutReport => {
		const trabajo = from.estado === "BLOQUEADO" ? from : setWorkState(ctx.root, id, "BLOQUEADO", "agente");
		appendLog(ctx.root, id, "cierre", `bloqueado: ${razon}`);
		return { trabajo, veredicto: "BLOCK", resultado: "bloqueado", hallazgos: [], razones: [razon] };
	};
	if (phase === "done") return stop("pipeline_done", header);
	// a request that belongs to another phase is blocked, not done in silence (plan §6.3)
	if (header.fase !== null && header.fase !== phase) return stop("other_phase", header);
	let work = header;
	// only work that is running (or already being verified) can be closed; any other state is refused, never skipped
	if (work.estado !== "EN_VERIFICACION") {
		transition(work.estado, "EN_VERIFICACION", "agente");
		work = setWorkState(ctx.root, id, "EN_VERIFICACION", "agente");
	}
	const raw = await verifyPhase(ctx, phase);
	const { findings, razones } = classifyFindings(raw, phase, phase !== "plan" || interrogationState(ctx).estado === "vigente");
	const veredicto = verdictOfFindings(findings);
	const blocked = findings.some(isBlocking);
	work = setWorkState(ctx.root, id, blocked ? "BLOQUEADO" : "LISTO_PARA_APROBACION", "agente");
	appendLog(ctx.root, id, "cierre", `${veredicto} · ${findings.filter(isBlocking).length} ${t("closeout.blocks")} · ${findings.length - findings.filter(isBlocking).length} ${t("closeout.warnings")}`);
	return { trabajo: work, veredicto, resultado: blocked ? "bloqueado" : "listo", hallazgos: findings, razones };
}
