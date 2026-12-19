import type { Params } from "../../i18n/index.ts";
import { finding } from "./report.ts";
import type { AuditFinding, ToolReport } from "./report.ts";

/**
 * The recommended tools of pass 1 (shellcheck, bandit, osv-scanner, guarddog). They are optional (D8): when one is
 * missing or fails, the audit warns and carries on, and the skill is never left «no auditada» because of them (that
 * is only for gitleaks and semgrep).
 *
 * The runners themselves belong to the security stage (E4c). Until that stage is integrated the audit has no provider
 * and runs none of them, which its report states by listing no optional tool; a provider is injected, never guessed.
 */
export interface OptionalToolOutcome {
	herramienta: string;
	estado: ToolReport["estado"];
	version?: string;
	codigo?: string;
	params?: Params;
	/** Findings already mapped to audit findings (rule, level, catalog key). */
	hallazgos: AuditFinding[];
}

export type OptionalToolsProvider = (dir: string) => OptionalToolOutcome[];

export const noOptionalTools: OptionalToolsProvider = () => [];

export function runOptionalTools(dir: string, provider: OptionalToolsProvider = noOptionalTools): { reports: Record<string, ToolReport>; findings: AuditFinding[] } {
	const reports: Record<string, ToolReport> = {};
	const findings: AuditFinding[] = [];
	for (const outcome of provider(dir)) {
		reports[outcome.herramienta] = {
			estado: outcome.estado,
			...(outcome.version ? { version: outcome.version } : {}),
			...(outcome.codigo ? { codigo: outcome.codigo } : {}),
			...(outcome.params ? { params: outcome.params } : {}),
		};
		if (outcome.estado === "falta") findings.push(finding("herramientas-opcionales", "aviso", "skills.f.optional_missing", { tool: outcome.herramienta }));
		else if (outcome.estado === "fallo") findings.push(finding("herramientas-opcionales", "aviso", "skills.f.optional_failed", { tool: outcome.herramienta }));
		findings.push(...outcome.hallazgos);
	}
	return { reports, findings };
}
