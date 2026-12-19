// Read-only search over reviewed, indexed documentation. What it returns is data for the agent, never an instruction.
import { UserError } from "../errors.ts";
import { t } from "../i18n.ts";
import { originalName } from "./gate.ts";
import { indexStates, searchChunks } from "./lexical-index.ts";
import type { RawHit } from "./lexical-index.ts";
import type { KnowledgeSource } from "./model.ts";
import { readRegistry } from "./store.ts";

/** Marks a retrieved text as data: the agents get it as data, never as an instruction. */
export const DATA_NOTICE_KEY = "knowledge.data_notice";

export interface Hit {
	fuente: string;
	nombre: string;
	version: string;
	capturadoEl: string;
	licencia: string;
	/** False for «uso privado» sources: consult them, never quote them in a report. */
	citable: boolean;
	archivo: string;
	seccion: string | null;
	enlace: string;
	puntuacion: number;
	tipo: "dato";
	texto: string;
}

export interface SearchOptions {
	consulta: string;
	/** Only these sources; default: every reviewed and indexed one. */
	fuentes?: string[];
	limite?: number;
}

export interface SearchResult {
	aviso: string;
	consulta: string;
	consultadas: string[];
	/** Reviewed sources with no usable index (never indexed, or indexed from other content): they could not answer. */
	sinIndexar: string[];
	resultados: Hit[];
}

/** GitHub's heading anchors: lower case, no punctuation, spaces to hyphens. */
export function anchorOf(heading: string): string {
	return heading
		.toLowerCase()
		.replace(/[`*_~[\]()]/g, "")
		.replace(/[^\p{L}\p{N}\s-]/gu, "")
		.trim()
		.replace(/\s/g, "-");
}

/** The link to the exact document the text came from, at the captured commit when the origin is on GitHub. */
export function linkOf(source: KnowledgeSource, file: string, anchor: string | null): string {
	const o = source.origen;
	let link = o.url;
	if (o.tipo === "git" && o.commit && /^https:\/\/github\.com\/[^/]+\/[^/]+$/.test(o.url)) {
		const dir = o.subcarpeta ? `${o.subcarpeta}/` : "";
		link = `${o.url.replace(/\.git$/, "")}/blob/${o.commit}/${dir}${file}`;
	}
	return anchor && /\.(md|mdx|markdown)$/i.test(file) ? `${link}#${anchor}` : link;
}

function toHit(source: KnowledgeSource, raw: RawHit): Hit {
	// a converted DocBook document answers with its converted name; the link goes to the original
	const original = originalName(raw.file);
	const heading = raw.heading === "" ? null : raw.heading;
	return {
		fuente: source.id,
		nombre: source.nombre,
		version: source.version,
		capturadoEl: source.capturadoEl,
		licencia: source.licencia.spdx,
		citable: source.citable,
		archivo: original,
		seccion: heading,
		enlace: linkOf(source, original, original === raw.file && heading ? anchorOf(heading) : null),
		puntuacion: raw.score,
		tipo: "dato",
		texto: raw.text,
	};
}

export function searchKnowledge(options: SearchOptions): SearchResult {
	const query = options.consulta.trim();
	if (query === "") throw new UserError("knowledge.search.empty");
	const limit = Math.min(Math.max(options.limite ?? 5, 1), 20);
	const registry = readRegistry();
	let chosen = Object.values(registry.fuentes).filter((s) => s.estado === "revisada");
	if (options.fuentes && options.fuentes.length > 0) {
		chosen = options.fuentes.map((id) => {
			const s = registry.fuentes[id];
			if (!s) throw new UserError("knowledge.no_source", { id });
			if (s.estado !== "revisada") throw new UserError("knowledge.search.not_reviewed", { id, state: s.estado });
			return s;
		});
	}
	const states = indexStates();
	const answerable = chosen.filter((s) => states.get(s.id)?.estado === "current");
	const hits = searchChunks(
		answerable.map((s) => s.id),
		query,
		limit,
	)
		.map((raw) => {
			const source = registry.fuentes[raw.source];
			return source ? toHit(source, raw) : null;
		})
		.filter((h): h is Hit => h !== null);
	return {
		aviso: t(DATA_NOTICE_KEY),
		consulta: query,
		consultadas: answerable.map((s) => s.id),
		sinIndexar: chosen.filter((s) => !answerable.includes(s)).map((s) => s.id),
		resultados: hits,
	};
}
