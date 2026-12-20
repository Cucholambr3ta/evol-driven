import assert from "node:assert/strict";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { runEvolCommand } from "../lib/evol/cli.ts";
import { setTranslator } from "../lib/evol/i18n.ts";
import { auditCatalog, packagedCatalogDir, syncCatalog } from "../lib/evol/skills/catalog.ts";
import { listSkills } from "../lib/evol/skills/library.ts";
import { resolveApprovedSkills, skillRegistry } from "../lib/evol/skills/registry.ts";
import { readApprovals, readPersonApprovals, readManifest } from "../lib/evol/skills/store.ts";
import { translatorFromEnv } from "../lib/i18n/index.ts";
import { installCleanTools, io, sandbox } from "./fixtures/evol-skills.ts";

setTranslator(translatorFromEnv({ env: {}, configured: "en" }));

test("syncing copies the 64 packaged units and their manifest entries, is idempotent, and approves nothing", (t) => {
	const { paths } = sandbox(t);
	assert.equal(listSkills(packagedCatalogDir()).length, 64);
	const first = syncCatalog({ paths });
	assert.equal(first.filter((r) => r.resultado === "copiada").length, 64);
	assert.equal(listSkills(paths.library).length, 64);
	assert.equal(Object.keys(readManifest(paths.library).skills).length, 64);
	assert.deepEqual(syncCatalog({ paths }).filter((r) => r.resultado !== "sin-cambios"), []);
	assert.equal(readPersonApprovals(paths).size, 0, "no approval was written");
	// D56: the person records nothing; the catalog stands approved only through the lock the package ships
	assert.equal(resolveApprovedSkills(paths, "en").loadable.length, 64);
	assert.ok(skillRegistry(paths).every((r) => r.estado === "aprobada" && r.aprobadaPor === "catálogo de fábrica (D56)"));
});

test("a unit that differs from the packaged one is left alone unless the person asks, and the replaced folder is kept aside", (t) => {
	const { paths } = sandbox(t);
	syncCatalog({ paths });
	appendFileSync(join(paths.library, "tdd", "es", "SKILL.md"), "\nlocal edit\n");
	const left = syncCatalog({ paths });
	assert.equal(left.find((r) => r.id === "tdd")?.resultado, "diferente");
	assert.match(readFileSync(join(paths.library, "tdd", "es", "SKILL.md"), "utf8"), /local edit/, "still the edited copy");
	let now = 1000;
	const replaced = syncCatalog({ paths, replace: true, now: () => now++ });
	assert.equal(replaced.find((r) => r.id === "tdd")?.resultado, "reemplazada");
	assert.ok(existsSync(join(paths.library, ".reemplazadas", "tdd-1000", "es", "SKILL.md")), "the edited folder was kept");
	assert.equal(listSkills(paths.library).length, 64, "the aside folder is not a skill");
});

test("auditing the catalog without the mandatory tools leaves every unit «not audited», with no blocking finding and no approval", (t) => {
	const { paths } = sandbox(t);
	syncCatalog({ paths });
	const saved = { ...process.env };
	process.env["EVOL_DRIVEN_TOOL_GITLEAKS"] = "/nonexistent/gitleaks";
	process.env["EVOL_DRIVEN_TOOL_SEMGREP"] = "/nonexistent/semgrep";
	t.after(() => { for (const k of ["EVOL_DRIVEN_TOOL_GITLEAKS", "EVOL_DRIVEN_TOOL_SEMGREP"]) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } });
	const { filas, ausentes } = auditCatalog({ paths });
	assert.deepEqual(ausentes, []);
	assert.equal(filas.length, 64);
	assert.ok(filas.every((f) => f.veredicto === "no-auditada" && f.bloqueos === 0), "tools missing → not audited; the content itself has no blocking finding");
	assert.equal(readPersonApprovals(paths).size, 0);
});

test("with clean tools the catalog has no blocking finding; the CLI syncs and audits, and a missing unit is reported", async (t) => {
	const box = sandbox(t);
	installCleanTools(t, box.root);
	const sync = io(box.root, box.env, []);
	assert.equal(await runEvolCommand(["skills", "catalog", "sync"], sync.value), 0);
	assert.match(sync.out.join("\n"), /64 copied/);
	const audit = io(box.root, box.env, []);
	const code = await runEvolCommand(["skills", "catalog", "audit", "--json"], audit.value);
	const parsed = JSON.parse(audit.out.join("\n")) as { filas: { veredicto: string; bloqueos: number }[]; ausentes: string[] };
	assert.equal(parsed.filas.length, 64);
	assert.ok(parsed.filas.every((f) => f.bloqueos === 0 && f.veredicto !== "block"));
	assert.equal(code, parsed.filas.some((f) => f.veredicto === "no-auditada") ? 1 : 0);
	const empty = sandbox(t);
	const none = io(empty.root, empty.env, []);
	assert.equal(await runEvolCommand(["skills", "catalog", "audit"], none.value), 1);
	assert.match(none.out.join("\n"), /Not in the library/);
	assert.equal(await runEvolCommand(["skills", "catalog", "nope"], io(empty.root, empty.env, []).value), 1);
});
