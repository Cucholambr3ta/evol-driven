import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import gentleAgents from "../extensions/gentle-agents.ts";
import { __testing } from "../extensions/gentle-ai.ts";
import { BACKGROUND_SUBAGENTS_FILE, BACKGROUND_SUBAGENTS_SCHEMA } from "../lib/background-subagents-policy.ts";

// D50 (es): core <= 11,050 B. The English caps are pinned by prompt-budget-per-language.test.ts and do not move.
const assets = join(import.meta.dirname, "..", "assets");
const render = (locale: "en" | "es", opts: { rdd?: string; mode?: "organic" | "full-delegation"; evol?: boolean; dir?: string } = {}) => {
	const dir = opts.dir ?? assets;
	return __testing
		.renderOrchestratorPrompt(dir, undefined, opts.rdd, opts.mode ?? "organic", opts.evol ?? false, locale)
		.replaceAll(dir, "/fixture/assets");
};
const bytes = (s: string) => Buffer.byteLength(s, "utf8");
const en = readFileSync(join(assets, "orchestrator.md"), "utf8");
const es = readFileSync(join(assets, "orchestrator.es.md"), "utf8");
const RDD_OFF = "Receipt-driven development: off (decided by user)";

const tmp = mkdtempSync(join(tmpdir(), "core-es-"));
after(() => rmSync(tmp, { recursive: true, force: true }));

test("es core: is the Spanish core, fully rendered, and fits its D50 cap", () => {
	const core = render("es");
	assert.match(core, /Eres un COORDINADOR/);
	assert.ok(!core.includes("{{"), "no placeholder is left");
	assert.ok(core.includes("Receipt-driven development"), "the generated status lines are carried");
	assert.ok(bytes(core) <= 11050, `es core ${bytes(core)} B`);
	assert.ok(bytes(core) > bytes(render("en")), "Spanish costs more bytes than English (D50)");
});

test("en stays the default and is untouched by the Spanish core", () => {
	const dflt = __testing.renderOrchestratorPrompt(assets).replaceAll(assets, "/fixture/assets");
	assert.equal(render("en"), dflt);
	assert.ok(!dflt.includes("COORDINADOR"));
});

test("es core: same structure as the English core (sections, items and every identifier)", () => {
	const tokens = (s: string) => [...s.matchAll(/`[^`]*`/g)].map((m) => m[0]).sort();
	const paras = (s: string) => s.split("\n\n");
	assert.equal(paras(es).length, paras(en).length, "same number of paragraphs");
	paras(en).forEach((p, i) => assert.deepEqual(tokens(paras(es)[i] ?? ""), tokens(p), `paragraph ${i} keeps the same identifiers`));
	const count = (s: string, re: RegExp) => (s.match(re) ?? []).length;
	assert.equal(count(es, /^## /gm), count(en, /^## /gm));
	assert.equal(count(es, /^\d+\. \*\*/gm), count(en, /^\d+\. \*\*/gm));
	assert.equal(count(es, /^- /gm), count(en, /^- /gm));
	assert.equal(count(es, /\{\{GENTLE_PI_[A-Z_]+\}\}/g), count(en, /\{\{GENTLE_PI_[A-Z_]+\}\}/g));
	assert.ok(es.includes("`Risk: item N (reason)`"), "the machine-read risk line format is not translated");
});

test("es core: the RDD-only sentences are present once each and disappear when RDD is off", () => {
	const on = render("es");
	const off = render("es", { rdd: RDD_OFF });
	assert.ok(on.includes("consent/v3") && on.includes("RDD activo: `escalate`"));
	assert.ok(!off.includes("consent/v3"));
	assert.ok(!off.includes("RDD activo: `escalate`"));
	assert.ok(!off.includes("Con RDD activo y la evaluación nativa"));
	assert.ok(bytes(off) < bytes(on));
	// the English core loses the same four ideas; a drift here would leave a Spanish sentence in a prompt whose RDD is off
	assert.ok(!render("en", { rdd: RDD_OFF }).includes("consent/v3"));
});

test("es core: full delegation mode and a missing or damaged Spanish asset fall back to the English core", () => {
	assert.equal(render("es", { mode: "full-delegation" }), render("en", { mode: "full-delegation" }));
	const missing = join(tmp, "missing");
	mkdirSync(missing);
	copyFileSync(join(assets, "orchestrator.md"), join(missing, "orchestrator.md"));
	assert.equal(render("es", { dir: missing }), render("en", { dir: missing }));
	const damaged = join(tmp, "damaged");
	mkdirSync(damaged);
	copyFileSync(join(assets, "orchestrator.md"), join(damaged, "orchestrator.md"));
	writeFileSync(join(damaged, "orchestrator.es.md"), es.replace("{{GENTLE_PI_BACKGROUND_POLICY}}", "sin marcador"));
	assert.equal(render("es", { dir: damaged }), render("en", { dir: damaged }));
});

test("es core: an evol project gets the pointer in Spanish and never a larger core", () => {
	const plain = render("es");
	const evol = render("es", { evol: true });
	assert.match(evol, /Proyecto evol: orchestrator-evol\.md\./);
	assert.ok(bytes(evol) <= bytes(plain));
	assert.ok(!plain.includes("orchestrator-evol.md"));
});

test("es core: keeps the controls that cannot be dropped", () => {
	const must: Array<[string, RegExp]> = [
		["confinement to the project root", /Mantén el trabajo de la sesión dentro de la raíz del proyecto/],
		["human control", /Conserva el control humano: las decisiones de la persona pesan más que el impulso del agente/],
		["no commit unless asked", /Nunca hagas commit salvo petición explícita/],
		["ask before destructive operations", /Pregunta antes de operaciones git destructivas, publicar o cambios irreversibles de archivos/],
	];
	for (const [name, re] of must) assert.match(es, re, name);
});

// D50 (es): core + selected tool declarations <= 19,900 B. The declarations are measured the way the English budget test does.
test("es core: core plus the selected declarations fits the D50 Spanish cap", () => {
	const fixture = join(tmp, "decl");
	mkdirSync(join(fixture, ".pi", "gentle-ai"), { recursive: true });
	writeFileSync(join(fixture, ".pi", "gentle-ai", BACKGROUND_SUBAGENTS_FILE), JSON.stringify({ schema: BACKGROUND_SUBAGENTS_SCHEMA, policy: "off" }));
	const tools = new Map<string, { name: string; description: string; parameters: unknown }>();
	const pi = {
		on() {}, registerCommand() {}, registerShortcut() {}, registerMessageRenderer() {}, registerEntryRenderer() {},
		events: { on() {}, emit() {} },
		registerTool(tool: { name: string; description: string; parameters: unknown }) { tools.set(tool.name, tool); },
	};
	gentleAgents(pi as never, { GENTLE_PI_CONFIG_HOME: fixture }, { home: fixture, agentHome: fixture });
	const selected = ["orchestrator_session_id", "orchestrator_list", "subagent_run"].map((name) => {
		const tool = tools.get(name);
		assert.ok(tool, `missing registered tool ${name}`);
		return { name: tool.name, description: tool.description, parameters: tool.parameters };
	});
	const total = bytes(render("es")) + bytes(JSON.stringify(selected));
	assert.ok(total <= 19900, `es core + declarations ${total} B`);
});

test("core locale: evol.config.json wins, then the system locale, then Spanish (D5)", () => {
	const keep = { LC_ALL: process.env.LC_ALL, LC_MESSAGES: process.env.LC_MESSAGES, LANG: process.env.LANG };
	try {
		const project = (name: string, config?: unknown) => {
			const dir = join(tmp, name);
			mkdirSync(dir, { recursive: true });
			if (config !== undefined) writeFileSync(join(dir, "evol.config.json"), typeof config === "string" ? config : JSON.stringify(config));
			return dir;
		};
		process.env.LC_ALL = "en_US.UTF-8";
		assert.equal(__testing.orchestratorCoreLocale(project("a")), "en");
		assert.equal(__testing.orchestratorCoreLocale(project("b", { locale: "es" })), "es", "the configuration forces the language");
		process.env.LC_ALL = "es_CL.UTF-8";
		assert.equal(__testing.orchestratorCoreLocale(project("c", { locale: "en" })), "en");
		assert.equal(__testing.orchestratorCoreLocale(project("d")), "es");
		assert.equal(__testing.orchestratorCoreLocale(project("e", "{no json")), "es", "an unreadable configuration falls back to the system locale");
		process.env.LC_ALL = "C";
		assert.equal(__testing.orchestratorCoreLocale(project("f")), "es", "undeterminable locale -> Spanish");
		assert.equal(__testing.orchestratorCoreLocale(project("g", { locale: "fr" })), "es", "an unsupported configured locale is ignored");
	} finally {
		for (const [k, v] of Object.entries(keep)) {
			if (v === undefined) delete process.env[k];
			else process.env[k] = v;
		}
	}
});
