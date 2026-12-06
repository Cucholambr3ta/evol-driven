// The providers that E4b contributes to the pipeline and to the export: code intelligence and criteria coverage.
// Pass them to `loadContext(root, { providers })` and `buildExport(ctx, exportProviders)`; a phase that needs one
// that is missing blocks, it never passes.
import { changedSymbolsWithoutTests } from "./codeintel/changes.ts";
import { coverageFindings, coverageReport } from "./coverage.ts";
import type { ExportProviders } from "./export.ts";
import type { PipelineProviders } from "./pipeline.ts";
import { riskReport } from "./risk.ts";

export const codeIntelPipelineProviders: Pick<PipelineProviders, "changedSymbolsWithoutTests" | "criteriaCoverage"> = {
	changedSymbolsWithoutTests,
	criteriaCoverage: coverageFindings,
};

export const codeIntelExportProviders: Required<ExportProviders> = {
	coverage: (ctx) => coverageReport(ctx),
	risk: (ctx) => riskReport(ctx.root),
};
