// The unified setup (E10/T3, R12, D16/D18/D8). It replaces the `gentle-ai install --agent pi` step: the product installs
// its own short, pinned list of Pi packages with Pi itself, after showing a plan and getting consent, and leaves a
// change log and a progress file so an interrupted run can be repeated safely. It never needs the `gentle-ai` binary.
//
// What it will not do: install anything without a visible plan and a yes; install a package that is not in the pinned
// list; install tools that need administrator rights (those are only described); touch the person's own Pi home
// unless the launcher resolved it as the target. The actual spawning (Pi, uv) and the questions are injected, so this
// module is plain logic over files and can be tested without Pi, a network or a terminal.
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { t } from "./i18n.ts";
import { COMPONENTS, findTool } from "./setup-catalog.ts";
import type { Component } from "./setup-catalog.ts";
import type { Params } from "../i18n/index.ts";

export type Necesidad = "obligatoria" | "opcional";

export interface PackageSpec {
	id: string;
	/** Exact `npm:name@version`: setup never installs a floating version (R26). */
	source: string;
	version: string;
	necesidad: Necesidad;
	/** Catalog key that says what the package is for. */
	uso: string;
	licencia: string;
}

/**
 * The pinned list. `gentle-engram` is the memory (D0, §4). The optional ones are each asked about on their own.
 * `@juicesharp/rpiv-ask-user-question` is deliberately NOT here: this product ships its own ask_user_question tool and
 * Pi refuses two providers for the same tool name (the old flow installed it and then had to remove it).
 */
export const SETUP_PACKAGES: readonly PackageSpec[] = [
	{ id: "gentle-engram", source: "npm:gentle-engram@0.8.0", version: "0.8.0", necesidad: "obligatoria", uso: "setup.pkg.gentle_engram", licencia: "MIT" },
	{ id: "pi-web-access", source: "npm:pi-web-access@0.49.0", version: "0.49.0", necesidad: "opcional", uso: "setup.pkg.pi_web_access", licencia: "MIT" },
	{ id: "pi-btw", source: "npm:pi-btw@0.11.0", version: "0.11.0", necesidad: "opcional", uso: "setup.pkg.pi_btw", licencia: "MIT" },
	{ id: "pi-intercom", source: "npm:pi-intercom@0.19.0", version: "0.19.0", necesidad: "opcional", uso: "setup.pkg.pi_intercom", licencia: "MIT" },
	{ id: "pi-lens", source: "npm:pi-lens@4.7.0", version: "4.7.0", necesidad: "opcional", uso: "setup.pkg.pi_lens", licencia: "MIT" },
];

export const SETUP_LOG = "evol-driven-setup.log.jsonl";
export const SETUP_PROGRESS = ".evol-driven-setup.json";

export type PackageState = "presente" | "falta" | "otra-version";

export interface PlanStep {
	id: string;
	source: string;
	necesidad: Necesidad;
	uso: string;
	estado: PackageState;
	/** The version found when it is a different one. */
	encontrada?: string;
}

export interface ToolOffer {
	id: string;
	uso: string;
	necesidad: Component["necesidad"];
	/** `usuario`: setup can run it (after a yes). `manual`: only described. */
	instalar: Component["instalar"];
	falta: boolean;
}

export interface SetupPlan {
	home: string;
	steps: PlanStep[];
	tools: ToolOffer[];
	/** Package ids another part of the install looks after (the bundled install owns its Engram companion). */
	managed?: string[];
	/** A previous run that did not finish, if any: which step was in progress. */
	interrumpido?: { desde: string; paso: string };
}

const readJson = (path: string): unknown => {
	try {
		return JSON.parse(readFileSync(path, "utf8"));
	} catch {
		return undefined;
	}
};

/** The package sources recorded in Pi's `settings.json` of the home (strings or `{ source }` objects). */
export function installedSources(home: string): string[] {
	const settings = readJson(join(home, "settings.json")) as { packages?: unknown } | undefined;
	const list = Array.isArray(settings?.packages) ? settings.packages : [];
	return list.flatMap((entry) => (typeof entry === "string" ? [entry] : entry && typeof (entry as { source?: unknown }).source === "string" ? [(entry as { source: string }).source] : []));
}

const nameOf = (source: string): string => source.replace(/^npm:/, "").replace(/@[^@/]+$/, "");

export function packageState(spec: PackageSpec, sources: string[]): { estado: PackageState; encontrada?: string } {
	if (sources.includes(spec.source)) return { estado: "presente" };
	const other = sources.find((s) => s.startsWith("npm:") && nameOf(s) === nameOf(spec.source));
	if (!other) return { estado: "falta" };
	const version = other.match(/@([^@/]+)$/)?.[1];
	return { estado: "otra-version", ...(version ? { encontrada: version } : {}) };
}

export function progressPath(home: string): string {
	return join(home, SETUP_PROGRESS);
}

export function buildPlan(home: string, env: NodeJS.ProcessEnv = process.env, userHome?: string, managed: string[] = []): SetupPlan {
	const sources = installedSources(home);
	const steps = SETUP_PACKAGES.filter((spec) => !managed.includes(spec.id)).map((spec) => ({ id: spec.id, source: spec.source, necesidad: spec.necesidad, uso: spec.uso, ...packageState(spec, sources) }));
	// Only the tools the product itself asks for (the skill audit): the rest are listed by `doctor`.
	const tools = COMPONENTS.filter((c) => c.necesidad === "obligatoria").map((c) => ({ id: c.id, uso: c.uso, necesidad: c.necesidad, instalar: c.instalar, falta: findTool(c, userHome, env) === null }));
	const progress = readJson(progressPath(home)) as { empezado?: string; actual?: string } | undefined;
	return { home, steps, tools, ...(managed.length > 0 ? { managed } : {}), ...(progress?.actual ? { interrumpido: { desde: progress.empezado ?? "", paso: progress.actual } } : {}) };
}

/** What a run would do, as lines for a person (also the `--dry-run` output). Translated. */
export function renderPlan(plan: SetupPlan, optionalIds: string[] = []): string[] {
	const lines = [t("setup.plan.title", { home: plan.home })];
	if (plan.interrumpido) lines.push(t("setup.plan.interrupted", { step: plan.interrumpido.paso }));
	for (const id of plan.managed ?? []) lines.push(t("setup.plan.managed", { id }));
	for (const step of plan.steps) {
		const wanted = step.necesidad === "obligatoria" || optionalIds.includes(step.id);
		const action =
			step.estado === "presente" ? t("setup.plan.present") : !wanted ? t("setup.plan.ask") : step.estado === "otra-version" ? t("setup.plan.change", { found: step.encontrada ?? "?" }) : t("setup.plan.install");
		lines.push(`  ${step.source}  [${t(`setup.need.${step.necesidad}`)}]  ${action}  — ${t(step.uso)}`);
	}
	for (const tool of plan.tools.filter((x) => x.falta)) {
		lines.push(
			tool.instalar.tipo === "usuario"
				? t("setup.plan.tool_offer", { tool: tool.id, command: tool.instalar.argv.join(" ") })
				: t("setup.plan.tool_manual", { tool: tool.id, url: tool.instalar.url }),
		);
	}
	return lines;
}

export interface InstallResult {
	ok: boolean;
	exitCode: number;
	timedOut?: boolean;
	interrupted?: boolean;
	message?: string;
}

export interface SetupDeps {
	/** Installs one pinned source into the home (Pi's own `install`). */
	install(source: string): Promise<InstallResult>;
	/** Runs a user-folder tool install (never sudo). */
	runTool(argv: string[]): Promise<InstallResult>;
	/** Asks a yes/no question; only called when `interactive`. */
	confirm(prompt: string): Promise<boolean>;
	out(line: string): void;
	err(line: string): void;
	now(): string;
}

export interface SetupOptions {
	home: string;
	dryRun: boolean;
	interactive: boolean;
	/** `--with a,b`: optional package ids to install without asking (needed when not interactive). */
	withIds: string[];
	/** `EVOL_DRIVEN_ACCEPT_DOWNLOADS=1`: consent for the obligatory part when there is no terminal. */
	acceptDownloads: boolean;
	env?: NodeJS.ProcessEnv;
	userHome?: string;
	/** Package ids looked after elsewhere (a bundled install manages its own Engram companion): not planned here. */
	managed?: string[];
}

export interface SetupOutcome {
	ok: boolean;
	exitCode: number;
	installed: string[];
	failed?: string;
	/** Why a required step failed (translated); the caller shows it, so it is not also printed while running. */
	message?: string;
	/** The caller's own interrupt (Ctrl-C) stopped the install: no remediation advice, no retry. */
	interrupted?: boolean;
	declined?: string[];
	nothingToDo?: boolean;
}

function logEntry(home: string, entry: Record<string, unknown>, now: string): void {
	mkdirSync(home, { recursive: true });
	appendFileSync(join(home, SETUP_LOG), `${JSON.stringify({ at: now, ...entry })}\n`);
}

function writeProgress(home: string, data: { empezado: string; actual: string; hechos: string[] }): void {
	mkdirSync(home, { recursive: true });
	const file = progressPath(home);
	const temporary = `${file}.${process.pid}.tmp`;
	writeFileSync(temporary, `${JSON.stringify(data, null, 2)}\n`);
	renameSync(temporary, file);
}

const failMessage = (key: string, params: Params): string => t(key, params);

/**
 * Plans, asks, installs and records. Idempotent: a run with nothing missing writes nothing. Interrupted runs are
 * recovered by running it again: what is already in `settings.json` is skipped, the rest is installed, and the
 * progress file says where the last run stopped.
 */
export async function runSetup(options: SetupOptions, deps: SetupDeps): Promise<SetupOutcome> {
	const plan = buildPlan(options.home, options.env, options.userHome, options.managed);
	for (const line of renderPlan(plan, options.withIds)) deps.out(line);
	if (options.dryRun) {
		deps.out(t("setup.dry_run_done"));
		return { ok: true, exitCode: 0, installed: [], nothingToDo: plan.steps.every((s) => s.estado === "presente") };
	}

	const missingRequired = plan.steps.filter((s) => s.necesidad === "obligatoria" && s.estado !== "presente");
	const optionalCandidates = plan.steps.filter((s) => s.necesidad === "opcional" && s.estado !== "presente");
	// Tools are only ever offered to a person at a terminal; a run without one has nothing to ask.
	const toolOffers = options.interactive ? plan.tools.filter((x) => x.falta && x.instalar.tipo === "usuario") : [];
	if (missingRequired.length === 0 && optionalCandidates.length === 0 && toolOffers.length === 0) {
		deps.out(t("setup.nothing_to_do"));
		return { ok: true, exitCode: 0, installed: [], nothingToDo: true };
	}

	// Consent. Obligatory part: one yes for the plan shown above (a terminal) or the explicit environment opt-in.
	const chosen: PlanStep[] = [];
	if (missingRequired.length > 0) {
		const consent = options.interactive ? await deps.confirm(t("setup.confirm.required", { count: missingRequired.length })) : options.acceptDownloads;
		if (!consent) {
			deps.err(options.interactive ? t("setup.declined") : t("setup.needs_consent"));
			return { ok: false, exitCode: options.interactive ? 1 : 3, installed: [], declined: missingRequired.map((s) => s.id) };
		}
		chosen.push(...missingRequired);
	}
	const declined: string[] = [];
	for (const step of optionalCandidates) {
		const asked = options.withIds.includes(step.id) ? true : options.interactive ? await deps.confirm(t("setup.confirm.optional", { source: step.source, use: t(step.uso) })) : false;
		if (asked) chosen.push(step);
		else declined.push(step.id);
	}
	for (const id of options.withIds) if (!SETUP_PACKAGES.some((p) => p.id === id)) deps.err(t("setup.unknown_package", { id }));

	if (chosen.length === 0 && toolOffers.length === 0) {
		deps.out(t("setup.nothing_to_do"));
		return { ok: true, exitCode: 0, installed: [], nothingToDo: true, ...(declined.length > 0 ? { declined } : {}) };
	}

	const installed: string[] = [];
	const startedAt = deps.now();
	const hechos: string[] = [];
	for (const step of chosen) {
		writeProgress(options.home, { empezado: startedAt, actual: step.id, hechos });
		const result = await deps.install(step.source);
		// Trust the file Pi writes, not the exit code alone.
		const confirmed = result.ok && installedSources(options.home).includes(step.source);
		logEntry(options.home, { evento: "paquete", id: step.id, source: step.source, antes: step.estado, resultado: confirmed ? "instalado" : "fallo", codigo: result.exitCode, ...(result.timedOut ? { timedOut: true } : {}) }, deps.now());
		if (!confirmed) {
			// exit 0 with nothing recorded is not «exit code 0»: Pi did not write the package (often its settings lock)
			const message = result.message ?? (result.ok ? t("setup.install_unconfirmed", { source: step.source }) : failMessage("setup.install_failed", { source: step.source, code: result.exitCode }));
			// Optional packages never stop the rest; a required one does, and the progress file stays for the next run.
			if (step.necesidad === "obligatoria" || result.interrupted) return { ok: false, exitCode: result.exitCode || 1, installed, failed: step.id, declined, message, ...(result.interrupted ? { interrupted: true } : {}) };
			deps.err(message);
			continue;
		}
		installed.push(step.id);
		hechos.push(step.id);
		deps.out(t("setup.installed", { source: step.source }));
	}

	// Tools of the skill audit: offered, never forced; only commands that stay in the person's own folder.
	for (const tool of toolOffers) {
		if (tool.instalar.tipo !== "usuario") continue;
		const command = tool.instalar.argv.join(" ");
		const yes = options.interactive ? await deps.confirm(t("setup.confirm.tool", { tool: tool.id, command })) : false;
		if (!yes) continue;
		writeProgress(options.home, { empezado: startedAt, actual: tool.id, hechos });
		const result = await deps.runTool(tool.instalar.argv);
		logEntry(options.home, { evento: "herramienta", id: tool.id, comando: command, resultado: result.ok ? "instalada" : "fallo", codigo: result.exitCode }, deps.now());
		if (result.ok) {
			installed.push(tool.id);
			hechos.push(tool.id);
			deps.out(t("setup.tool_installed", { tool: tool.id }));
		} else deps.err(result.message ?? t("setup.tool_failed", { tool: tool.id, code: result.exitCode }));
	}

	rmSync(progressPath(options.home), { force: true });
	if (installed.length > 0) logEntry(options.home, { evento: "fin", instalados: installed }, deps.now());
	deps.out(t("setup.done", { count: installed.length }));
	return { ok: true, exitCode: 0, installed, ...(declined.length > 0 ? { declined } : {}) };
}

export const setupLogExists = (home: string): boolean => existsSync(join(home, SETUP_LOG));
