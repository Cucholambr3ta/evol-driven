// `evol-driven backup-key` (D53): an encrypted copy of the project's gate key. Only a person at a terminal can make it:
// the passphrase is typed there and never travels through arguments, the environment or the agent.
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { UserError } from "./errors.ts";
import type { ControllerContext } from "./controller.ts";

export const BACKUP_VERSION = 1;
export const MIN_PASSPHRASE = 12;

export interface KeyBackup {
	version: number;
	kdf: "scrypt";
	salt: string;
	nonce: string;
	tag: string;
	data: string;
	projectId: string;
}

const deriveKey = (passphrase: string, salt: Buffer): Buffer => scryptSync(passphrase, salt, 32, { N: 2 ** 15, r: 8, p: 1, maxmem: 128 * 1024 * 1024 });

export function encryptKey(keyHex: string, projectId: string, passphrase: string): KeyBackup {
	if (passphrase.length < MIN_PASSPHRASE) throw new UserError("backup.passphrase_short", { min: MIN_PASSPHRASE });
	const salt = randomBytes(16);
	const nonce = randomBytes(12);
	const cipher = createCipheriv("aes-256-gcm", deriveKey(passphrase, salt), nonce);
	cipher.setAAD(Buffer.from(projectId));
	const data = Buffer.concat([cipher.update(keyHex, "utf8"), cipher.final()]);
	return { version: BACKUP_VERSION, kdf: "scrypt", salt: salt.toString("hex"), nonce: nonce.toString("hex"), tag: cipher.getAuthTag().toString("hex"), data: data.toString("hex"), projectId };
}

export function decryptKey(backup: KeyBackup, passphrase: string): string {
	try {
		const decipher = createDecipheriv("aes-256-gcm", deriveKey(passphrase, Buffer.from(backup.salt, "hex")), Buffer.from(backup.nonce, "hex"));
		decipher.setAAD(Buffer.from(backup.projectId));
		decipher.setAuthTag(Buffer.from(backup.tag, "hex"));
		return Buffer.concat([decipher.update(Buffer.from(backup.data, "hex")), decipher.final()]).toString("utf8");
	} catch {
		throw new UserError("backup.cannot_decrypt");
	}
}

/** Writes the encrypted copy to `destination` (mode 0600, never overwriting). */
export function writeKeyBackup(ctx: ControllerContext, destination: string, passphrase: string): void {
	const keyPath = join(ctx.stateDir, "keys", `${ctx.projectId}.key`);
	if (!existsSync(keyPath)) throw new UserError("gate.key_missing", { path: keyPath });
	if (existsSync(destination)) throw new UserError("backup.destination_exists", { path: destination });
	const backup = encryptKey(readFileSync(keyPath, "utf8").trim(), ctx.projectId, passphrase);
	writeFileSync(destination, `${JSON.stringify(backup, null, 2)}\n`, { mode: 0o600, flag: "wx" });
}

/**
 * Puts a backed-up key back (R22). It never overwrites a key that exists (a person who wants to replace one moves it aside
 * first), only accepts a copy made for this very project, and checks the decrypted value looks like a gate key before
 * writing it. Whether the restored key opens the existing gate log is for the caller to verify and report.
 */
export function restoreKeyBackup(ctx: ControllerContext, source: string, passphrase: string): void {
	const keyPath = join(ctx.stateDir, "keys", `${ctx.projectId}.key`);
	if (existsSync(keyPath)) throw new UserError("backup.key_exists", { path: keyPath });
	let backup: KeyBackup;
	try {
		backup = JSON.parse(readFileSync(source, "utf8")) as KeyBackup;
	} catch {
		throw new UserError("backup.not_a_backup", { path: source });
	}
	if (backup.version !== BACKUP_VERSION || backup.kdf !== "scrypt" || typeof backup.projectId !== "string" || typeof backup.data !== "string") throw new UserError("backup.not_a_backup", { path: source });
	if (backup.projectId !== ctx.projectId) throw new UserError("backup.other_project");
	const key = decryptKey(backup, passphrase);
	if (!/^[0-9a-f]{64}$/.test(key)) throw new UserError("backup.not_a_backup", { path: source });
	mkdirSync(join(ctx.stateDir, "keys"), { recursive: true, mode: 0o700 });
	const temporary = `${keyPath}.${process.pid}.tmp`;
	writeFileSync(temporary, key, { mode: 0o600, flag: "wx" });
	renameSync(temporary, keyPath);
}
