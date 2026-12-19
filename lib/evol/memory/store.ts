// Local queue and mirror state (D25/D26). Events are append-only; the mirror state is a small atomic file, so a crash
// between "sent" and "acknowledged" leaves an honest "sent, unverified" entry instead of a lie in either direction.
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { evolPath } from "../paths.ts";
import { SCHEMA_VERSION } from "./event.ts";
import type { MemoryEvent, MirrorEntry } from "./event.ts";

const eventsFile = (root: string) => evolPath(root, "memoria-eventos.jsonl");
const stateFile = (root: string) => evolPath(root, "memoria-estado.json");

export function appendEvent(root: string, event: MemoryEvent): void {
	mkdirSync(dirname(eventsFile(root)), { recursive: true });
	appendFileSync(eventsFile(root), `${JSON.stringify(event)}\n`);
	const state = readMirror(root);
	if (!state[event.id]) writeMirror(root, { ...state, [event.id]: { state: "pendiente", attempts: 0, updated: event.ts } });
}

/** Skips lines it cannot read or that carry a newer schema: they are reported, never guessed at. */
export function readEvents(root: string): { events: MemoryEvent[]; unreadable: number } {
	if (!existsSync(eventsFile(root))) return { events: [], unreadable: 0 };
	const events: MemoryEvent[] = [];
	let unreadable = 0;
	for (const line of readFileSync(eventsFile(root), "utf8").split("\n")) {
		if (line === "") continue;
		try {
			const parsed = JSON.parse(line) as MemoryEvent;
			if (typeof parsed.id === "string" && typeof parsed.kind === "string" && parsed.v <= SCHEMA_VERSION) events.push(parsed);
			else unreadable++;
		} catch {
			unreadable++;
		}
	}
	return { events, unreadable };
}

export function readMirror(root: string): Record<string, MirrorEntry> {
	if (!existsSync(stateFile(root))) return {};
	try {
		return JSON.parse(readFileSync(stateFile(root), "utf8")) as Record<string, MirrorEntry>;
	} catch {
		return {}; // an unreadable mirror file only loses sync state; reconciliation rebuilds it from the events and Engram
	}
}

export function writeMirror(root: string, state: Record<string, MirrorEntry>): void {
	mkdirSync(dirname(stateFile(root)), { recursive: true });
	const temporary = `${stateFile(root)}.${process.pid}.tmp`;
	writeFileSync(temporary, `${JSON.stringify(state, null, 2)}\n`);
	renameSync(temporary, stateFile(root));
}

export function setMirror(root: string, id: string, patch: Partial<MirrorEntry> & Pick<MirrorEntry, "state">, now: Date = new Date()): MirrorEntry {
	const state = readMirror(root);
	const next: MirrorEntry = { attempts: 0, ...state[id], ...patch, updated: now.toISOString() };
	writeMirror(root, { ...state, [id]: next });
	return next;
}
