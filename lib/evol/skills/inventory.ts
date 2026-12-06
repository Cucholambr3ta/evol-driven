import { lstatSync, readdirSync, readFileSync, readlinkSync } from "node:fs";
import { join } from "node:path";
import { UserError } from "../errors.ts";
import { finding, type AuditFinding } from "./report.ts";
import { readZip } from "./zip.ts";

/** Limits of what a skill may be: past these it is a project, not a skill. */
export const LIMITS = { files: 200, fileBytes: 1_000_000, totalBytes: 5_000_000 };

export interface Entry {
	ruta: string;
	data: Buffer;
}

export type Language = "shell" | "python" | "js";

/** Scripting languages that are not on the allowed list (shell, Python, JavaScript, TypeScript). */
const FORBIDDEN_LANGUAGE = /\.(rb|pl|pm|ps1|psm1|bat|cmd|php|lua|vbs)$/i;
const NESTED_ARCHIVE = /\.(zip|gz|tgz|bz2|xz|7z|rar|tar|jar|whl)$/i;

export function languageOf(ruta: string, text: string): Language | null {
	if (/\.(sh|bash|zsh)$/i.test(ruta)) return "shell";
	if (/\.py$/i.test(ruta)) return "python";
	if (/\.(js|mjs|cjs|ts|mts|cts|tsx)$/i.test(ruta)) return "js";
	const shebang = /^#!\s*(\S+)(?:\s+(\S+))?/.exec(text);
	if (!shebang) return null;
	const interpreter = shebang[1]?.endsWith("/env") ? (shebang[2] ?? "") : (shebang[1] ?? "");
	if (/(^|\/)(ba|z|da)?sh$/.test(interpreter)) return "shell";
	if (/python[0-9.]*$/.test(interpreter)) return "python";
	if (/(^|\/)(node|tsx|deno|bun)$/.test(interpreter)) return "js";
	return null;
}

export const isBinary = (data: Buffer): boolean => data.subarray(0, 8000).includes(0);

const ASSET_MAGIC: Record<string, (d: Buffer) => boolean> = {
	png: (d) => d.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47])),
	jpg: (d) => d.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])),
	jpeg: (d) => d.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])),
	gif: (d) => d.subarray(0, 4).toString("latin1") === "GIF8",
	webp: (d) => d.subarray(0, 4).toString("latin1") === "RIFF" && d.subarray(8, 12).toString("latin1") === "WEBP",
	ico: (d) => d.subarray(0, 4).equals(Buffer.from([0, 0, 1, 0])),
	woff: (d) => d.subarray(0, 4).toString("latin1") === "wOFF",
	woff2: (d) => d.subarray(0, 4).toString("latin1") === "wOF2",
	ttf: (d) => d.subarray(0, 4).equals(Buffer.from([0, 1, 0, 0])) || d.subarray(0, 4).toString("latin1") === "true",
	otf: (d) => d.subarray(0, 4).toString("latin1") === "OTTO",
};

/**
 * A binary file is either a resource a skill may legitimately carry (an image or a font whose contents really are
 * what its extension says: not code) or something a person cannot read.
 */
export function binaryKind(ruta: string, data: Buffer): "recurso" | "ilegible" {
	const ext = (ruta.split(".").pop() ?? "").toLowerCase();
	return ASSET_MAGIC[ext]?.(data) === true ? "recurso" : "ilegible";
}

const ASSET_EXT = /\.(png|jpe?g|gif|webp|ico|woff2?|ttf|otf)$/i;

/** Minified or obfuscated code cannot be read by a person, so it cannot be approved by one. Returns a catalog key or null. */
export function looksObfuscated(text: string): string | null {
	if (text.split("\n").some((line) => line.length > 1000)) return "skills.f.obfuscated.long_lines";
	if (/[A-Za-z0-9+/]{300,}={0,2}/.test(text)) return "skills.f.obfuscated.encoded_block";
	if ((text.match(/\\x[0-9a-fA-F]{2}|\\u[0-9a-fA-F]{4}/g) ?? []).length >= 40) return "skills.f.obfuscated.escapes";
	return null;
}

// file names with control characters are exactly what this looks for
const CONTROL_NAME = /[\u0000-\u001f\u007f]/;

/** Rules about what is in the folder, before anything is read for meaning. */
export function inventoryFindings(entries: Entry[]): AuditFinding[] {
	const out: AuditFinding[] = [];
	const block = (regla: string, codigo: string, params?: Record<string, string | number>, archivo?: string): void => {
		out.push(finding(regla, "bloqueo", codigo, params, archivo));
	};
	if (entries.length > LIMITS.files) block("limites", "skills.f.limits.files", { count: entries.length, max: LIMITS.files });
	const total = entries.reduce((n, e) => n + e.data.length, 0);
	if (total > LIMITS.totalBytes) block("limites", "skills.f.limits.total", { bytes: total, max: LIMITS.totalBytes });
	for (const e of entries) {
		if (CONTROL_NAME.test(e.ruta)) block("nombres", "skills.f.control_name", undefined, JSON.stringify(e.ruta));
		if (e.data.length > LIMITS.fileBytes) block("limites", "skills.f.limits.file", { max: LIMITS.fileBytes }, e.ruta);
		if (NESTED_ARCHIVE.test(e.ruta)) block("comprimidos", "skills.f.nested_archive", undefined, e.ruta);
		else if (isBinary(e.data) || ASSET_EXT.test(e.ruta)) {
			if (binaryKind(e.ruta, e.data) === "recurso") out.push(finding("recursos", "aviso", "skills.f.binary_asset", undefined, e.ruta));
			else block("binarios", "skills.f.binary_unreadable", undefined, e.ruta);
		} else if (FORBIDDEN_LANGUAGE.test(e.ruta)) {
			block("lenguaje", "skills.f.language_forbidden", undefined, e.ruta);
		} else {
			const text = e.data.toString("utf8");
			if (languageOf(e.ruta, text) !== null) {
				const why = looksObfuscated(text);
				if (why) out.push(finding("ofuscado", "bloqueo", why, undefined, e.ruta));
			} else if (e.data.length > 0 && text.startsWith("#!")) {
				block("lenguaje", "skills.f.interpreter_forbidden", undefined, e.ruta);
			}
		}
	}
	return out;
}

/** Reads a folder into memory without following links; what it cannot take is reported, not read. */
export function gatherFolder(dir: string): { entries: Entry[]; findings: AuditFinding[] } {
	const entries: Entry[] = [];
	const findings: AuditFinding[] = [];
	let stop = false;
	const walk = (current: string, base: string): void => {
		for (const name of readdirSync(current).sort()) {
			if (stop) return;
			const full = join(current, name);
			const rel = base ? `${base}/${name}` : name;
			const info = lstatSync(full);
			if (info.isSymbolicLink()) {
				findings.push(finding("enlaces", "bloqueo", "skills.f.symlink", { target: readlinkSync(full) }, rel));
			} else if (info.isDirectory()) walk(full, rel);
			else if (info.isFile()) {
				if (entries.length >= LIMITS.files + 1 || info.size > LIMITS.fileBytes * 4) {
					findings.push(finding("limites", "bloqueo", "skills.f.read_interrupted", undefined, rel));
					stop = true;
					return;
				}
				entries.push({ ruta: rel, data: readFileSync(full) });
			}
		}
	};
	walk(dir, "");
	return { entries, findings };
}

/** Reads a skill .zip (one folder inside) into memory; unsafe archives are a BLOCK, not a crash. */
export function gatherZip(buffer: Buffer): { entries: Entry[]; findings: AuditFinding[]; nombre: string | null } {
	try {
		const raw = readZip(buffer).filter((e) => e.path !== "huella.json");
		const folders = new Set(raw.map((e) => e.path.split("/")[0]));
		const [nombre] = [...folders];
		if (folders.size !== 1 || nombre === undefined || raw.some((e) => !e.path.includes("/"))) {
			return { entries: [], nombre: null, findings: [finding("zip", "bloqueo", "skills.f.zip_one_folder")] };
		}
		return { nombre, findings: [], entries: raw.map((e) => ({ ruta: e.path.slice(nombre.length + 1), data: e.data })) };
	} catch (e) {
		if (e instanceof UserError) return { entries: [], nombre: null, findings: [finding("zip", "bloqueo", e.code, e.params)] };
		throw e;
	}
}
