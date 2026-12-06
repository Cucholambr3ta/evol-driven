// The gate before anything is indexed. A document that carries a secret or an instruction aimed at the agent does not
// get in, and the review says which one and why; it never repeats a secret's value. Without the scanners nothing is
// reviewed: a review that did not run is not a pass.
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { UserError } from "../errors.ts";
import { t } from "../i18n.ts";
import { filesOf } from "./capture.ts";
import { DOCBOOK_FILE, docbookToMarkdown } from "./docbook.ts";

/**
 * What counts as documentation: text a person reads (OpenAPI files included). Code and assets stay out. DocBook and
 * SGML are reviewed as they came and converted to Markdown when published.
 */
export const DOC_FILE = /\.(md|mdx|markdown|txt|rst|adoc|asciidoc|html?|json|ya?ml|sgml|docbook)$/i;
const MAX_BYTES = 2 * 1024 * 1024;

export interface Acceptance {
	ruta: string;
	sha256: string;
	motivo: string;
	responsable: string;
}

export const sha256Of = (file: string): string => createHash("sha256").update(readFileSync(file)).digest("hex");

/** The result of the secrets scan over a folder. `estado` says why it did not run (a missing or failing tool). */
export type SecretScan = { ok: true; findings: { archivo: string; regla: string }[] } | { ok: false; estado: "falta" | "fallo"; detalle?: string };

export interface InjectionFinding {
	archivo?: string;
	nivel: "bloqueo" | "aviso";
	texto: string;
}

/**
 * The checks the review needs. They come from the security (E4c) and skills (E4d) stages: the gate defines what it
 * asks of them and refuses to run without them. Both are optional external tools or pure scanners (D8).
 */
export interface ReviewScanners {
	secrets: (dir: string) => SecretScan;
	injection: (entries: { ruta: string; data: Buffer }[]) => InjectionFinding[];
}

export interface Rejection {
	ruta: string;
	motivos: string[];
}

export interface Review {
	aceptados: string[];
	/** Rejected by the gate, accepted by a person: they are in `aceptados` too. */
	aceptadosPorPersona: { ruta: string; motivo: string; responsable: string; motivosOriginales: string[] }[];
	rechazados: Rejection[];
	/** Kept, but worth a look: a hidden HTML comment, a phrase that is often benign in documentation. */
	avisos: { ruta: string; texto: string }[];
}

/** A NUL byte in the first 8 KiB: the same test git uses to call a file binary. */
export function isBinary(data: Buffer): boolean {
	return data.subarray(0, 8000).includes(0);
}

export function reviewCapture(dir: string, acceptances: Acceptance[], scanners: ReviewScanners | undefined): Review {
	if (!scanners) throw new UserError("knowledge.review_no_scanners");
	const docs = filesOf(dir).filter((f) => DOC_FILE.test(f) && !/(^|\/)CMakeLists\.txt$/.test(f));
	const reasons = new Map<string, Set<string>>();
	const warnings: Review["avisos"] = [];
	const reject = (ruta: string, motivo: string): void => void (reasons.get(ruta) ?? reasons.set(ruta, new Set()).get(ruta))?.add(motivo);

	const secrets = scanners.secrets(dir);
	if ("estado" in secrets) throw new UserError("knowledge.review_scan_failed", { state: secrets.estado, detail: secrets.detalle ? ` (${secrets.detalle})` : "" });
	const docSet = new Set(docs);
	for (const f of secrets.findings) if (docSet.has(f.archivo)) reject(f.archivo, t("knowledge.reject.secret", { rule: f.regla }));

	const entries: { ruta: string; data: Buffer }[] = [];
	for (const ruta of docs) {
		const size = statSync(join(dir, ruta)).size;
		if (size > MAX_BYTES) {
			reject(ruta, t("knowledge.reject.too_large"));
			continue;
		}
		const data = readFileSync(join(dir, ruta));
		if (isBinary(data)) {
			reject(ruta, t("knowledge.reject.not_text"));
			continue;
		}
		entries.push({ ruta, data });
	}
	for (const f of scanners.injection(entries)) {
		if (!f.archivo) continue;
		if (f.nivel === "bloqueo") reject(f.archivo, f.texto);
		else warnings.push({ ruta: f.archivo, texto: f.texto });
	}

	const overridden: Review["aceptadosPorPersona"] = [];
	for (const [ruta, motivos] of [...reasons]) {
		const accepted = acceptances.find((a) => a.ruta === ruta && a.sha256 === sha256Of(join(dir, ruta)));
		if (!accepted) continue;
		reasons.delete(ruta);
		overridden.push({ ruta, motivo: accepted.motivo, responsable: accepted.responsable, motivosOriginales: [...motivos] });
	}

	const rechazados = [...reasons].map(([ruta, motivos]) => ({ ruta, motivos: [...motivos] }));
	return {
		aceptados: docs.filter((d) => !reasons.has(d)),
		aceptadosPorPersona: overridden,
		rechazados,
		avisos: warnings.filter((w) => !reasons.has(w.ruta)),
	};
}

/** The name a converted document gets in `ready`: the original's, plus «.md», so it can be traced back. */
export const convertedName = (file: string): string => `${file}.md`;

/** The original file a document in `ready` came from. */
export const originalName = (file: string): string => (file.endsWith(".md") && DOCBOOK_FILE.test(file.slice(0, -3)) ? file.slice(0, -3) : file);

/**
 * Replaces `ready` with a copy of only the accepted documents. DocBook and SGML are converted to Markdown, which is
 * what the index reads; a document with nothing readable left is not published.
 */
export function publish(capture: string, ready: string, accepted: string[]): void {
	rmSync(ready, { recursive: true, force: true });
	for (const f of accepted) {
		if (DOCBOOK_FILE.test(f)) {
			const markdown = docbookToMarkdown(readFileSync(join(capture, f), "utf8"));
			if (markdown.trim() === "") continue;
			mkdirSync(dirname(join(ready, f)), { recursive: true });
			writeFileSync(join(ready, convertedName(f)), markdown);
			continue;
		}
		mkdirSync(dirname(join(ready, f)), { recursive: true });
		copyFileSync(join(capture, f), join(ready, f));
	}
	mkdirSync(ready, { recursive: true });
}
