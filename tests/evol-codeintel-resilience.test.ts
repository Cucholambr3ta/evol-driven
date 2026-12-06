// Corruption, schema invalidation and concurrency of the code graph: a bad index is rebuilt or fails clearly, and
// never answers with results it could not validate.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, truncateSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { changedSymbolsWithoutTests } from "../lib/evol/codeintel/changes.ts";
import { GRAPH_FILE, GRAPH_LOCK, indexProject, withGraph } from "../lib/evol/codeintel/indexer.ts";
import { withLock } from "../lib/evol/codeintel/lock.ts";
import { NativeProvider } from "../lib/evol/codeintel/native-provider.ts";
import { EXTRACTOR_VERSION, GRAPH_SCHEMA_VERSION } from "../lib/evol/codeintel/store.ts";
import { UserError } from "../lib/evol/errors.ts";
import { setTranslator } from "../lib/evol/i18n.ts";
import { riskReport } from "../lib/evol/risk.ts";
import { translatorFromEnv } from "../lib/i18n/index.ts";
import { git, project, write } from "./support/evol-codeintel.ts";

setTranslator(translatorFromEnv({ env: {}, configured: "en" }));

const snapshot = (root: string) => withGraph(root, {}, (store) => store.snapshot());

function cleanSnapshot(t: test.TestContext) {
	const root = project(t);
	indexProject(root);
	return snapshot(root);
}

function sql(root: string, statement: string): void {
	const db = new DatabaseSync(join(root, GRAPH_FILE));
	try {
		db.exec(statement);
	} finally {
		db.close();
	}
}

test("a graph file full of garbage is rebuilt and the report says why", (t) => {
	const expected = cleanSnapshot(t);
	const root = project(t);
	indexProject(root);
	writeFileSync(join(root, GRAPH_FILE), Buffer.from("this is not a database ".repeat(500)));
	const report = indexProject(root);
	assert.equal(report.rebuilt, "corrupt");
	assert.equal(report.reindexed.length, 4);
	assert.deepEqual(snapshot(root), expected);
});

test("an empty file, a truncated file and a database missing a table are all rebuilt, never read", (t) => {
	const expected = cleanSnapshot(t);
	const cases: [string, (root: string) => void][] = [
		["empty", (root) => writeFileSync(join(root, GRAPH_FILE), "")],
		[
			"truncated",
			(root) => {
				// Move everything into the main file first so the cut reaches real pages.
				sql(root, "PRAGMA wal_checkpoint(TRUNCATE); PRAGMA journal_mode = DELETE");
				truncateSync(join(root, GRAPH_FILE), Math.floor(readFileSync(join(root, GRAPH_FILE)).length / 2));
			},
		],
		["missing table", (root) => sql(root, "DROP TABLE edges")],
	];
	for (const [name, damage] of cases) {
		const root = project(t);
		indexProject(root);
		damage(root);
		const report = indexProject(root);
		assert.equal(report.rebuilt, "corrupt", name);
		assert.deepEqual(snapshot(root), expected, name);
	}
});

test("another schema version or another extractor version invalidates the graph", (t) => {
	const expected = cleanSnapshot(t);
	for (const [key, reason] of [["schema", "schema"], ["extractor", "extractor"]] as const) {
		const root = project(t);
		indexProject(root);
		sql(root, `UPDATE meta SET value = '999' WHERE key = '${key}'`);
		const report = indexProject(root);
		assert.equal(report.rebuilt, reason);
		assert.deepEqual(snapshot(root), expected);
		assert.equal(indexProject(root).rebuilt, null, "a rebuilt graph is valid the next time");
	}
	assert.equal(typeof GRAPH_SCHEMA_VERSION, "number");
	assert.equal(typeof EXTRACTOR_VERSION, "number");
});

test("a valid-looking graph that was tampered with does not fool the gates: they rebuild from the sources", (t) => {
	const root = project(t);
	git(root, "init", "-q", "-b", "main");
	git(root, "add", "-A");
	git(root, "commit", "-q", "-m", "inicial");
	write(root, "src/c.ts", readFileSync(join(root, "src/c.ts"), "utf8").replace("return 1", "return 99"));
	indexProject(root);
	// Someone writes a fake test edge into the cache so that `unused` looks covered.
	sql(root, "INSERT INTO edges(src, dst, kind, src_file) VALUES ('tests/c.test.ts', 'src/c.ts#unused', 'TESTS', 'tests/c.test.ts')");
	assert.ok(withGraph(root, {}, (store) => store.hasIncoming("src/c.ts#unused", "TESTS")), "the cache really lies (the premise of this test)");
	assert.deepEqual(changedSymbolsWithoutTests(root).map((f) => f.mensaje), ['symbol "src/c.ts#unused" was modified and no test covers it']);
	const risk = riskReport(root).find((e) => e.archivo === "src/c.ts");
	assert.equal(risk?.cubiertas, 1, "main is covered, unused is not: the fake edge is gone");
});

test("when the graph cannot be created the failure is clear (a UserError), not a stack trace", (t) => {
	const root = project(t);
	writeFileSync(join(root, ".evol"), "a file where the folder should be");
	assert.throws(() => indexProject(root), (error) => error instanceof UserError && error.code === "codeintel.index_unusable");
});

test("queries fail with the same clear error when the graph cannot exist", async (t) => {
	const root = project(t);
	writeFileSync(join(root, ".evol"), "x");
	await assert.rejects(() => new NativeProvider(root).findSymbol("greet"), (error) => error instanceof UserError && error.code === "codeintel.index_unusable");
});

test("four processes indexing the same project at once all succeed and leave exactly the single-process graph", async (t) => {
	const expected = cleanSnapshot(t);
	const root = project(t);
	const worker = join(import.meta.dirname, "support", "evol-codeintel-worker.ts");
	const run = (mode: string) =>
		new Promise<{ code: number | null; out: string; err: string }>((resolve) => {
			const child = spawn(process.execPath, ["--experimental-strip-types", worker, root, mode], { stdio: ["ignore", "pipe", "pipe"] });
			let out = "";
			let err = "";
			child.stdout.on("data", (d) => (out += d));
			child.stderr.on("data", (d) => (err += d));
			child.on("close", (code) => resolve({ code, out, err }));
		});
	const results = await Promise.all([run("normal"), run("normal"), run("fresh"), run("full")]);
	for (const r of results) {
		assert.equal(r.code, 0, r.err);
		assert.equal(JSON.parse(r.out).total, 4);
	}
	assert.deepEqual(snapshot(root), expected);
	assert.equal(indexProject(root).rebuilt, null);
});

test("the lock: a held lock times out with a clear error; one whose owner is dead is taken over", (t) => {
	const root = project(t);
	const lock = join(root, GRAPH_LOCK);
	mkdirSync(lock, { recursive: true });
	writeFileSync(join(lock, "pid"), String(process.pid));
	assert.throws(() => withLock(lock, () => "never", 250), (error) => error instanceof UserError && error.code === "codeintel.locked");
	// A process that already exited: its pid is dead.
	const dead = spawnSync(process.execPath, ["-e", "process.stdout.write(String(process.pid))"], { encoding: "utf8" }).stdout;
	writeFileSync(join(lock, "pid"), dead);
	assert.equal(withLock(lock, () => "took over", 5_000), "took over");
	assert.equal(indexProject(root).total, 4, "and indexing works afterwards");
});
