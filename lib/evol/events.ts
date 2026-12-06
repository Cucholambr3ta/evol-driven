import { journalAppend } from "./journal.ts";
import { createEvent } from "./memory/event.ts";
import type { MemoryKind } from "./memory/event.ts";
import { engramProjectName } from "./memory/project.ts";
import { appendEvent } from "./memory/store.ts";
import type { Recorder } from "./pipeline.ts";
import { loadState } from "./state.ts";

/** Which journal events are projected to Engram, and under which kind (topic). Everything else stays local. */
const PROJECTED: Record<string, MemoryKind> = { approved: "aprobacion", "phase-completed": "pipeline", done: "pipeline", lesson: "leccion", decision: "decision" };

/**
 * The local journal is the source of truth (D26). Projectable events are also queued for Engram (E5); the queue is
 * sent later, from a tool, and never blocks the pipeline: a queueing failure is journaled and the act goes on.
 */
export function journalRecorder(root: string): Recorder {
	return (type, data) => {
		journalAppend(root, type, data);
		const kind = PROJECTED[type];
		if (!kind) return;
		try {
			const project = engramProjectName(loadState(root).projectId);
			appendEvent(root, createEvent({ project, kind, ref: typeof data["phase"] === "string" ? (data["phase"] as string) : type, payload: { type, ...data } }));
		} catch (error) {
			journalAppend(root, "memory-queue-error", { for: type, error: error instanceof Error ? error.message : String(error) });
		}
	};
}
