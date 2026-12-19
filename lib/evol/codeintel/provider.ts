// The common face of a code-intelligence backend. Only the native indexer exists (D1: GitNexus is out).
import { UserError } from "../errors.ts";

export interface SymbolRef {
	id: string;
	kind: string;
	name: string;
	file: string;
	line: number;
}

export interface ImpactItem extends SymbolRef {
	/** Hops from the target. 1 = direct dependent. */
	depth: number;
	/** Kind of the relation that links it to the previous step (CALLS, EXTENDS, TESTS, IMPORTS). */
	via: string;
}

export interface ImpactResult {
	target: SymbolRef;
	dependents: ImpactItem[];
}

export interface TraceStep extends SymbolRef {
	depth: number;
	/** Id of the step that calls this one. */
	from: string;
}

export interface TraceResult {
	entry: SymbolRef;
	steps: TraceStep[];
}

export interface QueryOptions {
	maxDepth?: number;
}

/** Read-only queries over the code graph. */
export interface CodeIntelProvider {
	readonly name: string;
	findSymbol(query: string): Promise<SymbolRef[]>;
	impact(query: string, options?: QueryOptions): Promise<ImpactResult>;
	trace(query: string, options?: QueryOptions): Promise<TraceResult>;
}

export class SymbolNotFoundError extends UserError {
	constructor(query: string) {
		super("codeintel.symbol_not_found", { query });
		this.name = "SymbolNotFoundError";
	}
}

export class AmbiguousSymbolError extends UserError {
	candidates: SymbolRef[];
	constructor(query: string, candidates: SymbolRef[]) {
		super("codeintel.symbol_ambiguous", { query, count: candidates.length, candidates: candidates.map((c) => `  - ${c.id} (${c.kind})`).join("\n") });
		this.name = "AmbiguousSymbolError";
		this.candidates = candidates;
	}
}
