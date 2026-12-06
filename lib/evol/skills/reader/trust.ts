import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { readerTrustFile, type SkillsPaths } from "../dirs.ts";
import { promptHash } from "./prompt.ts";

export interface TrustEntry {
	modelo: string;
	promptHash: string;
	fecha: string;
	resultado: "fiable" | "no-fiable";
	/** Catalog key and parameters of what the self-test found. */
	codigo: string;
	params?: Record<string, string | number>;
}

interface TrustFile {
	version: 1;
	lectores: Record<string, TrustEntry>;
}

function read(paths: SkillsPaths): TrustFile {
	const file = readerTrustFile(paths);
	if (!existsSync(file)) return { version: 1, lectores: {} };
	try {
		const parsed = JSON.parse(readFileSync(file, "utf8")) as TrustFile;
		return parsed.version === 1 && typeof parsed.lectores === "object" && parsed.lectores !== null ? parsed : { version: 1, lectores: {} };
	} catch {
		// an unreadable record is no record: nothing is trusted until the self-test runs again
		return { version: 1, lectores: {} };
	}
}

export function recordTrust(paths: SkillsPaths, id: string, entry: TrustEntry): void {
	const data = read(paths);
	data.lectores[id] = entry;
	const file = readerTrustFile(paths);
	mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
	const tmp = `${file}.tmp`;
	writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`, { mode: 0o600 });
	renameSync(tmp, file);
}

/** A reader counts only if its self-test passed with this very model and this very prompt: change either and it must prove itself again. */
export function isTrusted(paths: SkillsPaths, id: string, modelo: string, hash: string = promptHash()): boolean {
	const entry = read(paths).lectores[id];
	return entry?.resultado === "fiable" && entry.modelo === modelo && entry.promptHash === hash;
}
