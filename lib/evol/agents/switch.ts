// Switching an agent on or off (E8, D43). Disabling a MANDATORY agent (verifier, security) is an act of a person at a
// terminal: it is recorded in the SIGNED gate log before the configuration changes, and the configuration is part of
// what every approval signs, so earlier approvals stop being valid. A configuration that says `activo: false` for a
// mandatory agent with no such signed record is refused where the agents are used (install, doctor).
import { saveConfig } from "../config.ts";
import type { EvolConfig } from "../config.ts";
import { ensureProjectKey, recordConfigChange, verifyGate } from "../controller.ts";
import { appliesIn, canonicalDisciplineId } from "../disciplines.ts";
import { UserError } from "../errors.ts";
import { readLog } from "../gate.ts";
import { journalAppend } from "../journal.ts";
import { PHASES, phaseIndex } from "../phases.ts";
import type { Phase } from "../phases.ts";
import { controllerOf } from "../pipeline.ts";
import type { PipelineContext } from "../pipeline.ts";
import { saveState } from "../state.ts";
import { resolveAgent, resolveAgents } from "./config.ts";
import type { EffectiveAgent } from "./config.ts";

export const SWITCH_OFF = "agente-apagado:";
export const SWITCH_ON = "agente-encendido:";

/** The agents a person switched off through the signed log and did not switch on again. Empty if the log does not verify. */
export function approvedSwitchOffs(ctx: PipelineContext): string[] {
	if (!verifyGate(controllerOf(ctx), { readOnly: true }).ok) return [];
	const off = new Set<string>();
	for (const entry of readLog(ctx.root)) {
		if (entry.action !== "config-cambiada" || !entry.anulacion) continue;
		if (entry.anulacion.startsWith(SWITCH_OFF)) off.add(entry.anulacion.slice(SWITCH_OFF.length));
		else if (entry.anulacion.startsWith(SWITCH_ON)) off.delete(entry.anulacion.slice(SWITCH_ON.length));
	}
	return [...off];
}

/** The agents of the project as they stand, with the signed switch-offs applied. Throws when a mandatory one is off without a record. */
export function projectAgents(ctx: PipelineContext): EffectiveAgent[] {
	return resolveAgents(ctx.registry.all(), ctx.config.agentes, { apagadosAprobados: approvedSwitchOffs(ctx) });
}

export interface AgentSwitchSummary {
	id: string;
	activo: boolean;
	obligatorio: boolean;
	rewoundTo: Phase | null;
}

export type ConfirmSwitch = (summary: AgentSwitchSummary) => Promise<{ approver: string }>;

export function planSwitch(ctx: PipelineContext, rawId: string, activo: boolean): AgentSwitchSummary {
	const id = canonicalDisciplineId(rawId);
	const discipline = ctx.registry.get(id);
	if (!discipline) throw new UserError("agent.invalid.discipline", { id: rawId });
	const current = resolveAgent(discipline, ctx.config.agentes?.[id], { sinComprobarObligatorios: true });
	if (current.activo === activo) throw new UserError(activo ? "agent.switch.already_on" : "agent.switch.already_off", { id });
	const state = ctx.state;
	const reached = state.currentPhase === "done" ? PHASES.length : phaseIndex(state.currentPhase) + 1;
	const adopted = new Set(state.completed.filter((c) => c.adopted).map((c) => c.phase));
	const affected = PHASES.slice(0, reached).filter((phase) => appliesIn(discipline, phase));
	const rewind = affected.find((phase) => !adopted.has(phase) && phase !== state.currentPhase);
	return { id, activo, obligatorio: current.obligatorio, rewoundTo: rewind ?? null };
}

/** Switches an agent on or off with a person's confirmation; signed first, then written. */
export async function changeAgentSwitch(ctx: PipelineContext, rawId: string, activo: boolean, confirm: ConfirmSwitch): Promise<AgentSwitchSummary> {
	const summary = planSwitch(ctx, rawId, activo);
	const { approver } = await confirm(summary);
	// A project that never signed anything has no key yet: a person is here and has confirmed, so it is created. With a log
	// already written, a missing key is a loss to report (restore from backup), never a reason to start a new chain.
	if (readLog(ctx.root).length === 0) ensureProjectKey(controllerOf(ctx));
	const phase = summary.rewoundTo ?? ctx.state.currentPhase;
	recordConfigChange(controllerOf(ctx), { phase: phase === "done" ? "retro" : phase, change: `${activo ? SWITCH_ON : SWITCH_OFF}${summary.id}`, approver, ciclo: ctx.state.ciclo, currentPhase: ctx.state.currentPhase });
	const agentes = { ...(ctx.config.agentes ?? {}), [summary.id]: { ...(ctx.config.agentes?.[summary.id] ?? {}), activo } };
	const config: EvolConfig = { ...ctx.config, agentes };
	saveConfig(ctx.root, config);
	ctx.config = config;
	if (summary.rewoundTo) {
		const target = phaseIndex(summary.rewoundTo);
		ctx.state = { ...ctx.state, currentPhase: summary.rewoundTo, completed: ctx.state.completed.filter((c) => phaseIndex(c.phase) < target) };
		saveState(ctx.root, ctx.state);
	}
	const event = { agent: summary.id, activo, obligatorio: summary.obligatorio, rewoundTo: summary.rewoundTo, approver };
	if (ctx.record) await ctx.record("agent-switched", event);
	else journalAppend(ctx.root, "agent-switched", event);
	return summary;
}
