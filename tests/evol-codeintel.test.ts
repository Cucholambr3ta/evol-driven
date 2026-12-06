import assert from "node:assert/strict";
import { appendFileSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { changedSymbolsWithoutTests } from "../lib/evol/codeintel/changes.ts";
import { GRAPH_FILE, indexProject, withGraph } from "../lib/evol/codeintel/indexer.ts";
import { NativeProvider } from "../lib/evol/codeintel/native-provider.ts";
import { AmbiguousSymbolError, SymbolNotFoundError } from "../lib/evol/codeintel/provider.ts";
import { setTranslator } from "../lib/evol/i18n.ts";
import { translatorFromEnv } from "../lib/i18n/index.ts";
import { git, project, write } from "./support/evol-codeintel.ts";

setTranslator(translatorFromEnv({ env: {}, configured: "en" }));

const snapshot = (root: string) => withGraph(root, {}, (store) => store.snapshot());

test("the graph has a node per file, class, method and function", (t) => {
	const root = project(t);
	indexProject(root);
	const { nodes } = snapshot(root);
	const ids = nodes.map((n) => n.split("|")[0]);
	for (const id of ["src/a.ts", "src/a.ts#Base", "src/a.ts#Base.hello", "src/a.ts#Child", "src/a.ts#Child.run", "src/b.ts#greet", "src/c.ts#main", "src/c.ts#unused", "tests/c.test.ts"]) {
		assert.ok(ids.includes(id), id);
	}
	assert.ok(nodes.includes("src/a.ts#Base.hello|method|Base.hello|src/a.ts|4|6"));
});

test("edges: IMPORTS, CALLS resolved to the real symbol, EXTENDS, CONTAINS, EXPORTS; tests give TESTS, not CALLS", (t) => {
	const root = project(t);
	indexProject(root);
	const { edges } = snapshot(root);
	for (const edge of [
		"src/a.ts|IMPORTS|src/b.ts",
		"src/c.ts|IMPORTS|src/a.ts",
		"tests/c.test.ts|IMPORTS|src/c.ts",
		"src/a.ts#Base.hello|CALLS|src/b.ts#greet",
		"src/a.ts#Child.run|CALLS|src/a.ts#Base.hello",
		"src/c.ts#main|CALLS|src/a.ts#Child",
		"src/c.ts#main|CALLS|src/a.ts#Child.run",
		"src/a.ts#Child|EXTENDS|src/a.ts#Base",
		"src/a.ts#Base|CONTAINS|src/a.ts#Base.hello",
		"src/a.ts|CONTAINS|src/a.ts#Base",
		"src/b.ts|EXPORTS|src/b.ts#greet",
		"tests/c.test.ts|TESTS|src/c.ts#main",
	]) {
		assert.ok(edges.includes(edge), edge);
	}
	assert.deepEqual(edges.filter((e) => e.startsWith("tests/c.test.ts|CALLS")), []);
});

test("JavaScript is resolved too, and a file with syntax errors does not break indexing", (t) => {
	const root = project(t);
	write(root, "src/util.js", "export function dbl(x) { return x * 2; }\n");
	write(root, "src/use.js", 'import { dbl } from "./util.js";\nexport function run() { return dbl(2); }\n');
	write(root, "src/roto.ts", "export function a( {{{ \n");
	assert.doesNotThrow(() => indexProject(root));
	const { edges, nodes } = snapshot(root);
	assert.ok(edges.includes("src/use.js#run|CALLS|src/util.js#dbl"));
	assert.ok(nodes.some((n) => n.startsWith("src/a.ts#Base|")));
});

test("impact returns transitive dependents with depth and honours maxDepth", async (t) => {
	const provider = new NativeProvider(project(t));
	const result = await provider.impact("greet");
	assert.deepEqual(
		result.dependents.map((d) => `${d.depth}:${d.id}:${d.via}`),
		["1:src/a.ts#Base.hello:CALLS", "2:src/a.ts#Child.run:CALLS", "3:src/c.ts#main:CALLS", "4:tests/c.test.ts:TESTS"],
	);
	assert.deepEqual((await provider.impact("greet", { maxDepth: 2 })).dependents.map((d) => d.id), ["src/a.ts#Base.hello", "src/a.ts#Child.run"]);
	assert.deepEqual((await provider.impact("unused")).dependents, []);
	const ofFile = (await provider.impact("src/b.ts")).dependents.map((d) => d.id);
	for (const id of ["src/a.ts", "src/c.ts", "tests/c.test.ts"]) assert.ok(ofFile.includes(id), id);
});

test("trace follows the calls forward", async (t) => {
	const result = await new NativeProvider(project(t)).trace("main");
	assert.deepEqual(result.steps.map((s) => `${s.depth}:${s.id}`), ["1:src/a.ts#Child", "1:src/a.ts#Child.run", "2:src/a.ts#Base.hello", "3:src/b.ts#greet"]);
});

test("an unknown symbol fails with SymbolNotFoundError; an ambiguous one lists the candidates; the full id disambiguates", async (t) => {
	const root = project(t);
	write(root, "src/d.ts", "export function greet(): void {}\n");
	const provider = new NativeProvider(root);
	await assert.rejects(() => provider.impact("noExiste"), SymbolNotFoundError);
	const error = await provider.impact("greet").catch((e: unknown) => e);
	assert.ok(error instanceof AmbiguousSymbolError);
	assert.deepEqual(error.candidates.map((c) => c.id).sort(), ["src/b.ts#greet", "src/d.ts#greet"]);
	assert.deepEqual((await provider.impact("src/d.ts#greet")).dependents, []);
});

test("incremental: an unchanged project reprocesses nothing; a body edit reprocesses one file; a touch without change none", (t) => {
	const root = project(t);
	assert.equal(indexProject(root).reindexed.length, 4);
	const second = indexProject(root);
	assert.deepEqual([second.reindexed, second.cascaded, second.unchanged], [[], [], 4]);
	writeFileSync(join(root, "src/b.ts"), readFileSync(join(root, "src/b.ts"), "utf8").replace("hi ", "hola "));
	const edited = indexProject(root);
	assert.deepEqual([edited.reindexed, edited.cascaded, edited.unchanged], [["src/b.ts"], [], 3]);
	const future = new Date(Date.now() + 60_000);
	utimesSync(join(root, "src/b.ts"), future, future);
	assert.deepEqual(indexProject(root).reindexed, []);
	assert.equal(indexProject(root, { full: true }).reindexed.length, 4);
});

test("incremental: a changed set of symbols cascades to importers; deleting a file removes it from the graph", (t) => {
	const root = project(t);
	indexProject(root);
	appendFileSync(join(root, "src/b.ts"), "export function nueva(): number {\n  return 1;\n}\n");
	const report = indexProject(root);
	assert.deepEqual([report.reindexed, report.cascaded], [["src/b.ts"], ["src/a.ts"]]);
	rmSync(join(root, "src/b.ts"));
	const removed = indexProject(root);
	assert.deepEqual([removed.removed, removed.cascaded], [["src/b.ts"], ["src/a.ts"]]);
	const { nodes, edges } = snapshot(root);
	assert.equal(nodes.some((n) => n.startsWith("src/b.ts")), false);
	assert.equal(edges.some((e) => e.includes("src/b.ts#greet")), false);
});

test("the graph is derivable: the incremental graph equals one rebuilt from scratch", (t) => {
	const root = project(t);
	indexProject(root);
	writeFileSync(join(root, "src/b.ts"), readFileSync(join(root, "src/b.ts"), "utf8").replace("hi ", "hola "));
	appendFileSync(join(root, "src/c.ts"), "export function extra(): number {\n  return 2;\n}\n");
	indexProject(root);
	const incremental = snapshot(root);
	for (const suffix of ["", "-wal", "-shm"]) rmSync(join(root, `${GRAPH_FILE}${suffix}`), { force: true });
	indexProject(root);
	assert.deepEqual(snapshot(root), incremental);
});

function repo(t: test.TestContext): string {
	const root = project(t);
	git(root, "init", "-q", "-b", "main");
	git(root, "add", "-A");
	git(root, "commit", "-q", "-m", "inicial");
	return root;
}

test("MODIFIES from git: nothing modified at rest; the symbol whose lines changed; committed again, none; a new file counts whole", (t) => {
	const root = repo(t);
	assert.equal(indexProject(root).modified, 0);
	writeFileSync(join(root, "src/b.ts"), readFileSync(join(root, "src/b.ts"), "utf8").replace("hi ", "hola "));
	assert.equal(indexProject(root).modified, 1);
	assert.deepEqual(withGraph(root, {}, (store) => store.modifiedSymbols().map((n) => n.id)), ["src/b.ts#greet"]);
	git(root, "commit", "-q", "-am", "cambio");
	assert.equal(indexProject(root).modified, 0);
	write(root, "src/nuevo.ts", "export function nuevo(): number {\n  return 1;\n}\n");
	assert.ok(withGraph(root, {}, (store) => store.modifiedSymbols().map((n) => n.id)).includes("src/nuevo.ts#nuevo"));
});

test("QA: a modified symbol that no test reaches is a finding; one that a test reaches is not", (t) => {
	const root = repo(t);
	// `unused` is tested by nobody; `main` is.
	writeFileSync(join(root, "src/c.ts"), readFileSync(join(root, "src/c.ts"), "utf8").replace("return 1", "return 99"));
	assert.deepEqual(changedSymbolsWithoutTests(root).map((f) => f.mensaje), ['symbol "src/c.ts#unused" was modified and no test covers it']);
	git(root, "checkout", "--", "src/c.ts");
	writeFileSync(join(root, "src/c.ts"), readFileSync(join(root, "src/c.ts"), "utf8").replace("new Child()", "new Child( )"));
	assert.deepEqual(changedSymbolsWithoutTests(root), []);
});
