// Read-only queries over the native graph. Nothing here can approve, advance a phase or write outside `.evol/`.
import { resolve } from "node:path";
import { withGraph } from "./indexer.ts";
import type { IndexOptions } from "./indexer.ts";
import { AmbiguousSymbolError, SymbolNotFoundError } from "./provider.ts";
import type { CodeIntelProvider, ImpactItem, ImpactResult, QueryOptions, SymbolRef, TraceResult, TraceStep } from "./provider.ts";
import { toSymbolRef } from "./store.ts";
import type { EdgeKind, GraphStore, NodeRow } from "./store.ts";

export class NativeProvider implements CodeIntelProvider {
	readonly name = "native";
	private readonly root: string;
	private readonly index: IndexOptions;

	constructor(root: string, options: { index?: IndexOptions } = {}) {
		this.root = resolve(root);
		this.index = options.index ?? {};
	}

	// The methods are async on purpose: failures must be rejected promises, not synchronous throws.
	private async use<T>(fn: (store: GraphStore) => T): Promise<T> {
		return withGraph(this.root, this.index, (store) => fn(store));
	}

	private resolveOne(store: GraphStore, query: string): NodeRow {
		const found = store.find(query);
		const [first] = found;
		if (!first) throw new SymbolNotFoundError(query);
		if (found.length > 1) throw new AmbiguousSymbolError(query, found.map(toSymbolRef));
		return first;
	}

	async findSymbol(query: string): Promise<SymbolRef[]> {
		return this.use((store) => store.find(query).map(toSymbolRef));
	}

	async impact(query: string, options: QueryOptions = {}): Promise<ImpactResult> {
		return this.use((store) => {
			const target = this.resolveOne(store, query);
			const seeds = [target.id, ...store.children(target.id)];
			const kinds: EdgeKind[] = target.kind === "file" ? ["IMPORTS", "CALLS", "EXTENDS", "TESTS"] : ["CALLS", "EXTENDS", "TESTS"];
			const dependents: ImpactItem[] = [];
			for (const row of store.dependents(seeds, kinds, options.maxDepth ?? 10)) {
				const node = store.getNode(row.id);
				if (node) dependents.push({ ...toSymbolRef(node), depth: row.depth, via: row.via });
			}
			return { target: toSymbolRef(target), dependents };
		});
	}

	async trace(query: string, options: QueryOptions = {}): Promise<TraceResult> {
		return this.use((store) => {
			const entry = this.resolveOne(store, query);
			const seeds = [entry.id, ...store.children(entry.id)];
			const steps: TraceStep[] = [];
			for (const row of store.reachable(seeds, options.maxDepth ?? 5)) {
				const node = store.getNode(row.id);
				if (node) steps.push({ ...toSymbolRef(node), depth: row.depth, from: row.from });
			}
			return { entry: toSymbolRef(entry), steps };
		});
	}
}
