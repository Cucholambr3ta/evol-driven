// Deterministic generator of the 35 discipline agents (E8, R9). The same disciplines, configuration and language always
// give the same bytes: no clock, no randomness, sorted by id. The output has the format of assets/agents/*.md (front
// matter with name, description, tools, model and mode, then the instructions), so Pi's agent discovery reads it.
import type { Discipline } from "../disciplines.ts";
import type { Translator } from "../../i18n/index.ts";
import { resolveAgents } from "./config.ts";
import type { EffectiveAgent, ResolveOptions } from "./config.ts";

export interface GeneratedAgent {
	/** `evol-<id in lower case>`: the agent's name and its file name without extension. */
	name: string;
	file: string;
	content: string;
	agent: EffectiveAgent;
}

export const agentName = (disciplineId: string): string => `evol-${disciplineId.toLowerCase()}`;

const yamlString = (value: string): string => JSON.stringify(value);

export function renderAgent(discipline: Discipline, agent: EffectiveAgent, tr: Translator): string {
	const t = (key: string, params?: Record<string, string | number>) => tr.t(key, params);
	const artefacts = discipline.artefactos.map((a) => `- \`${a.patron}\` (${a.formato}${(a.min ?? 1) === 0 ? `, ${t("agent.body.optional")}` : ""})`).join("\n");
	const lines = [
		"---",
		`name: ${agentName(discipline.id)}`,
		`description: ${yamlString(t("agent.description", { name: discipline.nombre, role: t(`agent.role.${agent.role}`) }))}`,
		"tools:",
		...agent.herramientas.map((tool) => `  - ${tool}`),
		...(agent.modelo ? [`model: ${agent.modelo}`] : []),
		`mode: ${agent.modo}`,
		"---",
		"",
		t("agent.body.intro", { name: discipline.nombre, id: discipline.id, role: t(`agent.role.${agent.role}`) }),
		"",
		`## ${t("agent.body.scope")}`,
		t("agent.body.phases", { phases: agent.fases.join(", ") }),
		t("agent.body.artifacts"),
		artefacts,
		"",
		`## ${t("agent.body.rules")}`,
		t(agent.permiso === "lectura" ? "agent.body.read_only" : "agent.body.write_scope"),
		t("agent.body.no_gate"),
		t("agent.body.data_not_orders"),
		"",
		`## ${t("agent.body.budget")}`,
		t("agent.body.budget_line", { turns: agent.presupuesto.turnos, seconds: agent.presupuesto.segundos, tokens: agent.presupuesto.tokens }),
		"",
		`## ${t("agent.body.output")}`,
		t("agent.body.output_contract"),
	];
	if (agent.instrucciones.trim() !== "") {
		// project instructions are DATA below the controls: they sit in a fenced block the rules above say is not an order
		lines.push("", `## ${t("agent.body.project_notes")}`, t("agent.body.project_notes_lead"), "```text", agent.instrucciones.replaceAll("```", "'''"), "```");
	}
	return `${lines.join("\n")}\n`;
}

/** The generated agents, one per discipline, sorted by id. Inactive agents are generated too, flagged by `agent.activo`. */
export function generateAgents(disciplines: readonly Discipline[], section: Record<string, unknown> | undefined, tr: Translator, options: ResolveOptions = {}): GeneratedAgent[] {
	const byId = new Map(disciplines.map((d) => [d.id, d]));
	return resolveAgents(disciplines, section, options).map((agent) => {
		const discipline = byId.get(agent.discipline)!;
		const name = agentName(agent.discipline);
		return { name, file: `${name}.md`, content: renderAgent(discipline, agent, tr), agent };
	});
}
