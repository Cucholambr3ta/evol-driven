// Gate entries, signing and chain verification. The on-disk format is evol 0.5's (D20): entries written by
// 0.5 still verify. Everything that needs the key or the anchor lives in controller.ts, outside the agent's reach.
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { userInfo } from "node:os";
import { GateBlockedError } from "./errors.ts";
import { sha256 } from "./hash.ts";
import { evolPath } from "./paths.ts";
import { nextPhase } from "./phases.ts";
import type { Phase } from "./phases.ts";

export const GENESIS = "0".repeat(64);

export interface GateEntry {
	seq: number;
	timestamp: string;
	phase: Phase;
	approver: string;
	/** "config-cambiada" (D43) records, signed, that a person changed the configuration; `anulacion` carries what changed. */
	action: "approved" | "ciclo-nuevo" | "config-cambiada";
	/** Set when the approval skipped a check that normally stops it; part of what is signed. */
	anulacion?: string;
	/** The cycle this entry belongs to; absent in the first cycle and in entries from before the field existed. */
	ciclo?: number;
	/** path (relative to the project) -> sha256 of the file at approval time */
	artifacts: Record<string, string>;
	nonce: string;
	previous_hash: string;
	payload_hash: string;
	signature: string;
}

/** `reason` is a catalog key (gate.reason.*); `params` fill its placeholders. */
export interface ChainResult {
	ok: boolean;
	reason?: string;
	seq?: number;
}

type EntryBase = Omit<GateEntry, "seq" | "nonce" | "previous_hash" | "payload_hash" | "signature">;

export function sortedArtifacts(artifacts: Record<string, string>): Record<string, string> {
	return Object.fromEntries(Object.entries(artifacts).sort(([a], [b]) => a.localeCompare(b)));
}

/** Canonical JSON of the signed fields, in a fixed order. */
export function canonicalPayload(entry: Omit<GateEntry, "payload_hash" | "signature">): string {
	return JSON.stringify({
		seq: entry.seq,
		timestamp: entry.timestamp,
		phase: entry.phase,
		approver: entry.approver,
		action: entry.action,
		// undefined is left out of the JSON, so entries written before these fields still verify
		anulacion: entry.anulacion,
		ciclo: entry.ciclo,
		artifacts: sortedArtifacts(entry.artifacts),
		nonce: entry.nonce,
		previous_hash: entry.previous_hash,
	});
}

export function sign(key: Buffer, text: string): string {
	return createHmac("sha256", key).update(text).digest("base64");
}

export function constantTimeEqual(a: string, b: string): boolean {
	const left = Buffer.from(a);
	const right = Buffer.from(b);
	return left.length === right.length && timingSafeEqual(left, right);
}

export function entryHash(entry: Pick<GateEntry, "payload_hash" | "signature">): string {
	return sha256(JSON.stringify({ payload_hash: entry.payload_hash, signature: entry.signature }));
}

export function logPath(root: string): string {
	return evolPath(root, "gate-log.jsonl");
}

/** A log line that cannot be parsed is not "empty": the whole log is unreadable and the gate blocks. */
export function readLog(root: string): GateEntry[] {
	const file = logPath(root);
	if (!existsSync(file)) return [];
	try {
		return readFileSync(file, "utf8")
			.split("\n")
			.filter(Boolean)
			.map((line) => JSON.parse(line) as GateEntry);
	} catch {
		throw new GateBlockedError("gate.reason.log_unreadable", { file });
	}
}

/** Builds the next entry of `log`, chained to its last entry and signed with `key`. */
export function buildEntry(key: Buffer, log: GateEntry[], base: EntryBase): GateEntry {
	const last = log[log.length - 1];
	const withChain: Omit<GateEntry, "payload_hash" | "signature"> = {
		...base,
		artifacts: sortedArtifacts(base.artifacts),
		seq: log.length,
		nonce: randomBytes(16).toString("base64"),
		previous_hash: last ? entryHash(last) : GENESIS,
	};
	const canonical = canonicalPayload(withChain);
	return { ...withChain, payload_hash: sha256(canonical), signature: sign(key, canonical) };
}

export function approvalBase(data: { phase: Phase; approver?: string; artifacts: Record<string, string>; anulacion?: string; ciclo?: number }): EntryBase {
	return {
		timestamp: new Date().toISOString(),
		phase: data.phase,
		approver: data.approver ?? userInfo().username,
		action: "approved",
		...(data.anulacion ? { anulacion: data.anulacion } : {}),
		...(data.ciclo ? { ciclo: data.ciclo } : {}),
		artifacts: data.artifacts,
	};
}

/** A cycle opening is not an approval: it is a boundary after which approvals of the previous cycle stop counting. */
export function cycleOpenBase(data: { approver?: string; ciclo: number; phase: Phase }): EntryBase {
	return {
		timestamp: new Date().toISOString(),
		phase: data.phase,
		approver: data.approver ?? userInfo().username,
		action: "ciclo-nuevo",
		ciclo: data.ciclo,
		artifacts: {},
	};
}

/** A person changed the configuration (a discipline on or off, D43): signed, with what changed, and the phase the project is in afterwards. */
export function configChangeBase(data: { approver?: string; phase: Phase; ciclo?: number; change: string }): EntryBase {
	return {
		timestamp: new Date().toISOString(),
		phase: data.phase,
		approver: data.approver ?? userInfo().username,
		action: "config-cambiada",
		anulacion: data.change,
		...(data.ciclo && data.ciclo > 1 ? { ciclo: data.ciclo } : {}),
		artifacts: {},
	};
}

/** Fail-closed chain check: any inconsistency makes the whole chain invalid. It cannot see a truncated tail: the anchor does. */
export function verifyChain(entries: GateEntry[], key: Buffer): ChainResult {
	let previous = GENESIS;
	for (const [index, entry] of entries.entries()) {
		if (entry.seq !== index) return { ok: false, reason: "gate.reason.sequence", seq: index };
		if (entry.previous_hash !== previous) return { ok: false, reason: "gate.reason.chain", seq: index };
		const canonical = canonicalPayload(entry);
		if (sha256(canonical) !== entry.payload_hash) return { ok: false, reason: "gate.reason.content", seq: index };
		if (!constantTimeEqual(sign(key, canonical), entry.signature)) return { ok: false, reason: "gate.reason.signature", seq: index };
		previous = entryHash(entry);
	}
	return { ok: true };
}

/**
 * The phase `state.json` should be in, from the signed log alone: the one after the last entry's phase, or
 * `"done"` after retro. `null` with no entries yet. `state.json` is a cache of the log, never the other way round.
 */
export function expectedPhase(entries: GateEntry[]): Phase | "done" | null {
	const last = entries.at(-1);
	if (!last) return null;
	if (last.action === "ciclo-nuevo" || last.action === "config-cambiada") return last.phase;
	return nextPhase(last.phase) ?? "done";
}

/**
 * Whether `state.json` can be where it says, given the signed log. It is where the log leads (`expectedPhase`), or on the
 * phase the last approval covers while `next` has not yet advanced it. Anything else is an edited state.json.
 */
export function stateMatchesLog(entries: GateEntry[], phase: Phase | "done"): boolean {
	const expected = expectedPhase(entries);
	if (expected === null || phase === expected) return true;
	const last = entries.at(-1);
	return last?.action === "approved" && last.phase === phase;
}

export function sameArtifacts(a: Record<string, string>, b: Record<string, string>): boolean {
	const ka = Object.keys(a);
	const kb = Object.keys(b);
	return ka.length === kb.length && ka.every((k) => a[k] === b[k]);
}

/**
 * The most recent approval of `phase` whose artifact hashes still match the files on disk. An entry from before
 * `cycle` never counts, even with matching hashes: an approval belongs to the cycle it was given in.
 */
export function findValidApproval(entries: GateEntry[], phase: Phase, current: Record<string, string>, cycle = 1): GateEntry | null {
	for (let i = entries.length - 1; i >= 0; i--) {
		const entry = entries[i];
		if (entry && (entry.ciclo ?? 1) < cycle) return null;
		if (entry && entry.action === "approved" && entry.phase === phase) {
			return sameArtifacts(entry.artifacts, current) ? entry : null;
		}
	}
	return null;
}
