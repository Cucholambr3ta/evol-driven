import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve } from "node:path";
import { UserError } from "./errors.ts";
import { evolPath } from "./paths.ts";
import { currentArtifacts } from "./pipeline.ts";
import type { PipelineContext } from "./pipeline.ts";

/**
 * «A plan nobody questioned is not approved.» After the plan is interrogated, what was asked and answered is written
 * in a document and recorded here against the exact content of the plan phase's artifacts. Change the plan afterwards
 * and the mark no longer counts: the questions were about another plan.
 */
export const INTERROGATION_FILE = "plan-interrogado.json";
export const MIN_OVERRIDE_REASON = 10;

export interface InterrogationMark {
	version: 1;
	/** Hash of the plan phase's artifacts when it was interrogated. */
	hash: string;
	fecha: string;
	/** The document with the questions and the answers, relative to the project. */
	documento: string;
	por: string;
}

/** `estado` is a code, not text: "vigente" (current), "obsoleta" (the plan changed) or "falta" (never interrogated). */
export interface InterrogationState {
	estado: "vigente" | "obsoleta" | "falta";
	marca?: InterrogationMark;
}

const markFile = (root: string): string => evolPath(root, INTERROGATION_FILE);

/** The plan's identity: the hashes of every artifact of the phase (and the configuration), in order. */
export function planHash(ctx: PipelineContext): string {
	const artifacts = currentArtifacts(ctx, "plan");
	const lines = Object.keys(artifacts).sort().map((k) => `${k}\0${artifacts[k]}`);
	return createHash("sha256").update(lines.join("\n")).digest("hex");
}

export function readMark(root: string): InterrogationMark | null {
	if (!existsSync(markFile(root))) return null;
	try {
		const parsed = JSON.parse(readFileSync(markFile(root), "utf8")) as InterrogationMark;
		return parsed.version === 1 && typeof parsed.hash === "string" ? parsed : null;
	} catch {
		return null; // an unreadable mark is no mark: the plan counts as not interrogated
	}
}

export function interrogationState(ctx: PipelineContext): InterrogationState {
	const marca = readMark(ctx.root);
	if (!marca) return { estado: "falta" };
	return { estado: marca.hash === planHash(ctx) ? "vigente" : "obsoleta", marca };
}

/** The «Interrogado» section of a document: the lines under that heading, up to the next heading. */
function interrogatedSection(text: string): string[] | null {
	const lines = text.split("\n");
	const start = lines.findIndex((l) => /^#{1,4}\s+Interrogado\b/i.test(l));
	if (start === -1) return null;
	const rest = lines.slice(start + 1);
	const end = rest.findIndex((l) => /^#{1,4}\s/.test(l));
	return (end === -1 ? rest : rest.slice(0, end)).map((l) => l.trim()).filter((l) => l !== "");
}

/**
 * Records that the plan was interrogated. It needs the document where the interrogation is written, with an
 * «Interrogado» section that says something, and the plan has to be the current phase. It approves nothing and does
 * not judge the answers: the person who approves reads the document.
 */
export function recordInterrogation(ctx: PipelineContext, documento: string, por: string, now: Date = new Date()): InterrogationMark {
	if (ctx.state.currentPhase !== "plan") throw new UserError("interrogation.not_plan_phase", { phase: ctx.state.currentPhase });
	const file = resolve(ctx.root, documento);
	const rel = relative(ctx.root, file);
	if (rel === "" || rel.startsWith("..") || isAbsolute(rel)) throw new UserError("interrogation.outside_project");
	if (!existsSync(file)) throw new UserError("interrogation.missing_document", { file: rel });
	const section = interrogatedSection(readFileSync(file, "utf8"));
	if (section === null) throw new UserError("interrogation.no_section", { file: rel });
	if (section.length < 3) throw new UserError("interrogation.section_too_short", { file: rel, lines: section.length });
	const mark: InterrogationMark = { version: 1, hash: planHash(ctx), fecha: now.toISOString(), documento: rel.split("\\").join("/"), por };
	mkdirSync(dirname(markFile(ctx.root)), { recursive: true });
	const tmp = `${markFile(ctx.root)}.${process.pid}.tmp`;
	writeFileSync(tmp, `${JSON.stringify(mark, null, 2)}\n`);
	renameSync(tmp, markFile(ctx.root));
	return mark;
}
