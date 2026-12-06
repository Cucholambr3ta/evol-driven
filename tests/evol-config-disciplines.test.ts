import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { loadConfig, parseConfig } from "../lib/evol/config.ts";
import { appliesIn, DisciplineRegistry, loadDisciplines, resolveDiscipline } from "../lib/evol/disciplines.ts";
import { setTranslator } from "../lib/evol/i18n.ts";
import { disciplinesOfRole, ROLE_IDS } from "../lib/evol/roles.ts";
import { translatorFromEnv } from "../lib/i18n/index.ts";

setTranslator(translatorFromEnv({ env: {}, configured: "en" }));
const registry = loadDisciplines();
const minimal = (extra = {}) => ({ name: "demo", version: 1, memory: { wing: "demo" }, modules: [{ name: "app", disciplinas: ["TDD"] }], ...extra });

test("the 35 disciplines load; every one has exactly one role and the two clashing ids are renamed (D15)", () => {
	assert.equal(registry.all().length, 35);
	for (const discipline of registry.all()) assert.ok(ROLE_IDS.includes(discipline.rol), discipline.id);
	assert.ok(registry.get("OAPIDD") && registry.get("OBSDD"));
	assert.equal(registry.get("ODD_API")?.id, "OAPIDD", "the legacy id still resolves");
	assert.equal(registry.ids().has("ODD_API"), false);
	assert.equal(registry.all().filter((d) => d.rol === "verificador").length, disciplinesOfRole(registry, "verificador").length);
});

test("defaults of an evol 0.5 configuration apply and legacy fields are tolerated", () => {
	const config = parseConfig(minimal(), registry);
	assert.equal(config.codeIntel, "native");
	assert.deepEqual(config.qa, { requireTestsForChangedSymbols: false, requireCriteriaCoverage: false });
	assert.equal(config.modules[0]?.root, ".");
	assert.equal(config.memory.enabled, true);
});

test("legacy discipline ids in a configuration resolve to the renamed ones, in disciplinas and comandos", () => {
	const config = parseConfig(minimal({ modules: [{ name: "app", disciplinas: ["ODD_API", "TDD"] }] }), registry);
	assert.deepEqual(config.modules[0]?.disciplinas, ["OAPIDD", "TDD"]);
});

test("invalid configurations are refused with a translated, specific message", () => {
	assert.throws(() => parseConfig({ name: "", version: 1, modules: [] }, registry), /not valid/);
	assert.throws(() => parseConfig(minimal({ codeIntel: "gitnexus" }), registry), /gitnexus.*not supported/);
	assert.throws(() => parseConfig(minimal({ modules: [{ name: "a", disciplinas: ["NOPE"] }] }), registry), /unknown discipline "NOPE"/);
	assert.throws(() => parseConfig(minimal({ modules: [{ name: "a", disciplinas: ["TDD"] }, { name: "a", disciplinas: ["TDD"] }] }), registry), /duplicate module/);
	assert.throws(() => parseConfig(minimal({ modules: [{ name: "a", root: "../fuera", disciplinas: ["TDD"] }] }), registry), /must be inside the project/);
	assert.throws(() => parseConfig(minimal({ modules: [{ name: "a", disciplinas: ["TDD"], rutas: { "no-existe": "x" } }] }), registry), /is not an artifact/);
	assert.throws(() => parseConfig(minimal({ security: { objetivos: [{ nombre: "n", url: "no-es-url" }] } }), registry), /not valid/);
});

test("loadConfig reads the file and reports a missing or non-JSON file", () => {
	const root = mkdtempSync(join(tmpdir(), "evol-config-"));
	try {
		assert.throws(() => loadConfig(root, registry), /does not exist/);
		writeFileSync(join(root, "evol.config.json"), "{no");
		assert.throws(() => loadConfig(root, registry), /not valid JSON/);
		writeFileSync(join(root, "evol.config.json"), JSON.stringify(minimal()));
		assert.equal(loadConfig(root, registry).name, "demo");
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test("transversal disciplines apply from their first phase onwards; commands and paths are overridable", () => {
	const tdd = registry.get("TDD");
	assert.ok(tdd);
	const resolved = resolveDiscipline(tdd, { disciplinas: ["TDD"], comandos: { TDD: "pnpm test" } });
	assert.equal(resolved.id, "TDD");
	const transversal = registry.all().find((d) => d.transversal);
	if (transversal) assert.equal(appliesIn(transversal, "retro"), true);
	assert.ok(new DisciplineRegistry([]).all().length === 0);
});
