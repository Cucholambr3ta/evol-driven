import { t } from "../i18n.ts";
import { isTestPath } from "../test-path.ts";
import type { EvolConfig } from "../config.ts";
import { buildExport } from "../export.ts";
import { journalRead } from "../journal.ts";
import type { PipelineContext } from "../pipeline.ts";
import type { CodeGraph, DiagramInput, DiagramOptions } from "./model.ts";

/**
 * Gives the code graph of the project (the native indexer of E4b), or null when there is none. The diagrams that
 * need code say so and do not apply; they never draw from anything else.
 */
export type GraphProvider = (root: string, config: EvolConfig) => CodeGraph | null;

export function collectInput(ctx: PipelineContext, options: DiagramOptions = {}, graphProvider?: GraphProvider): DiagramInput {
	return {
		ctx,
		data: buildExport(ctx),
		graph: graphProvider ? graphProvider(ctx.root, ctx.config) : null,
		journal: journalRead(ctx.root),
		options,
	};
}

/** Source files of the project that are not tests. */
export function sourceFiles(graph: CodeGraph): string[] {
  return graph.nodes
    .filter((n) => n.kind === "file" && !isTestPath(n.file))
    .map((n) => n.file)
    .sort();
}

/**
 * Component of a file: its module when the project has several, otherwise its first two folders
 * (`src/core/a.ts` -> `src/core`, `src/cli.ts` -> `src`).
 */
export function componentOf(file: string, config: EvolConfig): string {
  if (config.modules.length > 1) {
    const owner = config.modules
      .filter((m) => m.root !== "." && file.startsWith(`${m.root.replace(/\/$/, "")}/`))
      .sort((a, b) => b.root.length - a.root.length)[0];
    if (owner) return owner.name;
  }
  const dirs = file.split("/").slice(0, -1);
  return dirs.length === 0 ? t("diagrams.root") : dirs.slice(0, 2).join("/");
}

export function folderOf(file: string): string {
  const dirs = file.split("/").slice(0, -1);
  return dirs.length === 0 ? t("diagrams.root") : dirs.join("/");
}

/** Edges of `kind` between files, grouped by `group` of source and target, self-links dropped. */
export function groupedLinks(
  graph: CodeGraph,
  kind: string,
  group: (file: string) => string,
): Map<string, { from: string; to: string; count: number }> {
  const links = new Map<string, { from: string; to: string; count: number }>();
  for (const e of graph.edges) {
    if (e.kind !== kind) continue;
    const src = graph.byId.get(e.src);
    const dst = graph.byId.get(e.dst);
    if (!src || !dst || isTestPath(src.file) || isTestPath(dst.file)) continue;
    const [from, to] = [group(src.file), group(dst.file)];
    if (from === to) continue;
    const key = `${from}\u0000${to}`;
    const link = links.get(key) ?? { from, to, count: 0 };
    link.count += 1;
    links.set(key, link);
  }
  return links;
}
