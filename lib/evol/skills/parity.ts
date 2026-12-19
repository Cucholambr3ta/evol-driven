// Language parity of a skill unit (R11, E9/T5): the variants must say the same thing in the same shape. Checked on
// structure, not on prose: same front matter keys, name and license; same headings, list items, table rows and code
// fences; the same code spans (placeholders like <module> may be translated); and the same files per variant, so a
// translation cannot smuggle in a script the other language does not have.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { SUPPORTED_LOCALES } from "../../i18n/index.ts";
import type { Skill } from "./model.ts";

export interface ParityProblem {
	skill: string;
	/** What differs: a structure key, `missing:<locale>`, `files` or `locales`. */
	campo: string;
}

function shape(text: string): Record<string, string | number> {
	const fm = /^---\n([\s\S]*?)\n---\n/.exec(text);
	const body = text.slice(fm ? fm[0].length : 0);
	const front = fm?.[1] ?? "";
	return {
		claves: [...front.matchAll(/^([a-z_]+):/gm)].map((m) => m[1]).join(","),
		nombre: /^name: (.+)$/m.exec(front)?.[1] ?? "",
		licencia: /^license: (.+)$/m.exec(front)?.[1] ?? "",
		titulos: (body.match(/^#{1,6} /gm) ?? []).length,
		items: (body.match(/^\s*(?:[-*]|\d+\.) /gm) ?? []).length,
		filas: (body.match(/^\|.*\|\s*$/gm) ?? []).length,
		vallas: (body.match(/^```/gm) ?? []).length,
		codigo: [...body.matchAll(/`[^`\n]+`/g)].map((m) => m[0].replace(/<[^<>`]*>/g, "<>")).sort().join("\u0000"),
	};
}

function filesOf(dir: string, base = dir): string[] {
	return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? filesOf(join(dir, e.name), base) : [join(dir, e.name).slice(base.length + 1)])).sort();
}

/** Problems of one unit; empty when every supported locale is present and equivalent. Single-tree units have no variants to compare. */
export function variantParity(skill: Skill): ParityProblem[] {
	const locales = Object.keys(skill.variantes);
	if (locales.length === 0) return [];
	const problems: ParityProblem[] = [];
	for (const locale of SUPPORTED_LOCALES) if (!locales.includes(locale)) problems.push({ skill: skill.id, campo: `missing:${locale}` });
	const present = SUPPORTED_LOCALES.filter((l) => locales.includes(l));
	const [first, ...rest] = present;
	if (first === undefined) return problems;
	const read = (l: string) => readFileSync(join(skill.dir, l, "SKILL.md"), "utf8");
	const base = shape(read(first));
	const baseFiles = filesOf(join(skill.dir, first));
	for (const l of rest) {
		const other = shape(read(l));
		for (const k of Object.keys(base)) if (base[k] !== other[k]) problems.push({ skill: skill.id, campo: k });
		if (JSON.stringify(baseFiles) !== JSON.stringify(filesOf(join(skill.dir, l)))) problems.push({ skill: skill.id, campo: "files" });
	}
	const extra = locales.filter((l) => !(SUPPORTED_LOCALES as readonly string[]).includes(l));
	if (extra.length > 0) problems.push({ skill: skill.id, campo: "locales" });
	return problems;
}

export const hasVariantFolder = (skillDir: string, locale: string): boolean => existsSync(join(skillDir, locale)) && statSync(join(skillDir, locale)).isDirectory();
