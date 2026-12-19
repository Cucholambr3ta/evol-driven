// The read-only queries E7 exposes to the agent as Pi tools (impact, trace, symbol search, coverage, risk, reference
// documentation). They are plain functions with a typed input and no way to approve, advance a phase or touch the
// gate: this module does not import the pipeline's acts, the controller or the signed log (D12, D22). The only thing
// they write is the rebuildable cache under `.evol/` (the code graph); `tests/evol-codeintel-readonly.test.ts` pins both.
import { Type, type Static, type TSchema } from "typebox";
import { NativeProvider } from "./codeintel/native-provider.ts";
import type { ImpactResult, SymbolRef, TraceResult } from "./codeintel/provider.ts";
import { UserError } from "./errors.ts";
import { coverageReport } from "./coverage.ts";
import type { CoverageReport } from "./coverage.ts";
import { searchKnowledge } from "./knowledge/search.ts";
import type { SearchResult } from "./knowledge/search.ts";
import { knowledgeStatus } from "./knowledge/status.ts";
import type { SourceStatus } from "./knowledge/status.ts";
import type { PipelineContext } from "./pipeline.ts";
import { riskReport } from "./risk.ts";
import type { RiskEntry } from "./risk.ts";

export interface ReadOnlyTool<S extends TSchema, R> {
	name: string;
	/** Catalog key of the description the agent and the person read. */
	descriptionKey: string;
	input: S;
	/** Always false: nothing in this list changes the pipeline, the gate or the project's files. */
	mutates: false;
	run(input: Static<S>, ctx: PipelineContext): R | Promise<R>;
}

const Find = Type.Object({ query: Type.String({ minLength: 1 }) });
const Query = Type.Object({ query: Type.String({ minLength: 1 }), maxDepth: Type.Optional(Type.Integer({ minimum: 1, maximum: 50 })) });
const Search = Type.Object({
	query: Type.String({ minLength: 1 }),
	sources: Type.Optional(Type.Array(Type.String({ minLength: 1 }))),
	limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 20 })),
});
const Nothing = Type.Object({});

const native = (ctx: PipelineContext): NativeProvider => new NativeProvider(ctx.root);

export const READ_ONLY_TOOLS = {
	evol_find_symbol: {
		name: "evol_find_symbol",
		descriptionKey: "tool.find_symbol.description",
		input: Find,
		mutates: false,
		run: (input, ctx) => native(ctx).findSymbol(input.query),
	} satisfies ReadOnlyTool<typeof Find, Promise<SymbolRef[]>>,
	evol_impact: {
		name: "evol_impact",
		descriptionKey: "tool.impact.description",
		input: Query,
		mutates: false,
		run: (input, ctx) => native(ctx).impact(input.query, input.maxDepth ? { maxDepth: input.maxDepth } : {}),
	} satisfies ReadOnlyTool<typeof Query, Promise<ImpactResult>>,
	evol_trace: {
		name: "evol_trace",
		descriptionKey: "tool.trace.description",
		input: Query,
		mutates: false,
		run: (input, ctx) => native(ctx).trace(input.query, input.maxDepth ? { maxDepth: input.maxDepth } : {}),
	} satisfies ReadOnlyTool<typeof Query, Promise<TraceResult>>,
	evol_coverage: {
		name: "evol_coverage",
		descriptionKey: "tool.coverage.description",
		input: Nothing,
		mutates: false,
		run: (_input, ctx) => coverageReport(ctx),
	} satisfies ReadOnlyTool<typeof Nothing, CoverageReport>,
	evol_risk: {
		name: "evol_risk",
		descriptionKey: "tool.risk.description",
		input: Nothing,
		mutates: false,
		run: (_input, ctx) => riskReport(ctx.root),
	} satisfies ReadOnlyTool<typeof Nothing, RiskEntry[]>,
	evol_knowledge_search: {
		name: "evol_knowledge_search",
		descriptionKey: "tool.knowledge_search.description",
		input: Search,
		mutates: false,
		run: (input, ctx) => {
			// Off unless the project turns it on; a project that narrows its sources stays within them.
			if (ctx.config.knowledge?.activo !== true) throw new UserError("knowledge.off");
			const sources = input.sources ?? ctx.config.knowledge.fuentes;
			return searchKnowledge({ consulta: input.query, ...(sources ? { fuentes: sources } : {}), ...(input.limit ? { limite: input.limit } : {}) });
		},
	} satisfies ReadOnlyTool<typeof Search, SearchResult>,
	evol_knowledge_status: {
		name: "evol_knowledge_status",
		descriptionKey: "tool.knowledge_status.description",
		input: Nothing,
		mutates: false,
		run: (_input, ctx) => knowledgeStatus({ root: ctx.root }),
	} satisfies ReadOnlyTool<typeof Nothing, SourceStatus[]>,
};

export type ReadOnlyToolName = keyof typeof READ_ONLY_TOOLS;
