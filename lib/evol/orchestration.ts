import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { readLog } from "./gate.ts";
import { t } from "./i18n.ts";
import { readLessons } from "./lessons.ts";
import { PHASES } from "./phases.ts";
import type { Phase } from "./phases.ts";
import { activeDisciplines, describePhase, verifyPhase } from "./pipeline.ts";
import type { PipelineContext } from "./pipeline.ts";
import { executionOf } from "./roles.ts";
import type { RoleId } from "./roles.ts";
import { isBlocking, verdictOfFindings } from "./verify.ts";
import type { Finding, Verdict } from "./verify.ts";

/**
 * Everything the orchestrator reads before it proposes anything. All of it is read-only: nothing here runs a command,
 * writes a file or moves the pipeline. Field names and codes are an interface for agents (stable), not visible text.
 */

export interface MissingArtifact {
	fase: Phase;
	modulo: string;
	disciplina: string;
	artefacto: string;
	problema: "falta" | "sin-completar";
	detalle: string;
}

export interface PrerequisiteReport {
	/** The phase asked about (the current one by default). */
	fase: Phase | "done";
	/** The phase whose artifacts have to exist first; null for the first phase. */
	anterior: Phase | null;
	/** True when nothing of the previous phase is missing. */
	listo: boolean;
	anteriorAprobada: boolean;
	faltan: MissingArtifact[];
}

/** What the previous phase should have left and has not: an artifact that does not exist, or that still carries `[[COMPLETAR]]`. */
export function prerequisites(ctx: PipelineContext, phase: Phase | "done" = ctx.state.currentPhase): PrerequisiteReport {
	if (phase === "done") return { fase: phase, anterior: null, listo: true, anteriorAprobada: true, faltan: [] };
	const index = PHASES.indexOf(phase);
	const anterior = index > 0 ? (PHASES[index - 1] ?? null) : null;
	if (anterior === null) {
		// the first phase of a second cycle onward is not trivially ready: it counts once this cycle's own retro is completed
		const approved = ctx.state.ciclo <= 1 || ctx.state.completed.some((c) => c.phase === "retro");
		return { fase: phase, anterior, listo: true, anteriorAprobada: approved, faltan: [] };
	}
	const faltan: MissingArtifact[] = [];
	for (const d of describePhase(ctx, anterior)) {
		for (const a of d.artefactos) {
			if (a.encontrados < a.min) faltan.push({ fase: anterior, modulo: d.module, disciplina: d.id, artefacto: a.patron, problema: "falta", detalle: t("orchestration.expected", { min: a.min, found: a.encontrados }) });
			else if (a.pendientes > 0) faltan.push({ fase: anterior, modulo: d.module, disciplina: d.id, artefacto: a.patron, problema: "sin-completar", detalle: t("orchestration.placeholders", { count: a.pendientes }) });
		}
	}
	return { fase: phase, anterior, listo: faltan.length === 0, anteriorAprobada: ctx.state.completed.some((c) => c.phase === anterior), faltan };
}

export interface PhaseDiscipline {
	modulo: string;
	id: string;
	nombre: string;
	/** The skill that applies the discipline, if the discipline names one. */
	skill: string | null;
	/** The role that applies it, and how that role runs (in the session or as a read-only subagent). */
	rol: RoleId;
	ejecucion: "en-linea" | "subagente";
	artefactos: { patron: string; formato: string; min: number }[];
	verificaciones: string[];
}

/** The disciplines active in a phase, with what each one expects and how it is checked. */
export function phaseDisciplines(ctx: PipelineContext, phase: Phase | "done" = ctx.state.currentPhase): { fase: Phase | "done"; disciplinas: PhaseDiscipline[] } {
	if (phase === "done") return { fase: phase, disciplinas: [] };
	return {
		fase: phase,
		disciplinas: activeDisciplines(ctx, phase).map(({ module, discipline }) => ({
			modulo: module.name,
			id: discipline.id,
			nombre: discipline.nombre,
			skill: discipline.skill ?? null,
			rol: discipline.rol,
			ejecucion: executionOf(discipline.rol),
			artefactos: discipline.artefactos.map((a) => ({ patron: a.patron, formato: a.formato, min: a.min })),
			verificaciones: discipline.verificaciones.map((v) => {
				switch (v.tipo) {
					case "contiene":
						return v.mensaje;
					case "comando":
						return t("orchestration.check.command", { command: v.comando });
					case "sinCriticos":
						return t("orchestration.check.no_critical", { file: v.archivo });
					case "sqlPar":
						return t("orchestration.check.sql_pair", { base: v.base });
					case "escenarios":
						return t("orchestration.check.scenarios");
					case "documentos":
						return t("orchestration.check.documents", { part: v.comprobacion });
					case "secciones":
						return t("orchestration.check.sections", { pattern: v.patron, sections: v.secciones.map((x) => x.nombre).join(", "), warn: v.nivel === "aviso" ? t("orchestration.check.warns") : "" });
					case "escaneoSeguridad":
						return t("orchestration.check.scan");
				}
			}),
		})),
	};
}

export interface LessonEntry {
	titulo: string;
	fecha: string | null;
	texto: string;
}

/** The lessons the project has written in `lecciones.md`, optionally only those that mention every word of `query`. */
export function lessonsOf(root: string, query?: string): { total: number; lecciones: LessonEntry[] } {
	const words = (query ?? "").toLowerCase().split(/\s+/).filter((w) => w.length > 2);
	// the date is in the heading («### Título — 2026-01-01»), which readLessons strips off the title
	const file = join(root, "lecciones.md");
	const dates = new Map<string, string>();
	if (existsSync(file)) for (const m of readFileSync(file, "utf8").matchAll(/^###\s+(.+?)\s+—\s+(\d{4}-\d{2}-\d{2})\s*$/gm)) if (m[1] && m[2]) dates.set(m[1], m[2]);
	const all = readLessons(root).map<LessonEntry>((l) => ({ titulo: l.titulo, fecha: dates.get(l.titulo) ?? null, texto: l.texto }));
	const lecciones = words.length === 0 ? all : all.filter((l) => words.every((w) => `${l.titulo} ${l.texto}`.toLowerCase().includes(w)));
	return { total: all.length, lecciones };
}

export type Momento = "inicio" | "fin";

export interface Verification {
	fase: Phase | "done";
	momento: Momento;
	veredicto: Verdict;
	/** True when nothing blocks: warnings do not stop anything. */
	listo: boolean;
	problemas: Finding[];
}

/** Verification at the start of a phase: what the previous phase should have left, plus the signed overrides the project carries. */
export function verifyStart(ctx: PipelineContext): Finding[] {
	const phase = ctx.state.currentPhase;
	if (phase === "done") return [];
	const findings: Finding[] = prerequisites(ctx, phase).faltan.map((m) => ({
		modulo: m.modulo,
		disciplina: m.disciplina,
		nivel: "bloqueo",
		mensaje: t(m.problema === "falta" ? "orchestration.start.missing" : "orchestration.start.unfinished", { phase: m.fase, artifact: m.artefacto, detail: m.detalle }),
	}));
	for (const entry of readLog(ctx.root)) {
		if (entry.phase === "plan" && entry.anulacion && entry.action === "approved") {
			findings.push({ modulo: "-", disciplina: "PLAN", nivel: "aviso", mensaje: `${entry.anulacion} (${entry.approver}, ${entry.timestamp.slice(0, 10)})` });
		}
	}
	return findings;
}

/** PASS, WARN or BLOCK for the start or the end of the current phase. Read-only for the pipeline: it changes nothing. */
export async function verification(ctx: PipelineContext, momento: Momento = "fin"): Promise<Verification> {
	const phase = ctx.state.currentPhase;
	if (phase === "done") return { fase: phase, momento, veredicto: "PASS", listo: true, problemas: [] };
	const problemas = momento === "inicio" ? verifyStart(ctx) : await verifyPhase(ctx, phase);
	return { fase: phase, momento, veredicto: verdictOfFindings(problemas), listo: !problemas.some(isBlocking), problemas };
}
