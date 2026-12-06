import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
	baseKey, checkParity, createTranslator, loadCatalogs, loadProjectOverrides, parseLocale, placeholders,
	resolveLocale, selectVariant, selectVariants, translatorFromEnv,
} from "../lib/i18n/index.ts";

const root = join(import.meta.dirname, "..");
const catalogs = loadCatalogs();

test("parseLocale accepts POSIX and BCP 47 tags for es and en only", () => {
	for (const [tag, expected] of [["es", "es"], ["es_CL.UTF-8", "es"], ["en-US", "en"], ["EN", "en"], ["en_GB@euro", "en"],
		["fr_FR", undefined], ["C", undefined], ["POSIX", undefined], ["", undefined], [undefined, undefined]] as const) {
		assert.equal(parseLocale(tag), expected, String(tag));
	}
});

test("locale precedence: configured, LC_ALL, LC_MESSAGES, LANG, then Spanish", () => {
	assert.equal(resolveLocale({ LC_ALL: "en_US.UTF-8", LC_MESSAGES: "es", LANG: "es" }), "en");
	assert.equal(resolveLocale({ LC_MESSAGES: "en", LANG: "es" }), "en");
	assert.equal(resolveLocale({ LANG: "en_US.UTF-8" }), "en");
	assert.equal(resolveLocale({}), "es");
	assert.equal(resolveLocale({ LANG: "en", LC_ALL: "es" }, "en"), "en", "configuration forces the locale");
	assert.equal(resolveLocale({ LANG: "en" }, "fr"), "en", "an unsupported configured value is ignored");
});

test("an unsupported first variable decides: Spanish, not a lower-priority variable", () => {
	assert.equal(resolveLocale({ LC_ALL: "C", LANG: "en_US.UTF-8" }), "es");
	assert.equal(resolveLocale({ LC_ALL: "", LANG: "en" }), "en", "an empty variable is unset");
});

test("packaged catalogs have key and placeholder parity", () => {
	assert.deepEqual(checkParity(catalogs.es, catalogs.en), []);
});

test("checkParity reports missing keys and placeholder drift", () => {
	const issues = checkParity({ a: "x {n}", b: "y", c: "{p}" }, { a: "x", c: "{p}", d: "z" });
	assert.deepEqual(issues.map((i) => `${i.kind}:${i.key}`).sort(), ["missing-in-en:b", "missing-in-es:d", "params-differ:a"]);
});

test("t interpolates params and leaves unknown placeholders visible", () => {
	const t = createTranslator({ locale: "en", catalogs: { es: { m: "hola {name}" }, en: { m: "hello {name} {other}" } } });
	assert.equal(t.t("m", { name: "Ana" }), "hello Ana {other}");
});

test("t falls back from en to es, and to the key itself when absent everywhere", () => {
	const t = createTranslator({ locale: "en", catalogs: { es: { only_es: "solo es" }, en: {} } });
	assert.equal(t.t("only_es"), "solo es");
	assert.equal(t.t("nope"), "nope");
	assert.equal(t.has("only_es"), true);
	assert.equal(t.has("nope"), false);
});

test("pluralization selects one/other with the count param in both languages", () => {
	for (const [locale, one, many] of [["es", "Queda 1 fase por aprobar.", "Quedan 3 fases por aprobar."], ["en", "1 phase left to approve.", "3 phases left to approve."]] as const) {
		const tr = createTranslator({ locale, catalogs });
		assert.equal(tr.t("pipeline.phase.pending", { count: 1 }), one);
		assert.equal(tr.t("pipeline.phase.pending", { count: 3 }), many);
		assert.equal(tr.t("pipeline.phase.pending", { count: 0 }), many.replace("3", "0"), "zero uses the plural form");
	}
	assert.equal(baseKey("a.b.one"), "a.b");
	assert.equal(baseKey("a.b"), "a.b");
});

test("every plural base key has an `other` form in both catalogs", () => {
	for (const catalog of [catalogs.es, catalogs.en]) {
		for (const key of Object.keys(catalog)) {
			const base = baseKey(key);
			if (base !== key) assert.ok(`${base}.other` in catalog, `${base}.other`);
		}
	}
});

test("project overrides win over the packaged catalog, per locale", () => {
	const dir = mkdtempSync(join(tmpdir(), "i18n-"));
	try {
		mkdirSync(join(dir, ".evol", "i18n"), { recursive: true });
		writeFileSync(join(dir, ".evol", "i18n", "es.json"), JSON.stringify({ "memory.unavailable": "Sin memoria: {reason}" }));
		assert.deepEqual(Object.keys(loadProjectOverrides(dir)), ["es"]);
		const es = translatorFromEnv({ env: { LANG: "es_CL.UTF-8" }, projectRoot: dir });
		assert.equal(es.t("memory.unavailable", { reason: "x" }), "Sin memoria: x");
		const en = translatorFromEnv({ env: { LANG: "en_US.UTF-8" }, projectRoot: dir });
		assert.equal(en.t("memory.unavailable", { reason: "x" }), "Memory (Engram) is not available: x");
		writeFileSync(join(dir, ".evol", "i18n", "en.json"), JSON.stringify({ bad: 3 }));
		assert.throws(() => loadProjectOverrides(dir), /must be a string/);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("persistent identifiers do not depend on the language: keys are stable, text is not", () => {
	const es = createTranslator({ locale: "es", catalogs });
	const en = createTranslator({ locale: "en", catalogs });
	const key = "gate.approval.requires_tty";
	assert.notEqual(es.t(key), en.t(key));
	for (const id of Object.keys(catalogs.es)) assert.match(id, /^[a-z0-9_]+(\.[a-z0-9_]+)+$/, `${id} is a language-neutral dotted id`);
});

test("exactly one language variant is chosen per resource", () => {
	const resources = {
		"evol-tdd": { es: "skills-es/evol-tdd", en: "skills-en/evol-tdd" },
		"solo-es": { es: "skills-es/solo-es" },
		vacio: {},
	};
	assert.deepEqual(selectVariants(resources, "en"), { "evol-tdd": "skills-en/evol-tdd", "solo-es": "skills-es/solo-es" });
	assert.deepEqual(selectVariants(resources, "es"), { "evol-tdd": "skills-es/evol-tdd", "solo-es": "skills-es/solo-es" });
	assert.equal(selectVariant({ es: "a", en: "b" }, "en"), "b");
	assert.equal(placeholders("{b} {a} {b}").join(), "a,b");
});

test("new evol code under lib/evol has no fixed visible text in console output", () => {
	const base = join(root, "lib", "evol");
	let files: string[] = [];
	try {
		const walk = (dir: string): string[] => readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? walk(join(dir, n)) : n.endsWith(".ts") ? [join(dir, n)] : []));
		files = walk(base);
	} catch { /* lib/evol does not exist yet: nothing to scan */ }
	const fixed = /console\.(?:log|error|warn|info)\(\s*["'`][^"'`]*[A-Za-zÁÉÍÓÚáéíóúñ]{3}/;
	for (const file of files) assert.doesNotMatch(readFileSync(file, "utf8"), fixed, `${file} prints fixed text; use t()`);
});
