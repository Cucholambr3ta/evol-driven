import type { Params } from "../../i18n/index.ts";
import { t } from "../i18n.ts";

export type Veredicto = "pass" | "warn" | "block" | "no-auditada";

/**
 * A finding is language-neutral: it carries a catalog key and its parameters, never translated text, so a report
 * written under one locale reads correctly under the other (D5).
 */
export interface AuditFinding {
	regla: string;
	nivel: "aviso" | "bloqueo";
	codigo: string;
	params?: Params;
	archivo?: string;
}

export function finding(regla: string, nivel: AuditFinding["nivel"], codigo: string, params?: Params, archivo?: string): AuditFinding {
	return { regla, nivel, codigo, ...(params ? { params } : {}), ...(archivo ? { archivo } : {}) };
}

/** The text of a finding, in the current locale. A reader's finding is assembled from pieces so its parts follow the locale. */
export function findingText(f: AuditFinding): string {
	if (f.codigo === "skills.f.reader") {
		const p = f.params ?? {};
		return t("skills.f.reader", {
			reader: String(p["reader"] ?? ""),
			capped: p["capped"] ? t("skills.f.reader_capped") : "",
			what: t(`skills.reader.cat.${String(p["category"] ?? "otro")}`),
			line: p["line"] ? t("skills.f.reader_line", { line: String(p["line"]) }) : "",
			own: p["own"] ? `: ${String(p["own"])}` : "",
			note: p["prohibits"] ? t("skills.f.reader_note") : "",
		});
	}
	return t(f.codigo, f.params);
}

export function toolText(r: ToolReport): string {
	return r.codigo ? t(r.codigo, r.params) : "";
}

export type ToolState = "ok" | "falta" | "fallo" | "no-aplica";

export interface ToolReport {
	estado: ToolState;
	version?: string;
	/** Why the tool did not run or failed, as a catalog key plus parameters. */
	codigo?: string;
	params?: Params;
}

export interface Capacidades {
	red: string[];
	escribe: string[];
	comandos: string[];
	entorno: string[];
}

export interface CapacidadesReport {
	/** Who wrote the declaration that was used. */
	fuente: "autor" | "persona" | null;
	declaradas: Record<string, Capacidades> | null;
	/** What the static analysis found each script doing. */
	inferidas: Record<string, Capacidades>;
	/** A declaration proposed from what was found, for a person to confirm. */
	propuesta: Record<string, Capacidades> | null;
}

export interface ReaderRunSummary {
	id: string;
	modelo: string;
	promptHash: string;
	entradaHash: string;
	ms: number;
	intentos: number;
	veredictoPropuesto: "pass" | "warn" | "block";
	aceptados: number;
	descartados: number;
}

export interface AuditReport {
	version: 1;
	fecha: string;
	evol: string;
	skill: string;
	huella: string;
	origen: { tipo: "carpeta" | "zip" | "remoto"; ref: string; sha?: string; propia: boolean };
	veredicto: Veredicto;
	hallazgos: AuditFinding[];
	herramientas: Record<string, ToolReport>;
	inventario: { archivos: number; bytes: number; scripts: string[] };
	capacidades: CapacidadesReport;
	/** Pass 1 (rules) is this report; pass 2 (the isolated reader) is added by the second pass. */
	pasadas: { reglas: "hecha"; subproceso: "pendiente" | "hecha" | "fallo" };
	subproceso?: { lectores: ReaderRunSummary[]; detalle?: string };
}

export function verdictLabel(v: Veredicto): string {
	return t(`skills.verdict.${v.replaceAll("-", "_")}`);
}

export function verdictOf(findings: AuditFinding[], incomplete: boolean): Veredicto {
	if (findings.some((f) => f.nivel === "bloqueo")) return "block";
	if (incomplete) return "no-auditada";
	return findings.some((f) => f.nivel === "aviso") ? "warn" : "pass";
}
