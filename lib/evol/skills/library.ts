import { existsSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { UserError } from "../errors.ts";
import type { DisciplineRegistry } from "../disciplines.ts";
import { SKILL_FILE, readSkill } from "./model.ts";
import type { Skill } from "./model.ts";

/** The folder to work on: `--dir` when given, otherwise the library. */
export function resolveSkillsDir(defaultDir: string, option?: string): string {
	return option ? resolve(option) : defaultDir;
}

/** A folder is a skill unit when it has SKILL.md, or a language folder (`es/`, `en/`) with its own SKILL.md. */
function looksLikeSkill(path: string): boolean {
	return [SKILL_FILE, `es/${SKILL_FILE}`, `en/${SKILL_FILE}`].some((file) => existsSync(join(path, file)));
}

/** Every immediate folder of `dir` that looks like a skill: a broken one is listed, not hidden. */
export function listSkills(dir: string): Skill[] {
	if (!existsSync(dir)) return [];
	return readdirSync(dir)
		.filter((name) => !name.startsWith("."))
		.map((name) => join(dir, name))
		.filter((path) => statSync(path).isDirectory())
		.map(readSkill)
		.sort((a, b) => a.id.localeCompare(b.id));
}

export function findSkill(dir: string, name: string): Skill {
	const path = join(dir, name);
	if (!/^[A-Za-z0-9._-]+$/.test(name) || !looksLikeSkill(path)) throw new UserError("skills.library.not_found", { name, dir });
	return readSkill(path);
}

export interface DisciplineSkillRow {
	id: string;
	nombre: string;
	tipo: "base" | "extendida";
	skill: string | null;
	/** The skill the discipline names exists in the folder being looked at. */
	disponible: boolean;
}

/** One row per discipline: which skill applies it and whether that skill is there yet. */
export function disciplineSkills(registry: DisciplineRegistry, dir: string): DisciplineSkillRow[] {
	const present = new Set(listSkills(dir).map((s) => s.id));
	return registry.all().map((d) => ({
		id: d.id,
		nombre: d.nombre,
		tipo: d.tipo,
		skill: d.skill ?? null,
		disponible: d.skill !== undefined && present.has(d.skill),
	}));
}
