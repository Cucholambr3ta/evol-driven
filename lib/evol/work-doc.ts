import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { UserError } from "./errors.ts";
import { t } from "./i18n.ts";
import { journalAppend } from "./journal.ts";
import { evolPath } from "./paths.ts";
import type { Phase } from "./phases.ts";
import { isPhase } from "./phases.ts";
import type { Scale } from "./scale.ts";
import { SCALES } from "./scale.ts";
import { isWorkState, transition } from "./work-state.ts";
import type { Actor, WorkState } from "./work-state.ts";

/**
 * The single working document (plan §8.1): `.evol/trabajo/<id>.md`, with `.evol/activo.json` pointing at the active one.
 * Checkpoint and handoff add entries to its Log; they are not a parallel system. The legacy `.evol/checkpoint.md` is read
 * and never rewritten (D10, D20). The headings are visible text (they follow the language); the structure that is read
 * back is the `<!-- evol:* -->` markers and the front matter, which do not.
 */

const ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
const LOG_MARK = "<!-- evol:log -->";

export interface WorkHeader {
	id: string;
	escala: Scale;
	fase: Phase | null;
	estado: WorkState;
}

export interface ActiveWork {
	id: string;
}

export function assertWorkId(id: string): void {
	if (!ID.test(id)) throw new UserError(t("work.id.invalid", { id }));
}

export function workPath(root: string, id: string): string {
	assertWorkId(id);
	return evolPath(root, "trabajo", `${id}.md`);
}

function atomicWrite(file: string, content: string): void {
	mkdirSync(dirname(file), { recursive: true });
	const tmp = `${file}.${process.pid}.tmp`;
	writeFileSync(tmp, content, { mode: 0o644 });
	renameSync(tmp, file);
}

function render(h: WorkHeader, objetivo: string): string {
	return [
		"---",
		`id: ${h.id}`,
		`escala: ${h.escala}`,
		`fase: ${h.fase ?? "-"}`,
		`estado: ${h.estado}`,
		"---",
		"",
		`# ${h.id}`,
		"",
		`## ${t("work.doc.objective")}`,
		"",
		objetivo.trim() || "[[COMPLETAR]]",
		"",
		`## ${t("work.doc.specs")}`,
		"",
		"[[COMPLETAR]]",
		"",
		`## ${t("work.doc.tasks")}`,
		"",
		"[[COMPLETAR]]",
		"",
		`## ${t("work.doc.acceptance")}`,
		"",
		"[[COMPLETAR]]",
		"",
		`## ${t("work.doc.evidence")}`,
		"",
		`## ${t("work.doc.blocks")}`,
		"",
		`## ${t("work.doc.next")}`,
		"",
		`## ${t("work.doc.log")}`,
		LOG_MARK,
		"",
	].join("\n");
}

export function parseHeader(text: string): WorkHeader {
	const m = /^---\n([\s\S]*?)\n---\n/.exec(text);
	if (!m) throw new UserError(t("work.doc.malformed"));
	const f: Record<string, string> = {};
	for (const line of (m[1] ?? "").split("\n")) {
		const i = line.indexOf(":");
		if (i > 0) f[line.slice(0, i).trim()] = line.slice(i + 1).trim();
	}
	const { id, escala, fase, estado } = f;
	if (!id || !ID.test(id) || !escala || !(SCALES as readonly string[]).includes(escala) || !estado || !isWorkState(estado)) throw new UserError(t("work.doc.malformed"));
	if (fase !== undefined && fase !== "-" && !isPhase(fase)) throw new UserError(t("work.doc.malformed"));
	return { id, escala: escala as Scale, fase: fase && fase !== "-" ? (fase as Phase) : null, estado };
}

export function readWork(root: string, id: string): { header: WorkHeader; text: string } {
	const file = workPath(root, id);
	if (!existsSync(file)) throw new UserError(t("work.doc.missing", { id }));
	const text = readFileSync(file, "utf8");
	const header = parseHeader(text);
	if (header.id !== id) throw new UserError(t("work.doc.malformed"));
	return { header, text };
}

/** Creates the document in PENDIENTE. It never overwrites one that exists. */
export function createWork(root: string, input: { id: string; escala: Scale; fase: Phase | null; objetivo: string }): WorkHeader {
	const file = workPath(root, input.id);
	if (existsSync(file)) throw new UserError(t("work.doc.exists", { id: input.id }));
	const header: WorkHeader = { id: input.id, escala: input.escala, fase: input.fase, estado: "PENDIENTE" };
	atomicWrite(file, render(header, input.objetivo));
	journalAppend(root, "trabajo.creado", { id: input.id, escala: input.escala, fase: input.fase });
	return header;
}

/** One line in the Log: checkpoint, handoff and any other note go through here. */
export function appendLog(root: string, id: string, kind: string, note: string): void {
	const { text } = readWork(root, id);
	if (!text.includes(LOG_MARK)) throw new UserError(t("work.doc.malformed"));
	const line = `- ${new Date().toISOString()} · ${kind.replace(/[\r\n]+/g, " ")} · ${note.replace(/[\r\n]+/g, " ")}\n`;
	appendFileSync(workPath(root, id), line);
}

/** Moves the work to another state through the state machine and records it in the journal and the Log. */
export function setWorkState(root: string, id: string, to: WorkState, actor: Actor): WorkHeader {
	const { header, text } = readWork(root, id);
	const estado = transition(header.estado, to, actor);
	atomicWrite(workPath(root, id), text.replace(/^estado: .*$/m, `estado: ${estado}`));
	journalAppend(root, "trabajo.estado", { id, de: header.estado, a: estado, actor });
	appendLog(root, id, "estado", `${header.estado} -> ${estado} (${actor})`);
	return { ...header, estado };
}

export function setActive(root: string, id: string): void {
	readWork(root, id);
	atomicWrite(evolPath(root, "activo.json"), `${JSON.stringify({ id } satisfies ActiveWork)}\n`);
}

export function readActive(root: string): ActiveWork | null {
	const file = evolPath(root, "activo.json");
	if (!existsSync(file)) return null;
	try {
		const v = JSON.parse(readFileSync(file, "utf8")) as { id?: unknown };
		return typeof v.id === "string" && ID.test(v.id) ? { id: v.id } : null;
	} catch {
		return null;
	}
}

/** Reads the 0.5 checkpoint if the project has one. Read-only on purpose: it is never modified automatically. */
export function readLegacyCheckpoint(root: string): string | null {
	const file = join(root, ".evol", "checkpoint.md");
	return existsSync(file) ? readFileSync(file, "utf8") : null;
}
