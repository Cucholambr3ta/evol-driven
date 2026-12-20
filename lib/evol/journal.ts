import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync, openSync, readSync, closeSync } from "node:fs";
import { dirname } from "node:path";
import { evolPath } from "./paths.ts";

export interface JournalEvent {
	ts: string;
	type: string;
	[key: string]: unknown;
}

/** True when the file is non-empty and its last byte is not a newline: a crash cut the last append in half. */
function endsMidLine(file: string): boolean {
	if (!existsSync(file) || statSync(file).size === 0) return false;
	const fd = openSync(file, "r");
	try {
		const last = Buffer.alloc(1);
		readSync(fd, last, 0, 1, statSync(file).size - 1);
		return last[0] !== 0x0a;
	} finally {
		closeSync(fd);
	}
}

/**
 * Append-only local record of what happened. It is the source of truth; Engram only receives a projection (D26).
 * If a crash left a half-written last line, the new event starts on its own line instead of fusing with it.
 */
export function journalAppend(root: string, type: string, data: Record<string, unknown>): void {
	const file = evolPath(root, "journal.jsonl");
	mkdirSync(dirname(file), { recursive: true });
	const event: JournalEvent = { ts: new Date().toISOString(), type, ...data };
	appendFileSync(file, `${endsMidLine(file) ? "\n" : ""}${JSON.stringify(event)}\n`);
}

/**
 * Every valid event, in order, and how many lines could not be read. A damaged line never hides the events around it
 * (plan §21: recovery preserving valid events); nothing is rewritten or dropped from the file.
 */
export function journalScan(root: string): { events: JournalEvent[]; damaged: number } {
	const file = evolPath(root, "journal.jsonl");
	if (!existsSync(file)) return { events: [], damaged: 0 };
	const events: JournalEvent[] = [];
	let damaged = 0;
	for (const line of readFileSync(file, "utf8").split("\n")) {
		if (!line.trim()) continue;
		try {
			const value = JSON.parse(line) as unknown;
			if (value && typeof value === "object" && typeof (value as JournalEvent).type === "string") events.push(value as JournalEvent);
			else damaged++;
		} catch {
			damaged++;
		}
	}
	return { events, damaged };
}

export function journalRead(root: string): JournalEvent[] {
	return journalScan(root).events;
}
