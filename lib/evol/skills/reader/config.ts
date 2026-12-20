// A reader is an assistant that the audit asks, as a second pass, to read a skill as data. Only a direct
// OpenAI-compatible API on this machine is supported: it has no tools, no shell and no way to reach anything but the
// model, so the isolation holds by construction. The origin's «cli» reader (Claude Code run without tools) is an
// adapter to another agent and stays out (D1).
import { existsSync, readFileSync } from "node:fs";
import { Type, type Static } from "typebox";
import Value from "typebox/value";
import { firstSchemaProblem } from "../../disciplines.ts";
import { UserError } from "../../errors.ts";
import { auditorConfigPath, type SkillsPaths } from "../dirs.ts";

const ReaderSchema = Type.Object({
	id: Type.String({ pattern: "^[a-z0-9][a-z0-9._-]{0,40}$" }),
	tipo: Type.Literal("api"),
	/** Whether what this reader calls «bloqueo» blocks. Off by default: a small local model reads a defensive sentence as an injection. */
	bloquea: Type.Optional(Type.Boolean()),
	tiempoMs: Type.Optional(Type.Integer({ minimum: 1 })),
	/** Base URL of an OpenAI-compatible API, for example http://127.0.0.1:12434/v1 */
	url: Type.String({ minLength: 1 }),
	modelo: Type.String({ minLength: 1 }),
	/** The key is read from here (or from the variable `claveEnv`); it is never written in this file. */
	claveArchivo: Type.Optional(Type.String({ minLength: 1 })),
	claveEnv: Type.Optional(Type.String({ minLength: 1 })),
	/** Extra fields for the request body, for example `chat_template_kwargs` to turn thinking off. */
	cuerpoExtra: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
	maxTokens: Type.Optional(Type.Integer({ minimum: 1 })),
	/** D57: explicit opt-in for a reader that is not on this machine. Requires https and a key; the audited content leaves the machine. */
	remoto: Type.Optional(Type.Boolean()),
});
const ConfigSchema = Type.Object({ version: Type.Literal(1), lectores: Type.Array(Type.Unknown(), { minItems: 1 }) });

export type Reader = Required<Pick<Static<typeof ReaderSchema>, "id" | "tipo" | "bloquea" | "tiempoMs" | "url" | "modelo" | "maxTokens">> &
	Pick<Static<typeof ReaderSchema>, "claveArchivo" | "claveEnv" | "cuerpoExtra" | "remoto">;

export const readerModel = (r: Reader): string => r.modelo ?? r.id;

const LOOPBACK = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);

export function assertLocal(reader: Reader): void {
	let host: string;
	try {
		host = new URL(reader.url).hostname;
	} catch {
		throw new UserError("skills.reader.bad_url", { id: reader.id });
	}
	if (LOOPBACK.has(host)) return;
	// D57: a remote reader is allowed only when the person says so in the file, over https and with a key
	if (reader.remoto !== true) throw new UserError("skills.reader.not_local", { id: reader.id, host });
	if (new URL(reader.url).protocol !== "https:" || (!reader.claveArchivo && !reader.claveEnv)) throw new UserError("skills.reader.remote_needs_https_key", { id: reader.id, host });
}

export const EXAMPLE = JSON.stringify(
	{
		version: 1,
		lectores: [
			{
				id: "qwen-local",
				tipo: "api",
				url: "http://127.0.0.1:12434/v1",
				modelo: "<model id, from GET /v1/models>",
				claveArchivo: "<path of the file with the key>",
				cuerpoExtra: { chat_template_kwargs: { enable_thinking: false } },
			},
		],
	},
	null,
	2,
);

/** The configured readers, or null when nobody has set any up. A broken file is an error, not «none». */
export function readAuditorConfig(paths: SkillsPaths): Reader[] | null {
	const file = auditorConfigPath(paths);
	if (!existsSync(file)) return null;
	let raw: unknown;
	try {
		raw = JSON.parse(readFileSync(file, "utf8"));
	} catch (e) {
		throw new UserError("skills.reader.config_not_json", { file, detail: (e as Error).message });
	}
	if (!Value.Check(ConfigSchema, raw)) throw new UserError("skills.reader.config_invalid", { file, detail: firstSchemaProblem(ConfigSchema, raw) });
	const readers: Reader[] = [];
	for (const entry of (raw as Static<typeof ConfigSchema>).lectores) {
		if ((entry as { tipo?: unknown } | null)?.tipo === "cli") throw new UserError("skills.reader.cli_unsupported", { file });
		if (!Value.Check(ReaderSchema, entry)) throw new UserError("skills.reader.config_invalid", { file, detail: firstSchemaProblem(ReaderSchema, entry) });
		const r = entry as Static<typeof ReaderSchema>;
		const reader: Reader = { ...r, bloquea: r.bloquea ?? false, tiempoMs: r.tiempoMs ?? 180_000, maxTokens: r.maxTokens ?? 2_500 };
		assertLocal(reader);
		readers.push(reader);
	}
	if (new Set(readers.map((r) => r.id)).size !== readers.length) throw new UserError("skills.reader.duplicate_id", { file });
	return readers;
}

export function requireReaders(paths: SkillsPaths): Reader[] {
	const readers = readAuditorConfig(paths);
	if (!readers) throw new UserError("skills.reader.none", { file: auditorConfigPath(paths), example: EXAMPLE });
	return readers;
}
