import { t } from "../i18n.ts";
import type { EvolConfig } from "../config.ts";
import type { Finding } from "../verify.ts";
import { isTestPath, withGraph } from "./indexer.ts";

/**
 * Symbols modified in the working tree that no test reaches (QA gate). The graph is rebuilt from the sources first
 * (`fresh`): a gate does not trust a cache file that the agent's own tools could have written.
 */
export function changedSymbolsWithoutTests(root: string, _config?: EvolConfig): Finding[] {
	return withGraph(root, { fresh: true }, (store) => {
		const findings: Finding[] = [];
		for (const node of store.modifiedSymbols()) {
			if (!["function", "method", "class"].includes(node.kind) || isTestPath(node.file)) continue;
			const covered = store.hasIncoming(node.id, "TESTS") || store.children(node.id).some((c) => store.hasIncoming(c, "TESTS"));
			if (!covered) findings.push({ modulo: "-", disciplina: "CODEINTEL", mensaje: t("codeintel.changed_without_test", { id: node.id }) });
		}
		return findings;
	});
}
