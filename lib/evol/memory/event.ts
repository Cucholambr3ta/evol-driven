// Memory events (E5, D11, D26). The local journal stays the source of truth; Engram receives a projection that can
// be retried and reconciled. A model's words are never evidence that something was stored (plan §8.3).
import { randomUUID } from "node:crypto";

export const SCHEMA_VERSION = 1;
export const MEMORY_KINDS = ["feature", "decision", "leccion", "contexto", "aprobacion", "pipeline"] as const;
export type MemoryKind = (typeof MEMORY_KINDS)[number];

/** Mirror states of plan §8.3. */
export const MIRROR_STATES = ["pendiente", "enviado-no-verificado", "confirmado", "error-recuperable", "error-bloqueante"] as const;
export type MirrorState = (typeof MIRROR_STATES)[number];

export interface MemoryEvent {
	v: number;
	id: string;
	project: string;
	kind: MemoryKind;
	ts: string;
	/** Reference to the artifact the event is about (path or id), never its content. */
	ref: string;
	payload: Record<string, unknown>;
}

export interface MirrorEntry {
	state: MirrorState;
	attempts: number;
	remote?: string;
	duplicates?: number;
	error?: string;
	updated: string;
}

/**
 * Engram topics. Engram upserts by (project, topic_key) (measured in E5 against the real server: two events sharing a
 * topic collapsed into one observation), and these events are append-only, so every event gets its own key under
 * `evol/<kind>` (`evol/feature/<feature>` for features).
 */
export function topicFor(kind: MemoryKind, feature: string | undefined, eventId: string): string {
	return kind === "feature" ? `evol/feature/${feature ?? "general"}/${eventId}` : `evol/${kind}/${eventId}`;
}

/** The line stored inside every observation so it can be found again without trusting any remote id. */
export const markerFor = (id: string): string => `evol-event: ${id}`;

/** Keys whose values never leave the machine, whatever the event (restricted class, plan §9). */
const RESTRICTED_KEY = /^(?:.*(?:password|passwd|secret|token|api[_-]?key|private[_-]?key|hmac|credential|authorization).*)$/i;

const SECRET_PATTERNS: [RegExp, string][] = [
	[/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, "[REDACTED:private-key]"],
	[/\b(?:ghp|gho|ghu|ghs|ghr|github_pat)_[A-Za-z0-9_]{20,}\b/g, "[REDACTED:github-token]"],
	[/\bsk-[A-Za-z0-9_-]{20,}\b/g, "[REDACTED:api-key]"],
	[/\bAKIA[0-9A-Z]{16}\b/g, "[REDACTED:aws-key]"],
	[/\bxox[abprs]-[A-Za-z0-9-]{10,}\b/g, "[REDACTED:slack-token]"],
	[/\bBearer\s+[A-Za-z0-9._~+/=-]{16,}/gi, "Bearer [REDACTED]"],
	[/\b(password|passwd|secret|token|api[_-]?key)\s*[=:]\s*["']?[^\s"',;]{4,}/gi, "$1=[REDACTED]"],
];

export function redactText(text: string): string {
	return SECRET_PATTERNS.reduce((acc, [pattern, replacement]) => acc.replace(pattern, replacement), text);
}

/** Drops restricted keys and redacts secrets inside strings, recursively. Never throws; bounds depth and size. */
export function redactPayload(value: unknown, depth = 0): unknown {
	if (depth > 6) return "[TRUNCATED]";
	if (typeof value === "string") return redactText(value).slice(0, 4000);
	if (Array.isArray(value)) return value.slice(0, 50).map((v) => redactPayload(v, depth + 1));
	if (value && typeof value === "object") {
		const out: Record<string, unknown> = {};
		for (const [key, inner] of Object.entries(value as Record<string, unknown>)) {
			if (RESTRICTED_KEY.test(key)) continue;
			out[key] = redactPayload(inner, depth + 1);
		}
		return out;
	}
	return value;
}

export function createEvent(input: { project: string; kind: MemoryKind; ref: string; payload?: Record<string, unknown>; now?: Date; id?: string }): MemoryEvent {
	return {
		v: SCHEMA_VERSION,
		id: input.id ?? randomUUID(),
		project: input.project,
		kind: input.kind,
		ts: (input.now ?? new Date()).toISOString(),
		ref: input.ref,
		payload: redactPayload(input.payload ?? {}) as Record<string, unknown>,
	};
}

/** What is written to Engram: a title, a type and a body that carries the marker. Redacted again as a last barrier. */
export function toObservation(event: MemoryEvent): { title: string; content: string; type: string; topicKey: string; project: string } {
	const feature = typeof event.payload["feature"] === "string" ? (event.payload["feature"] as string) : undefined;
	const body = [markerFor(event.id), `kind: ${event.kind}`, `ref: ${event.ref}`, `ts: ${event.ts}`, `schema: ${event.v}`, JSON.stringify(event.payload)].join("\n");
	return {
		title: redactText(`${event.kind}: ${event.ref}`).slice(0, 120),
		content: redactText(body),
		type: event.kind === "decision" ? "decision" : "discovery",
		topicKey: topicFor(event.kind, feature, event.id),
		project: event.project,
	};
}
