// The external tools the audit leans on (D8): optional by nature, detected at run time, never installed here. If one
// that is required (gitleaks, semgrep) is missing or fails, the skill is «no auditada»: an audit that could not run
// must never read as an approval. Tests point each tool to a stub with EVOL_DRIVEN_TOOL_<NAME> (empty = not installed).
import { spawnSync as spawnDirect } from "node:child_process";
import type { SpawnSyncReturns } from "node:child_process";
import { accessSync, constants, cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, isAbsolute, join, relative, resolve } from "node:path";
import type { Params } from "../../i18n/index.ts";
import { packageRoot } from "../paths.ts";
import { launcher } from "../process.ts";
import type { Ecosystem } from "./analyze.ts";
import type { Entry } from "./inventory.ts";
import { finding } from "./report.ts";
import type { AuditFinding, ToolReport } from "./report.ts";

export type ToolName = "gitleaks" | "semgrep" | "npm" | "pip-audit" | "osv-scanner" | "bandit" | "shellcheck" | "guarddog";

export const INSTALL_HINT: Record<ToolName, string> = {
	gitleaks: "https://github.com/gitleaks/gitleaks",
	semgrep: "https://semgrep.dev/docs/getting-started",
	npm: "https://nodejs.org",
	"pip-audit": "https://pypi.org/project/pip-audit",
	"osv-scanner": "https://google.github.io/osv-scanner",
	bandit: "https://bandit.readthedocs.io",
	shellcheck: "https://www.shellcheck.net",
	guarddog: "https://github.com/DataDog/guarddog",
};

/** `spawnSync` through the launcher: on Windows a stand-in or tool that is a script runs through its interpreter. */
const spawnSync = ((bin: string, args: string[], options: object) => {
	const l = launcher(bin, args);
	return spawnDirect(l.bin, l.args, options);
}) as typeof spawnDirect;

const envName = (name: string): string => `EVOL_DRIVEN_TOOL_${name.toUpperCase().replaceAll("-", "_")}`;

export function toolPath(name: ToolName, env: NodeJS.ProcessEnv = process.env): string | null {
	const override = env[envName(name)];
	const candidates: string[] =
		override !== undefined
			? override === ""
				? []
				: [override]
			: (env["PATH"] ?? "").split(delimiter).map((d) => join(d, name));
	// Windows finds a program by its extension: `gitleaks` is `gitleaks.exe`
	if (override === undefined && process.platform === "win32") for (const c of [...candidates]) candidates.push(`${c}.exe`);
	for (const candidate of candidates) {
		try {
			accessSync(candidate, constants.X_OK);
			return candidate;
		} catch {
			/* try the next one */
		}
	}
	return null;
}

export const missing = (name: ToolName): ToolReport => ({ estado: "falta", codigo: "skills.tool.missing", params: { tool: name, hint: INSTALL_HINT[name] } });
export const failed = (codigo: string, params: Params = {}, version?: string): ToolReport => ({
	estado: "fallo",
	codigo,
	params,
	...(version ? { version } : {}),
});

export function versionOf(bin: string, args: string[]): string | undefined {
	const r = spawnSync(bin, args, { encoding: "utf8", timeout: 20_000 });
	return r.status === 0 ? (r.stdout.trim().split("\n")[0] ?? undefined) : undefined;
}

export interface ToolRun {
	report: ToolReport;
	findings: AuditFinding[];
}

export function runGitleaks(dir: string): ToolRun {
	const bin = toolPath("gitleaks");
	if (!bin) return { report: missing("gitleaks"), findings: [] };
	const version = versionOf(bin, ["version"]);
	const work = mkdtempSync(join(tmpdir(), "evol-gitleaks-"));
	try {
		const file = join(work, "report.json");
		// The skill must not choose what is ignored: its own .gitleaks.toml, .gitleaksignore and «gitleaks:allow»
		// comments would let it hide a secret from the audit.
		const config = join(work, "gitleaks.toml");
		writeFileSync(config, "[extend]\nuseDefault = true\n");
		const noIgnores = join(work, "no-ignores");
		mkdirSync(noIgnores);
		const r = spawnSync(
			bin,
			["dir", dir, "--config", config, "--gitleaks-ignore-path", noIgnores, "--ignore-gitleaks-allow", "--redact", "--report-format", "json", "--report-path", file, "--no-banner", "--exit-code", "2"],
			{ encoding: "utf8", timeout: 120_000 },
		);
		if (r.error || (r.status !== 0 && r.status !== 2))
			return { report: r.error ? failed("skills.tool.spawn_error", { detail: r.error.message }, version) : failed("skills.tool.exit_code", { code: String(r.status) }, version), findings: [] };
		let leaks: { RuleID?: string; File?: string; StartLine?: number }[] = [];
		try {
			const raw = readFileSync(file, "utf8").trim();
			leaks = raw === "" ? [] : (JSON.parse(raw) as typeof leaks);
		} catch {
			if (r.status === 2) return { report: failed("skills.tool.unreadable_report", {}, version), findings: [] };
		}
		// never print the secret itself: only the rule, the file and the line
		const findings: AuditFinding[] = leaks.map((l) =>
			finding("gitleaks", "bloqueo", l.StartLine ? "skills.f.gitleaks_line" : "skills.f.gitleaks", { rule: l.RuleID ?? "?", line: l.StartLine ?? 0 }, isAbsolute(l.File ?? "") ? relative(dir, l.File ?? "") : (l.File ?? "")),
		);
		return { report: { estado: "ok", ...(version ? { version } : {}) }, findings };
	} finally {
		rmSync(work, { recursive: true, force: true });
	}
}

/** Languages the local rules cover: every file of these that semgrep does not report as scanned is a gap. */
const SEMGREP_FILES = /\.(py|js|jsx|mjs|cjs|ts|tsx|mts|cts)$/i;

/** The product's own rules: semgrep runs with exactly these, offline, instead of the registry's (`--config auto` needs the network and sends data). */
export function semgrepRulesDir(): string {
	return join(packageRoot(), "rules", "semgrep");
}

function filesUnder(dir: string, base = ""): string[] {
	return readdirSync(join(dir, base)).flatMap((name) => {
		const rel = base ? `${base}/${name}` : name;
		return statSync(join(dir, rel)).isDirectory() ? filesUnder(dir, rel) : [rel];
	});
}

function errorKind(e: { type?: unknown; code?: number }): string {
	const type = Array.isArray(e.type) ? e.type[0] : e.type;
	const parts = [typeof type === "string" ? type : "", e.code !== undefined ? `code ${e.code}` : ""];
	const text = parts.filter((p) => p !== "").join(", ");
	return text === "" ? "" : ` (${text})`;
}

/**
 * Static analysis of the scripts with the product's local rules. Two traps are closed on purpose: semgrep skips
 * folders such as `tests/` unless the scanned folder carries its own `.semgrepignore` (so it scans a temporary copy
 * with an empty one), and it reports which files it really read, so any script it did not read is a failure, not a
 * pass. EVOL_DRIVEN_SEMGREP_CONFIG adds rule sets (for example `p/security-audit`), at the price of the network.
 */
export function runSemgrep(dir: string, rulesDir: string = semgrepRulesDir()): ToolRun {
	const bin = toolPath("semgrep");
	if (!bin) return { report: missing("semgrep"), findings: [] };
	const version = versionOf(bin, ["--version"]);
	const work = mkdtempSync(join(tmpdir(), "evol-semgrep-"));
	try {
		const scan = join(work, "skill");
		cpSync(dir, scan, { recursive: true, verbatimSymlinks: true });
		writeFileSync(join(scan, ".semgrepignore"), "");
		const extra = (process.env["EVOL_DRIVEN_SEMGREP_CONFIG"] ?? "").split(",").map((c) => c.trim()).filter((c) => c !== "");
		const configs = [rulesDir, ...extra].flatMap((c) => ["--config", c]);
		type Semgrep = {
			results?: { check_id?: string; path?: string; start?: { line?: number }; extra?: { severity?: string; message?: string } }[];
			errors?: { level?: string; message?: string; path?: string; type?: unknown; code?: number }[];
			paths?: { scanned?: string[] };
		};
		const once = (): { r: SpawnSyncReturns<string>; parsed: Semgrep | null } => {
			const r = spawnSync(bin, ["scan", ...configs, "--json", "--quiet", "--metrics", "off", "--disable-version-check", scan], {
				encoding: "utf8",
				timeout: 300_000,
				maxBuffer: 64 * 1024 * 1024,
				env: { ...process.env, SEMGREP_SEND_METRICS: "off", SEMGREP_ENABLE_VERSION_CHECK: "0" },
			});
			try {
				return { r, parsed: JSON.parse(r.stdout) as Semgrep };
			} catch {
				return { r, parsed: null };
			}
		};
		const failing = (parsed: Semgrep | null): boolean => (parsed?.errors ?? []).some((e) => e.level === "error" || e.level === undefined);
		let { r, parsed } = once();
		// The engine sometimes fails on its own, with an error that names no file, and does not on the next run. One
		// retry is safe: only a clean second run counts, and a second failure leaves the skill «no auditada».
		const engineOnly = (p: Semgrep | null): boolean => p !== null && failing(p) && (p.errors ?? []).every((e) => !e.path);
		if (!r.error && engineOnly(parsed)) ({ r, parsed } = once());
		if (r.error) return { report: failed("skills.tool.spawn_error", { detail: r.error.message }, version), findings: [] };
		if (parsed === null) return { report: failed("skills.tool.unreadable_report_code", { code: String(r.status) }, version), findings: [] };
		const broken = (parsed.errors ?? []).filter((e) => e.level === "error" || e.level === undefined);
		if (broken.length > 0) {
			const names = broken
				.map((e) => `${(e.path ? relative(scan, resolve(e.path)) : (e.message ?? "?")).split("\n")[0]}${errorKind(e)}`)
				.slice(0, 3)
				.join(", ");
			return { report: failed("skills.tool.semgrep_broken", { files: names }, version), findings: [] };
		}
		const scanned = new Set((parsed.paths?.scanned ?? []).map((p) => relative(scan, resolve(p))));
		const unread = filesUnder(scan).filter((f) => SEMGREP_FILES.test(f) && !scanned.has(f));
		if (unread.length > 0) return { report: failed("skills.tool.semgrep_unread", { count: unread.length, files: unread.slice(0, 3).join(", ") }, version), findings: [] };
		const findings: AuditFinding[] = [];
		for (const hit of parsed.results ?? []) {
			const severity = (hit.extra?.severity ?? "").toUpperCase();
			if (severity === "INFO") continue;
			findings.push(
				finding("semgrep", severity === "ERROR" ? "bloqueo" : "aviso", "skills.f.semgrep", { rule: (hit.check_id ?? "?").replace(/^.*\./, ""), message: (hit.extra?.message ?? "").split("\n")[0]?.slice(0, 160) ?? "" }, relative(scan, resolve(hit.path ?? "")) || (hit.path ?? "")),
			);
		}
		return { report: { estado: "ok", ...(version ? { version } : {}) }, findings };
	} finally {
		rmSync(work, { recursive: true, force: true });
	}
}

const NODE_AUDITABLE = /(^|\/)(package-lock\.json|npm-shrinkwrap\.json)$/;

/** Vulnerability scan of the dependencies the skill declares. Needs the network (the advisory databases). */
export function runDependencyAudit(dir: string, entries: Entry[], ecosystems: Set<Ecosystem>): { reports: Record<string, ToolReport>; findings: AuditFinding[] } {
	const reports: Record<string, ToolReport> = {};
	const findings: AuditFinding[] = [];
	const dirOf = (p: string): string => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");

	if (ecosystems.has("node")) {
		const locks = entries.filter((e) => NODE_AUDITABLE.test(e.ruta));
		const bin = toolPath("npm");
		if (locks.length === 0) reports["npm"] = failed("skills.tool.no_npm_lock");
		else if (!bin) reports["npm"] = missing("npm");
		else {
			const version = versionOf(bin, ["--version"]);
			reports["npm"] = { estado: "ok", ...(version ? { version } : {}) };
			for (const lock of locks) {
				const r = spawnSync(bin, ["audit", "--json", "--package-lock-only"], { cwd: join(dir, dirOf(lock.ruta)), encoding: "utf8", timeout: 120_000 });
				try {
					const out = JSON.parse(r.stdout) as { vulnerabilities?: Record<string, { severity?: string }>; error?: unknown };
					if (out.error) throw new Error("npm audit failed");
					for (const [pkg, v] of Object.entries(out.vulnerabilities ?? {})) {
						const high = v.severity === "high" || v.severity === "critical";
						findings.push(finding("vulnerabilidades", high ? "bloqueo" : "aviso", "skills.f.vulnerable", { name: pkg, severity: v.severity ?? "?" }, lock.ruta));
					}
				} catch {
					reports["npm"] = failed("skills.tool.audit_unreadable", { tool: "npm audit" }, reports["npm"]?.version);
				}
			}
		}
	}

	if (ecosystems.has("python")) {
		const reqs = entries.filter((e) => /(^|\/)requirements[\w.-]*\.txt$/.test(e.ruta));
		const bin = toolPath("pip-audit");
		if (reqs.length === 0) reports["pip-audit"] = { estado: "no-aplica", codigo: "skills.tool.no_requirements" };
		else if (!bin) reports["pip-audit"] = missing("pip-audit");
		else {
			const version = versionOf(bin, ["--version"]);
			reports["pip-audit"] = { estado: "ok", ...(version ? { version } : {}) };
			for (const req of reqs) {
				const r = spawnSync(bin, ["-r", join(dir, req.ruta), "--no-deps", "--disable-pip", "-f", "json"], { encoding: "utf8", timeout: 180_000 });
				try {
					const out = JSON.parse(r.stdout) as { dependencies?: { name?: string; vulns?: unknown[] }[] };
					for (const dep of out.dependencies ?? []) {
						if ((dep.vulns ?? []).length > 0) findings.push(finding("vulnerabilidades", "bloqueo", "skills.f.vulnerable_count", { name: dep.name ?? "?", count: (dep.vulns ?? []).length }, req.ruta));
					}
				} catch {
					reports["pip-audit"] = failed("skills.tool.audit_unreadable", { tool: "pip-audit" }, reports["pip-audit"]?.version);
				}
			}
		}
	}
	return { reports, findings };
}
