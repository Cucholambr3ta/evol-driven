// Files ranked by how much depends on them and how little of them a test reaches.
import { isTestPath, withGraph } from "./codeintel/indexer.ts";
import { t } from "./i18n.ts";

export interface RiskEntry {
	archivo: string;
	/** Distinct project files that depend on this one, transitively (tests excluded). */
	alcance: number;
	/** Functions and classes that can have a test. */
	unidades: number;
	cubiertas: number;
	/** alcance × (1 − cubiertas/unidades). */
	riesgo: number;
}

const DEPENDENCY_KINDS = ["IMPORTS", "CALLS", "EXTENDS"] as const;
const MAX_DEPTH = 50;

/** The graph is rebuilt from the sources: the numbers feed reports and decisions, so they never come from a cache. */
export function riskReport(root: string): RiskEntry[] {
	return withGraph(root, { fresh: true }, (store) => {
		const entries: RiskEntry[] = [];
		for (const { path } of store.files()) {
			if (isTestPath(path)) continue;
			const symbols = store.nodesInRanges(path);
			const seeds = [path, ...symbols.map((s) => s.id)];
			const reach = new Set<string>();
			for (const dep of store.dependents(seeds, [...DEPENDENCY_KINDS], MAX_DEPTH)) {
				const file = dep.id.split("#")[0] ?? dep.id;
				if (file !== path && !isTestPath(file)) reach.add(file);
			}
			const units = symbols.filter((s) => s.kind === "function" || s.kind === "class");
			const covered = units.filter((u) => store.hasIncoming(u.id, "TESTS") || store.children(u.id).some((child) => store.hasIncoming(child, "TESTS"))).length;
			const gap = units.length === 0 ? 0 : 1 - covered / units.length;
			entries.push({ archivo: path, alcance: reach.size, unidades: units.length, cubiertas: covered, riesgo: Math.round(reach.size * gap * 100) / 100 });
		}
		return entries.sort((a, b) => b.riesgo - a.riesgo || b.alcance - a.alcance || a.archivo.localeCompare(b.archivo));
	});
}

export function renderRisk(entries: RiskEntry[]): string[] {
	if (entries.length === 0) return [t("risk.empty")];
	const width = Math.max(...entries.map((e) => e.archivo.length));
	return [
		`${t("risk.header_file").padEnd(width)}  ${t("risk.header_risk")}  ${t("risk.header_reach")}  ${t("risk.header_covered")}`,
		...entries.map((e) => `${e.archivo.padEnd(width)}  ${String(e.riesgo).padStart(6)}  ${String(e.alcance).padStart(7)}  ${e.cubiertas}/${e.unidades}`),
	];
}
