// Two records, kept apart on purpose (D22, D27):
//  - the library manifest (`<library>/manifest.json`): descriptive data about each skill (scope, phases, origin);
//    it grants nothing, so an agent that edits it gains nothing;
//  - the approvals log (`<controller>/skills/approvals.jsonl`): append-only, outside the workspace and the agent's
//    sandbox, written only by the human acts of this module. An approval is bound to the content fingerprint of the
//    whole unit (every file and language variant) and to the capabilities its scripts were found to need.
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { Type, type Static } from "typebox";
import Value from "typebox/value";
import { PHASES } from "../phases.ts";
import { firstSchemaProblem } from "../disciplines.ts";
import { UserError } from "../errors.ts";
import { sha256 } from "../hash.ts";
import { approvalsFile, type SkillsPaths } from "./dirs.ts";
import { FACTORY_APPROVER, factoryApprovals } from "./factory.ts";
import type { Skill } from "./model.ts";
import type { Capacidades } from "./report.ts";

export const MANIFEST_FILE = "manifest.json";

const EntrySchema = Type.Object({
	alcance: Type.Union([Type.Literal("paquete"), Type.Literal("personal"), Type.Literal("externa")]),
	/** Where in the pipeline the skill belongs. A skill linked to no phase is flagged by `check`. */
	fases: Type.Array(Type.String(), { default: [] }),
	disciplina: Type.Optional(Type.String()),
	origen: Type.Optional(Type.String()),
	licencia: Type.Optional(Type.String()),
	version: Type.Optional(Type.String()),
});
const ManifestSchema = Type.Object({ version: Type.Literal(1), skills: Type.Record(Type.String(), EntrySchema) });

export type LibraryEntry = Static<typeof EntrySchema>;
export interface Manifest {
	version: 1;
	skills: Record<string, LibraryEntry>;
}

/** The entries by skill name, in an object with no prototype: a skill called `constructor` is not «no entry». */
const entriesOf = (skills: Manifest["skills"]): Manifest["skills"] => Object.assign(Object.create(null) as Manifest["skills"], skills);

export function readManifest(dir: string): Manifest {
	const file = join(dir, MANIFEST_FILE);
	if (!existsSync(file)) return { version: 1, skills: entriesOf({}) };
	let raw: unknown;
	try {
		raw = JSON.parse(readFileSync(file, "utf8"));
	} catch (e) {
		throw new UserError("skills.manifest.not_json", { file, detail: (e as Error).message });
	}
	if (!Value.Check(ManifestSchema, raw)) throw new UserError("skills.manifest.invalid", { file, detail: firstSchemaProblem(ManifestSchema, raw) });
	const parsed = raw as Static<typeof ManifestSchema>;
	for (const entry of Object.values(parsed.skills)) {
		const unknown = entry.fases.filter((p) => !(PHASES as readonly string[]).includes(p));
		if (unknown.length > 0) throw new UserError("skills.manifest.invalid", { file, detail: unknown.join(", ") });
	}
	return { version: 1, skills: entriesOf(parsed.skills) };
}

export function writeManifest(dir: string, manifest: Manifest): void {
	mkdirSync(dir, { recursive: true });
	const file = join(dir, MANIFEST_FILE);
	const tmp = `${file}.tmp`;
	writeFileSync(tmp, `${JSON.stringify(manifest, null, 2)}\n`);
	renameSync(tmp, file);
}

/* --------------------------------- capabilities --------------------------------- */

const sortKeys = (value: unknown): unknown =>
	Array.isArray(value)
		? value.map(sortKeys)
		: value && typeof value === "object"
			? Object.fromEntries(Object.entries(value as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => [k, sortKeys(v)]))
			: value;

/** Hash of what the scripts of a skill were found to do: part of what an approval is bound to (D27). */
export function capabilitiesHash(inferidas: Record<string, Capacidades>): string {
	return sha256(JSON.stringify(sortKeys(inferidas)));
}

/* ---------------------------------- approvals ---------------------------------- */

export type ApprovalKind = "aprobada" | "con-avisos" | "revocada";

export interface ApprovalRecord {
	skill: string;
	estado: ApprovalKind;
	/** Content fingerprint of the whole unit (all files and language variants). */
	huella: string;
	/** Hash of the capabilities inferred from its scripts when it was approved. */
	capacidadesHash: string;
	/** The declaration that was in force (author's or the person's), kept for the record. */
	declaradas: Record<string, Capacidades> | null;
	fecha: string;
	informe?: string;
	aprobadaPor: string;
	avisosAceptados: boolean;
	motivo?: string;
}

const ApprovalSchema = Type.Object({
	skill: Type.String({ minLength: 1 }),
	estado: Type.Union([Type.Literal("aprobada"), Type.Literal("con-avisos"), Type.Literal("revocada")]),
	huella: Type.String({ pattern: "^[0-9a-f]{64}$" }),
	capacidadesHash: Type.String({ pattern: "^[0-9a-f]{64}$" }),
	declaradas: Type.Union([Type.Null(), Type.Record(Type.String(), Type.Object({ red: Type.Array(Type.String()), escribe: Type.Array(Type.String()), comandos: Type.Array(Type.String()), entorno: Type.Array(Type.String()) }))]),
	fecha: Type.String({ minLength: 1 }),
	informe: Type.Optional(Type.String()),
	aprobadaPor: Type.String({ minLength: 1 }),
	avisosAceptados: Type.Boolean(),
	motivo: Type.Optional(Type.String()),
});

/**
 * The latest record of every skill. The factory approvals of the shipped catalog (D56) come first; the person's own log
 * overrides them, so a revocation always wins and a newer approval of the person stands. A stale approval of the person
 * (older than the lock, of other bytes) does not hide the catalog's. A line that does not parse or validate is ignored:
 * it can only ever remove trust.
 */
export function readApprovals(paths: SkillsPaths, catalogDir?: string | null): Map<string, ApprovalRecord> {
	const latest = catalogDir === null ? new Map<string, ApprovalRecord>() : factoryApprovals(catalogDir);
	const file = approvalsFile(paths);
	if (!existsSync(file)) return latest;
	for (const line of readFileSync(file, "utf8").split("\n")) {
		if (line.trim() === "") continue;
		let raw: unknown;
		try {
			raw = JSON.parse(line);
		} catch {
			continue;
		}
		if (!Value.Check(ApprovalSchema, raw)) continue;
		const record = raw as ApprovalRecord;
		const factory = latest.get(record.skill);
		const stale = factory !== undefined && factory.aprobadaPor === FACTORY_APPROVER && record.estado !== "revocada" && record.huella !== factory.huella && record.fecha < factory.fecha;
		if (!stale) latest.set(record.skill, record);
	}
	return latest;
}

/** Only what the person recorded: the factory approvals of the shipped catalog (D56) are left out. */
export const readPersonApprovals = (paths: SkillsPaths): Map<string, ApprovalRecord> => readApprovals(paths, null);

export function appendApproval(paths: SkillsPaths, record: ApprovalRecord): void {
	const file = approvalsFile(paths);
	mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
	appendFileSync(file, `${JSON.stringify(record)}\n`, { mode: 0o600 });
}

/** What the library says about a skill's audit: only an approval of exactly these bytes and capabilities counts. */
export type AuditState = "sin-auditar" | "modificada" | "aprobada" | "con-avisos" | "revocada";

export function auditState(skill: Pick<Skill, "huella">, record: ApprovalRecord | undefined, currentCapabilitiesHash: string): AuditState {
	if (!record) return "sin-auditar";
	if (record.estado === "revocada") return "revocada";
	if (record.huella !== skill.huella || record.capacidadesHash !== currentCapabilitiesHash) return "modificada";
	return record.estado;
}

export const isApprovedState = (state: AuditState): boolean => state === "aprobada" || state === "con-avisos";

export type PendingReason = "revocada" | "cambio" | "sin-auditar";

export interface PendingSkill {
	id: string;
	motivo: PendingReason;
}

/** Every skill that is not approved, and why: revoked and changed-after-approval first, then the never audited. */
export function pendingApprovals(states: { id: string; estado: AuditState }[]): PendingSkill[] {
	const rank: Record<PendingReason, number> = { revocada: 0, cambio: 1, "sin-auditar": 2 };
	return states
		.filter((s) => !isApprovedState(s.estado))
		.map((s): PendingSkill => ({ id: s.id, motivo: s.estado === "revocada" ? "revocada" : s.estado === "modificada" ? "cambio" : "sin-auditar" }))
		.sort((a, b) => rank[a.motivo] - rank[b.motivo] || a.id.localeCompare(b.id));
}
