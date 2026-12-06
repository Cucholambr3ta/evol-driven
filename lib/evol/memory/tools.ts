// Pi-side adapter (E5; registered by the extension in E7). Memory is reached only through the tools gentle-engram
// injects (CLAUDE.md §4): no own client. `executeTool` exists only inside a tool's execute, so syncing is a tool.
// These tools read and write the memory mirror; none of them can approve a phase or advance the pipeline (D22).
import { Type } from "typebox";
import { engramProjectName } from "./project.ts";
import { confirmEvent, memoryStatus, reconcile, syncPending } from "./sync.ts";
import type { MemoryPort, Observation, SaveResult } from "./sync.ts";
import { loadState } from "../state.ts";

/** The part of Pi's tool context this adapter uses. */
export interface ToolContext {
	executeTool(name: string, args: Record<string, unknown>): Promise<{ isError?: boolean; content?: unknown; details?: unknown } & Record<string, unknown>>;
}

const asText = (value: unknown): string => {
	try {
		return typeof value === "string" ? value : JSON.stringify(value);
	} catch {
		return "";
	}
};

/** Pulls observations out of a mem_search result without assuming one exact shape: JSON objects with id+content. */
export function parseObservations(result: unknown): Observation[] {
	const text = asText(result);
	const found: Observation[] = [];
	const visit = (node: unknown): void => {
		if (Array.isArray(node)) return node.forEach(visit);
		if (node && typeof node === "object") {
			const o = node as Record<string, unknown>;
			if ((typeof o["id"] === "number" || typeof o["id"] === "string") && typeof o["content"] === "string") {
				found.push({ id: String(o["id"]), content: o["content"] as string, ...(typeof o["title"] === "string" ? { title: o["title"] as string } : {}) });
			}
			Object.values(o).forEach(visit);
			if (typeof o["text"] === "string") {
				try {
					visit(JSON.parse(o["text"] as string));
				} catch {
					/* plain text block: handled below */
				}
			}
		}
	};
	visit(result);
	if (found.length === 0 && text !== "") {
		// Plain-text results: "#<id> ..." blocks. Only the marker line matters for reconciliation.
		for (const block of text.split(/\n(?=#\d+\b)|(?=#\d+ )/)) {
			const id = /^#(\d+)/.exec(block.trim())?.[1];
			if (id) found.push({ id, content: block });
		}
	}
	// The same observation can appear twice in one result (content text and structured details): count it once.
	return [...new Map(found.map((o) => [o.id, o])).values()];
}

export function toolPort(ctx: ToolContext): MemoryPort {
	return {
		async save(observation): Promise<SaveResult> {
			let out;
			try {
				out = await ctx.executeTool("mem_save", { title: observation.title, content: observation.content, type: observation.type, topic_key: observation.topicKey, project: observation.project });
			} catch (error) {
				return { ok: false, error: error instanceof Error ? error.message : String(error), retryable: true };
			}
			if (out?.isError) {
				const message = asText(out.content ?? out.details);
				return { ok: false, error: message.slice(0, 300), retryable: !/not found|invalid|unknown tool/i.test(message) };
			}
			const id = /\\*"id\\*"\s*:\s*\\*"?(\d+)/.exec(asText(out))?.[1];
			return id ? { ok: true, remoteId: id } : { ok: true };
		},
		async search(query, project): Promise<Observation[] | null> {
			try {
				const out = await ctx.executeTool("mem_search", { query, project });
				if (out?.isError) return null;
				return parseObservations(out);
			} catch {
				return null;
			}
		},
	};
}

export interface MemoryToolDefinition {
	name: string;
	description: string;
	parameters: unknown;
	execute(toolCallId: string, params: Record<string, unknown>, signal: unknown, onUpdate: unknown, ctx: ToolContext): Promise<{ content: { type: "text"; text: string }[]; details: Record<string, unknown> }>;
}

const reply = (text: string, details: Record<string, unknown> = {}) => ({ content: [{ type: "text" as const, text }], details });

/** The three tools of E5. `root` is the project root the extension resolved; none of them touches the gate. */
export function createMemoryTools(root: string): MemoryToolDefinition[] {
	return [
		{
			name: "evol_memoria_estado",
			description: "Read-only: how many evol memory events are pending, unverified, confirmed or failed.",
			parameters: Type.Object({}),
			async execute() {
				const status = memoryStatus(root);
				return reply(JSON.stringify(status), { ...status });
			},
		},
		{
			name: "evol_memoria_sincronizar",
			description: "Sends pending evol memory events to Engram and reconciles unverified ones. A failure never blocks the pipeline.",
			parameters: Type.Object({ limit: Type.Optional(Type.Number({ minimum: 1, maximum: 200 })) }),
			async execute(_id, params, _s, _u, ctx) {
				const port = toolPort(ctx);
				const reconciled = await reconcile(root, port);
				const sent = await syncPending(root, port, typeof params["limit"] === "number" ? params["limit"] : 50);
				return reply(JSON.stringify({ reconciled, sent }), { reconciled, sent });
			},
		},
		{
			name: "evol_memoria_confirmar",
			description: "Confirms one evol memory event only if Engram itself returns it. Your own statement that it was saved is not used.",
			parameters: Type.Object({ id: Type.String({ minLength: 1 }) }),
			async execute(_id, params, _s, _u, ctx) {
				const outcome = await confirmEvent(root, toolPort(ctx), String(params["id"]));
				return reply(JSON.stringify(outcome), { ...outcome });
			},
		},
	];
}

export const projectOf = (root: string): string => engramProjectName(loadState(root).projectId);
