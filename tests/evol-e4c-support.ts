// Support for the tests ported from evol 0.5.0 in E4c. The ported tests were written with Vitest's `expect`; this keeps
// their assertions readable on top of `node:test` and `node:assert` (no Vitest, no extra dependency). Semantics follow
// Vitest's: `toEqual` ignores properties that are `undefined`, `toMatchObject` checks a subset, `not` negates.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { loadDisciplines } from "../lib/evol/disciplines.ts";
import { loadContext } from "../lib/evol/pipeline.ts";
import type { PipelineContext } from "../lib/evol/pipeline.ts";
import { initState } from "../lib/evol/state.ts";
import { setTranslator } from "../lib/evol/i18n.ts";
import { translatorFromEnv } from "../lib/i18n/index.ts";
import { after, afterEach, before, beforeEach, describe as nodeDescribe, it as nodeIt } from "node:test";

// The messages the ported tests look for are the Spanish ones; tests of the English text set their own translator.
setTranslator(translatorFromEnv({ env: {}, configured: "es" }));

class Asymmetric {
	test: (actual: unknown) => boolean;
	label: string;
	constructor(label: string, test: (actual: unknown) => boolean) {
		this.label = label;
		this.test = test;
	}
}

function equals(actual: unknown, expected: unknown, subset: boolean): boolean {
	if (expected instanceof Asymmetric) return expected.test(actual);
	if (expected === null || typeof expected !== "object" || actual === null || typeof actual !== "object") return Object.is(actual, expected);
	if (Array.isArray(expected)) {
		return Array.isArray(actual) && actual.length === expected.length && expected.every((item, i) => equals(actual[i], item, subset));
	}
	if (expected instanceof Map || expected instanceof Set) {
		return actual instanceof (expected.constructor as typeof Map) && equals([...(actual as Map<unknown, unknown>)], [...expected], subset);
	}
	const a = actual as Record<string, unknown>;
	const e = expected as Record<string, unknown>;
	const keys = Object.keys(e).filter((k) => !(e[k] === undefined && !subset));
	if (!subset) {
		const own = Object.keys(a).filter((k) => a[k] !== undefined);
		if (own.length !== keys.length) return false;
	}
	return keys.every((k) => equals(a[k], e[k], subset));
}

const show = (value: unknown): string => {
	try {
		return typeof value === "string" ? JSON.stringify(value) : (JSON.stringify(value, (_k, v) => (v instanceof Map ? [...v] : v instanceof Set ? [...v] : v)) ?? String(value));
	} catch {
		return String(value);
	}
};

class Matchers {
	actual: unknown;
	label: string | undefined;
	negated: boolean;
	constructor(actual: unknown, label: string | undefined, negated: boolean) {
		this.actual = actual;
		this.label = label;
		this.negated = negated;
	}
	get not(): Matchers {
		return new Matchers(this.actual, this.label, !this.negated);
	}
	private check(pass: boolean, what: string): void {
		const message = `${this.label ? `${this.label}: ` : ""}expected ${show(this.actual)}${this.negated ? " not" : ""} ${what}`;
		assert.ok(this.negated ? !pass : pass, message);
	}
	toBe(expected: unknown): void {
		this.check(Object.is(this.actual, expected), `to be ${show(expected)}`);
	}
	toEqual(expected: unknown): void {
		this.check(equals(this.actual, expected, false), `to equal ${show(expected)}`);
	}
	toStrictEqual(expected: unknown): void {
		this.toEqual(expected);
	}
	toMatchObject(expected: unknown): void {
		this.check(equals(this.actual, expected, true), `to match ${show(expected)}`);
	}
	toContain(item: unknown): void {
		const actual = this.actual;
		const pass = typeof actual === "string" ? actual.includes(item as string) : Array.isArray(actual) ? actual.includes(item) : actual instanceof Set ? actual.has(item) : false;
		this.check(pass, `to contain ${show(item)}`);
	}
	toContainEqual(item: unknown): void {
		this.check(Array.isArray(this.actual) && this.actual.some((x) => equals(x, item, false)), `to contain an item equal to ${show(item)}`);
	}
	toMatch(pattern: RegExp | string): void {
		const text = String(this.actual);
		this.check(typeof pattern === "string" ? text.includes(pattern) : pattern.test(text), `to match ${String(pattern)}`);
	}
	toHaveLength(length: number): void {
		const actual = this.actual as { length?: number; size?: number };
		this.check((actual?.length ?? actual?.size) === length, `to have length ${length}`);
	}
	toBeUndefined(): void {
		this.check(this.actual === undefined, "to be undefined");
	}
	toBeDefined(): void {
		this.check(this.actual !== undefined, "to be defined");
	}
	toBeNull(): void {
		this.check(this.actual === null, "to be null");
	}
	toBeTruthy(): void {
		this.check(Boolean(this.actual), "to be truthy");
	}
	toBeFalsy(): void {
		this.check(!this.actual, "to be falsy");
	}
	toBeGreaterThan(n: number): void {
		this.check((this.actual as number) > n, `to be greater than ${n}`);
	}
	toBeGreaterThanOrEqual(n: number): void {
		this.check((this.actual as number) >= n, `to be at least ${n}`);
	}
	toBeLessThan(n: number): void {
		this.check((this.actual as number) < n, `to be less than ${n}`);
	}
	toBeLessThanOrEqual(n: number): void {
		this.check((this.actual as number) <= n, `to be at most ${n}`);
	}
	toThrow(expected?: RegExp | string): void {
		let thrown: unknown;
		let didThrow = false;
		try {
			(this.actual as () => unknown)();
		} catch (error) {
			didThrow = true;
			thrown = error;
		}
		const message = thrown instanceof Error ? thrown.message : String(thrown);
		const matches = expected === undefined ? true : typeof expected === "string" ? message.includes(expected) : expected.test(message);
		this.check(didThrow && matches, `to throw${expected === undefined ? "" : ` ${String(expected)}`}`);
	}
}

export interface Expect {
	(actual: unknown, label?: string): Matchers;
	stringMatching(pattern: RegExp | string): unknown;
	stringContaining(text: string): unknown;
	objectContaining(subset: Record<string, unknown>): unknown;
	arrayContaining(items: unknown[]): unknown;
	any(type: unknown): unknown;
}

export const expect: Expect = Object.assign((actual: unknown, label?: string) => new Matchers(actual, label, false), {
	stringMatching: (pattern: RegExp | string) => new Asymmetric("stringMatching", (a) => typeof a === "string" && (typeof pattern === "string" ? a.includes(pattern) : pattern.test(a))),
	stringContaining: (text: string) => new Asymmetric("stringContaining", (a) => typeof a === "string" && a.includes(text)),
	objectContaining: (subset: Record<string, unknown>) => new Asymmetric("objectContaining", (a) => equals(a, subset, true)),
	arrayContaining: (items: unknown[]) => new Asymmetric("arrayContaining", (a) => Array.isArray(a) && items.every((i) => a.some((x) => equals(x, i, false)))),
	any: (type: unknown) => new Asymmetric("any", (a) => (type === String ? typeof a === "string" : type === Number ? typeof a === "number" : type === Boolean ? typeof a === "boolean" : a instanceof (type as typeof Object))),
}) as Expect;

type TestFn = (t: unknown) => unknown;
type Each = {
	<T extends unknown[]>(rows: readonly T[]): (name: string, fn: (...args: T) => unknown) => void;
	<T>(rows: readonly T[]): (name: string, fn: (arg: T) => unknown) => void;
};

const format = (name: string, row: unknown[]): string => name.replace(/%[sdij]/g, () => String(row.shift()));

/** `it` of Vitest on top of node:test, with `each` and `skipIf`. */
export const it = Object.assign((name: string, fn: TestFn, timeout?: number) => nodeIt(name, timeout ? { timeout } : {}, fn as never), {
	each: (((rows: readonly unknown[]) => (name: string, fn: (...args: unknown[]) => unknown) => {
		for (const row of rows) {
			const args: unknown[] = Array.isArray(row) ? row : [row];
			nodeIt(format(name, [...args]), () => fn(...args) as never);
		}
	}) as unknown) as Each,
	skipIf: (condition: boolean) => (name: string, fn: TestFn, timeout?: number) => nodeIt(name, { skip: condition, ...(timeout ? { timeout } : {}) }, fn as never),
});

export const describe = Object.assign((name: string, fn: () => void) => nodeDescribe(name, fn), {
	skipIf: (condition: boolean) => (name: string, fn: () => void) => nodeDescribe(name, { skip: condition }, fn),
});

export const beforeAll = before;
export const afterAll = after;
export { afterEach, beforeEach };

const created: string[] = [];
after(() => {
	for (const dir of created.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A temporary folder that disappears when the test file ends. */
export function tempDir(prefix = "evol-test-"): string {
	// the real path: on macOS tmpdir() goes through the /var -> /private/var link
	const dir = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
	created.push(dir);
	return dir;
}

/** Writes `content` to `rel` under `root`, creating the folders. */
export function write(root: string, rel: string, content: string): void {
	const file = join(root, rel);
	mkdirSync(dirname(file), { recursive: true });
	writeFileSync(file, content);
}

const ADR_COMPLETO =
  "# ADR\n\n## Contexto\n\nx\n\n## Opciones\n\nA y B\n\n## Decisión\n\nA\n\n## Consecuencias\n\nx\n\n## Referencias\n\nsrc/x.ts\n";
const SUBDOMINIO = `# Subdominio\n\nOrigen: docs/specs/SPEC.md\n\n${Array.from({ length: 16 }, (_, i) => `Línea ${i + 1} del subdominio.`).join("\n")}\n`;
const REQ_NFR =
  "# NFR\n\n| ID | Requisito | Métrica | Umbral | Validación |\n| --- | --- | --- | --- | --- |\n| NFR-01 | Arranque | s | < 5 | `time evol doctor` |\n";
const REQ_RESTRICCIONES =
  "# Restricciones\n\n## Limitaciones conocidas\n\n### L01 Una\n\nRazón: x\nImpacto: y\nRoadmap: z\n";

const EXTRAS: Record<string, Record<string, string>> = {
  GRANULAR: {
    "docs/specs/SPEC.md": "# Spec\n",
    "docs/proyecto/INDEX.md": "# Índice\n\n- [x](x/x.md)\n",
  },
  INVESTIGACION: {
    "investigacion/x/x-evidence-index.md":
      "# Evidencia\n\n| ID | Fuente | Consultada | Clasificación | Afirma |\n| --- | --- | --- | --- | --- |\n| E-1 | https://ejemplo.org | 2026-10-20 | hecho | algo |\n",
  },
  SPRINTDD: {
    "docs/historias/HU-1/propuesta.md": "# P\n",
    "docs/historias/HU-1/requisitos-escenarios.md": "# R\n",
    "docs/historias/HU-1/escenario-tecnico.md": "# E\n",
    "docs/historias/HU-1/checklist-tareas.md": "# C\n\n- [ ] tarea\n",
  },
};

/** Builds files that satisfy a discipline definition, so each of the 35 can be exercised. */
export function writeValidArtifacts(root: string, id: string): void {
  const d = loadDisciplines().get(id);
  if (!d) throw new Error(`disciplina desconocida: ${id}`);
  const known: Record<string, string> = {
    "docs/specs/SPEC.md": "# Spec\n\n## Criterios de aceptación\n\n1. algo\n",
    "docs/features/FEATURES.md": "# Features\n\n## Una feature\n",
    "docs/specs/DOMAIN.md": "# Dominio\n\n## Entidades\n\nx\n\n## Reglas\n\ny\n",
    "docs/specs/THREATS.md": "# Amenazas\n\n## Amenazas\n\nx\n\n## Mitigaciones\n\ny\n",
    ".evol/qa/QA_REPORT.md": "# QA\n\n- [x] CRITICAL: resuelto\n",
    "docs/adr/x.md": ADR_COMPLETO,
    "docs/proyecto/x/x.md": SUBDOMINIO,
    "docs/requisitos/NO_FUNCIONALES.md": REQ_NFR,
    "docs/requisitos/RESTRICCIONES.md": REQ_RESTRICCIONES,
    "docs/requisitos/GLOSARIO.md": "# Glosario\n\n### Término\n\nQué significa.\n",
    "docs/sprints/INDEX.json": '{"sprints":[{"id":"01","titulo":"Uno","historias":["HU-1"]}]}',
    "investigacion/x/x.md": "# Auditoría\n\nDice algo [E-1].\n",
  };
  // files a discipline's checker needs next to its artifacts, which no artifact pattern describes
  for (const [rel, content] of Object.entries(EXTRAS[id] ?? {})) write(root, rel, content);
  for (const a of d.artefactos) {
    const rel = a.patron.replaceAll("**", "x").replaceAll("*", "x");
    const content =
      known[rel] ??
      {
        json: "{}",
        avsc: '{"type":"record","name":"E","fields":[]}',
        yaml: "a: 1\n",
        feature: "Feature: f\n  Scenario: s\n    Given algo\n",
        puml: "@startuml\n@enduml\n",
        md: "# Título\n\ncontenido\n",
        sql: "select 1;\n",
        tf: 'resource "x" "y" {}\n',
        ts: "export {};\n",
        texto: "texto\n",
      }[a.formato];
    write(root, rel, content ?? "x");
  }
}


/** A bare evol project (config and state, no template files) and its pipeline context, with a controller folder of its own. */
export function makeContext(disciplinas: string[], overrides: Record<string, unknown> = {}): PipelineContext {
	const root = tempDir("evol-project-");
	writeFileSync(
		join(root, "evol.config.json"),
		JSON.stringify({ name: "demo", version: 1, codeIntel: "native", modules: [{ name: "app", root: ".", disciplinas }], ...overrides }),
	);
	initState(root);
	return loadContext(root, { controllerDir: tempDir("evol-controller-") });
}

/** Windows runs a stand-in tool through its interpreter, chosen by extension; elsewhere the shebang decides. */
export const stubExt = (ext: ".sh" | ".cjs"): string => (process.platform === "win32" ? ext : "");
