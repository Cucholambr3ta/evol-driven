// The trusted controller (D22-D25, D40). It runs OUTSIDE the agent's sandbox and is the only writer of the gate
// log, the anchor and the keys. Agent-side code may only call verifyGate (read-only).
import { randomBytes } from "node:crypto";
import {
	appendFileSync, chmodSync, closeSync, copyFileSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync,
	renameSync, rmSync, statSync, writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { GateBlockedError, UserError } from "./errors.ts";
import {
	approvalBase, buildEntry, configChangeBase, constantTimeEqual, cycleOpenBase, entryHash, expectedPhase, logPath, readLog, sign,
	stateMatchesLog, verifyChain,
} from "./gate.ts";
import type { GateEntry } from "./gate.ts";
import { sha256 } from "./hash.ts";
import { legacyKeyDir } from "./paths.ts";
import type { Phase } from "./phases.ts";

export interface ControllerContext {
	/** The controller's own directory (see controllerDir()). Never inside the workspace. */
	stateDir: string;
	projectId: string;
	workspace: string;
}

/** Not a discriminated union on purpose: the project does not compile with strictNullChecks, so narrowing on `ok` would not work. */
export interface VerifyResult {
	ok: boolean;
	/** Set when ok: how many entries verified and whether an anchor vouches for the tip. */
	entries?: number;
	anchored?: boolean;
	/** Set when not ok: a catalog key (gate.reason.*) and the params that fill its placeholders. */
	reason?: string;
	params?: Record<string, string | number>;
	seq?: number;
}

const keyFile = (ctx: ControllerContext) => join(ctx.stateDir, "keys", `${ctx.projectId}.key`);
const anchorFile = (ctx: ControllerContext) => join(ctx.stateDir, "anchors", `${ctx.projectId}.json`);
const intentFile = (ctx: ControllerContext) => join(ctx.stateDir, "anchors", `${ctx.projectId}.intent.json`);
const lockFile = (ctx: ControllerContext) => join(ctx.stateDir, "anchors", `${ctx.projectId}.lock`);

function fsyncPath(path: string): void {
	// Windows flushes through a handle with write access; a read-only one fails with EPERM.
	const fd = openSync(path, process.platform === "win32" ? "r+" : "r");
	try {
		fsyncSync(fd);
	} finally {
		closeSync(fd);
	}
}

function atomicWrite(path: string, data: string): void {
	mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
	const temporary = `${path}.${process.pid}.tmp`;
	writeFileSync(temporary, data, { mode: 0o600 });
	fsyncPath(temporary);
	renameSync(temporary, path);
}

function prepareDirs(ctx: ControllerContext): void {
	mkdirSync(join(ctx.stateDir, "keys"), { recursive: true, mode: 0o700 });
	mkdirSync(join(ctx.stateDir, "anchors"), { recursive: true, mode: 0o700 });
}

/** Creates the project's key in the controller directory if it does not exist, adopting an evol 0.5 key when there is one. */
export function ensureProjectKey(ctx: ControllerContext): { created: boolean; adoptedLegacy: boolean } {
	prepareDirs(ctx);
	if (existsSync(keyFile(ctx))) return { created: false, adoptedLegacy: false };
	const legacy = join(legacyKeyDir(), `${ctx.projectId}.key`);
	if (existsSync(legacy)) {
		copyFileSync(legacy, keyFile(ctx));
		chmodSync(keyFile(ctx), 0o600);
		return { created: false, adoptedLegacy: true };
	}
	writeFileSync(keyFile(ctx), randomBytes(32).toString("hex"), { mode: 0o600 });
	return { created: true, adoptedLegacy: false };
}

/**
 * What doctor may say about the gate key without reading its content: where it is and whether other users could read it.
 * Read-only by construction (stat only).
 */
export function keyStatus(ctx: ControllerContext): { where: "controller" | "legacy" | "missing"; privateMode: boolean | null } {
	const modeOf = (path: string): boolean | null => {
		try {
			// Windows has no POSIX permission bits (access follows the folder's ACL): unknown, not "open"
			return process.platform === "win32" ? null : (statSync(path).mode & 0o077) === 0;
		} catch {
			return null;
		}
	};
	if (existsSync(keyFile(ctx))) return { where: "controller", privateMode: modeOf(keyFile(ctx)) };
	const legacy = join(legacyKeyDir(), `${ctx.projectId}.key`);
	if (existsSync(legacy)) return { where: "legacy", privateMode: modeOf(legacy) };
	return { where: "missing", privateMode: null };
}

/** `readOnly` (used by doctor, E10): an evol 0.5 key is read where it is, never copied into the controller directory. */
function readKey(ctx: ControllerContext, readOnly = false): Buffer {
	if (!existsSync(keyFile(ctx))) {
		const legacy = join(legacyKeyDir(), `${ctx.projectId}.key`);
		if (!existsSync(legacy)) {
			throw new UserError("gate.key_missing", { path: keyFile(ctx) });
		}
		if (readOnly) return Buffer.from(readFileSync(legacy, "utf8").trim(), "hex");
		ensureProjectKey(ctx);
	}
	return Buffer.from(readFileSync(keyFile(ctx), "utf8").trim(), "hex");
}

interface Anchor {
	seq: number;
	hash: string;
	mac: string;
}

function readAnchor(ctx: ControllerContext): Anchor | null {
	if (!existsSync(anchorFile(ctx))) return null;
	try {
		return JSON.parse(readFileSync(anchorFile(ctx), "utf8")) as Anchor;
	} catch {
		return { seq: -1, hash: "", mac: "" }; // unreadable anchor: verification treats it as altered
	}
}

function writeAnchor(ctx: ControllerContext, key: Buffer, seq: number, hash: string): void {
	atomicWrite(anchorFile(ctx), JSON.stringify({ seq, hash, mac: sign(key, `${seq}:${hash}`) }));
}

/** Exclusive lock with O_EXCL; a lock whose process died is reclaimed. Concurrent approvals serialize (T08). */
export function withLock<T>(ctx: ControllerContext, fn: () => T): T {
	prepareDirs(ctx);
	const file = lockFile(ctx);
	let acquired = false;
	for (let attempt = 0; attempt < 600 && !acquired; attempt++) {
		try {
			const fd = openSync(file, "wx");
			writeFileSync(fd, String(process.pid));
			closeSync(fd);
			acquired = true;
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
			let alive = true;
			try {
				process.kill(Number(readFileSync(file, "utf8") || 0), 0);
			} catch {
				alive = false;
			}
			if (!alive) {
				rmSync(file, { force: true });
				continue;
			}
			Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
		}
	}
	if (!acquired) throw new GateBlockedError("gate.reason.lock_busy");
	try {
		return fn();
	} finally {
		rmSync(file, { force: true });
	}
}

/**
 * Chain (evol 0.5 format) plus anchor. A log shorter than the anchor, or with another hash at the anchored seq, is a
 * rollback and blocks (T06/T07). A log ahead of the anchor is fine: recover() completes the anchor after a crash.
 */
export function verifyGate(ctx: ControllerContext, options: { readOnly?: boolean } = {}): VerifyResult {
	let log: GateEntry[];
	let key: Buffer;
	try {
		log = readLog(ctx.workspace);
		key = readKey(ctx, options.readOnly === true);
	} catch (error) {
		if (error instanceof GateBlockedError) return { ok: false, reason: error.reason, params: error.reasonParams as Record<string, string | number> };
		if (error instanceof UserError) return { ok: false, reason: error.code, params: error.params as Record<string, string | number> };
		throw error;
	}
	const chain = verifyChain(log, key);
	if (!chain.ok) return { ok: false, reason: chain.reason, seq: chain.seq };
	const anchor = readAnchor(ctx);
	if (anchor) {
		if (!constantTimeEqual(sign(key, `${anchor.seq}:${anchor.hash}`), anchor.mac)) return { ok: false, reason: "gate.reason.anchor_altered" };
		if (log.length === 0 || log.length - 1 < anchor.seq) {
			return { ok: false, reason: "gate.reason.rollback_short", seq: log.length - 1 };
		}
		const anchored = log[anchor.seq];
		if (!anchored || entryHash(anchored) !== anchor.hash) return { ok: false, reason: "gate.reason.rollback_mismatch", seq: anchor.seq };
	}
	return { ok: true, entries: log.length, anchored: anchor !== null };
}

/** Resolves a pending intent after a crash (T09): if the log got written, completes the anchor; otherwise discards it. */
export function recoverGate(ctx: ControllerContext): { recovered: boolean; completed: boolean } {
	if (!existsSync(intentFile(ctx))) return { recovered: false, completed: false };
	const intent = JSON.parse(readFileSync(intentFile(ctx), "utf8")) as { seq: number; hash: string };
	const entry = readLog(ctx.workspace)[intent.seq];
	const completed = !!entry && entryHash(entry) === intent.hash;
	if (completed) writeAnchor(ctx, readKey(ctx), intent.seq, intent.hash);
	rmSync(intentFile(ctx), { force: true });
	return { recovered: true, completed };
}

/**
 * Copies the artifacts into the controller's directory and hashes the COPY, so what the person sees and what is
 * signed is the same content even if the original changes in between (TOCTOU, T05).
 */
export function snapshotArtifacts(ctx: ControllerContext, relatives: string[]): { dir: string; artifacts: Record<string, string> } {
	const dir = join(ctx.stateDir, "snapshots", `${ctx.projectId}-${Date.now()}-${randomBytes(4).toString("hex")}`);
	mkdirSync(dir, { recursive: true, mode: 0o700 });
	const artifacts: Record<string, string> = {};
	for (const relative of relatives) {
		const destination = join(dir, relative);
		mkdirSync(dirname(destination), { recursive: true });
		copyFileSync(join(ctx.workspace, relative), destination);
		artifacts[relative] = sha256(readFileSync(destination));
	}
	return { dir, artifacts };
}

type Crash = "intent" | "log" | undefined;

function commit(ctx: ControllerContext, key: Buffer, base: Parameters<typeof buildEntry>[2], crashAfter: Crash): GateEntry {
	const log = readLog(ctx.workspace);
	const entry = buildEntry(key, log, base);
	atomicWrite(intentFile(ctx), JSON.stringify({ seq: entry.seq, hash: entryHash(entry) }));
	if (crashAfter === "intent") throw new Error("simulated crash after the intent");
	mkdirSync(dirname(logPath(ctx.workspace)), { recursive: true });
	appendFileSync(logPath(ctx.workspace), `${JSON.stringify(entry)}\n`);
	fsyncPath(logPath(ctx.workspace));
	if (crashAfter === "log") throw new Error("simulated crash after the log");
	writeAnchor(ctx, key, entry.seq, entryHash(entry));
	rmSync(intentFile(ctx), { force: true });
	return entry;
}

/** Common preconditions of every write: lock, recovery, verification, anchor adoption and state-vs-log consistency. */
function guarded<T>(ctx: ControllerContext, currentPhase: Phase | "done" | undefined, write: (key: Buffer) => T): T {
	return withLock(ctx, () => {
		recoverGate(ctx);
		const verified = verifyGate(ctx);
		if (!verified.ok) throw new GateBlockedError(verified.reason as string, verified.params ?? {});
		const key = readKey(ctx);
		const log = readLog(ctx.workspace);
		// A project from evol 0.5 has no anchor yet: trust the chain that just verified and anchor its tip (first use).
		if (!verified.anchored && log.length > 0) writeAnchor(ctx, key, log.length - 1, entryHash(log[log.length - 1] as GateEntry));
		const expected = expectedPhase(log);
		if (currentPhase !== undefined && !stateMatchesLog(log, currentPhase)) {
			throw new GateBlockedError("gate.reason.state_mismatch", { state: currentPhase, expected });
		}
		return write(key);
	});
}

export interface ApproveInput {
	phase: Phase;
	approver?: string;
	artifacts: Record<string, string>;
	anulacion?: string;
	ciclo?: number;
	/** What state.json currently says; checked against the signed log. */
	currentPhase?: Phase | "done";
	/** Tests only: simulate a crash between the steps of the write order. */
	crashAfter?: Crash;
}

/** The act of approving. The terminal and the typed phase name are required by the CLI (cli/approve), not here. */
export function approveWithController(ctx: ControllerContext, input: ApproveInput): GateEntry {
	return guarded(ctx, input.currentPhase, (key) =>
		commit(ctx, key, approvalBase({ phase: input.phase, artifacts: input.artifacts, ...(input.approver ? { approver: input.approver } : {}), ...(input.anulacion ? { anulacion: input.anulacion } : {}), ...(input.ciclo ? { ciclo: input.ciclo } : {}) }), input.crashAfter));
}

export function openCycleWithController(ctx: ControllerContext, input: { ciclo: number; phase: Phase; approver?: string; currentPhase?: Phase | "done" }): GateEntry {
	return guarded(ctx, input.currentPhase, (key) => commit(ctx, key, cycleOpenBase({ ciclo: input.ciclo, phase: input.phase, ...(input.approver ? { approver: input.approver } : {}) }), undefined));
}

/** Records, in the signed log, that a person changed the configuration (D43). Call it before writing the change itself. */
export function recordConfigChange(ctx: ControllerContext, input: { phase: Phase; change: string; ciclo?: number; approver?: string; currentPhase?: Phase | "done" }): GateEntry {
	return guarded(ctx, input.currentPhase, (key) =>
		commit(ctx, key, configChangeBase({ phase: input.phase, change: input.change, ...(input.ciclo ? { ciclo: input.ciclo } : {}), ...(input.approver ? { approver: input.approver } : {}) }), undefined));
}
