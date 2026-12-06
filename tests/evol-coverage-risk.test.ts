import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import Value from "typebox/value";
import { coverageFindings, coverageReport, parseCriteria, parseScenarios, parseTestTitles, renderCoverage } from "../lib/evol/coverage.ts";
import { buildExport, ExportSchema } from "../lib/evol/export.ts";
import { setTranslator } from "../lib/evol/i18n.ts";
import { loadContext, verifyPhase } from "../lib/evol/pipeline.ts";
import type { PipelineContext } from "../lib/evol/pipeline.ts";
import { codeIntelExportProviders, codeIntelPipelineProviders } from "../lib/evol/providers.ts";
import { renderRisk, riskReport } from "../lib/evol/risk.ts";
import { initState } from "../lib/evol/state.ts";
import { translatorFromEnv } from "../lib/i18n/index.ts";
import { project as sampleProject, write } from "./support/evol-codeintel.ts";

setTranslator(translatorFromEnv({ env: {}, configured: "en" }));

const SPEC = `# Spec

## Criterios de aceptación

- CA-1: el usuario inicia sesión
- **CA-2** El usuario cierra sesión
| CA-3 | Se registra el acceso |
`;

const FEATURE = `@CA-1
Feature: Sesión

  @CA-1 @CA-2
  Scenario: entra y sale
    Given algo

  Scenario: sin etiqueta
    Given otra cosa
`;

function withCriteria(t: test.TestContext, qa?: object, providers = true): PipelineContext {
	const root = mkdtempSync(join(tmpdir(), "evol-cov-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	writeFileSync(join(root, "evol.config.json"), JSON.stringify({ name: "demo", version: 1, ...(qa ? { qa } : {}), modules: [{ name: "app", disciplinas: ["SDD", "BDD"] }] }));
	initState(root);
	write(root, "docs/specs/SPEC.md", SPEC);
	write(root, "tests/features/sesion.feature", FEATURE);
	write(root, "tests/unit/sesion.test.ts", `import { it } from "vitest";\nit("CA-2: cierra la sesión", () => {});\n`);
	return loadContext(root, { controllerDir: join(root, "..", `ctl-${Math.random().toString(16).slice(2)}`), ...(providers ? { providers: codeIntelPipelineProviders } : {}) });
}

test("criteria are read from lists, bold and tables", () => {
	assert.deepEqual(parseCriteria(SPEC), [
		{ id: "CA-1", texto: "el usuario inicia sesión" },
		{ id: "CA-2", texto: "El usuario cierra sesión" },
		{ id: "CA-3", texto: "Se registra el acceso" },
	]);
});

test("Feature tags are inherited and a scenario's tags do not leak into the next one", () => {
	assert.deepEqual(parseScenarios(FEATURE), [
		{ nombre: "entra y sale", criterios: ["CA-1", "CA-2"] },
		{ nombre: "sin etiqueta", criterios: ["CA-1"] },
	]);
});

test("test titles that name a criterion: vitest/jest, pytest and bats; a bats test without one adds nothing", () => {
	assert.deepEqual(parseTestTitles(`describe("CA-1 y CA-3", () => { it("otra", () => {}); test.concurrent("CA-2", () => {}); });`), [
		{ nombre: "CA-1 y CA-3", criterios: ["CA-1", "CA-3"] },
		{ nombre: "CA-2", criterios: ["CA-2"] },
	]);
	assert.deepEqual(parseTestTitles("def test_ca_200_rechaza_un_pedido_vacio():\n    assert True\n"), [{ nombre: "def test_ca_200_rechaza_un_pedido_vacio", criterios: ["CA-200"] }]);
	assert.deepEqual(parseTestTitles('@test "CA-201: rechaza un pedido vacío" {\n  true\n}\n'), [{ nombre: "CA-201: rechaza un pedido vacío", criterios: ["CA-201"] }]);
	assert.deepEqual(parseTestTitles('@test "algo sin número" {\n  true\n}\n'), []);
});

test("coverage finds a criterion without a scenario and another without a test; orphans are reported", (t) => {
	const ctx = withCriteria(t);
	const report = coverageReport(ctx);
	assert.deepEqual(report.criterios.map((c) => c.id), ["CA-1", "CA-2", "CA-3"]);
	assert.deepEqual(report.sinEscenario, ["app/CA-3"]);
	assert.deepEqual(report.sinPrueba, ["app/CA-1", "app/CA-3"]);
	assert.deepEqual(report.criterios[1]?.pruebas, [{ archivo: "tests/unit/sesion.test.ts", nombre: "CA-2: cierra la sesión" }]);
	write(ctx.root, "tests/unit/otra.test.ts", `it("CA-9", () => {});\n`);
	assert.deepEqual(coverageReport(ctx).huerfanos, ["CA-9"]);
	assert.ok(renderCoverage(report).some((line) => line.includes("Without test")));
});

test("QA demands full coverage only when qa.requireCriteriaCoverage is on, and says what is missing", async (t) => {
	const lax = withCriteria(t);
	assert.equal((await verifyPhase(lax, "qa")).some((f) => f.disciplina === "COVERAGE"), false);
	const strict = withCriteria(t, { requireCriteriaCoverage: true });
	const messages = (await verifyPhase(strict, "qa")).filter((f) => f.disciplina === "COVERAGE").map((f) => f.mensaje);
	assert.deepEqual(messages, ["criterion app/CA-3 has no scenario (@CA-n)", "criterion app/CA-1 has no test that names it", "criterion app/CA-3 has no test that names it"]);
	assert.equal(coverageFindings(strict).length, 3);
});

test("without the provider, a strict QA blocks instead of passing (E4a contract)", async (t) => {
	const ctx = withCriteria(t, { requireCriteriaCoverage: true }, false);
	const findings = await verifyPhase(ctx, "qa");
	assert.ok(findings.some((f) => f.disciplina === "QA" && /criteria-coverage/.test(f.mensaje)));
});

test("a project with no CA-n criteria cannot satisfy a coverage requirement", (t) => {
	const ctx = withCriteria(t, { requireCriteriaCoverage: true });
	writeFileSync(join(ctx.root, "docs/specs/SPEC.md"), "# Spec\n\nnothing\n");
	assert.deepEqual(coverageFindings(ctx).map((f) => f.mensaje), ["there are no CA-n criteria in the SPECs: coverage cannot be required"]);
});

test("risk ranks by reach × missing tests, and tests are neither dependents nor code", (t) => {
	const entries = riskReport(sampleProject(t));
	assert.deepEqual(entries.map((e) => [e.archivo, e.alcance, e.riesgo]), [["src/b.ts", 2, 2], ["src/a.ts", 1, 1], ["src/c.ts", 0, 0]]);
	assert.equal(entries.some((e) => e.archivo.startsWith("tests/")), false);
	assert.equal(renderRisk(entries)[0]?.startsWith("file"), true);
	assert.deepEqual(renderRisk([]), ["No code files are indexed."]);
});

test("the export carries the real risk and coverage reports and still validates against its schema", (t) => {
	const ctx = withCriteria(t);
	write(ctx.root, "src/x.ts", "export function x(): number {\n  return 1;\n}\n");
	const data = buildExport(ctx, codeIntelExportProviders);
	assert.ok(Value.Check(ExportSchema, data));
	assert.equal(data.riesgo.disponible, true);
	assert.ok(data.riesgo.archivos.some((a) => a.archivo === "src/x.ts"));
	assert.deepEqual(data.cobertura.sinEscenario, ["app/CA-3"]);
});

test("the export says the risk report is unavailable, instead of failing, when the graph cannot exist", (t) => {
	const ctx = withCriteria(t);
	mkdirSync(join(ctx.root, ".evol", "codegraph.sqlite"), { recursive: true });
	const data = buildExport(ctx, codeIntelExportProviders);
	assert.equal(data.riesgo.disponible, false);
	assert.match(data.riesgo.motivo ?? "", /code graph/);
});
