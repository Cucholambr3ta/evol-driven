// The browser side of the tower server's closed contract (lib/tower-server.ts). Nothing here approves or advances a phase.
export async function postAction(action: Record<string, unknown>): Promise<boolean> {
	try {
		const r = await fetch("api/action", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(action) });
		return r.status === 202;
	} catch {
		return false;
	}
}

export const artifactUrl = (sessionId: string, path: string): string => `api/artifact?session=${encodeURIComponent(sessionId)}&path=${encodeURIComponent(path)}`;

export interface Memory { id: number; type?: string; title?: string; content?: string; created_at?: string; review_after?: string }

/** Throws when Engram cannot be reached; an empty answer is an empty list. */
export async function searchMemory(project: string, q: string): Promise<Memory[]> {
	if (!q) return [];
	const r = await fetch(`api/memory/search?${new URLSearchParams({ project, q })}`);
	return r.ok ? ((await r.json()) as Memory[]) : [];
}
export async function reviewMemory(project: string): Promise<Memory[]> {
	const r = await fetch(`api/memory/review?${new URLSearchParams({ project })}`);
	return r.ok ? (((await r.json()) as { observations?: Memory[] }).observations ?? []) : [];
}
