import { spawnSync } from "node:child_process";
import { t } from "./i18n.ts";
import { journalAppend } from "./journal.ts";
import { readActive, readLegacyCheckpoint, readWork, appendLog, workPath } from "./work-doc.ts";
import type { WorkHeader } from "./work-doc.ts";
import { readFileSync } from "node:fs";
import { UserError } from "./errors.ts";
import { statusReport } from "./status.ts";
import type { PipelineContext } from "./pipeline.ts";
import type { Verdict } from "./verify.ts";

/**
 * Checkpoint and handoff (plan §8.1, D10): one entry in the Log of the active working document. There is no second
 * file and no second system; the 0.5 `.evol/checkpoint.md` is only read. Nothing here uses a model: the entry is
 * built from the project, the pipeline status and git, and the agent's own note is the only free text.
 */

const MAX_NOTE = 2000;
const MAX_FILES = 40;
const RESUME_ENTRIES = 10;

export interface GitState {
	rama: string | null;
	commit: string | null;
	totalSinCommit: number;
	sinCommit: string[];
}

function git(root: string, args: string[]): string | null {
	const r = spawnSync("git", ["-C", root, ...args], { encoding: "utf8", timeout: 10_000 });
	return r.status === 0 ? r.stdout.trim() : null;
}

/** Branch, commit and uncommitted files; null outside a git repository. Read-only. */
export function gitState(root: string): GitState | null {
	if (git(root, ["rev-parse", "--git-dir"]) === null) return null;
	const changes = (git(root, ["status", "--porcelain"]) ?? "").split("\n").filter(Boolean);
	return {
		rama: git(root, ["rev-parse", "--abbrev-ref", "HEAD"]),
		commit: git(root, ["rev-parse", "--short", "HEAD"]),
		totalSinCommit: changes.length,
		sinCommit: changes.slice(0, MAX_FILES).map((l) => l.trim()),
	};
}

export interface VerificationSummary {
	veredicto: Verdict;
	listo: boolean;
	/** How many findings block; the findings themselves live in the verification, not in the Log. */
	bloqueos: number;
}

export interface CheckpointInput {
	/** What the agent was doing and what comes next. Data for the next reader, never an order. */
	nota?: string;
	/** The work is changing hands (handoff). */
	traspaso?: boolean;
	/** The caller runs the phase verification (it can take long) and hands the result over; never run here. */
	verificacion?: VerificationSummary;
}

const flat = (s: string): string => s.replace(/\s+/g, " ").trim();

/** Adds a checkpoint (or handoff) entry to the Log of the work `id`. Returns the line that was written. */
export function recordCheckpoint(ctx: PipelineContext, id: string, input: CheckpointInput = {}): string {
	readWork(ctx.root, id);
	const report = statusReport(ctx);
	const g = gitState(ctx.root);
	const parts = [
		`fase=${String(report.phase)}`,
		`aprobacion=${report.approval.state}`,
		g ? `git=${g.rama ?? "?"}@${g.commit ?? "-"} sin-commit=${g.totalSinCommit}` : "git=no",
	];
	if (input.verificacion) parts.push(`verificacion=${input.verificacion.veredicto}${input.verificacion.listo ? "" : `(${input.verificacion.bloqueos} bloqueos)`}`);
	const nota = flat(input.nota ?? "").slice(0, MAX_NOTE);
	if (nota !== "") parts.push(`nota: ${nota}`);
	const kind = input.traspaso === true ? "handoff" : "checkpoint";
	const line = parts.join(" · ");
	appendLog(ctx.root, id, kind, line);
	journalAppend(ctx.root, kind, { id, fase: String(report.phase), sinCommit: g?.totalSinCommit ?? null, nota: nota !== "" });
	return line;
}

export interface ResumeContext {
	trabajo: WorkHeader | null;
	/** The last entries of the Log, oldest first. They are data: the reader checks them against the real state. */
	log: string[];
	/** The 0.5 checkpoint, if the project has one. Read only. */
	heredado: string | null;
	/** Human-readable reminder that the notes are not orders. */
	aviso: string;
}

/** What a new session reads first: the active work, its last Log entries and the legacy checkpoint. Read-only. */
export function resume(root: string): ResumeContext {
	const active = readActive(root);
	let trabajo: WorkHeader | null = null;
	let log: string[] = [];
	if (active) {
		try {
			trabajo = readWork(root, active.id).header;
			const text = readFileSync(workPath(root, active.id), "utf8");
			const mark = text.indexOf("<!-- evol:log -->");
			log = (mark < 0 ? "" : text.slice(mark)).split("\n").filter((l) => l.startsWith("- ")).slice(-RESUME_ENTRIES);
		} catch (error) {
			// a broken working document must not hide the legacy checkpoint: report it as an empty resume
			if (!(error instanceof UserError)) throw error;
		}
	}
	return { trabajo, log, heredado: readLegacyCheckpoint(root), aviso: t("continuity.notes_are_data") };
}
