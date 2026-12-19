import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Params } from "../../i18n/index.ts";
import { PHASES } from "../phases.ts";
import { binaryKind } from "./inventory.ts";
import { MAX_FILES } from "./model.ts";
import type { Skill, SkillFile } from "./model.ts";
import type { LibraryEntry } from "./store.ts";

export type Level = "ok" | "aviso" | "error";

export interface Finding {
	regla: string;
	nivel: Level;
	codigo: string;
	params?: Params;
	archivo?: string;
}

export interface CheckResult {
	skill: string;
	nivel: Level;
	hallazgos: Finding[];
}

const KEBAB = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const SCRIPT = /\.(sh|bash|zsh|py|js|mjs|cjs|ts|rb|pl|ps1)$/i;
const MAX_TEXT_BYTES = 512_000;

const SECRET =
	/(AKIA[0-9A-Z]{16}|ghp_[A-Za-z0-9]{30,}|sk-[A-Za-z0-9]{32,}|(api[_-]?key|secret|token|password)\s*[:=]\s*['"][A-Za-z0-9_\-/+=]{16,}['"])/gi;
/** Documentation is full of «token: "your_token_here"»: a value that says it is an example is not a secret. */
const PLACEHOLDER = /example|your|xxx|placeholder|changeme|replace|ejemplo|tu[_-]|\*{3,}|\.{3}|(.)\1{7,}/i;

export function hasSecret(body: string): boolean {
	return [...body.matchAll(SECRET)].some((m) => !PLACEHOLDER.test(m[0]));
}
const NETWORK = /\b(curl|wget|ncat?)\s|fetch\(|requests\.|urllib|http\.client|axios|https?:\/\//i;
/** A skill of evol-driven carries nothing from the previous evol system: names, paths or commands. */
const LEGACY = /\bx-?dd\b|evol-system|\bevol-dd\b|\bpython3?\s+scripts\/evol[-_]|\.evol\/\.gate[-_]?key|\bedms\b|\bevol_cli\b/i;
/** A description should say WHEN to use the skill, not HOW it works: steps in it replace the skill. */
const PROCEDURE = /(^|\n)\s*(\d+[.)]|[-*])\s+\S|\bpaso\s+1\b/i;

const worst = (findings: Finding[]): Level =>
	findings.some((f) => f.nivel === "error") ? "error" : findings.some((f) => f.nivel === "aviso") ? "aviso" : "ok";

interface Content {
	file: SkillFile;
	text: string | null;
	binary: boolean;
}

function readContents(skill: Skill): Content[] {
	return skill.archivos
		.filter((f) => f.enlace === undefined)
		.map((file) => {
			if (file.bytes > MAX_TEXT_BYTES) return { file, text: null, binary: false };
			const buffer = readFileSync(join(skill.dir, file.ruta));
			const binary = buffer.subarray(0, 8000).includes(0);
			return { file, text: binary ? null : buffer.toString("utf8"), binary };
		});
}

export function checkSkill(skill: Skill, entry?: LibraryEntry): CheckResult {
	const out: Finding[] = [];
	const add = (regla: string, nivel: Level, codigo: string, params?: Params, archivo?: string): void => {
		out.push({ regla, nivel, codigo, ...(params ? { params } : {}), ...(archivo ? { archivo } : {}) });
	};

	// 1. Folder and frontmatter
	if (!KEBAB.test(skill.id)) add("carpeta", "error", "skills.check.folder_name", { id: skill.id });
	if (skill.error) add("frontmatter", "error", skill.error.startsWith("yaml:") ? "skills.check.frontmatter_yaml" : `skills.check.frontmatter.${skill.error}`, { detail: skill.error.replace(/^yaml:/, "") });
	else add("frontmatter", "ok", "skills.check.frontmatter_ok");
	for (const variant of skill.erroresVariantes)
		add("frontmatter", "error", "skills.check.variant_frontmatter", { locale: variant.locale, detail: variant.error });

	const declared = skill.frontmatter["name"];
	if (!skill.error) {
		if (typeof declared !== "string" || declared.trim() === "") add("nombre", "error", "skills.check.name_missing");
		else if (declared !== skill.id) add("nombre", "aviso", "skills.check.name_mismatch", { name: declared, id: skill.id });
		else add("nombre", "ok", "skills.check.name_ok");
	}

	// 2. Description
	const d = skill.descripcion;
	const rawDescription = typeof skill.frontmatter["description"] === "string" ? skill.frontmatter["description"] : d;
	if (d === "") add("descripcion", "error", "skills.check.description_missing");
	else if (d.length < 40) add("descripcion", "aviso", "skills.check.description_short", { count: d.length });
	else if (d.length > 500 || PROCEDURE.test(rawDescription)) add("descripcion", "aviso", "skills.check.description_procedure");
	else add("descripcion", "ok", "skills.check.description_ok", { count: d.length });

	// 3. Languages of the unit
	const locales = Object.keys(skill.variantes);
	if (locales.length === 1) add("idiomas", "aviso", "skills.check.single_variant", { locale: locales[0] ?? "" });

	// 4. Files: symbolic links, size, binaries
	if (skill.truncado) add("archivos", "error", "skills.check.too_many_files", { max: MAX_FILES });
	for (const f of skill.archivos.filter((x) => x.enlace !== undefined))
		add("enlaces", "error", "skills.f.symlink", { target: f.enlace ?? "" }, f.ruta);
	const contents = readContents(skill);
	for (const c of contents) {
		if (c.binary) {
			if (binaryKind(c.file.ruta, readFileSync(join(skill.dir, c.file.ruta))) === "recurso") add("recursos", "aviso", "skills.f.binary_asset", undefined, c.file.ruta);
			else add("binarios", "error", "skills.f.binary_unreadable", undefined, c.file.ruta);
		} else if (c.text === null) add("tamano", "aviso", "skills.check.too_big_to_review", undefined, c.file.ruta);
	}

	// 5. Secrets, scripts, network and inheritance
	const leaked = contents.filter((c) => c.text !== null && hasSecret(c.text));
	for (const c of leaked) add("secretos", "error", "skills.check.secret", undefined, c.file.ruta);
	if (leaked.length === 0) add("secretos", "ok", "skills.check.secrets_ok");

	const scripts = skill.archivos.filter((f) => SCRIPT.test(f.ruta));
	if (scripts.length === 0) add("scripts", "ok", "skills.check.no_scripts");
	else {
		const shown = scripts.slice(0, 4).map((s) => s.ruta).join(", ");
		add("scripts", "aviso", "skills.check.has_scripts", { count: scripts.length, shown: `${shown}${scripts.length > 4 ? "…" : ""}` });
		for (const c of contents.filter((x) => SCRIPT.test(x.file.ruta) && x.text !== null && NETWORK.test(x.text ?? "")))
			add("red", "aviso", "skills.check.network", undefined, c.file.ruta);
	}

	for (const c of contents) {
		const hit = c.text === null ? null : LEGACY.exec(c.text);
		if (hit) add("herencia", "error", "skills.check.legacy", { hit: hit[0] }, c.file.ruta);
	}

	// 6. Where it belongs in the pipeline
	if (!entry) add("fases", "aviso", "skills.check.not_in_manifest");
	else if (entry.fases.length === 0) add("fases", "aviso", "skills.check.no_phase");
	else {
		const unknown = entry.fases.filter((p) => !(PHASES as readonly string[]).includes(p));
		if (unknown.length > 0) add("fases", "error", "skills.check.unknown_phase", { phases: unknown.join(", ") });
		else add("fases", "ok", "skills.check.phases_ok", { phases: entry.fases.join(", ") });
	}

	return { skill: skill.id, nivel: worst(out), hallazgos: out };
}
