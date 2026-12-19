// The search index over what passed the review: SQLite FTS5 (node:sqlite), lexical (BM25). No vectors, no server, no
// network (D1: the external pilot is out). The file is a cache of `ready/`: it carries a schema version and, per
// source, the hash of the tree it was built from. Anything that does not match — a corrupt file, another schema, a
// `ready/` that changed — is never answered from: the index is rebuilt (ingest) or the source is reported as not
// indexed.
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { withLock } from "../codeintel/lock.ts";
import { UserError } from "../errors.ts";
import { filesOf, hashTree } from "./capture.ts";
import type { KnowledgeSource } from "./model.ts";
import { getSource, indexFile, knowledgeDir, readRegistry, readyPath } from "./store.ts";

/** Layout of the tables. Bump it when they change: an older file is rebuilt, never migrated. */
export const INDEX_SCHEMA_VERSION = 1;
const BUSY_TIMEOUT_MS = 30_000;
export const MAX_CHUNK_CHARS = 1500;

export type IndexRebuildReason = "corrupt" | "schema";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sources(id TEXT PRIMARY KEY, tree_hash TEXT NOT NULL, chunks INTEGER NOT NULL, indexed_at TEXT NOT NULL);
CREATE VIRTUAL TABLE IF NOT EXISTS chunks USING fts5(source UNINDEXED, file UNINDEXED, heading UNINDEXED, text, tokenize = 'unicode61 remove_diacritics 2');
`;

function removeDatabase(path: string): void {
	for (const suffix of ["", "-wal", "-shm", "-journal"]) rmSync(`${path}${suffix}`, { force: true });
}

function problemWith(path: string): IndexRebuildReason | null {
	let db: DatabaseSync | undefined;
	try {
		db = new DatabaseSync(path);
		db.exec(`PRAGMA busy_timeout = ${BUSY_TIMEOUT_MS}`);
		const check = db.prepare("PRAGMA quick_check").all() as unknown as { quick_check: string }[];
		if (check.length !== 1 || check[0]?.quick_check !== "ok") return "corrupt";
		const row = db.prepare("SELECT value FROM meta WHERE key = 'schema'").get() as unknown as { value: string } | undefined;
		if (row?.value !== String(INDEX_SCHEMA_VERSION)) return "schema";
		db.prepare("SELECT 1 FROM sources LIMIT 1").all();
		db.prepare("SELECT 1 FROM chunks LIMIT 1").all();
		return null;
	} catch {
		return "corrupt";
	} finally {
		try {
			db?.close();
		} catch {
			// the file is about to be deleted anyway
		}
	}
}

export interface OpenIndex {
	db: DatabaseSync;
	/** Set when an existing file had to be thrown away: every source then needs a new ingest. */
	rebuilt: IndexRebuildReason | null;
}

/** Opens the index, replacing a corrupt or outdated file with an empty one. Caller holds the lock and closes `db`. */
function openIndex(path: string): OpenIndex {
	let rebuilt: IndexRebuildReason | null = null;
	try {
		mkdirSync(dirname(path), { recursive: true });
		if (existsSync(path)) {
			rebuilt = problemWith(path);
			if (rebuilt) removeDatabase(path);
		}
		const db = new DatabaseSync(path);
		db.exec(`PRAGMA busy_timeout = ${BUSY_TIMEOUT_MS}`);
		db.exec("PRAGMA journal_mode = WAL");
		db.exec(SCHEMA);
		db.prepare("INSERT OR IGNORE INTO meta(key, value) VALUES ('schema', ?)").run(String(INDEX_SCHEMA_VERSION));
		return { db, rebuilt };
	} catch (error) {
		throw new UserError("knowledge.index_unusable", { file: path, detail: (error as Error).message });
	}
}

/** Runs `fn` on the index under its lock (one writer or reader at a time, so nobody sees a half-built source). */
export function withIndex<T>(fn: (open: OpenIndex) => T): T {
	const path = indexFile();
	mkdirSync(knowledgeDir(), { recursive: true });
	return withLock(`${path}.lock`, () => {
		const open = openIndex(path);
		try {
			return fn(open);
		} finally {
			open.db.close();
		}
	});
}

export interface Chunk {
	file: string;
	heading: string | null;
	text: string;
}

const HEADING = /^#{1,6}[ \t]+(.+?)[ \t]*#*[ \t]*$/;

/** Splits a document into sections by Markdown heading, and long sections by paragraph, so a hit points at a place. */
export function chunkDocument(file: string, content: string): Chunk[] {
	const chunks: Chunk[] = [];
	let heading: string | null = null;
	let buffer: string[] = [];
	const flush = (): void => {
		const body = buffer.join("\n").trim();
		buffer = [];
		if (body === "") return;
		let current: string = "";
		for (const paragraph of body.split(/\n{2,}/)) {
			if (current !== "" && current.length + paragraph.length + 2 > MAX_CHUNK_CHARS) {
				chunks.push({ file, heading, text: current });
				current = "";
			}
			// A single paragraph over the limit is cut at the limit: no text is dropped.
			let offset = 0;
			while (offset < paragraph.length) {
				const room = MAX_CHUNK_CHARS - (current === "" ? 0 : current.length + 2);
				const piece = paragraph.slice(offset, offset + Math.max(room, 1));
				current = current === "" ? piece : `${current}\n\n${piece}`;
				offset += piece.length;
				if (offset < paragraph.length) {
					chunks.push({ file, heading, text: current });
					current = "";
				}
			}
		}
		if (current !== "") chunks.push({ file, heading, text: current });
	};
	for (const line of content.split("\n")) {
		const match = HEADING.exec(line);
		if (match) {
			flush();
			heading = match[1]?.trim() ?? null;
			buffer.push(line);
		} else buffer.push(line);
	}
	flush();
	return chunks;
}

export type IndexState = "current" | "stale" | "missing";

export interface IngestReport {
	id: string;
	documentos: number;
	fragmentos: number;
	/** Set when the index file itself had to be rebuilt first. */
	rebuilt: IndexRebuildReason | null;
}

/** A source can be indexed only if it passed the review and `ready/` is still exactly what the review published. */
function assertReady(source: KnowledgeSource): string {
	if (source.estado !== "revisada") throw new UserError("knowledge.ingest.not_reviewed", { id: source.id, state: source.estado });
	const hashListo = source.revision?.hashListo;
	if (!hashListo) throw new UserError("knowledge.ingest.no_ready_hash", { id: source.id });
	const dir = readyPath(source.id);
	if (!existsSync(dir) || hashTree(dir).hash !== hashListo) throw new UserError("knowledge.ingest.ready_changed", { id: source.id });
	return hashListo;
}

/** Indexes the reviewed documents of a source, replacing what was there. Fast: it is text, with no embeddings. */
export function ingestSource(id: string, now: Date = new Date()): IngestReport {
	const source = getSource(readRegistry(), id);
	const treeHash = assertReady(source);
	const dir = readyPath(id);
	const files = filesOf(dir);
	const chunks = files.flatMap((file) => chunkDocument(file, readFileSync(join(dir, file), "utf8")));
	return withIndex(({ db, rebuilt }) => {
		db.exec("BEGIN IMMEDIATE");
		try {
			db.prepare("DELETE FROM chunks WHERE source = ?").run(id);
			const insert = db.prepare("INSERT INTO chunks(source, file, heading, text) VALUES (?,?,?,?)");
			for (const c of chunks) insert.run(id, c.file, c.heading ?? "", c.text);
			db.prepare("INSERT OR REPLACE INTO sources(id, tree_hash, chunks, indexed_at) VALUES (?,?,?,?)").run(id, treeHash, chunks.length, now.toISOString());
			db.exec("COMMIT");
		} catch (error) {
			db.exec("ROLLBACK");
			throw error;
		}
		return { id, documentos: files.length, fragmentos: chunks.length, rebuilt };
	});
}

/** Drops a source from the index (retired or replaced). */
export function dropFromIndex(id: string): void {
	if (!existsSync(indexFile())) return;
	withIndex(({ db }) => {
		db.prepare("DELETE FROM chunks WHERE source = ?").run(id);
		db.prepare("DELETE FROM sources WHERE id = ?").run(id);
	});
}

/** What the index holds for each source, judged against the registry: only "current" may answer a search. */
export function indexStates(): Map<string, { estado: IndexState; fragmentos: number; indexadaEl: string | null }> {
	const registry = readRegistry();
	const result = new Map<string, { estado: IndexState; fragmentos: number; indexadaEl: string | null }>();
	if (!existsSync(indexFile())) {
		for (const id of Object.keys(registry.fuentes)) result.set(id, { estado: "missing", fragmentos: 0, indexadaEl: null });
		return result;
	}
	return withIndex(({ db }) => {
		const rows = db.prepare("SELECT id, tree_hash, chunks, indexed_at FROM sources").all() as unknown as { id: string; tree_hash: string; chunks: number; indexed_at: string }[];
		const byId = new Map(rows.map((r) => [r.id, r]));
		for (const [id, source] of Object.entries(registry.fuentes)) {
			const row = byId.get(id);
			if (!row) result.set(id, { estado: "missing", fragmentos: 0, indexadaEl: null });
			else {
				const expected = source.estado === "revisada" ? source.revision?.hashListo : undefined;
				result.set(id, { estado: expected !== undefined && expected === row.tree_hash ? "current" : "stale", fragmentos: row.chunks, indexadaEl: row.indexed_at });
			}
		}
		return result;
	});
}

export interface RawHit {
	source: string;
	file: string;
	heading: string;
	text: string;
	/** Higher is better. */
	score: number;
}

/** Turns free text into an FTS5 query of quoted terms: nothing the person types is read as query syntax. */
export function ftsQuery(text: string): string | null {
	const terms = [...new Set((text.toLowerCase().match(/[\p{L}\p{N}_]+/gu) ?? ([] as string[])).filter((w) => w.length > 1))].slice(0, 24);
	return terms.length === 0 ? null : terms.map((w) => `"${w}"`).join(" OR ");
}

export function searchChunks(sourceIds: string[], text: string, limit: number): RawHit[] {
	const match = ftsQuery(text);
	if (match === null || sourceIds.length === 0 || !existsSync(indexFile())) return [];
	return withIndex(({ db }) => {
		const marks = sourceIds.map(() => "?").join(",");
		const rows = db
			.prepare(`SELECT source, file, heading, text, bm25(chunks) AS rank FROM chunks WHERE chunks MATCH ? AND source IN (${marks}) ORDER BY rank LIMIT ?`)
			.all(match, ...sourceIds, limit) as unknown as { source: string; file: string; heading: string; text: string; rank: number }[];
		return rows.map((r) => ({ source: r.source, file: r.file, heading: r.heading, text: r.text, score: Math.round(-r.rank * 1000) / 1000 }));
	});
}
