import { journalAppend } from "./journal.ts";
import type { Recorder } from "./pipeline.ts";

/**
 * The local journal is the source of truth (D26). The projection to Engram (topics evol/..., deferred and reconciled)
 * is E5's job and plugs in here; until then nothing leaves the machine.
 */
export function journalRecorder(root: string): Recorder {
	return (type, data) => journalAppend(root, type, data);
}
