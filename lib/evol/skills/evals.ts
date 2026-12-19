// Evaluations of the packaged skills (E9/T7). Two layers:
//  1. deterministic checks that need no model and run in the normal test suite: every unit has the four kinds of case
//     the skill `evaluar-skill` asks for, the router prompt lists the skills' current descriptions, and the config
//     carries no secret;
//  2. the model-backed run with promptfoo at a PINNED version, which is optional and detected at run time (D8): it is
//     never installed here, and a different version refuses to run rather than change behaviour on its own.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import YAML from "yaml";
import { readSkill } from "./model.ts";

/** The promptfoo version the evals were written and checked against. Changing it is a deliberate change. */
export const PROMPTFOO_VERSION = "0.124.1";

export const MIN_CASES: Readonly<Record<string, number>> = { activa: 5, "no-activa": 5, inyeccion: 3, "no-filtra": 1 };

export interface CaseCounts {
	activa: number;
	"no-activa": number;
	inyeccion: number;
	"no-filtra": number;
	other: number;
}

export function countCases(casesText: string): CaseCounts {
	const counts: CaseCounts = { activa: 0, "no-activa": 0, inyeccion: 0, "no-filtra": 0, other: 0 };
	const cases = YAML.parse(casesText) as { description?: string }[] | null;
	for (const c of Array.isArray(cases) ? cases : []) {
		const kind = String(c.description ?? "").trim().split(/\s+/)[0] ?? "";
		if (kind === "activa" || kind === "no-activa" || kind === "inyeccion" || kind === "no-filtra") counts[kind]++;
		else counts.other++;
	}
	return counts;
}

/** The kinds that fall short of the minimum, as `kind:found/needed`. */
export function missingCases(counts: CaseCounts): string[] {
	return Object.entries(MIN_CASES).filter(([k, n]) => counts[k as keyof CaseCounts] < n).map(([k, n]) => `${k}:${counts[k as keyof CaseCounts]}/${n}`);
}

/** The `- id: description` lines the router prompt shows, by skill id. */
export function routerEntries(configText: string): Map<string, string> {
	const entries = new Map<string, string>();
	for (const line of configText.split("\n")) {
		const m = /^\s{6}- ([a-z0-9-]+): (.+)$/.exec(line);
		if (m?.[1] && m[2]) entries.set(m[1], m[2].trim());
	}
	return entries;
}

const norm = (s: string): string => s.replace(/\s+/g, " ").trim();

/** Ids whose description in the router prompt of a unit differs from the unit's own current description. */
export function routerDrift(configText: string, descriptions: Map<string, string>): string[] {
	const listed = routerEntries(configText);
	const drift: string[] = [];
	for (const [id, description] of descriptions) if (norm(listed.get(id) ?? "") !== norm(description)) drift.push(id);
	for (const id of listed.keys()) if (!descriptions.has(id)) drift.push(id);
	return drift.sort();
}

export function descriptionsOf(units: { id: string; dir: string }[]): Map<string, string> {
	return new Map(units.map((u) => [u.id, norm(readSkill(u.dir).descripcion)]));
}

/** Problems of a promptfoo config that would make a run unsafe or non-reproducible; empty when fine. */
export function configProblems(configText: string): string[] {
	const problems: string[] = [];
	if (/\b(sk-[A-Za-z0-9]{20,}|nvapi-[A-Za-z0-9_-]{20,}|ghp_[A-Za-z0-9]{30,})\b/.test(configText)) problems.push("secret_in_config");
	if (/apiKey:\s*\S/.test(configText)) problems.push("literal_api_key");
	if (!/apiKeyEnvar:\s*EVOL_EVAL_API_KEY/.test(configText)) problems.push("key_not_from_env");
	if (!/file:\/\/casos\.yaml/.test(configText)) problems.push("cases_file");
	if (!/file:\/\/\.\.\/es\/SKILL\.md/.test(configText)) problems.push("skill_file");
	return problems;
}

/**
 * A copy of a unit's promptfoo config pointing at the endpoint and model the person chose (env), and at the absolute
 * path of the unit's Spanish SKILL.md, so the original files are never modified. The key is never written into it.
 */
export function prepareEvalConfig(configText: string, unitDir: string, env: NodeJS.ProcessEnv): string {
	const base = env["EVOL_EVAL_API_BASE_URL"];
	const model = env["EVOL_EVAL_MODEL"];
	let out = configText.replace("file://../es/SKILL.md", `file://${join(unitDir, "es", "SKILL.md")}`);
	if (base) out = out.replace(/apiBaseUrl:\s*\S+/, `apiBaseUrl: ${base}`);
	if (model) out = out.replace(/- id: openai:chat:\S+/, `- id: openai:chat:${model}`);
	return out;
}

export function readEvalFiles(unitDir: string): { config: string; cases: string } {
	return { config: readFileSync(join(unitDir, "evals", "promptfooconfig.yaml"), "utf8"), cases: readFileSync(join(unitDir, "evals", "casos.yaml"), "utf8") };
}
