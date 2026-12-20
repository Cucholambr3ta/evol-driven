import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { loadDisciplines } from "../lib/evol/disciplines.ts";
import { setTranslator } from "../lib/evol/i18n.ts";
import { checkSkill } from "../lib/evol/skills/check.ts";
import { listSkills } from "../lib/evol/skills/library.ts";
import { skillRegistry } from "../lib/evol/skills/registry.ts";
import { readManifest } from "../lib/evol/skills/store.ts";
import { translatorFromEnv } from "../lib/i18n/index.ts";

setTranslator(translatorFromEnv({ env: {}, configured: "en" }));
const root = join(import.meta.dirname, "..");
const catalog = join(root, "skills-evol");
const skills = listSkills(catalog);
const manifest = readManifest(catalog);

test("the evol catalog carries the 64 skills of the origin, each a unit with a Spanish variant (English: see parity)", () => {
	assert.equal(skills.length, 64);
	const disposition = JSON.parse(readFileSync(join(root, "docs/fusion/inventarios/skills-disposicion.json"), "utf8")).skills as { origen: string; carpeta: string; id_nuevo?: string }[];
	const expected = disposition.filter((r) => r.origen === "evol-driven-system").map((r) => r.id_nuevo ?? r.carpeta).sort();
	assert.deepEqual(skills.map((s) => s.id), expected, "ids follow the disposition table (renames included)");
	for (const skill of skills) {
		assert.ok(Object.keys(skill.variantes).includes("es"), `${skill.id}: Spanish variant`);
		assert.equal(skill.nombre, skill.id, `${skill.id}: name equals folder`);
		assert.equal(skill.frontmatter["license"], manifest.skills[skill.id]?.licencia, `${skill.id}: license declared and equal to the manifest`);
		assert.ok(manifest.skills[skill.id], `${skill.id}: manifest entry`);
	}
});

test("every manifest entry is package-scoped with phases, license, version and origin; no approval travels with the catalog", () => {
	assert.equal(Object.keys(manifest.skills).length, 64);
	for (const [id, e] of Object.entries(manifest.skills)) {
		assert.equal(e.alcance, "paquete", id);
		assert.ok(e.fases.length > 0, `${id}: phases`);
		assert.match(e.licencia ?? "", /^MIT( AND Apache-2\.0)?$/, id);
		assert.ok(e.version && e.origen, `${id}: version and origin`);
		assert.equal("auditoria" in e, false, `${id}: no inherited audit`);
	}
	assert.ok(!readdirSync(catalog).includes("approvals.jsonl"));
	const paths = { library: catalog, state: join(root, "no-such-controller"), config: join(root, "no-such-config") };
	// D56: the catalog is approved at the factory through the shipped lock (tests/evol-skills-factory.test.ts), not by the manifest
	assert.ok(skillRegistry(paths).every((r) => r.estado === "aprobada" && r.aprobadaPor === "catálogo de fábrica (D56)"));
});

test("the skills pass the structural check, and every discipline has its skill", () => {
	for (const skill of skills) {
		const result = checkSkill(skill, manifest.skills[skill.id]);
		assert.notEqual(result.nivel, "error", `${skill.id}: ${JSON.stringify(result.hallazgos.filter((f) => f.nivel === "error"))}`);
	}
	const registry = loadDisciplines();
	for (const [id, e] of Object.entries(manifest.skills)) if (e.disciplina) assert.ok(registry.get(e.disciplina), `${id}: discipline ${e.disciplina} exists`);
	const withSkill = new Set(Object.values(manifest.skills).map((e) => e.disciplina).filter(Boolean));
	const missing = registry.all().filter((d) => !withSkill.has(d.id)).map((d) => d.id);
	assert.deepEqual(missing, [], "every discipline is covered by a skill");
});

test("the origin's legacy acronyms are gone from the catalog text", () => {
	for (const skill of skills) for (const l of ["es", "en"]) assert.doesNotMatch(readFileSync(join(skill.dir, l, "SKILL.md"), "utf8"), /ODD_API|ODD_OBS|odd-api|odd-obs/, `${skill.id}/${l}`);
});

test("the minimum fusions of plan 11.5 keep functional traceability and license obligations", () => {
	const trace = JSON.parse(readFileSync(join(root, "docs/fusion/inventarios/skills-fusiones.json"), "utf8")).fusiones as { unidad: string; absorbe: { origen: string; ruta: string; licencia: string }[]; enlaza?: string }[];
	assert.deepEqual(trace.map((f) => f.unidad).sort(), ["diseno-frontend", "evaluar-skill", "incorporar-skill", "verificador"]);
	for (const f of trace) {
		const unit = join(catalog, f.unidad);
		const body = readFileSync(join(unit, "es", "SKILL.md"), "utf8");
		assert.match(body, /<!-- fusion: /, `${f.unidad}: fusion section present`);
		if (f.absorbe.length > 0) {
			assert.equal(manifest.skills[f.unidad]?.licencia, "MIT AND Apache-2.0", `${f.unidad}: both licenses declared`);
			assert.match(readFileSync(join(unit, "references", "ATRIBUCION.md"), "utf8"), /Apache-2\.0/, `${f.unidad}: attribution`);
		}
		for (const a of f.absorbe) {
			const original = readFileSync(join(root, a.ruta, "SKILL.md"), "utf8");
			const copy = a.origen === "gentle-ui-design" ? join(unit, "references", "ui-design", "gentle-ui-design.md") : join(unit, "references", `${a.origen}.md`);
			assert.equal(readFileSync(copy, "utf8"), original, `${a.origen}: kept verbatim`);
		}
	}
	const ui = readdirSync(join(root, "skills/gentle-ui-design/references")).sort();
	assert.deepEqual(readdirSync(join(catalog, "diseno-frontend/references/ui-design")).filter((n) => n !== "gentle-ui-design.md").sort(), ui, "every UI reference came along");
	assert.ok(readFileSync(join(catalog, "verificador/es/SKILL.md"), "utf8").includes("judgment-day"));
	assert.ok(readdirSync(join(root, "skills")).includes("judgment-day"), "the optional review skill stays (D18)");
});

test("every unit has both language variants with the same structure (R11 parity)", async () => {
	const { variantParity } = await import("../lib/evol/skills/parity.ts");
	const problems = skills.flatMap((s) => variantParity(s));
	assert.deepEqual(problems, []);
	for (const skill of skills) assert.deepEqual(Object.keys(skill.variantes).sort(), ["en", "es"], skill.id);
});

test("parity detects a missing locale, a changed structure and a variant that carries a different file", async (t) => {
	const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = await import("node:fs");
	const { tmpdir } = await import("node:os");
	const { variantParity } = await import("../lib/evol/skills/parity.ts");
	const dir = mkdtempSync(join(tmpdir(), "evol-parity-"));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	const md = (name: string, extra = "") => `---\nname: ${name}\ndescription: x\nlicense: MIT\n---\n\n# T\n\n- uno \`cmd <a>\`\n${extra}`;
	const unit = (id: string, es: string, en?: string, enExtra?: [string, string]) => {
		mkdirSync(join(dir, id, "es"), { recursive: true });
		writeFileSync(join(dir, id, "es", "SKILL.md"), es);
		if (en !== undefined) {
			mkdirSync(join(dir, id, "en"), { recursive: true });
			writeFileSync(join(dir, id, "en", "SKILL.md"), en);
			if (enExtra) writeFileSync(join(dir, id, "en", enExtra[0]), enExtra[1]);
		}
	};
	unit("solo-es", md("solo-es"));
	unit("cambia", md("cambia"), md("cambia") + "\n- otro\n");
	unit("script", md("script"), md("script"), ["run.sh", "echo hi"]);
	unit("ok", md("ok"), md("ok").replace("`cmd <a>`", "`cmd <b>`"));
	const by = (id: string) => variantParity(listSkills(dir).find((s) => s.id === id)!).map((p) => p.campo);
	assert.deepEqual(by("solo-es"), ["missing:en"]);
	assert.deepEqual(by("cambia"), ["items"]);
	assert.deepEqual(by("script"), ["files"]);
	assert.deepEqual(by("ok"), [], "a translated placeholder is not a difference");
});
