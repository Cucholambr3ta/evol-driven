import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { addImprovement, closeImprovement, readInbox } from "../lib/evol/improve.ts";
import { setTranslator } from "../lib/evol/i18n.ts";
import { COMPONENTS, toolStatuses } from "../lib/evol/setup-catalog.ts";
import { analizarSprints, comprobarSprints } from "../lib/evol/sprints.ts";
import { translatorFromEnv } from "../lib/i18n/index.ts";

setTranslator(translatorFromEnv({ env: {}, configured: "en" }));
const tmp = (): string => mkdtempSync(join(tmpdir(), "evol-misc-"));

test("the improvement inbox is append-only and numbers its entries", () => {
	const file = join(tmp(), "m", "buzon.jsonl");
	const a = addImprovement({ texto: "first idea", proyecto: null, version: "0.1.0" }, file);
	const b = addImprovement({ texto: "second idea", proyecto: "p", version: "0.1.0" }, file);
	assert.deepEqual([a.id, b.id], ["m-001", "m-002"]);
	assert.throws(() => addImprovement({ texto: "  ", proyecto: null, version: "0.1.0" }, file));
	assert.equal(closeImprovement("m-001", "hecha", "done", file).estado, "hecha");
	assert.deepEqual(readInbox(file).map((e) => e.estado), ["hecha", "pendiente"]);
	assert.throws(() => closeImprovement("m-099", "hecha", undefined, file));
});

test("sprints: an empty project has none, a broken index is reported", () => {
	const root = tmp();
	mkdirSync(join(root, "docs", "sprints"), { recursive: true });
	writeFileSync(join(root, "docs", "sprints", "INDEX.json"), "{not json");
	assert.ok(comprobarSprints(root).length > 0);
	assert.ok(analizarSprints(root));
});

test("the setup catalog is data: no MemPalace, every tool has an id and detection does not run anything", () => {
	assert.ok(COMPONENTS.length > 0);
	assert.ok(!COMPONENTS.some((c) => /mempalace/i.test(c.id)));
	for (const c of COMPONENTS) assert.ok(c.id && c.bin, c.id);
	const statuses = toolStatuses(COMPONENTS, tmp(), { PATH: "" });
	assert.equal(statuses.length, COMPONENTS.length);
});
