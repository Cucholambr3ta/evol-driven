import { spawnSync } from "node:child_process";
import { existsSync, globSync, readFileSync, statSync } from "node:fs";
import { join, sep } from "node:path";
import YAML from "yaml";
import type { Artifact, Discipline, Format } from "./disciplines.ts";
import { appliesIn, verificationAppliesIn } from "./disciplines.ts";
import { t } from "./i18n.ts";
import type { Phase } from "./phases.ts";

export interface Finding {
	modulo: string;
	disciplina: string;
	mensaje: string;
	/** A warning is shown and recorded but does not stop anything; without a level it blocks. */
	nivel?: "bloqueo" | "aviso";
}

export type Verdict = "PASS" | "WARN" | "BLOCK";

export const isBlocking = (f: Finding): boolean => f.nivel !== "aviso";

/** BLOCK if anything blocks, WARN if there are only warnings, PASS if nothing is left to say. */
export function verdictOfFindings(findings: Finding[]): Verdict {
	if (findings.some(isBlocking)) return "BLOCK";
	return findings.length > 0 ? "WARN" : "PASS";
}

export type CommandRunner = (command: string, cwd: string) => { ok: boolean; output: string };

/**
 * Runs a project command (the ones the configuration declares). The configuration is part of what a person approves
 * (D43), so only approved commands reach here; the run is bounded in time and output.
 */
export const defaultRunner: CommandRunner = (command, cwd) => {
	const result = spawnSync(command, { cwd, shell: true, encoding: "utf8", timeout: 600_000, maxBuffer: 64 * 1024 * 1024 });
	const output = `${result.stdout ?? ""}${result.stderr ?? ""}`.trim().split("\n").slice(-15).join("\n");
	return { ok: result.status === 0, output };
};

/** Runs the security scan on a module and says what blocks it (nothing: it passes). Read-only on purpose. */
export type SecurityScanner = (moduleRoot: string) => string[];

export interface DocumentFinding {
	archivo: string;
	mensaje: string;
	nivel?: "bloqueo" | "aviso";
}

/** A document that lacks a section, or (`problema`) one that could not be read at all, which always blocks. */
export interface SectionFinding {
	archivo: string;
	seccion: string;
	motivo?: string;
	problema?: string;
}

/** Capabilities that other stages provide (documentation checks and the security scan: E4c). A missing one blocks, never passes. */
export interface VerifyProviders {
	documents?: (part: string, moduleRoot: string) => DocumentFinding[];
	/** Findings for documents matching `pattern` that lack a heading for any of `sections`. */
	sections?: (moduleRoot: string, files: string[], sections: { nombre: string; motivo?: string }[]) => SectionFinding[];
	securityScan?: SecurityScanner;
}

export interface VerifyContext {
	moduleName: string;
	/** Absolute root of the module; artifact paths are relative to it. */
	moduleRoot: string;
	phase: Phase;
	run?: CommandRunner;
	providers?: VerifyProviders;
}

/** Files matching `pattern` (relative to `cwd`), never descending into node_modules. */
export function matchFiles(pattern: string, cwd: string): string[] {
	if (!existsSync(cwd)) return [];
	const skip = (entry: string | { name: string }): boolean => (typeof entry === "string" ? entry.split(/[\\/]/).pop() : entry.name) === "node_modules";
	// always `/`: these names are signed, and must be the same on every system
	return globSync(pattern, { cwd, exclude: skip })
		.filter((rel) => statSync(join(cwd, rel)).isFile())
		.map((rel) => rel.split(sep).join("/"))
		.sort();
}

/**
 * Templates mark what the author still has to write; a gate must not pass over it. Exported so tests can refer to it:
 * the TDD discipline scans test files for this same marker, and a test file that writes it as plain text would flag itself.
 */
export const PLACEHOLDER_TEXT = "[[COMPLETAR]]";
const PLACEHOLDER = new RegExp(PLACEHOLDER_TEXT.replace(/[[\]]/g, "\\$&"));
const FEATURE_HEADER = /^\s*(Feature|Funcionalidad|Característica|Caracteristica)\s*:/m;
const FEATURE_SCENARIO = /^\s*(Scenario|Scenario Outline|Scenario Template|Escenario|Esquema del escenario)\s*:/m;

/** Returns a message if `content` is not valid for `format`, otherwise null. */
export function validateFormat(format: Format, content: string): string | null {
	if (content.trim() === "") return t("verify.empty");
	if (PLACEHOLDER.test(content)) return t("verify.placeholder", { marker: PLACEHOLDER_TEXT });
	switch (format) {
		case "json":
		case "avsc":
			try {
				JSON.parse(content);
				return null;
			} catch (error) {
				return t("verify.json_invalid", { detail: (error as Error).message });
			}
		case "yaml": {
			const doc = YAML.parseDocument(content);
			return doc.errors.length > 0 ? t("verify.yaml_invalid", { detail: doc.errors[0]?.message ?? "error" }) : null;
		}
		case "feature":
			return FEATURE_HEADER.test(content) ? null : t("verify.no_feature");
		case "puml":
			return /@startuml/i.test(content) ? null : t("verify.no_startuml");
		default:
			return null;
	}
}

const findingFor = (ctx: VerifyContext, d: Discipline) => (mensaje: string, nivel?: "bloqueo" | "aviso"): Finding => ({
	modulo: ctx.moduleName,
	disciplina: d.id,
	mensaje,
	...(nivel ? { nivel } : {}),
});

function checkArtifact(artifact: Artifact, ctx: VerifyContext, d: Discipline): Finding[] {
	const finding = findingFor(ctx, d);
	const files = matchFiles(artifact.patron, ctx.moduleRoot);
	const findings: Finding[] = [];
	if (files.length < artifact.min) findings.push(finding(t("verify.missing_artifact", { pattern: artifact.patron, min: artifact.min, found: files.length })));
	for (const rel of files) {
		const problem = validateFormat(artifact.formato, readFileSync(join(ctx.moduleRoot, rel), "utf8"));
		if (problem) findings.push(finding(t("verify.artifact_problem", { file: rel, problem })));
	}
	return findings;
}

const CRITICAL_OPEN = /^\s*[-*]\s*\[ \]\s*.*\b(CRITICAL|CR[IÍ]TIC[OA])\b/im;

/** A verification type that no `case` handles would verify nothing: this makes that a compile error. */
function unhandled(v: never): never {
	throw new Error(`verification not implemented: ${JSON.stringify(v)}`);
}

/** Verifies one discipline for one module in one phase. Returns the problems found. */
export function verifyDiscipline(d: Discipline, ctx: VerifyContext): Finding[] {
	if (!appliesIn(d, ctx.phase)) return [];
	const finding = findingFor(ctx, d);
	const unavailable = (capability: string) => finding(t("verify.provider_unavailable", { capability }));
	const findings: Finding[] = [];
	for (const artifact of d.artefactos) findings.push(...checkArtifact(artifact, ctx, d));

	for (const v of d.verificaciones) {
		if (!verificationAppliesIn(v, ctx.phase)) continue;
		switch (v.tipo) {
			case "contiene": {
				const file = join(ctx.moduleRoot, v.archivo);
				if (!existsSync(file)) break; // a missing file is already reported as a missing artifact
				if (!new RegExp(v.patron, v.flags).test(readFileSync(file, "utf8"))) findings.push(finding(v.mensaje));
				break;
			}
			case "escenarios": {
				for (const artifact of d.artefactos.filter((a) => a.formato === "feature")) {
					for (const rel of matchFiles(artifact.patron, ctx.moduleRoot)) {
						if (!FEATURE_SCENARIO.test(readFileSync(join(ctx.moduleRoot, rel), "utf8"))) findings.push(finding(t("verify.no_scenario", { file: rel })));
					}
				}
				break;
			}
			case "documentos": {
				const check = ctx.providers?.documents;
				if (!check) {
					findings.push(unavailable("documents"));
					break;
				}
				for (const h of check(v.comprobacion, ctx.moduleRoot)) findings.push(finding(`${h.archivo}: ${h.mensaje}`, h.nivel === "aviso" ? "aviso" : undefined));
				break;
			}
			case "secciones": {
				const check = ctx.providers?.sections;
				if (!check) {
					findings.push(unavailable("sections"));
					break;
				}
				for (const miss of check(ctx.moduleRoot, matchFiles(v.patron, ctx.moduleRoot), v.secciones)) {
					if (miss.problema !== undefined) {
						findings.push(finding(t("verify.unreadable", { file: miss.archivo, reason: miss.problema })));
						continue;
					}
					findings.push(finding(t("verify.no_section", { file: miss.archivo, section: miss.seccion, reason: miss.motivo ? `: ${miss.motivo}` : "" }), v.nivel));
				}
				break;
			}
			case "sqlPar": {
				for (const dir of globSync(v.base, { cwd: ctx.moduleRoot, exclude: () => false })) {
					if (!statSync(join(ctx.moduleRoot, dir)).isDirectory()) continue;
					for (const name of ["up.sql", "down.sql"]) {
						if (!existsSync(join(ctx.moduleRoot, dir, name))) findings.push(finding(t("verify.sql_missing", { dir, name })));
					}
				}
				break;
			}
			case "sinCriticos": {
				const file = join(ctx.moduleRoot, v.archivo);
				if (existsSync(file) && CRITICAL_OPEN.test(readFileSync(file, "utf8"))) findings.push(finding(t("verify.critical_open", { file: v.archivo })));
				break;
			}
			case "escaneoSeguridad": {
				const scan = ctx.providers?.securityScan;
				if (!scan) {
					findings.push(unavailable("security-scan"));
					break;
				}
				for (const reason of scan(ctx.moduleRoot)) findings.push(finding(t("verify.scan_reason", { reason })));
				break;
			}
			case "comando": {
				const result = (ctx.run ?? defaultRunner)(v.comando, ctx.moduleRoot);
				if (!result.ok) findings.push(finding(t("verify.command_failed", { command: v.comando, output: result.output ? `:\n${result.output}` : "" })));
				break;
			}
			default:
				return unhandled(v);
		}
	}
	return findings;
}

/** Every file (relative to `moduleRoot`) that the discipline's artifact patterns match. */
export function artifactFiles(d: Discipline, moduleRoot: string): string[] {
	const files = new Set<string>();
	for (const artifact of d.artefactos) for (const rel of matchFiles(artifact.patron, moduleRoot)) files.add(rel);
	return [...files].sort();
}
