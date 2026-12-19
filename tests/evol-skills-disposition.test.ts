import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const root = join(import.meta.dirname, "..");
const table = JSON.parse(readFileSync(join(root, "docs/fusion/inventarios/skills-disposicion.json"), "utf8")) as { total: number; skills: Record<string, unknown>[] };
const origin = JSON.parse(readFileSync(join(root, "docs/fusion/inventarios/skills-origen.json"), "utf8")) as { carpeta: string; sha256: string }[];
const shell = JSON.parse(readFileSync(join(root, "docs/fusion/inventarios/skills-destino.json"), "utf8")) as { carpeta: string; sha256: string }[];
const DISPOSITIONS = ["mantener", "fusionar", "renombrar", "producto", "decidir", "retirar"];

test("every inventoried skill has exactly one traceable disposition", () => {
	assert.equal(table.total, table.skills.length);
	assert.equal(table.skills.length, origin.length + shell.length);
	const keys = table.skills.map((s) => `${s.origen}/${s.carpeta}`);
	assert.equal(new Set(keys).size, keys.length, "no duplicates");
	for (const s of origin) assert.ok(keys.includes(`evol-driven-system/${s.carpeta}`), s.carpeta);
	for (const s of shell) assert.ok(keys.includes(`gentle-shell/${s.carpeta}`), s.carpeta);
	for (const row of table.skills) {
		assert.ok(DISPOSITIONS.includes(row.disposicion as string), `${row.carpeta}: disposition`);
		assert.ok(typeof row.motivo === "string" && (row.motivo as string).length > 10, `${row.carpeta}: reason`);
		assert.ok(typeof row.licencia_destino === "string", `${row.carpeta}: license`);
		if (row.disposicion === "fusionar") assert.ok(row.con, `${row.carpeta}: merge target`);
		if (row.disposicion === "renombrar") assert.ok(row.id_nuevo, `${row.carpeta}: new id`);
	}
});

test("the shell's skill folders in the repository match the inventory", () => {
	const onDisk = readdirSync(join(root, "skills"), { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort();
	assert.deepEqual(onDisk, shell.map((s) => s.carpeta).sort());
});
