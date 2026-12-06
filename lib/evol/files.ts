// Files the product generates (reports, diagrams, scan results) are written through here (E4c): always inside the
// project, never through a symbolic link, never above a size cap, and never half written.
import { closeSync, constants, fsyncSync, lstatSync, mkdirSync, openSync, realpathSync, renameSync, rmSync, writeSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { UserError } from "./errors.ts";

/** The biggest file the product generates by default (64 MiB). */
export const MAX_GENERATED_BYTES = 64 * 1024 * 1024;

/** True when `target` is `root` itself or lies under it. */
const isInside = (root: string, target: string): boolean => {
	const rel = relative(root, target);
	return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
};

/**
 * The absolute path for `rel` inside `root`, or a UserError. The nearest ancestor that exists is resolved with
 * `realpath`, so a symbolic link on the way cannot lead out of the project, and the file itself may not be a link.
 */
export function safeProjectPath(root: string, rel: string): string {
	if (rel === "" || isAbsolute(rel) || /[\0-\x1f]/.test(rel) || rel.split(/[\\/]+/).includes("..")) throw new UserError("files.outside", { path: rel });
	const rootReal = realpathSync(root);
	const target = resolve(rootReal, rel);
	if (!isInside(rootReal, target)) throw new UserError("files.outside", { path: rel });
	let ancestor = target;
	for (;;) {
		try {
			lstatSync(ancestor);
			break;
		} catch {
			const parent = dirname(ancestor);
			if (parent === ancestor) throw new UserError("files.outside", { path: rel });
			ancestor = parent;
		}
	}
	if (!isInside(rootReal, realpathSync(ancestor))) throw new UserError("files.outside", { path: rel });
	try {
		if (lstatSync(target).isSymbolicLink()) throw new UserError("files.symlink", { path: rel });
	} catch (error) {
		if (error instanceof UserError) throw error;
	}
	return target;
}

export interface WriteOptions {
	maxBytes?: number;
}

/** Writes `data` to `rel` inside `root` (creating folders) and returns the absolute path. */
export function writeGeneratedFile(root: string, rel: string, data: string | Uint8Array, options: WriteOptions = {}): string {
	const bytes = typeof data === "string" ? Buffer.from(data, "utf8") : data;
	const max = options.maxBytes ?? MAX_GENERATED_BYTES;
	if (bytes.byteLength > max) throw new UserError("files.too_big", { path: rel, size: bytes.byteLength, max });
	const target = safeProjectPath(root, rel);
	mkdirSync(dirname(target), { recursive: true });
	// the folders now exist: the check is repeated on the real path before anything is written
	safeProjectPath(root, rel);
	const temp = join(dirname(target), `.${basename(target)}.${process.pid}.tmp`);
	const fd = openSync(temp, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o644);
	try {
		writeSync(fd, bytes);
		fsyncSync(fd);
	} catch (error) {
		closeSync(fd);
		rmSync(temp, { force: true });
		throw error;
	}
	closeSync(fd);
	renameSync(temp, target);
	return target;
}

/** The project-relative form of an absolute path inside `root`, with `/` separators. */
export function relativeToProject(root: string, absolute: string): string {
	return relative(realpathSync(root), absolute).split(sep).join("/");
}
