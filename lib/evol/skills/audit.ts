import { readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { UserError } from "../errors.ts";
import { sha256 } from "../hash.ts";
import { packageVersion } from "../paths.ts";
import { DECLARATION_FILE, dependencyFindings, exceeds, inferCapabilities, isEmptyCap, normalizeDeclaration, scanDangerous, scanInjection } from "./analyze.ts";
import type { Declaracion } from "./analyze.ts";
import { checkSkill } from "./check.ts";
import { snapshotBase, type SkillsPaths } from "./dirs.ts";
import { gatherFolder, gatherZip, inventoryFindings, languageOf } from "./inventory.ts";
import type { Entry } from "./inventory.ts";
import { huellaDe, readSkill } from "./model.ts";
import { noOptionalTools, runOptionalTools, type OptionalToolsProvider } from "./optional-tools.ts";
import { fetchRemote, parseRemote } from "./remote.ts";
import { finding, verdictOf } from "./report.ts";
import type { AuditFinding, AuditReport, Capacidades, ToolReport } from "./report.ts";
import { verifySnapshot, writeSnapshot } from "./snapshot.ts";
import { runDependencyAudit, runGitleaks, runSemgrep } from "./tools.ts";

export interface AuditOptions {
	paths: SkillsPaths;
	/** The person says the skill is their own: its scripts are not required to declare capabilities. */
	propia?: boolean;
	/** A declaration the person confirmed, in the same format as capacidades.json. */
	capacidades?: Declaracion;
	/** Tests only: lets `file://` stand in for a remote. */
	allowFileRemote?: boolean;
	/** The recommended tools (E4c); none by default. */
	optionalTools?: OptionalToolsProvider;
}

export interface AuditOutcome {
	report: AuditReport;
	informe: string | null;
	cuarentena: string | null;
}

/** Rules of `check` that are about the files themselves; the audit has stricter versions of the rest. */
const FROM_CHECK = new Set(["carpeta", "frontmatter", "nombre", "descripcion", "secretos", "herencia", "scripts", "red", "tamano"]);

function describe(extra: Capacidades): string {
	return (["red", "escribe", "comandos", "entorno"] as const)
		.filter((k) => extra[k].length > 0)
		.map((k) => `${k}: ${extra[k].join(", ")}`)
		.join(" · ");
}

export function parseDeclaration(raw: string, source: string): Declaracion {
	let json: unknown;
	try {
		json = JSON.parse(raw);
	} catch (e) {
		throw new UserError("skills.declaration.not_json", { file: source, detail: (e as Error).message });
	}
	const result = normalizeDeclaration(json);
	if ("detail" in result) throw new UserError("skills.declaration.invalid", { file: source, detail: result.detail });
	return result.value;
}

function dedupe(findings: AuditFinding[]): AuditFinding[] {
	const seen = new Set<string>();
	return findings.filter((f) => {
		const key = `${f.regla}|${f.nivel}|${f.archivo ?? ""}|${f.codigo}|${JSON.stringify(f.params ?? {})}`;
		if (seen.has(key)) return false;
		seen.add(key);
		return true;
	});
}

/**
 * Pass 1 of the audit: rules, no model. It reads a skill into memory, writes an immutable copy to the quarantine,
 * looks at it without running anything, and leaves a report next to the copy. It never approves: only a person does,
 * and only after pass 2.
 */
export function auditSkill(origen: string, options: AuditOptions): AuditOutcome {
	const { paths } = options;
	const findings: AuditFinding[] = [];
	let tipo: AuditReport["origen"]["tipo"];
	let ref = origen;
	let sha: string | undefined;
	let nombre: string;
	let entries: Entry[];
	let cleanup = (): void => {};

	const remote = parseRemote(origen, { allowFile: options.allowFileRemote === true });
	if (remote) {
		const fetched = fetchRemote(remote, { allowFile: options.allowFileRemote === true });
		cleanup = fetched.cleanup;
		tipo = "remoto";
		ref = remote.url;
		sha = remote.sha;
		nombre = basename(remote.url).replace(/\.git$/, "");
		const gathered = gatherFolder(fetched.dir);
		entries = gathered.entries;
		findings.push(...gathered.findings);
	} else {
		const path = resolve(origen);
		let info;
		try {
			info = statSync(path);
		} catch {
			throw new UserError("skills.audit.not_found", { path });
		}
		if (info.isDirectory()) {
			tipo = "carpeta";
			nombre = basename(path);
			const gathered = gatherFolder(path);
			entries = gathered.entries;
			findings.push(...gathered.findings);
		} else if (info.isFile() && /\.zip$/i.test(path)) {
			tipo = "zip";
			const gathered = gatherZip(readFileSync(path));
			nombre = gathered.nombre ?? basename(path).replace(/\.zip$/i, "");
			entries = gathered.entries;
			findings.push(...gathered.findings);
		} else throw new UserError("skills.audit.bad_origin");
	}

	const baseReport = {
		version: 1 as const,
		fecha: new Date().toISOString(),
		evol: packageVersion(),
		skill: nombre,
		origen: { tipo, ref, ...(sha ? { sha } : {}), propia: options.propia === true },
	};

	try {
		// An input that cannot even be read (an unsafe .zip) is a BLOCK with no copy to keep.
		if (entries.length === 0) {
			if (findings.length === 0) findings.push(finding("vacia", "bloqueo", "skills.f.empty"));
			const report: AuditReport = {
				...baseReport,
				huella: "",
				veredicto: "block",
				hallazgos: dedupe(findings),
				herramientas: {},
				inventario: { archivos: 0, bytes: 0, scripts: [] },
				capacidades: { fuente: null, declaradas: null, inferidas: {}, propuesta: null },
				pasadas: { reglas: "hecha", subproceso: "pendiente" },
			};
			return { report, informe: null, cuarentena: null };
		}

		const huella = huellaDe(entries.map((e) => ({ ruta: e.ruta, sha256: sha256(e.data) })));
		const skillDir = writeSnapshot(paths, entries, huella);
		const base = snapshotBase(paths, huella);
		// The copy always lives in a folder called «skill»; what has to match `name` is the folder it came from.
		const skill = { ...readSkill(skillDir), id: nombre };

		// Pass 1, rules
		for (const r of checkSkill(skill).hallazgos) {
			if (r.nivel !== "ok" && FROM_CHECK.has(r.regla)) findings.push(finding(r.regla, r.nivel === "error" ? "bloqueo" : "aviso", r.codigo, r.params, r.archivo));
		}
		findings.push(...inventoryFindings(entries), ...scanDangerous(entries), ...scanInjection(entries));
		const deps = dependencyFindings(entries);
		findings.push(...deps.findings);

		const fm = skill.frontmatter;
		const hasOrigin = (typeof fm["origin"] === "string" || typeof fm["source"] === "string" || typeof fm["repository"] === "string") && typeof fm["license"] === "string";
		if (options.propia !== true && !hasOrigin) findings.push(finding("procedencia", "aviso", "skills.f.no_provenance"));

		// Capabilities of the scripts
		const scripts = entries.filter((e) => !e.data.includes(0) && languageOf(e.ruta, e.data.toString("utf8")) !== null);
		const inferidas: Record<string, Capacidades> = {};
		for (const s of scripts) {
			const cap = inferCapabilities(s.ruta, s.data.toString("utf8"));
			if (cap) inferidas[s.ruta] = cap;
		}
		let declaradas: Record<string, Capacidades> | null = null;
		let fuente: "autor" | "persona" | null = null;
		const authorFile = entries.find((e) => e.ruta === DECLARATION_FILE);
		if (authorFile) {
			try {
				declaradas = parseDeclaration(authorFile.data.toString("utf8"), DECLARATION_FILE).scripts;
				fuente = "autor";
			} catch (e) {
				if (!(e instanceof UserError)) throw e;
				findings.push(finding("capacidades", "bloqueo", e.code, e.params, DECLARATION_FILE));
			}
		}
		if (options.capacidades) {
			declaradas = { ...(declaradas ?? {}), ...options.capacidades.scripts };
			fuente = "persona";
		}
		let propuesta: Record<string, Capacidades> | null = null;
		if (options.propia !== true) {
			for (const [ruta, cap] of Object.entries(inferidas)) {
				const decl = declaradas?.[ruta];
				if (!decl) {
					findings.push(finding("capacidades", "bloqueo", "skills.f.cap_undeclared", undefined, ruta));
					(propuesta ??= {})[ruta] = cap;
					continue;
				}
				const extra = exceeds(cap, decl);
				if (!isEmptyCap(extra)) {
					findings.push(finding("capacidades", "bloqueo", "skills.f.cap_exceeds", { extra: describe(extra) }, ruta));
					(propuesta ??= {})[ruta] = cap;
				}
				if (decl.red.includes("*")) findings.push(finding("capacidades", "aviso", "skills.f.cap_open_network", undefined, ruta));
			}
			for (const ruta of Object.keys(declaradas ?? {})) {
				if (!(ruta in inferidas)) findings.push(finding("capacidades", "aviso", "skills.f.cap_no_script", undefined, ruta));
			}
		}

		// External tools; a required one that cannot run leaves the skill «no auditada»
		const herramientas: Record<string, ToolReport> = {};
		const g = runGitleaks(skillDir);
		const s = runSemgrep(skillDir);
		herramientas["gitleaks"] = g.report;
		herramientas["semgrep"] = s.report;
		findings.push(...g.findings, ...s.findings);
		if (deps.ecosystems.size > 0) {
			const d = runDependencyAudit(skillDir, entries, deps.ecosystems);
			Object.assign(herramientas, d.reports);
			findings.push(...d.findings);
		}
		// The recommended tools only add warnings: the loop below is about the required ones.
		const optional = runOptionalTools(skillDir, options.optionalTools ?? noOptionalTools);
		findings.push(...optional.findings);
		let incomplete = false;
		for (const [name, r] of Object.entries(herramientas)) {
			if (r.estado === "falta" || r.estado === "fallo") {
				incomplete = true;
				findings.push(finding("herramientas", "aviso", "skills.f.tool_unavailable", { tool: name, why: r.estado }));
			}
		}

		if (!verifySnapshot(skillDir, huella)) findings.push(finding("integridad", "bloqueo", "skills.f.snapshot_changed"));

		const hallazgos = dedupe(findings);
		const report: AuditReport = {
			...baseReport,
			huella,
			veredicto: verdictOf(hallazgos, incomplete),
			hallazgos,
			herramientas: { ...herramientas, ...optional.reports },
			inventario: { archivos: entries.length, bytes: entries.reduce((n, e) => n + e.data.length, 0), scripts: scripts.map((e) => e.ruta).sort() },
			capacidades: { fuente, declaradas, inferidas, propuesta },
			pasadas: { reglas: "hecha", subproceso: "pendiente" },
		};
		const informe = join(base, "informe.json");
		writeFileSync(informe, `${JSON.stringify(report, null, 2)}\n`, { mode: 0o600 });
		return { report, informe, cuarentena: skillDir };
	} finally {
		cleanup();
	}
}
