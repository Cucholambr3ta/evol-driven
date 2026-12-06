import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { t } from "./i18n.ts";

export interface Lesson {
	titulo: string;
	texto: string;
}

/** One hit of a memory search. `project` is the Engram project (evol-<projectId>) the observation belongs to (D51). */
export interface MemoryHit {
	id: string;
	project: string;
	text: string;
	score?: number;
}

export interface LessonMatch {
	leccion: Lesson;
	/** Similar lessons recorded in other projects, most similar first. */
	repetidas: { project: string; score: number; texto: string }[];
}

/** Default similarity from which a lesson of another project counts as the same lesson. */
export const DEFAULT_THRESHOLD = 0.7;
const QUERY_LIMIT = 250;
const HITS_PER_LESSON = 10;
const EXCERPT = 240;

/** Lessons written as `### Título — fecha` sections in lecciones.md. */
export function readLessons(root: string): Lesson[] {
	const file = join(root, "lecciones.md");
	if (!existsSync(file)) return [];
	const lessons: Lesson[] = [];
	let current: { titulo: string; lines: string[] } | null = null;
	for (const line of readFileSync(file, "utf8").split("\n")) {
		const heading = /^###\s+(.+?)\s*$/.exec(line);
		if (heading?.[1]) {
			if (current) lessons.push({ titulo: current.titulo, texto: current.lines.join("\n").trim() });
			current = { titulo: heading[1].replace(/\s+—\s+\d{4}-\d{2}-\d{2}$/, ""), lines: [] };
		} else if (current) {
			current.lines.push(line);
		}
	}
	if (current) lessons.push({ titulo: current.titulo, texto: current.lines.join("\n").trim() });
	return lessons;
}

/** The search runs through the memory tools Engram injects (mem_search): this module has no memory client of its own (§4). */
export type LessonSearch = (query: string) => Promise<MemoryHit[]>;

/** Looks for each lesson among the lessons of the other projects; the project's own are discarded so a lesson never matches itself. */
export async function checkLessons(lessons: Lesson[], search: LessonSearch, options: { ownProject: string; threshold?: number }): Promise<LessonMatch[]> {
	const threshold = options.threshold ?? DEFAULT_THRESHOLD;
	const matches: LessonMatch[] = [];
	for (const leccion of lessons) {
		const query = `${leccion.titulo}. ${leccion.texto}`.replace(/\s+/g, " ").slice(0, QUERY_LIMIT);
		const seen = new Set<string>();
		const repetidas = (await search(query))
			.filter((hit) => hit.project !== options.ownProject && (hit.score ?? 0) >= threshold)
			.filter((hit) => (hit.id === "" ? true : !seen.has(hit.id) && seen.add(hit.id)))
			.sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
			.slice(0, HITS_PER_LESSON)
			.map((hit) => ({ project: hit.project, score: Math.round((hit.score ?? 0) * 1000) / 1000, texto: hit.text.replace(/\s+/g, " ").trim().slice(0, EXCERPT) }));
		matches.push({ leccion, repetidas });
	}
	return matches;
}

export function renderLessonCheck(matches: LessonMatch[]): string[] {
	if (matches.length === 0) return [t("lessons.none")];
	const lines: string[] = [];
	for (const m of matches) {
		if (m.repetidas.length === 0) {
			lines.push(t("lessons.unique", { title: m.leccion.titulo }));
			continue;
		}
		lines.push(t("lessons.repeated", { title: m.leccion.titulo, count: m.repetidas.length }));
		for (const r of m.repetidas) lines.push(`    [${r.project}] (${r.score.toFixed(3)}) ${r.texto}`);
	}
	const repeated = matches.filter((m) => m.repetidas.length > 0).length;
	lines.push("", repeated === 0 ? t("lessons.summary_none") : t("lessons.summary_some", { repeated, total: matches.length }));
	return lines;
}
