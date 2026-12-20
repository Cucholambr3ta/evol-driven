// `evol-driven doctor` (E10/T2, R12): one read-only look at everything the product depends on. It installs nothing,
// writes nothing and downloads nothing; the only network it touches is the loopback Engram server, and only to read
// its answer. Remote checks, if they ever exist, will be explicit. Secrets are never read into the report: for the gate
// key it says where it is and whether its mode is private, never what it contains.
//
// Every check is a catalog key plus parameters (D5); `--json` carries both, so a program can act on the key.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { controllerOf, loadContext } from "./pipeline.ts";
import { keyStatus, verifyGate } from "./controller.ts";
import { UserError } from "./errors.ts";
import { readLog, stateMatchesLog } from "./gate.ts";
import { journalScan } from "./journal.ts";
import { t } from "./i18n.ts";
import { checkEngramProject } from "./memory/project.ts";
import { packageRoot, findProjectRoot } from "./paths.ts";
import { protectedModeSupport } from "./protected.ts";
import type { ProtectedSupport } from "./protected.ts";
import { projectAgents } from "./agents/switch.ts";
import { toolStatuses } from "./setup-catalog.ts";
import type { ToolStatus } from "./setup-catalog.ts";
import { runBounded } from "./process.ts";
import type { Params } from "../i18n/index.ts";

export const MIN_NODE_MAJOR = 24;
export const PI_PEER_RANGE_MIN = "1.2.0";
/** The one Pi version the suites ran against (D44); any other works at the person's risk and doctor says so. */
export const PI_PINNED = "1.8.0";
export const DEFAULT_ENGRAM_PORT = 7437;

export type DoctorState = "ok" | "aviso" | "fallo" | "info";

export interface DoctorCheck {
	id: string;
	estado: DoctorState;
	/** Catalog key of the message and its parameters. */
	key: string;
	params?: Params;
}

export interface DoctorReport {
	checks: DoctorCheck[];
	/** False when any check failed (warnings and notes do not fail it). */
	healthy: boolean;
}

export interface EngramAnswer {
	reachable: boolean;
	/** True when `/compatibility` answered 200 with JSON. */
	contract?: boolean;
	/** Set instead of probing when the configured URL is not on the loopback interface. */
	skippedRemote?: string;
}

export interface DoctorProbes {
	env: NodeJS.ProcessEnv;
	cwd: string;
	platform: NodeJS.Platform;
	nodeVersion: string;
	home: string;
	protectedSupport: () => ProtectedSupport;
	engram: (env: NodeJS.ProcessEnv) => Promise<EngramAnswer>;
	tools: (env: NodeJS.ProcessEnv, home: string) => ToolStatus[];
	/** Version of the Pi package this product runs on, or null when it cannot be found. */
	piVersion: () => string | null;
	git: (cwd: string, env: NodeJS.ProcessEnv) => { available: boolean; insideRepo: boolean; dirty: boolean };
	readText: (path: string) => string | null;
	exists: (path: string) => boolean;
	/** Whether the optional native-review binary is installed. */
	reviewBinary: () => boolean;
}

/** The agent's home, as the launcher resolves it (`GENTLE_PI_AGENT_HOME`, then `PI_CODING_AGENT_DIR`, then `~/.pi/agent`). */
const agentHome = (env: NodeJS.ProcessEnv, home: string): string => env["GENTLE_PI_AGENT_HOME"] || env["PI_CODING_AGENT_DIR"] || join(home, ".pi", "agent");

/** Any installed copy of the optional review binary under the `.gentle-ai` folder, whatever its version; no version is assumed here. */
function reviewBinaryInstalled(): boolean {
	const base = join(packageRoot(), ".gentle-ai");
	try {
		return readdirSync(base).some((entry) => /^v\d/.test(entry) && (existsSync(join(base, entry, "gentle-ai")) || existsSync(join(base, entry, "gentle-ai.exe"))));
	} catch {
		return false;
	}
}

const readText = (path: string): string | null => {
	try {
		return readFileSync(path, "utf8");
	} catch {
		return null;
	}
};

/** Compares dotted versions numerically (pre-release suffixes are ignored); enough for a range floor. */
export function versionAtLeast(version: string, floor: string): boolean {
	const parts = (v: string) => v.split("-")[0].split(".").map((n) => Number.parseInt(n, 10) || 0);
	const a = parts(version);
	const b = parts(floor);
	for (let i = 0; i < Math.max(a.length, b.length); i++) {
		const x = a[i] ?? 0;
		const y = b[i] ?? 0;
		if (x !== y) return x > y;
	}
	return true;
}

function defaultPiVersion(): string | null {
	const root = packageRoot();
	const candidates = [join(root, "node_modules", "@earendil-works", "pi-coding-agent", "package.json"), join(dirname(root), "@earendil-works", "pi-coding-agent", "package.json")];
	for (const candidate of candidates) {
		const text = readText(candidate);
		if (!text) continue;
		try {
			const version = (JSON.parse(text) as { version?: unknown }).version;
			if (typeof version === "string") return version;
		} catch {
			/* next */
		}
	}
	return null;
}

async function defaultEngram(env: NodeJS.ProcessEnv): Promise<EngramAnswer> {
	const base = env["ENGRAM_URL"] || `http://127.0.0.1:${env["ENGRAM_PORT"] || DEFAULT_ENGRAM_PORT}`;
	let url: URL;
	try {
		url = new URL(base);
	} catch {
		return { reachable: false };
	}
	if (!["127.0.0.1", "localhost", "[::1]", "::1"].includes(url.hostname)) return { reachable: false, skippedRemote: url.hostname };
	try {
		const response = await fetch(new URL("/compatibility", url), { signal: AbortSignal.timeout(1500) });
		if (!response.ok) return { reachable: true, contract: false };
		try {
			await response.json();
			return { reachable: true, contract: true };
		} catch {
			return { reachable: true, contract: false };
		}
	} catch {
		return { reachable: false };
	}
}

/** `git status` would refresh the index (a write); `rev-parse` and `status` with optional locks off do not. */
function defaultGit(cwd: string, _env: NodeJS.ProcessEnv): { available: boolean; insideRepo: boolean; dirty: boolean } {
	const limits = { cwd, env: { GIT_OPTIONAL_LOCKS: "0" }, timeoutMs: 10_000, maxOutputBytes: 1024 * 1024 };
	const inside = runBounded("git", ["rev-parse", "--is-inside-work-tree"], limits);
	if (inside.status === null) return { available: false, insideRepo: false, dirty: false };
	if (inside.status !== 0) return { available: true, insideRepo: false, dirty: false };
	const status = runBounded("git", ["status", "--porcelain", "--untracked-files=no"], limits);
	return { available: true, insideRepo: true, dirty: status.status === 0 && status.stdout.trim() !== "" };
}

export function defaultProbes(cwd: string, env: NodeJS.ProcessEnv = process.env): DoctorProbes {
	return {
		env,
		cwd,
		platform: process.platform,
		nodeVersion: process.versions.node,
		home: homedir(),
		protectedSupport: () => protectedModeSupport(),
		engram: defaultEngram,
		tools: (e, h) => toolStatuses(undefined, h, e),
		piVersion: defaultPiVersion,
		git: defaultGit,
		readText,
		exists: existsSync,
		reviewBinary: reviewBinaryInstalled,
	};
}

const check = (id: string, estado: DoctorState, key: string, params?: Params): DoctorCheck => ({ id, estado, key, ...(params ? { params } : {}) });

function providerCheck(probes: DoctorProbes): DoctorCheck {
	const dir = agentHome(probes.env, probes.home);
	const text = probes.readText(join(dir, "settings.json"));
	if (text === null) return check("proveedor", "aviso", "doctor.provider_unset");
	try {
		const settings = JSON.parse(text) as { defaultProvider?: unknown; defaultModel?: unknown };
		if (typeof settings.defaultProvider === "string" && settings.defaultProvider !== "") {
			// Provider and model names only: credentials live elsewhere and are never read here.
			return check("proveedor", "ok", "doctor.provider_ok", { provider: settings.defaultProvider, model: typeof settings.defaultModel === "string" ? settings.defaultModel : "-" });
		}
	} catch {
		return check("proveedor", "aviso", "doctor.provider_unreadable");
	}
	return check("proveedor", "aviso", "doctor.provider_unset");
}

function projectChecks(root: string, probes: DoctorProbes): DoctorCheck[] {
	const out: DoctorCheck[] = [];
	let ctx: ReturnType<typeof loadContext>;
	try {
		const extra = probes.env["EVOL_DRIVEN_CONTROLLER_DIR"] ? { controllerDir: probes.env["EVOL_DRIVEN_CONTROLLER_DIR"] } : {};
		ctx = loadContext(root, extra);
	} catch (error) {
		if (!(error instanceof UserError)) throw error;
		return [check("proyecto", "fallo", "doctor.project_problem", { problem: error.message })];
	}
	out.push(check("proyecto", "ok", "doctor.project_ok", { phase: ctx.state.currentPhase, cycle: ctx.state.ciclo }));
	try {
		const list = projectAgents(ctx);
		out.push(check("agentes", "ok", "doctor.agents_ok", { count: list.filter((a) => a.activo).length, total: list.length }));
	} catch (error) {
		if (!(error instanceof UserError)) throw error;
		out.push(check("agentes", "fallo", "doctor.agents_problem", { problem: error.message }));
	}
	const memory = checkEngramProject(root, ctx.state.projectId);
	out.push(
		memory.ok
			? check("memoria-proyecto", "ok", "doctor.memory_project_ok", { project: memory.expected })
			: check("memoria-proyecto", "fallo", "doctor.memory_project_problem", { problem: t(memory.problem as string, { expected: memory.expected, actual: memory.actual ?? "-" }) }),
	);

	// The gate: the key (where, mode; never content), the chain, the anchor, and the state against the log.
	const controller = controllerOf(ctx);
	const key = keyStatus(controller);
	if (key.where === "missing") out.push(check("clave", "fallo", "doctor.key_missing"));
	else {
		out.push(check("clave", key.privateMode === false ? "aviso" : "ok", key.privateMode === false ? "doctor.key_open_mode" : "doctor.key_ok", { where: key.where }));
		const verdict = verifyGate(controller, { readOnly: true });
		out.push(
			verdict.ok
				? check("gate", "ok", verdict.anchored ? "doctor.gate_ok_anchored" : "doctor.gate_ok", { entries: verdict.entries ?? 0 })
				: check("gate", "fallo", "doctor.gate_problem", { reason: t(verdict.reason as string, { ...(verdict.params ?? {}), ...(verdict.seq !== undefined ? { seq: verdict.seq } : {}) }) }),
		);
		try {
			const entries = readLog(root);
			if (!stateMatchesLog(entries, ctx.state.currentPhase)) out.push(check("estado-gate", "fallo", "doctor.state_mismatch", { phase: ctx.state.currentPhase }));
		} catch {
			/* an unreadable log is already reported by the gate check */
		}
	}
	return out;
}

/** What an evol 0.5 project leaves behind that the product reads or ignores (D20). Notes and warnings, never failures. */
function compatibilityChecks(root: string, probes: DoctorProbes): DoctorCheck[] {
	const out: DoctorCheck[] = [];
	const configText = probes.readText(join(root, "evol.config.json"));
	if (configText !== null) {
		try {
			const raw = JSON.parse(configText) as { memory?: { wing?: unknown } };
			if (raw.memory && typeof raw.memory === "object" && "wing" in raw.memory) out.push(check("compat-wing", "aviso", "doctor.compat_wing"));
		} catch {
			/* an unreadable config is reported by the project check */
		}
	}
	if (probes.exists(join(root, ".evol", "checkpoint.md"))) out.push(check("compat-checkpoint", "info", "doctor.compat_checkpoint"));
	// a half-written journal line (a crash during an append) is reported, never repaired by a read-only doctor (R22)
	try {
		const damaged = journalScan(root).damaged;
		if (damaged > 0) out.push(check("diario", "aviso", "doctor.journal_damaged", { count: damaged }));
	} catch {
		/* an unreadable journal is not doctor's to explain here */
	}
	return out;
}

export async function runDoctor(probes: DoctorProbes): Promise<DoctorReport> {
	const checks: DoctorCheck[] = [];

	const major = Number.parseInt(probes.nodeVersion.split(".")[0], 10);
	checks.push(major >= MIN_NODE_MAJOR ? check("node", "ok", "doctor.node_ok", { version: probes.nodeVersion }) : check("node", "fallo", "doctor.node_old", { version: probes.nodeVersion, min: MIN_NODE_MAJOR }));

	const pi = probes.piVersion();
	checks.push(
		pi === null
			? check("pi", "aviso", "doctor.pi_missing")
			: versionAtLeast(pi, PI_PEER_RANGE_MIN)
				? pi === PI_PINNED
					? check("pi", "ok", "doctor.pi_ok", { version: pi })
					: check("pi", "aviso", "doctor.pi_unverified", { version: pi, pinned: PI_PINNED })
				: check("pi", "fallo", "doctor.pi_old", { version: pi, min: PI_PEER_RANGE_MIN }),
	);

	const support = probes.protectedSupport();
	checks.push(support.ok ? check("modo-protegido", "ok", "doctor.protected_ok") : check("modo-protegido", "fallo", "doctor.protected_unavailable", { reason: t(support.reason as string, support.params ?? {}) }));

	const engram = await probes.engram(probes.env);
	checks.push(
		engram.skippedRemote
			? check("engram", "info", "doctor.engram_remote", { host: engram.skippedRemote })
			: !engram.reachable
				? check("engram", "aviso", "doctor.engram_down")
				: engram.contract
					? check("engram", "ok", "doctor.engram_ok")
					: check("engram", "aviso", "doctor.engram_contract"),
	);

	checks.push(providerCheck(probes));

	const git = probes.git(probes.cwd, probes.env);
	checks.push(!git.available ? check("git", "aviso", "doctor.git_missing") : !git.insideRepo ? check("git", "info", "doctor.git_no_repo") : git.dirty ? check("git", "info", "doctor.git_dirty") : check("git", "ok", "doctor.git_ok"));

	const root = findProjectRoot(probes.cwd);
	if (root) {
		checks.push(...projectChecks(root, probes));
		checks.push(...compatibilityChecks(root, probes));
	} else checks.push(check("proyecto", "info", "doctor.project_none"));

	// Optional tools (D8): only what is missing is worth a line; "obligatoria" means the function that uses it refuses to run.
	const tools = probes.tools(probes.env, probes.home);
	const missing = tools.filter((tool) => tool.ruta === null);
	checks.push(
		missing.length === 0
			? check("herramientas", "ok", "doctor.tools_ok", { count: tools.length })
			: check("herramientas", missing.some((m) => m.necesidad === "obligatoria") ? "aviso" : "info", "doctor.tools_missing", {
					missing: missing.map((m) => `${m.id}${m.necesidad === "obligatoria" ? "*" : ""}`).join(", "),
				}),
	);

	// Native review needs its optional binary and a sandbox to run in (T31).
	const review = probes.reviewBinary();
	checks.push(!review ? check("revision-nativa", "info", "doctor.review_off") : support.ok ? check("revision-nativa", "ok", "doctor.review_ok") : check("revision-nativa", "aviso", "doctor.review_no_sandbox"));

	return { checks, healthy: !checks.some((c) => c.estado === "fallo") };
}

export const renderCheck = (c: DoctorCheck): string => t(c.key, c.params);

export function renderReport(report: DoctorReport): string[] {
	const mark: Record<DoctorState, string> = { ok: "ok", aviso: "!!", fallo: "XX", info: "--" };
	return report.checks.map((c) => `${mark[c.estado]} ${renderCheck(c)}`);
}

export function reportToJson(report: DoctorReport): string {
	return JSON.stringify({ healthy: report.healthy, checks: report.checks.map((c) => ({ ...c, mensaje: renderCheck(c) })) }, null, 2);
}
