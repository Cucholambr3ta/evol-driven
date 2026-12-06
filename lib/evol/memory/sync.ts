// Projection to Engram and reconciliation (plan §8.3-8.4). Engram can never approve a phase or restore authoritative
// state; a failure here never blocks the pipeline. Delivery is at-least-once with explicit reconciliation: before
// anything is sent again the marker is searched, so an unacknowledged save is not duplicated.
import { markerFor, toObservation } from "./event.ts";
import type { MemoryEvent, MirrorEntry, MirrorState } from "./event.ts";
import { readEvents, readMirror, setMirror } from "./store.ts";

export interface Observation {
	id: string;
	title?: string;
	content: string;
}

export interface SaveResult {
	/** True only when the runtime acknowledged the save (not a model's statement). */
	ok: boolean;
	remoteId?: string;
	error?: string;
	/** False for rejections that retrying cannot fix (invalid payload, tool missing). */
	retryable?: boolean;
}

/** How memory is reached. In a session it wraps ctx.executeTool("mem_save"/"mem_search"); tests pass a fake. */
export interface MemoryPort {
	save(observation: ReturnType<typeof toObservation>): Promise<SaveResult>;
	/** Observations under a topic of a project, or null when Engram cannot be queried right now. */
	search(query: string, project: string): Promise<Observation[] | null>;
}

export const MAX_ATTEMPTS = 5;

export interface SyncReport {
	confirmed: number;
	sentUnverified: number;
	failed: number;
	blocked: number;
	reconciledBack: number;
	duplicates: number;
	skipped: number;
	unreachable: boolean;
}

const emptyReport = (): SyncReport => ({ confirmed: 0, sentUnverified: 0, failed: 0, blocked: 0, reconciledBack: 0, duplicates: 0, skipped: 0, unreachable: false });

/** Looks the event up in Engram by its marker. null = cannot tell (never a guess). */
export async function findRemote(port: MemoryPort, event: MemoryEvent): Promise<Observation[] | null> {
	const found = await port.search(markerFor(event.id), event.project);
	if (found === null) return null;
	return found.filter((o) => o.content.includes(markerFor(event.id)));
}

async function reconcileOne(root: string, port: MemoryPort, event: MemoryEvent, report: SyncReport): Promise<MirrorState | "unknown"> {
	const found = await findRemote(port, event);
	if (found === null) {
		report.unreachable = true;
		return "unknown";
	}
	if (found.length === 0) {
		setMirror(root, event.id, { state: "pendiente" });
		report.reconciledBack++;
		return "pendiente";
	}
	setMirror(root, event.id, { state: "confirmado", remote: found[0].id, ...(found.length > 1 ? { duplicates: found.length - 1 } : {}) });
	report.confirmed++;
	report.duplicates += found.length - 1;
	return "confirmado";
}

/** Reconciles every unverified or failed event against Engram without sending anything new. */
export async function reconcile(root: string, port: MemoryPort): Promise<SyncReport> {
	const report = emptyReport();
	const mirror = readMirror(root);
	for (const event of readEvents(root).events) {
		const entry = mirror[event.id];
		if (entry && (entry.state === "confirmado" || entry.state === "error-bloqueante" || entry.state === "pendiente")) continue;
		await reconcileOne(root, port, event, report);
	}
	return report;
}

/** Sends what is pending. Marks "sent, unverified" BEFORE saving, so a crash mid-save never reads as stored or as lost. */
export async function syncPending(root: string, port: MemoryPort, limit = 50): Promise<SyncReport> {
	const report = emptyReport();
	const mirror = readMirror(root);
	let sent = 0;
	for (const event of readEvents(root).events) {
		const entry: MirrorEntry | undefined = mirror[event.id];
		// No state at all means the state file was lost: find out first instead of risking a duplicate.
		if (entry === undefined || entry.state === "enviado-no-verificado") {
			const outcome = await reconcileOne(root, port, event, report);
			if (outcome !== "pendiente") continue;
		} else if (entry.state === "confirmado" || entry.state === "error-bloqueante") {
			continue;
		} else if (entry.state === "error-recuperable" && entry.attempts >= MAX_ATTEMPTS) {
			setMirror(root, event.id, { state: "error-bloqueante", error: entry.error ?? "attempts exhausted" });
			report.blocked++;
			continue;
		}
		if (sent >= limit) {
			report.skipped++;
			continue;
		}
		sent++;
		const attempts = (readMirror(root)[event.id]?.attempts ?? 0) + 1;
		setMirror(root, event.id, { state: "enviado-no-verificado", attempts });
		let result: SaveResult;
		try {
			result = await port.save(toObservation(event));
		} catch (error) {
			result = { ok: false, error: error instanceof Error ? error.message : String(error), retryable: true };
		}
		if (result.ok && result.remoteId) {
			setMirror(root, event.id, { state: "confirmado", remote: result.remoteId });
			report.confirmed++;
		} else if (result.ok) {
			report.sentUnverified++; // saved but no id came back: stays unverified until reconciled
		} else if (result.retryable === false) {
			setMirror(root, event.id, { state: "error-bloqueante", error: result.error ?? "rejected" });
			report.blocked++;
		} else {
			setMirror(root, event.id, { state: "error-recuperable", error: result.error ?? "unavailable" });
			report.failed++;
			report.unreachable = true;
			break; // Engram is down: stop here, keep the rest pending, do not hammer it
		}
	}
	return report;
}

/**
 * evol_memoria_confirmar: confirms ONE event only if Engram itself shows it. The model's claim that it was saved is
 * not an input; an event the model says it stored but Engram does not have stays as it was.
 */
export async function confirmEvent(root: string, port: MemoryPort, id: string): Promise<{ confirmed: boolean; reason?: "unknown-event" | "unreachable" | "not-found" }> {
	const event = readEvents(root).events.find((e) => e.id === id);
	if (!event) return { confirmed: false, reason: "unknown-event" };
	const found = await findRemote(port, event);
	if (found === null) return { confirmed: false, reason: "unreachable" };
	if (found.length === 0) return { confirmed: false, reason: "not-found" };
	setMirror(root, id, { state: "confirmado", remote: found[0].id, ...(found.length > 1 ? { duplicates: found.length - 1 } : {}) });
	return { confirmed: true };
}

export interface MemoryStatus {
	total: number;
	byState: Record<MirrorState, number>;
	unreadable: number;
}

export function memoryStatus(root: string): MemoryStatus {
	const { events, unreadable } = readEvents(root);
	const mirror = readMirror(root);
	const byState: Record<MirrorState, number> = { pendiente: 0, "enviado-no-verificado": 0, confirmado: 0, "error-recuperable": 0, "error-bloqueante": 0 };
	for (const event of events) byState[mirror[event.id]?.state ?? "enviado-no-verificado"]++;
	return { total: events.length, byState, unreadable };
}

/** Reads what the inherited ODD flow stored (odd/<feature>/tasks) so old memory stays usable (read only). */
export async function readLegacyOdd(port: MemoryPort, project: string, feature: string): Promise<Observation[] | null> {
	return port.search(`odd/${feature}/tasks`, project);
}

export { topicFor } from "./event.ts";
