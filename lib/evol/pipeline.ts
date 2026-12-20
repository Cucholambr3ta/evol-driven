import { existsSync, readFileSync } from "node:fs";
import { join, posix } from "node:path";
import { projectAgents } from "./agents/switch.ts";
import { loadConfig } from "./config.ts";
import type { EvolConfig, ModuleConfig } from "./config.ts";
import { approveWithController, ensureProjectKey, snapshotArtifacts, verifyGate } from "./controller.ts";
import type { ControllerContext } from "./controller.ts";
import { appliesIn, loadDisciplines, resolveDiscipline } from "./disciplines.ts";
import type { Discipline, DisciplineRegistry } from "./disciplines.ts";
import { GateBlockedError, UserError } from "./errors.ts";
import { expectedPhase, findValidApproval, readLog, stateMatchesLog } from "./gate.ts";
import { sha256File } from "./hash.ts";
import { t } from "./i18n.ts";
import { interrogationState, MIN_OVERRIDE_REASON } from "./interrogation.ts";
import { CONFIG_FILE, controllerDir } from "./paths.ts";
import { defaultProviders } from "./providers.ts";
import { nextPhase } from "./phases.ts";
import type { Phase } from "./phases.ts";
import { loadState, markCompleted, saveState } from "./state.ts";
import type { PipelineState } from "./state.ts";
import { artifactFiles, isBlocking, matchFiles, verifyDiscipline } from "./verify.ts";
import type { CommandRunner, Finding, VerifyProviders } from "./verify.ts";

/** What the journal and Engram projection receive: a code and plain data, never translated text (D26). */
export type Recorder = (type: string, data: Record<string, unknown>) => void | Promise<void>;

/** Capabilities that arrive with later stages. A phase that needs one that is missing blocks; it never passes. */
export interface PipelineProviders extends VerifyProviders {
	/** E4b: symbols changed without tests (`qa.requireTestsForChangedSymbols`). */
	changedSymbolsWithoutTests?: (root: string, config: EvolConfig) => Promise<Finding[]> | Finding[];
	/** E4b: every CA-n criterion has a scenario and a test (`qa.requireCriteriaCoverage`). */
	criteriaCoverage?: (ctx: PipelineContext) => Finding[];
}

export interface PipelineContext {
	root: string;
	config: EvolConfig;
	registry: DisciplineRegistry;
	state: PipelineState;
	run?: CommandRunner;
	providers?: PipelineProviders;
	record?: Recorder;
	/** The trusted controller's directory. Defaults to controllerDir(); tests and the sandbox launcher set it. */
	controllerDir?: string;
}

export function loadContext(root: string, extra: Partial<PipelineContext> = {}): PipelineContext {
	const registry = loadDisciplines();
	// the documentation checks, the section check and the security scan come with the product (E4c); a caller may replace any of them
	return { root, registry, config: loadConfig(root, registry), state: loadState(root), ...extra, providers: { ...defaultProviders(), ...extra.providers } };
}

export function controllerOf(ctx: PipelineContext): ControllerContext {
	return { stateDir: ctx.controllerDir ?? controllerDir(), projectId: ctx.state.projectId, workspace: ctx.root };
}

export interface ActiveDiscipline {
	module: ModuleConfig;
	discipline: Discipline;
}

export function activeDisciplines(ctx: PipelineContext, phase: Phase): ActiveDiscipline[] {
	const active: ActiveDiscipline[] = [];
	for (const module of ctx.config.modules) {
		for (const id of module.disciplinas) {
			const discipline = ctx.registry.get(id);
			if (discipline && appliesIn(discipline, phase)) active.push({ module, discipline: resolveDiscipline(discipline, module) });
		}
	}
	return active;
}

function moduleRoot(ctx: PipelineContext, module: ModuleConfig): string {
	return join(ctx.root, module.root);
}

/** Retro always needs at least one recorded lesson. */
function lessonFindings(ctx: PipelineContext): Finding[] {
	const file = join(ctx.root, "lecciones.md");
	const has = existsSync(file) && /^###\s+\S/m.test(readFileSync(file, "utf8"));
	return has ? [] : [{ modulo: "-", disciplina: "RETRO", mensaje: t("pipeline.retro_needs_lesson") }];
}

/** A mandatory agent switched off without a signed human act is a gate problem, not just a doctor warning (D43). */
function agentFindings(ctx: PipelineContext): Finding[] {
	try {
		projectAgents(ctx);
		return [];
	} catch (error) {
		if (!(error instanceof UserError)) throw error;
		return [{ modulo: "-", disciplina: "AGENTES", mensaje: error.message }];
	}
}

export async function verifyPhase(ctx: PipelineContext, phase: Phase): Promise<Finding[]> {
	const findings: Finding[] = [];
	for (const { module, discipline } of activeDisciplines(ctx, phase)) {
		findings.push(
			...verifyDiscipline(discipline, {
				moduleName: module.name,
				moduleRoot: moduleRoot(ctx, module),
				phase,
				...(ctx.run ? { run: ctx.run } : {}),
				...(ctx.providers ? { providers: ctx.providers } : {}),
			}),
		);
	}
	findings.push(...agentFindings(ctx));
	if (phase === "retro") findings.push(...lessonFindings(ctx));
	if (phase === "plan") {
		const state = interrogationState(ctx);
		if (state.estado !== "vigente") {
			findings.push({ modulo: "-", disciplina: "PLAN", nivel: "aviso", mensaje: t(state.estado === "falta" ? "pipeline.plan_not_interrogated" : "pipeline.plan_changed_after_interrogation") });
		}
	}
	const unavailable = (capability: string): Finding => ({ modulo: "-", disciplina: "QA", mensaje: t("verify.provider_unavailable", { capability }) });
	if (phase === "qa" && ctx.config.qa.requireTestsForChangedSymbols) {
		const provider = ctx.providers?.changedSymbolsWithoutTests;
		findings.push(...(provider ? await provider(ctx.root, ctx.config) : [unavailable("changed-symbols")]));
	}
	if (phase === "qa" && ctx.config.qa.requireCriteriaCoverage) {
		const provider = ctx.providers?.criteriaCoverage;
		findings.push(...(provider ? provider(ctx) : [unavailable("criteria-coverage")]));
	}
	return findings;
}

/** path (relative to the project, posix) -> sha256, for every artifact of the phase plus the config (D43). */
export function currentArtifacts(ctx: PipelineContext, phase: Phase): Record<string, string> {
	const hashes: Record<string, string> = {};
	for (const { module, discipline } of activeDisciplines(ctx, phase)) {
		for (const rel of artifactFiles(discipline, moduleRoot(ctx, module))) {
			const projectRel = posix.normalize(posix.join(module.root.split("\\").join("/"), rel));
			hashes[projectRel] = sha256File(join(ctx.root, projectRel));
		}
	}
	hashes[CONFIG_FILE] = sha256File(join(ctx.root, CONFIG_FILE));
	return hashes;
}

export interface Confirmation {
	approver: string;
}
/**
 * Asks a person to confirm, showing `evidence` (path -> hash of the controller's COPY, which is what gets signed).
 * It must throw NotInteractiveError when there is no person to ask.
 */
export type Confirm = (phase: Phase, evidence: Record<string, string>) => Promise<Confirmation>;

export interface ApproveOptions {
	/** Approve the plan without having interrogated it, for this reason; it stays in the signed log (D42). */
	sinInterrogar?: string;
}

export function formatFindings(findings: Finding[]): string {
	return findings.map((f) => `  - [${f.modulo}/${f.disciplina}] ${f.mensaje}`).join("\n");
}

/** The controller's verdict on the signed log, as a translated sentence; empty when it verifies. */
function gateProblem(ctx: PipelineContext): string {
	const verified = verifyGate(controllerOf(ctx), { readOnly: true });
	return verified.ok ? "" : t("gate.blocked", { reason: t(verified.reason as string, verified.params ?? {}) });
}

/** The act of approving. Only the CLI (a person, a real terminal) calls it; agent tools never do (D12, D22). */
export async function approvePhase(
	ctx: PipelineContext,
	phase: Phase,
	confirm: Confirm,
	options: ApproveOptions = {},
): Promise<{ seq: number; artifacts: number; anulacion?: string }> {
	if (ctx.state.currentPhase === "done") throw new UserError("pipeline.already_done");
	if (phase !== ctx.state.currentPhase) throw new UserError("pipeline.not_current_phase", { current: ctx.state.currentPhase, phase });
	const blocking = (await verifyPhase(ctx, phase)).filter(isBlocking);
	if (blocking.length > 0) throw new UserError("pipeline.cannot_approve", { phase, count: blocking.length, findings: formatFindings(blocking) });
	let anulacion: string | undefined;
	if (phase === "plan" && interrogationState(ctx).estado !== "vigente") {
		const reason = (options.sinInterrogar ?? "").trim();
		if (reason === "") throw new UserError("pipeline.plan_needs_interrogation");
		if (reason.length < MIN_OVERRIDE_REASON) throw new UserError("pipeline.override_reason_short", { min: MIN_OVERRIDE_REASON });
		anulacion = `plan approved without interrogation: ${reason}`;
	}
	const controller = controllerOf(ctx);
	ensureProjectKey(controller);
	const verified = verifyGate(controller);
	if (!verified.ok) throw new GateBlockedError(verified.reason as string, verified.params ?? {});
	// What the person sees and what is signed is the controller's copy, so the file cannot change in between (T05).
	const snapshot = snapshotArtifacts(controller, Object.keys(currentArtifacts(ctx, phase)));
	const { approver } = await confirm(phase, snapshot.artifacts);
	const entry = approveWithController(controller, {
		phase,
		approver,
		artifacts: snapshot.artifacts,
		currentPhase: ctx.state.currentPhase,
		...(anulacion ? { anulacion } : {}),
		...(ctx.state.ciclo > 1 ? { ciclo: ctx.state.ciclo } : {}),
	});
	await ctx.record?.("approved", { phase, approver, seq: entry.seq, artifacts: Object.keys(snapshot.artifacts).length, ...(anulacion ? { anulacion } : {}) });
	return { seq: entry.seq, artifacts: Object.keys(snapshot.artifacts).length, ...(anulacion ? { anulacion } : {}) };
}

export interface NextResult {
	advanced: boolean;
	phase: Phase | "done";
	problems: string[];
}

/** Advancing is a human act too (`evol-driven next`): without a valid, current, signed approval nothing moves. */
export async function advance(ctx: PipelineContext): Promise<NextResult> {
	const phase = ctx.state.currentPhase;
	if (phase === "done") return { advanced: false, phase, problems: [t("pipeline.already_done")] };
	const problems: string[] = [];
	const findings = (await verifyPhase(ctx, phase)).filter(isBlocking);
	if (findings.length > 0) problems.push(formatFindings(findings));
	const gate = gateProblem(ctx);
	if (gate) {
		problems.push(gate);
	} else {
		const log = readLog(ctx.root);
		const expected = expectedPhase(log);
		if (!stateMatchesLog(log, phase)) problems.push(t("gate.blocked", { reason: t("gate.reason.state_mismatch", { state: phase, expected }) }));
		else if (!findValidApproval(log, phase, currentArtifacts(ctx, phase), ctx.state.ciclo)) problems.push(t("pipeline.no_valid_approval", { phase }));
	}
	if (problems.length > 0) return { advanced: false, phase, problems };
	const following = nextPhase(phase);
	ctx.state = markCompleted(ctx.state, phase, following);
	saveState(ctx.root, ctx.state);
	await ctx.record?.("phase-completed", { phase, next: following ?? "done" });
	return { advanced: true, phase: following ?? "done", problems: [] };
}

export interface PhaseOverview {
	phase: Phase | "done";
	completed: string[];
	disciplines: {
		module: string;
		id: string;
		nombre: string;
		artefactos: { patron: string; encontrados: number; min: number; pendientes: number }[];
	}[];
}

/** Read-only summary of one phase: nothing is executed. */
export function describePhase(ctx: PipelineContext, phase: Phase): PhaseOverview["disciplines"] {
	return activeDisciplines(ctx, phase).map(({ module, discipline }) => ({
		module: module.name,
		id: discipline.id,
		nombre: discipline.nombre,
		artefactos: discipline.artefactos.map((a) => {
			const files = matchFiles(a.patron, moduleRoot(ctx, module));
			return {
				patron: a.patron,
				encontrados: files.length,
				min: a.min,
				pendientes: files.filter((f) => readFileSync(join(moduleRoot(ctx, module), f), "utf8").includes("[[COMPLETAR]]")).length,
			};
		}),
	}));
}

/** Read-only summary of the current phase: nothing is executed. */
export function describe(ctx: PipelineContext): PhaseOverview {
	const phase = ctx.state.currentPhase;
	return { phase, completed: ctx.state.completed.map((c) => c.phase), disciplines: phase === "done" ? [] : describePhase(ctx, phase) };
}
