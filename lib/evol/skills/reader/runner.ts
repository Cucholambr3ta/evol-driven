import { readFileSync } from "node:fs";
import { UserError } from "../../errors.ts";
import type { Params } from "../../../i18n/index.ts";
import type { Reader } from "./config.ts";

/** What a reader answered. */
export interface Answer {
	texto: string;
	modelo?: string;
}

/** A failure of a reader. It is a UserError: it carries a catalog key, so the message is translated where it is shown. */
export class ReaderError extends UserError {
	constructor(code: string, params: Params = {}) {
		super(code, params);
		this.name = "ReaderError";
	}
}

function apiKey(reader: Reader): string | undefined {
	if (reader.claveArchivo) {
		try {
			return readFileSync(reader.claveArchivo, "utf8").trim();
		} catch {
			throw new ReaderError("skills.reader.key_unreadable", { id: reader.id, file: reader.claveArchivo });
		}
	}
	if (reader.claveEnv) return process.env[reader.claveEnv];
	return undefined;
}

/**
 * Sends one prompt to the reader and returns the text it answered. There are no tools and no redirects, and the
 * request carries nothing but the prompt. Anything that is not a clean answer (it is down, it takes too long, it
 * replies with an error or with nothing) is an error: the audit fails closed.
 */
export async function askReader(reader: Reader, system: string, user: string): Promise<Answer> {
	const key = apiKey(reader);
	let response: Response;
	try {
		response = await fetch(`${reader.url.replace(/\/$/, "")}/chat/completions`, {
			method: "POST",
			redirect: "error",
			signal: AbortSignal.timeout(reader.tiempoMs),
			headers: { "content-type": "application/json", ...(key ? { authorization: `Bearer ${key}` } : {}) },
			body: JSON.stringify({
				model: reader.modelo,
				temperature: 0,
				max_tokens: reader.maxTokens,
				...reader.cuerpoExtra,
				messages: [
					{ role: "system", content: system },
					{ role: "user", content: user },
				],
			}),
		});
	} catch (e) {
		if ((e as Error).name === "TimeoutError") throw new ReaderError("skills.reader.timeout", { id: reader.id, seconds: Math.round(reader.tiempoMs / 1000) });
		throw new ReaderError("skills.reader.unreachable", { id: reader.id, detail: (e as Error).message });
	}
	if (!response.ok) throw new ReaderError("skills.reader.http_error", { id: reader.id, status: response.status });
	let body: { choices?: { message?: { content?: unknown } }[] };
	try {
		body = (await response.json()) as typeof body;
	} catch {
		throw new ReaderError("skills.reader.not_json", { id: reader.id });
	}
	const content = body.choices?.[0]?.message?.content;
	if (typeof content !== "string" || content.trim() === "") throw new ReaderError("skills.reader.empty", { id: reader.id });
	return { texto: content };
}
