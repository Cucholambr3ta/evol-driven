// A small cross-process lock (an atomic directory) so that two indexers never write the same graph at once.
import { mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { UserError } from "../errors.ts";

/** A lock whose owner is gone, or that is older than this, is taken over. */
const STALE_MS = 10 * 60_000;
const POLL_MS = 40;

function alive(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch (error) {
		return (error as NodeJS.ErrnoException).code === "EPERM";
	}
}

function sleep(ms: number): void {
	Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function isStale(lock: string): boolean {
	try {
		const age = Date.now() - statSync(lock).mtimeMs;
		if (age > STALE_MS) return true;
		const pid = Number(readFileSync(`${lock}/pid`, "utf8").trim());
		return Number.isInteger(pid) && pid > 0 && !alive(pid);
	} catch {
		// Unreadable owner: it is only stale once it is old (handled above); a lock being created has no pid yet.
		return false;
	}
}

/** Runs `fn` holding the lock at `lock` (a directory path). Throws a UserError if it cannot be taken in `timeoutMs`. */
export function withLock<T>(lock: string, fn: () => T, timeoutMs = 120_000): T {
	mkdirSync(dirname(lock), { recursive: true });
	const deadline = Date.now() + timeoutMs;
	for (;;) {
		try {
			mkdirSync(lock);
			writeFileSync(`${lock}/pid`, String(process.pid));
			break;
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
			if (isStale(lock)) {
				const aside = `${lock}.stale.${process.pid}.${Math.random().toString(16).slice(2)}`;
				try {
					renameSync(lock, aside);
					rmSync(aside, { recursive: true, force: true });
				} catch {
					// Another process took it over first; try again.
				}
				continue;
			}
			if (Date.now() > deadline) throw new UserError("codeintel.locked", { lock });
			sleep(POLL_MS);
		}
	}
	try {
		return fn();
	} finally {
		rmSync(lock, { recursive: true, force: true });
	}
}
